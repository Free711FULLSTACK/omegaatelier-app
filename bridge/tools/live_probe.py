#!/usr/bin/env python3
"""Live-Karten-Probe für Staubi: wartet auf die nächste Fahrt und prüft, ob die Tuya-Cloud währenddessen eine
Echtzeitkarte (realtime-map, map_type 0/1) liefert – zuerst 60 s nur beobachten, danach alle 20 s eine
Kartenanforderung (request get_both, kein Fahrbefehl) wie die App.

    .venv/bin/python tools/live_probe.py [stunden=6]

Ergebnis: maps/hunt/live_probe_<zeit>.jsonl (eine Zeile pro Messung) und am Ende eine Zusammenfassung.
Gibt keine Zugangsdaten oder Datei-Links aus.
"""
import datetime
import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend"))
sys.path.insert(0, os.path.join(ROOT, "pylib"))
os.chdir(ROOT)
import stored_map as sm  # noqa: E402

HOURS = float(sys.argv[1]) if len(sys.argv) > 1 else 6.0
ACTIVE = {"cleaning", "smart", "zone_clean", "select_room", "part_clean", "mapping", "positioning",
          "goto_charge", "paused", "spot_clean", "pose_clean", "wall_follow"}
OUT = os.path.join(ROOT, "maps", "hunt")
os.makedirs(OUT, exist_ok=True)
log = open(os.path.join(OUT, f"live_probe_{int(time.time())}.jsonl"), "a", buffering=1)
client, did = sm._cloud()


def note(**kw):
    kw["t"] = datetime.datetime.now().strftime("%H:%M:%S")
    log.write(json.dumps(kw, ensure_ascii=False) + "\n")


def status():
    r = client.get(f"/v1.0/devices/{did}/status")
    for x in r.get("result") or []:
        if x.get("code") == "status":
            return x.get("value")
    return None


def realtime():
    r = client.get(f"/v1.0/users/sweepers/file/{did}/realtime-map")
    ent = (r.get("result") or []) if r.get("success") else []
    urls = {e["map_type"]: e["map_url"] for e in ent if isinstance(e, dict) and e.get("map_url")}
    info = {"ok": bool(r.get("success")), "types": sorted(urls)}
    if 0 in urls:
        lay = sm._file_bytes(urls[0])
        hdr = sm.parse_header(lay)
        info.update(map_id=hdr.get("map_id"), layout_bytes=len(lay))
        if 1 in urls:
            p = sm._file_bytes(urls[1])
            info["path_map_id"] = int.from_bytes(p[1:3], "big")
            pts = sm._path_pixels(p, hdr)
            info.update(points=len(pts), last=pts[-1] if pts else None)
    return info


def request():
    r = client.post(f"/v1.0/devices/{did}/commands", {"commands": [{"code": "request", "value": "get_both"}]})
    return bool(r.get("success"))


def main():
    end = time.time() + HOURS * 3600
    run, runs, last_req, summary = None, 0, 0.0, []
    note(ev="start", hours=HOURS)
    while time.time() < end:
        try:
            st = status()
        except Exception as e:  # Netz/Cloud kurz weg
            note(ev="err", where="status", e=str(e)[:160]); time.sleep(60); continue
        active = st in ACTIVE
        if active and run is None:
            run = {"t0": time.time(), "polls": 0, "hits": 0, "hits_passive": 0, "max_points": 0, "moved": False, "first": None}
            note(ev="run_start", status=st)
        if not active and run is not None:
            res = {k: run[k] for k in ("polls", "hits", "hits_passive", "max_points", "moved")}
            res["dauer_s"] = round(time.time() - run["t0"])
            note(ev="run_end", status=st, **res); summary.append(res)
            runs += 1; run = None
            if runs >= 2:
                break
        if run is None:
            time.sleep(60); continue
        passive = time.time() - run["t0"] < 60
        if not passive and time.time() - last_req >= 20:
            try:
                note(ev="request", ok=request())
            except Exception as e:
                note(ev="err", where="request", e=str(e)[:160])
            last_req = time.time()
        try:
            info = realtime(); run["polls"] += 1
            if info.get("types"):
                run["hits"] += 1
                if passive:
                    run["hits_passive"] += 1
                run["max_points"] = max(run["max_points"], info.get("points") or 0)
                if info.get("last"):
                    if run["first"] is None:
                        run["first"] = info["last"]
                    elif info["last"] != run["first"]:
                        run["moved"] = True
            note(ev="rt", status=st, passive=passive, **info)
        except Exception as e:
            note(ev="err", where="realtime", e=str(e)[:160])
        time.sleep(8)
    note(ev="end", runs=runs, summary=summary)
    print(json.dumps({"runs": runs, "summary": summary}, ensure_ascii=False))


if __name__ == "__main__":
    main()
