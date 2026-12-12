"""Fetch + render the robot's STORED maps.

The realtime endpoint can be empty, for example while the vacuum is docked.
The stored layout and a compatible cleaning record can still be available.

The saved multi-floor maps, however, DO go through cloud file storage:

    GET /v1.0/users/sweepers/file/{dev}/list?fileType=collect_recode&pageNo=1&pageSize=20
        -> result.datas[] = [{id, extend, time}, ...]
    GET /v1.0/users/sweepers/file/{dev}/download?id={id}
        -> {app_map: <url>, robot_map: <url>}      (pre-signed, ~1h, no auth)

`robot_map` is the Tuya layout-v1 binary (24-byte header + LZ4 body) we can parse
into rooms and pixels. `app_map` is a zlib-compressed bitmap for app display.

NOTE the literal API typo: fileType value is `collect_recode` (not "record").
`fileType=pic` lists per-cleaning history records instead.
"""
from __future__ import annotations
import os, json, io, time
import hashlib
import threading
import re
import tempfile
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STORE = os.path.join(ROOT, "maps", "stored")
STATIC = os.path.join(ROOT, "web", "static")


_client = {"key": None, "client": None}
_client_lock = threading.Lock()


def _cloud():
    """One Tuya client per configuration. Its access token lasts about two hours;
    a fresh client per call logged in again every time and burned API quota
    (8,872 token calls in ten days). (Claude, Runde 16)"""
    from tuya_cloud import TuyaCloud, load_cfg
    cfg = load_cfg()
    cloud = cfg.get("cloud") or {}
    key = (cloud.get("endpoint"), cloud.get("client_id"), cloud.get("client_secret"))
    with _client_lock:
        if _client["key"] != key or _client["client"] is None:
            _client.update(key=key, client=TuyaCloud(cfg))
        return _client["client"], cfg["device_id"]


def list_maps(file_type="collect_recode", page_size=20):
    c, did = _cloud()
    r = c.get(f"/v1.0/users/sweepers/file/{did}/list"
              f"?fileType={file_type}&pageNo=1&pageSize={page_size}")
    if not r.get("success"):
        raise RuntimeError(f"list failed: {r.get('code')} {r.get('msg')}")
    return r.get("result", {}).get("datas", []) or []


def _download_links(map_id):
    c, did = _cloud()
    r = c.get(f"/v1.0/users/sweepers/file/{did}/download?id={map_id}")
    if not r.get("success"):
        raise RuntimeError(f"download failed: {r.get('code')} {r.get('msg')}")
    return r.get("result") or {}


def _file_bytes(url):
    response = requests.get(url, timeout=15)
    response.raise_for_status()
    return response.content


def download_map(map_id):
    res = _download_links(map_id)
    os.makedirs(STORE, exist_ok=True)
    out = {}
    for key in ("app_map", "robot_map"):
        url = res.get(key)
        if not url:
            out[key] = None
            continue
        blob = _file_bytes(url)   # pre-signed, no auth
        with open(os.path.join(STORE, f"{map_id}_{key}.bin"), "wb") as f:
            f.write(blob)
        out[key] = blob
    return out


def latest_route(expected_layout=None, expected_rooms=None, floor_key=None, record=None):
    """Decode the route (cleaning path) from the newest cleaning record.

    Cleaning records (fileType=pic) return ONE file containing layout+route
    concatenated. The split point is encoded in the record's `extend` string:

        1784960654_20260725_145407_012_012_05172_02307_00001
                                          ^^^^^ ^^^^^
                                    layout_size  route_size

    Returns {"points": [[px,py],…], "last": [px,py], "count": n} in PIXEL space,
    or {"error": …}. Verified: the final point lands on the charger position
    from the layout header, which validates the transform.
    """
    rec = record
    if rec is None:
        try:
            rec = max(list_maps(file_type="pic", page_size=5), key=lambda r: r.get("time", 0), default=None)
        except Exception as e:
            return {"error": f"list failed: {e}"}
    if not rec:
        return {"error": "no cleaning records"}
    parts = str(rec.get("extend", "")).split("_")
    if len(parts) < 7:
        return {"error": f"unexpected extend format: {rec.get('extend')}"}
    try:
        layout_size, route_size = int(parts[5]), int(parts[6])
    except ValueError:
        return {"error": f"bad sizes in extend: {rec.get('extend')}"}
    if route_size <= 0:
        return {"error": "record has no route"}

    c, did = _cloud()
    dl = c.get(f"/v1.0/users/sweepers/file/{did}/download?id={rec['id']}")
    if not dl.get("success"):
        return {"error": f"download failed: {dl.get('msg')}"}
    url = (dl.get("result") or {}).get("app_map")
    if not url:
        return {"error": "record has no app_map"}
    blob = _file_bytes(url)
    layout, route = blob[:layout_size], blob[layout_size:layout_size + route_size]
    hdr = parse_header(layout)
    if expected_layout and any(hdr[k] != expected_layout[k] for k in ("map_id", "resolution_cm")):
        return {"error": "Cleaning record belongs to a different layout"}
    try:
        pts = _path_pixels(route, hdr)
    except (ValueError, IndexError, TypeError):
        return {"error": "Invalid cleaning path"}
    if expected_layout:
        # Gleiche Karte, nur gewachsener Ausschnitt: über den Ursprung umrechnen (Claude, Runde 12)
        pts = shift_points(pts, _layout_key(hdr), _layout_key(expected_layout))
    if not pts:
        return {"error": "Empty cleaning path"}
    result = {"points": pts, "last": pts[-1], "count": len(pts),
              "record_id": rec["id"], "at": rec.get("time")}
    if expected_rooms and floor_key and parts[0] == floor_key and len(layout) == layout_size:
        from tuya_vacuum.map.layout import Layout
        recorded = sorted((r.id, r.name) for r in Layout(layout).rooms)
        expected = sorted((r["id"], r["name"]) for r in expected_rooms)
        result["rooms_match"] = recorded == expected
    return result


def _path_pixels(route, hdr):
    # path points are already world/10; pixel = point + origin/10
    ox, oy = hdr["origin_x"] / 10.0, hdr["origin_y"] / 10.0
    from tuya_vacuum.map.path import Path as TPath
    return [[round(p["x"] + ox, 1), round(p["y"] + oy, 1)]
            for p in TPath(route)._path_data]


def cloud_vector():
    """Use the linked device's latest layout. Keep historical routes distinguishable."""
    from map_vector import build
    client, did = _cloud()
    live = client.get(f"/v1.0/users/sweepers/file/{did}/realtime-map")
    entries = (live.get("result") or []) if live.get("success") else []
    urls = {item["map_type"]: item["map_url"] for item in entries
            if isinstance(item, dict) and item.get("map_type") in (0, 1) and item.get("map_url")}
    floor_key = None
    last_run = None
    if urls.get(0):
        layout = _file_bytes(urls[0])
        source = "realtime"
    else:
        records = list_maps()
        if not records:
            return {"ok": False, "error": "Keine gespeicherte Etage vorhanden."}
        try:
            last_run = max(list_maps(file_type="pic", page_size=5), key=lambda r: r.get("time", 0), default=None)
        except (ValueError, RuntimeError, requests.RequestException):
            pass
        run_floor = str((last_run or {}).get("extend", "")).split("_")[0]
        matching = [r for r in records if run_floor.isdigit() and
                    str(r.get("extend", "")).startswith("mm_bin_" + run_floor + "_")]
        record = max(matching or records, key=lambda r: r.get("time", 0))
        url = _download_links(record["id"]).get("robot_map")
        if not url:
            return {"ok": False, "error": "Für diese Etage fehlt die Kartendatei."}
        layout = _file_bytes(url)
        saved_id = re.fullmatch(r"mm_bin_(\d+)_(\d+)\.txt", str(record.get("extend", "")))
        if saved_id:
            floor_key = saved_id.group(1)
        source = "stored"
    vec = build(layout)
    hdr = parse_header(layout)
    vec.update(map_source=source, layout_revision=hashlib.sha256(layout).hexdigest()[:16])
    try:
        route = {}
        if urls.get(1):
            path = _file_bytes(urls[1])
            # A path-only update needs the coordinate system of the matching floor.
            if len(path) >= 3 and int.from_bytes(path[1:3], "big") == hdr["map_id"]:
                points = _path_pixels(path, hdr)
                route = {"points": points, "live": True}
        if source == "stored" or not route.get("points"):
            previous = latest_route(expected_layout=hdr, expected_rooms=vec.get("rooms"), floor_key=floor_key, record=last_run)
            if source == "stored" and previous.get("rooms_match"):
                vec["room_reference"] = "last_cleaning"
            if not route.get("points"):
                route = previous
        if route.get("points"):
            vec["path"] = route["points"]
            vec["robot_px"] = route["points"][-1] if route.get("live") else None
            vec["route_info"] = {"live": bool(route.get("live")), "at": route.get("at"),
                                 "points": len(route["points"])}
    except (OSError, RuntimeError, ValueError, IndexError, TypeError, KeyError):
        vec["route_error"] = "Fahrspur momentan nicht verfügbar."
    return vec


def _snapshot_file(device_id):
    key = hashlib.sha256(device_id.encode()).hexdigest()
    return os.path.join(STORE, f"vector-{key}.json")


def save_snapshot(device_id, data):
    os.makedirs(STORE, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=STORE, delete=False) as stream:
        try:
            json.dump(data, stream, separators=(",", ":"))
            stream.close()
            os.replace(stream.name, _snapshot_file(device_id))
        finally:
            if os.path.exists(stream.name):
                os.unlink(stream.name)


def cached_snapshot(device_id):
    try:
        with open(_snapshot_file(device_id)) as stream:
            data = json.load(stream)
        if not isinstance(data, dict) or not data.get("ok") or not data.get("rooms"):
            return None
        data.update(map_source="cached", robot_px=None)
        data.pop("room_reference", None)
        if (data.get("route_info") or {}).get("live"):
            data.pop("path", None)
            data.pop("route_info", None)
        return data
    except (OSError, ValueError):
        return None


def parse_header(b):
    g = lambda i: (b[i] << 8) | b[i + 1]
    return {
        "version": b[0], "map_id": g(1), "type": b[3],
        "width": g(4), "height": g(6),
        "origin_x": g(8), "origin_y": g(10),
        "resolution_cm": g(12),
        "pile_x": g(14), "pile_y": g(16),
        "total_count": (b[18] << 24) | (b[19] << 16) | (b[20] << 8) | b[21],
        "compressed_length": g(22),
    }


def render_latest(save_png=True):
    """Grab the newest stored map, decode it, write web/static/map.png."""
    maps = list_maps()
    if not maps:
        return {"ok": False, "error": "no stored maps"}
    newest = max(maps, key=lambda m: m.get("time", 0))
    blobs = download_map(newest["id"])
    rb = blobs.get("robot_map")
    if not rb:
        return {"ok": False, "error": "record has no robot_map"}

    hdr = parse_header(rb)
    meta = {
        "ok": True, "map_id": newest["id"], "saved_at": newest.get("time"),
        "extend": newest.get("extend"), "maps_available": len(maps),
        "width": hdr["width"], "height": hdr["height"],
        "resolution_mm": hdr["resolution_cm"] * 10,
        "size_m": [round(hdr["width"] * hdr["resolution_cm"] / 100, 2),
                   round(hdr["height"] * hdr["resolution_cm"] / 100, 2)],
        "origin": [hdr["origin_x"], hdr["origin_y"]],
        "charger": [hdr["pile_x"], hdr["pile_y"]],
    }

    try:
        from tuya_vacuum.map.layout import Layout
        lay = Layout(rb)
        meta["rooms"] = [{"id": r.id, "name": getattr(r, "name", "")} for r in lay.rooms]
        if save_png:
            os.makedirs(STATIC, exist_ok=True)
            img = lay.to_image()
            img.save(os.path.join(STATIC, "map.png"))
            arc = os.path.join(ROOT, "maps", "archive")
            os.makedirs(arc, exist_ok=True)
            img.save(os.path.join(arc, f"map_{int(time.time())}.png"))
            meta["png"] = "/api/map"
    except Exception as e:
        meta["render_error"] = f"{type(e).__name__}: {e}"
    return meta


if __name__ == "__main__":
    print(json.dumps(render_latest(), indent=2))


# ── Fahrtenverlauf (Claude, Runde 12) ────────────────────────────────────────
# Reinigungsaufzeichnungen (fileType=pic) sind unveränderlich: einmal gelesen, wird die
# entschlüsselte Spur unter maps/stored/runs/<id>.json gemerkt. Nach außen gehen nur
# Zeitpunkt, Punktzahl, Etagenkennung und die Spur selbst.
RUNS = os.path.join(STORE, "runs")


def _layout_key(hdr):
    return [hdr["map_id"], hdr["width"], hdr["height"], hdr["origin_x"], hdr["origin_y"], hdr["resolution_cm"]]


def run_route(rec):
    rid = str(rec.get("id", ""))
    if not rid or not rid.replace("-", "").replace("_", "").isalnum():
        return {"error": "invalid record"}
    path = os.path.join(RUNS, f"{rid}.json")
    try:
        with open(path) as stream:
            return json.load(stream)
    except (OSError, ValueError):
        pass
    parts = str(rec.get("extend", "")).split("_")
    if len(parts) < 7:
        return {"error": "unexpected record format"}
    try:
        layout_size, route_size = int(parts[5]), int(parts[6])
    except ValueError:
        return {"error": "unexpected record format"}
    if route_size <= 0:
        return {"error": "record has no route"}
    url = _download_links(rid).get("app_map")
    if not url:
        return {"error": "record has no app_map"}
    blob = _file_bytes(url)
    layout, route = blob[:layout_size], blob[layout_size:layout_size + route_size]
    hdr = parse_header(layout)
    try:
        pts = _path_pixels(route, hdr)
    except (ValueError, IndexError, TypeError):
        return {"error": "Invalid cleaning path"}
    out = {"id": rid, "at": rec.get("time"), "points": pts, "count": len(pts), "layout": _layout_key(hdr)}
    try:
        os.makedirs(RUNS, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w", dir=RUNS, delete=False) as stream:
            json.dump(out, stream, separators=(",", ":"))
        os.replace(stream.name, path)
    except OSError:
        pass
    return out


def run_list(layout, limit=8):
    """Die letzten Fahrten, die zur Etage `layout` (Kopfdaten der aktuellen Karte) passen."""
    recs = sorted(list_maps(file_type="pic", page_size=max(limit, 10)), key=lambda r: r.get("time", 0), reverse=True)
    out = []
    for rec in recs[:limit]:
        try:
            r = run_route(rec)
        except Exception:
            continue
        if r.get("error") or not r.get("points"):
            continue
        pts = r["points"]
        length = sum(((pts[i][0] - pts[i - 1][0]) ** 2 + (pts[i][1] - pts[i - 1][1]) ** 2) ** 0.5 for i in range(1, len(pts)))
        out.append({"id": r["id"], "at": r.get("at"), "count": r["count"],
                    "length_px": round(length, 1), "match": compatible(r.get("layout"), layout)})
    return out


def compatible(run_layout, layout):
    """Gleiche Karte (map_id) und Auflösung: die Spur lässt sich über den Ursprung umrechnen."""
    return bool(run_layout and layout and run_layout[0] == layout[0] and run_layout[5] == layout[5])


def shift_points(points, run_layout, layout):
    """Spur einer älteren Kartenfassung in die Pixel der aktuellen Fassung umrechnen."""
    dx, dy = (layout[3] - run_layout[3]) / 10.0, (layout[4] - run_layout[4]) / 10.0
    return [[round(x + dx, 1), round(y + dy, 1)] for x, y in points]
