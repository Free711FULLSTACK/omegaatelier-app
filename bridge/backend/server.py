"""Local HTTP API + static host for the HomeRun control UI.

Endpoints:
  GET  /api/state          -> current semantic state (json)
  GET  /api/events         -> SSE stream, pushes state on change
  POST /api/command        -> {"action": "start|pause|stop|home|locate"}
  POST /api/fan            -> {"level": "..."}
  POST /api/water          -> {"level": "..."}
  POST /api/dp             -> {"dp": "3", "value": ...}   (raw escape hatch)
  GET  /api/map            -> latest map PNG (fetched via cloud, cached)
  GET  /api/map/meta       -> map metadata json
  GET  /                   -> built Svelte app (web/dist) if present, else status page

Runs the controller (real robot if robot_secrets.json has a local_key, else the
simulator) so the UI is fully exercised before the key exists.
"""
from __future__ import annotations
import os, sys, json, time, threading, queue
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, "pylib"))

from flask import Flask, jsonify, request, Response, send_from_directory
from controller import make_controller, poll_delay, reselect_due, UNWATCHED_AFTER

controller = make_controller()
# Set by the login autostart (tools/autostart.sh). Exiting lets launchd restart
# the bridge on the better route: LAN at home, read-only cloud mirror away.
SUPERVISED = os.environ.get("HOMERUN_SUPERVISED") == "1"
if SUPERVISED:
    # The app polls constantly; a per-request access log would grow without bound.
    import logging
    logging.getLogger("werkzeug").setLevel(logging.WARNING)

# background poller pushes state to SSE subscribers
_subs: "list[queue.Queue]" = []
_subs_lock = threading.Lock()
_last_state = {}
# The robot accepts exactly ONE local connection at a time, so while we install a
# voice pack (which drives the same socket) we must stop the poller touching it.
_poll_paused = threading.Event()


def _poll_loop():
    global _last_state
    while True:
        if _poll_paused.is_set():
            time.sleep(0.5)
            continue
        try:
            controller.refresh()
        except Exception as e:
            pass
        if SUPERVISED and reselect_due(controller):
            print("Verbindungsweg geändert (LAN/Cloud). Neustart über launchd.", flush=True)
            os._exit(75)
        st = controller.state()
        if st != _last_state:
            _last_state = st
            with _subs_lock:
                for q in list(_subs):
                    try: q.put_nowait(st)
                    except queue.Full: pass
        # nach einem Befehl schon nach 2,5 s neu abfragen statt erst nach dem vollen Takt (Claude, Runde 13)
        # Runde 16: Cloud-Takt nach Zuschauern und Zustand, schont das Tuya-Kontingent.
        _poll_wake.wait(poll_delay(controller, time.time() - _last_client[0], len(_subs)))
        if _poll_wake.is_set():
            _poll_wake.clear()
            time.sleep(2.5)


_poll_wake = threading.Event()
_last_client = [time.time()]
_origins_seen = set()
if hasattr(controller, "_wake"):
    controller._wake = _poll_wake.set
threading.Thread(target=_poll_loop, daemon=True).start()

app = Flask(__name__, static_folder=None)
DIST = os.path.join(ROOT, "web", "dist")
STATIC = os.path.join(ROOT, "web", "static")
try:
    with open(os.path.join(ROOT, "config.json")) as f:
        config = json.load(f)
except FileNotFoundError:
    config = {}


@app.after_request
def _cors(resp):
    # LAN tool: let the Home Assistant custom Lovelace card (served from :8123)
    # call this backend on :8787 from the browser.
    origins = config.get("cors_origins")
    if origins is None:
        resp.headers["Access-Control-Allow-Origin"] = "*"
    else:
        resp.vary.add("Origin")
        origin = request.headers.get("Origin")
        if origin not in origins:
            return resp
        resp.headers["Access-Control-Allow-Origin"] = origin
        if request.headers.get("Access-Control-Request-Private-Network") == "true":
            resp.headers["Access-Control-Allow-Private-Network"] = "true"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return resp


@app.before_request
def note_client():
    """Someone is looking again: refresh at once instead of serving a minutes-old cloud status."""
    if request.path.startswith("/api/"):
        now = time.time()
        if now - _last_client[0] > UNWATCHED_AFTER:
            _poll_wake.set()
        _last_client[0] = now
        # Which app pages talk to this bridge; shown in /api/health to fill cors_origins.
        origin = request.headers.get("Origin")
        if origin and len(_origins_seen) < 20:
            _origins_seen.add(origin[:120])


@app.before_request
def limit_generic_routes():
    if controller.profile == "cloud" and request.path.startswith("/api/") and request.method != "OPTIONS":
        allowed = {"api_state", "api_events", "api_capabilities", "api_health"}
        if request.method == "POST" and request.endpoint in {"api_command", "api_fan", "api_water", "api_assistant_command", "api_remote", "api_target_clean", "api_gemini_plan"}:
            origin = request.headers.get("Origin")
            if not request.is_json or (origin is not None and origin not in (config.get("cors_origins") or [])):
                return jsonify({"error": "Unzulässige Befehlsquelle"}), 403
            if controller._controls:
                allowed.add(request.endpoint)
        if request.endpoint == "api_assistant_status" and "assistant_status" in controller.capabilities()["features"]:
            allowed.add("api_assistant_status")
        if controller.cloud_map_enabled:
            allowed.update({"api_map_vector", "api_map_runs", "api_map_run"})
        if request.endpoint not in allowed:
            return jsonify({"ok": False, "error": "Tuya cloud mirror is read-only"}), 501
    if controller.profile != "generic" or request.method == "OPTIONS":
        return
    if request.path.startswith("/api/") and request.endpoint not in {
        "api_state", "api_events", "api_capabilities", "api_health", "api_command", "api_fan", "api_water",
    }:
        return jsonify({"ok": False, "error": "This model has no verified support for this function"}), 501


@app.post("/api/map/target-clean")
def api_target_clean():
    body = request.get_json(silent=True)
    if controller.profile != "cloud" or not isinstance(body, dict):
        raise ValueError("Ungültiger Kartenauftrag")
    kind, target, passes = body.get("mode"), body.get("target"), body.get("passes", 1)
    if kind not in ("rooms", "spot", "zone") or type(passes) is not int or not 1 <= passes <= 5 or (kind == "spot" and passes != 1):
        raise ValueError("Ungültiger Zielmodus oder Durchgang")
    if not isinstance(target, list) or not target or not all(type(n) is int for n in target):
        raise ValueError("Ungültiges Ziel")
    with _cloud_map_lock:
        layout = _vec_cache["data"] or {}
        # A saved floor is usable for room IDs only when the last run agrees and
        # the person at the controls explicitly identifies the floor under Staubi.
        saved_rooms = (kind == "rooms" and layout.get("map_source") == "stored"
                       and layout.get("room_reference") == "last_cleaning"
                       and body.get("confirm_floor") is True)
        if ((layout.get("map_source") != "realtime" and not saved_rooms) or not layout.get("layout_revision")
                or body.get("revision") != layout["layout_revision"] or time.time() - _vec_cache["ts"] > 30):
            return jsonify({"error": "Aktuelle Gerätekarte laden und Ziel neu auswählen."}), 409
        if kind == "rooms":
            ids = {room["id"] for room in layout["rooms"] if 0 <= room["id"] <= 255}
            if len(target) > 100 or len(set(target)) != len(target) or not set(target) <= ids:
                raise ValueError("Raumauswahl passt nicht zur Karte")
        else:
            if len(target) != (2 if kind == "spot" else 4):
                raise ValueError("Unvollständige Koordinaten")
            points = list(zip(target[::2], target[1::2]))
            if any(not (0 <= x < layout["width"] and 0 <= y < layout["height"]) for x,y in points):
                raise ValueError("Ziel außerhalb der Karte")
            if kind == "zone":
                (x,y),(xx,yy) = points
                if x >= xx or y >= yy:
                    raise ValueError("Leerer Bereich")
                points = [(x,y),(xx,y),(xx,yy),(x,yy)]
            from map_vector import cmd_to_pixel
            points = [cmd_to_pixel(*layout["origin"], x, y, layout["resolution_cm"]) for x,y in points]
            if any(not -32768 <= n <= 32767 for pair in points for n in pair):
                raise ValueError("Koordinaten außerhalb des Gerätebereichs")
            target = points[0] if kind == "spot" else points
        controller.target_clean(kind, target, passes)
    return jsonify({"ok": True})


@app.post("/api/remote")
def api_remote():
    if controller.profile != "cloud":
        raise NotImplementedError()
    body = request.get_json()
    if not isinstance(body, dict):
        raise ValueError("Fahrtrichtung fehlt")
    controller.remote(body.get("direction"))
    return jsonify({"ok": True})


@app.post("/api/assistant/gemini")
def api_gemini_plan():
    if controller.profile != "cloud" or not controller._controls:
        raise NotImplementedError()
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or set(body) != {"text"}:
        raise ValueError("Bitte nur den Auftragstext senden.")
    from gemini_assistant import suggest
    controls = {**controller._assistant_controls, **{k: {"kind": "map"} for k in controller._target_modes}}
    try:
        return jsonify(suggest(body["text"], controls, controller.capabilities()["features"]))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 503


@app.post("/api/assistant")
def api_assistant_command():
    if controller.profile != "cloud":
        raise NotImplementedError()
    body = request.get_json()
    if not isinstance(body, dict):
        raise ValueError("Geräteauftrag fehlt")
    controller.assistant_command(body.get("action"), body.get("value"))
    return jsonify({"ok": True})


@app.get("/api/assistant")
def api_assistant_status():
    if controller.profile != "cloud":
        return jsonify({"error": "Gerätestatistik für dieses Profil nicht verfügbar."}), 501
    try:
        return jsonify(controller.assistant_status())
    except Exception:
        return jsonify({"error": "Gerätestatistik ist gerade nicht verfügbar."}), 503


@app.get("/api/capabilities")
def api_capabilities():
    capabilities = controller.capabilities()
    if controller.fallback:
        capabilities["fallback"] = controller.fallback
    if controller.profile == "cloud" and "assistant" in capabilities.get("features", []):
        from gemini_assistant import api_key
        capabilities["gemini_ready"] = bool(api_key())
    return jsonify(capabilities)


@app.get("/api/state")
def api_state():
    return jsonify(controller.state())


@app.get("/api/health")
def api_health():
    return jsonify({"ok": True, "source": controller.source,
                    "connected": controller.connected, "profile": controller.profile,
                    "fallback": controller.fallback, "error": getattr(controller, "blocked", None),
                    "origins_seen": sorted(_origins_seen),
                    "origins_allowed": config.get("cors_origins")})


@app.get("/api/diagnostics")
def api_diagnostics():
    try:
        return jsonify(controller.diagnostics())
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/events")
def api_events():
    q = queue.Queue(maxsize=10)
    with _subs_lock:
        _subs.append(q)
    def gen():
        try:
            yield f"data: {json.dumps(controller.state())}\n\n"
            while True:
                try:
                    st = q.get(timeout=15)
                    yield f"data: {json.dumps(st)}\n\n"
                except queue.Empty:
                    yield ": keepalive\n\n"
        finally:
            with _subs_lock:
                if q in _subs: _subs.remove(q)
    return Response(gen(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/command")
def api_command():
    action = (request.json or {}).get("action")
    fn = {"start": controller.start, "pause": controller.pause, "stop": controller.stop,
          "home": controller.home, "locate": controller.locate}.get(action)
    if not fn:
        return jsonify({"ok": False, "error": f"unknown action {action}"}), 400
    if controller.profile == "generic" and action not in controller.capabilities()["features"]:
        return jsonify({"ok": False, "error": "Command unavailable for this model"}), 501
    fn()
    return jsonify({"ok": True, "action": action})


@app.errorhandler(ConnectionError)
def connection_error(_error):
    return jsonify({"ok": False, "error": "Robot did not acknowledge the request"}), 503


@app.errorhandler(PermissionError)
def permission_error(error):
    return jsonify({"ok": False, "error": str(error) or "Steuerung ausgeschaltet"}), 403


@app.errorhandler(ValueError)
def value_error(error):
    return jsonify({"ok": False, "error": str(error) or "Ungültiger Wert"}), 400


@app.errorhandler(NotImplementedError)
def not_implemented(_error):
    return jsonify({"ok": False, "error": "Für diese Verbindung nicht verfügbar"}), 501


@app.post("/api/fan")
def api_fan():
    level = (request.json or {}).get("level")
    if controller.profile == "generic" and level not in controller.capabilities()["fan_levels"]:
        return jsonify({"ok": False, "error": "Level unavailable for this model"}), 400
    controller.set_fan(level)
    return jsonify({"ok": True})


@app.post("/api/water")
def api_water():
    level = (request.json or {}).get("level")
    if controller.profile == "generic" and level not in controller.capabilities()["water_levels"]:
        return jsonify({"ok": False, "error": "Level unavailable for this model"}), 400
    controller.set_water(level)
    return jsonify({"ok": True})


@app.post("/api/mapping")
def api_mapping():
    """Start a fresh mapping run (DP 104 create_map)."""
    controller.start_mapping()
    return jsonify({"ok": True})


@app.post("/api/drive")
def api_drive():
    """Manual drive — lets you walk it home instead of carrying it."""
    try:
        controller.drive((request.json or {}).get("direction"))
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/toggle")
def api_toggle():
    b = request.json or {}
    try:
        controller.set_toggle(b.get("name"), b.get("on"))
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/volume")
def api_volume():
    controller.set_volume((request.json or {}).get("level", 100))
    return jsonify({"ok": True})


@app.post("/api/reset-consumable")
def api_reset_consumable():
    try:
        controller.reset_consumable((request.json or {}).get("which"))
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/goto")
def api_goto():
    b = request.json or {}
    try:
        frame = controller.goto(int(b["x"]), int(b["y"]))
        return jsonify({"ok": True, "frame": frame})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/language")
def api_language():
    lang = (request.json or {}).get("language")
    dp = None
    try:
        from controller import _schema_dp
        dp = _schema_dp("language")
    except Exception:
        pass
    if not dp or not lang:
        return jsonify({"ok": False, "error": "language dp or value missing"}), 400
    controller.set_dp(dp, lang)
    return jsonify({"ok": True, "language": lang})


@app.post("/api/empty")
def api_empty():
    """DP 38 dust_collection_switch — tell the base to empty the bin."""
    controller.set_dp("38", True)
    return jsonify({"ok": True})


@app.post("/api/dp")
def api_dp():
    b = request.json or {}
    controller.set_dp(b.get("dp"), b.get("value"))
    return jsonify({"ok": True})


_map_cache = {"ts": 0, "meta": {}}


def _refresh_map(force=False):
    if not force and time.time() - _map_cache["ts"] < 60:
        return _map_cache["meta"]
    try:
        from stored_map import render_latest
        r = render_latest()
        _map_cache.update(ts=time.time(), meta=r)
    except Exception as e:
        _map_cache.update(ts=time.time(), meta={"ok": False, "error": str(e)})
    return _map_cache["meta"]


@app.get("/api/map")
def api_map():
    # Modern vector render (colour-filled rooms, walls, robot, dock) — the same
    # look as the web UI, so the Home Assistant camera isn't a grey bitmap.
    try:
        import map_render
        data = map_render.render_png(force=request.args.get("force") == "1")
    except Exception as e:
        data = None
    if data:
        return Response(data, mimetype="image/png",
                        headers={"Cache-Control": "no-store"})
    return jsonify({"ok": False, "error": "no map yet — needs cloud link + a laser scan"}), 404


@app.get("/api/map/meta")
def api_map_meta():
    if controller.profile == "sim":
        return jsonify({"ok": False, "error": "no map in simulator"})
    return jsonify(_refresh_map(force=request.args.get("force") == "1"))


_vec_cache = {"ts": 0, "data": None}
_route_cache = {"ts": 0, "data": None}


_cloud_map_lock = threading.Lock()


@app.get("/api/map/vector")
def api_map_vector():
    """Vector map: per-room outlines, labels, areas, settings, walls, charger."""
    if controller.profile == "sim":
        return jsonify({"ok": False, "error": "no map in simulator"}), 404
    force = request.args.get("force") == "1"
    if controller.profile == "cloud":
        from stored_map import cached_snapshot, cloud_vector, save_snapshot
        device_id = config["device_id"]
        with _cloud_map_lock:
            # Live route every 15 s only while Staubi moves; a resting map changes rarely
            # and every fetch costs several Tuya calls. (Claude, Runde 16)
            moving = controller.state().get("state") in ("cleaning", "returning", "paused")
            if not force and _vec_cache["data"] and time.time() - _vec_cache["ts"] < (15 if moving else 300):
                return jsonify(_vec_cache["data"])
            try:
                data = cloud_vector()
            except Exception:
                last = cached_snapshot(device_id)
                if last:
                    _vec_cache.update(ts=time.time(), data=last)
                    return jsonify(last)
                return jsonify({"ok": False, "error": "Tuya-Karte konnte nicht geladen werden."}), 502
            if not data.get("ok"):
                return jsonify(data), 404
            data["fetched_at"] = int(time.time())
            try:
                save_snapshot(device_id, data)
            except OSError:
                pass  # Local storage can be unavailable while the cloud is reachable.
            _vec_cache.update(ts=time.time(), data=data)
            return jsonify(data)
    if not force and _vec_cache["data"] and time.time() - _vec_cache["ts"] < 120:
        data = _vec_cache["data"]
    else:
        try:
            import glob
            from map_vector import build
            from stored_map import render_latest, STORE
            files = sorted(glob.glob(os.path.join(STORE, "*_robot_map.bin")))
            if not files:
                render_latest()
                files = sorted(glob.glob(os.path.join(STORE, "*_robot_map.bin")))
            if not files:
                return jsonify({"ok": False, "error": "no stored map yet"}), 404
            import room_overrides
            with open(files[-1], "rb") as f:
                data = build(f.read(), splits=room_overrides.get_splits())
            _vec_cache.update(ts=time.time(), data=data)
        except Exception as e:
            return jsonify({"ok": False, "error": f"{type(e).__name__}: {e}"}), 500
    out = dict(data)
    # Route replay: the live position is only available over Tuya P2P (there is
    # no local listener — the robot has exactly one open port), so we show the
    # last completed run's route and final position instead of a fake live dot.
    try:
        if not _route_cache["data"] or time.time() - _route_cache["ts"] > 120:
            from stored_map import latest_route
            _route_cache.update(ts=time.time(), data=latest_route())
        r = _route_cache["data"] or {}
        if r.get("points"):
            out["path"] = r["points"]
            out["robot_px"] = r["last"]
            out["route_info"] = {"points": r.get("count"), "at": r.get("at"),
                                 "live": False}
        elif r.get("error"):
            out["route_error"] = r["error"]
    except Exception as e:
        out["route_error"] = str(e)
    # overlay the user's local renames + merges (the robot won't do these itself)
    try:
        import room_overrides
        out["rooms"] = room_overrides.apply(list(out.get("rooms", [])))
    except Exception:
        pass
    return jsonify(out)


def _current_layout():
    data = _vec_cache.get("data") or {}
    if not data.get("ok"):
        return None
    origin = data.get("origin") or [None, None]
    return [data.get("map_id"), data.get("width"), data.get("height"), origin[0], origin[1], data.get("resolution_cm")]


@app.get("/api/map/runs")
def api_map_runs():
    """Letzte Fahrten (Reinigungsaufzeichnungen) zur aktuellen Etage — nur lesend (Claude, Runde 12)."""
    if controller.profile == "sim":
        return jsonify({"ok": False, "error": "no map in simulator"}), 404
    layout = _current_layout()
    if layout is None:
        api_map_vector()
        layout = _current_layout()
    if layout is None:
        return jsonify({"ok": False, "error": "Karte noch nicht geladen."}), 409
    from stored_map import run_list
    with _cloud_map_lock:
        try:
            runs = run_list(layout)
        except Exception:
            return jsonify({"ok": False, "error": "Fahrten konnten nicht geladen werden."}), 502
    return jsonify({"ok": True, "runs": runs})


@app.get("/api/map/runs/<rid>")
def api_map_run(rid):
    layout = _current_layout()
    if layout is None:
        return jsonify({"ok": False, "error": "Karte noch nicht geladen."}), 409
    from stored_map import list_maps, run_route, compatible, shift_points
    with _cloud_map_lock:
        try:
            rec = next((r for r in list_maps(file_type="pic", page_size=20) if str(r.get("id")) == rid), None)
            data = run_route(rec) if rec else {"error": "unknown run"}
        except Exception:
            return jsonify({"ok": False, "error": "Fahrt konnte nicht geladen werden."}), 502
    if data.get("error"):
        return jsonify({"ok": False, "error": data["error"]}), 404
    if not compatible(data.get("layout"), layout):
        return jsonify({"ok": False, "error": "Die Fahrt gehört zu einer anderen Karte."}), 409
    return jsonify({"ok": True, "id": data["id"], "at": data.get("at"),
                    "points": shift_points(data["points"], data["layout"], layout)})


@app.post("/api/rooms/clean")
def api_rooms_clean():
    b = request.json or {}
    try:
        frame = controller.clean_rooms(b.get("rooms") or [], int(b.get("passes", 1)))
        return jsonify({"ok": True, "frame": frame})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/rooms/rename")
def api_rooms_rename():
    b = request.json or {}
    import room_overrides
    try:
        room_overrides.rename(b["id"], b["name"])   # persistent local label
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/rooms/merge")
def api_rooms_merge():
    b = request.json or {}
    import room_overrides
    try:
        room_overrides.merge(b["a"], b["b"])        # local grouping — see module docstring
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/rooms/unmerge")
def api_rooms_unmerge():
    b = request.json or {}
    import room_overrides
    try:
        room_overrides.unmerge(b["id"])
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/rooms/split")
def api_rooms_split():
    b = request.json or {}
    import room_overrides
    try:
        room_overrides.set_split(b["id"], [b["x1"], b["y1"], b["x2"], b["y2"]])
        _vec_cache["ts"] = 0        # geometry changed — force a rebuild
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/rooms/unsplit")
def api_rooms_unsplit():
    b = request.json or {}
    import room_overrides
    try:
        room_overrides.clear_split(b["id"])
        _vec_cache["ts"] = 0
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/rooms/attrs")
def api_rooms_attrs():
    b = request.json or {}
    try:
        return jsonify({"ok": True, "frame": controller.set_room_attrs(
            b["id"], b.get("fan"), b.get("water"), b.get("passes"))})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


# ---- Voice Studio -----------------------------------------------------------
import voice_studio


@app.get("/api/voice/pack")
def api_voice_pack():
    return jsonify(voice_studio.pack())


@app.post("/api/voice/line")
def api_voice_line():
    b = request.json or {}
    num, text = str(b.get("num", "")), b.get("text", "")
    if num not in voice_studio.EVENTS:
        return jsonify({"ok": False, "error": f"unknown prompt {num}"}), 400
    voice_studio.save_line(num, text)
    return jsonify({"ok": True, "num": num})


@app.post("/api/voice/settings")
def api_voice_settings():
    return jsonify({"ok": True, "settings": voice_studio.save_settings(request.json or {})})


@app.post("/api/voice/key")
def api_voice_key():
    key = (request.json or {}).get("key", "")
    voice_studio.set_key(key)
    return jsonify({"ok": True, "key_set": bool(voice_studio.get_key())})


@app.get("/api/voice/audio/<num>")
def api_voice_audio(num):
    d = voice_studio.OUT_DIR
    fn = f"{num}.mp3"
    if os.path.exists(os.path.join(d, fn)):
        resp = send_from_directory(d, fn, mimetype="audio/mpeg")
        resp.headers["Cache-Control"] = "no-store"
        return resp
    return jsonify({"ok": False, "error": "no audio for this prompt yet"}), 404


@app.post("/api/voice/generate")
def api_voice_generate():
    b = request.json or {}
    if b.get("all"):
        nums = list(voice_studio.EVENTS.keys())
    else:
        nums = [str(n) for n in (b.get("nums") or [])]
    if not nums:
        return jsonify({"ok": False, "error": "no prompts to generate"}), 400
    try:
        jid = voice_studio.start_generate(nums)
        return jsonify({"ok": True, "job": jid})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 400


@app.post("/api/voice/install")
def api_voice_install():
    # Free the robot's single socket for the duration, and drive the install on
    # the controller's own device so we never open a second connection.
    dev = getattr(controller, "dev", None)
    if dev is None:
        return jsonify({"ok": False, "error": "no live robot (simulator) — nothing to install to"}), 400
    try:
        jid = voice_studio.start_install(
            device=dev, pause=_poll_paused.set, resume=_poll_paused.clear)
        return jsonify({"ok": True, "job": jid})
    except Exception as e:
        _poll_paused.clear()
        return jsonify({"ok": False, "error": str(e)}), 400


@app.get("/api/voice/job/<jid>")
def api_voice_job(jid):
    j = voice_studio.job(jid)
    if not j:
        return jsonify({"ok": False, "error": "unknown job"}), 404
    return jsonify(j)


@app.get("/")
@app.get("/<path:p>")
def spa(p="index.html"):
    if os.path.isdir(DIST) and os.path.exists(os.path.join(DIST, "index.html")):
        target = p if os.path.exists(os.path.join(DIST, p)) else "index.html"
        return send_from_directory(DIST, target)
    # fallback status page before the frontend is built
    st = controller.state()
    return Response(
        "<h2>HomeRun Local</h2><p>Backend up. Source: <b>%s</b>. "
        "Frontend not built yet (web/dist missing).</p><pre>%s</pre>"
        % (st["source"], json.dumps(st, indent=2)),
        mimetype="text/html")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8787))
    # config.json wins. The login autostart sets HOMERUN_HOST=127.0.0.1, so a Mac on a
    # foreign network never exposes the bridge unless listen_host opts in (Claude, Runde 16).
    host = config.get("listen_host") or os.environ.get("HOMERUN_HOST") or "0.0.0.0"
    print(f"HomeRun Local backend on http://{host}:{port}  (controller: {controller.source})")
    app.run(host=host, port=port, threaded=True)
