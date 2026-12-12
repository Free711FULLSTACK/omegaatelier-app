"""Semantic control layer for the Philips HomeRun XU7100 (Tuya category 'sd').

Two interchangeable backends behind one interface:
  * TuyaBackend  - real robot over the LAN (tinytuya, no cloud needed for control)
  * SimBackend   - in-memory state machine, so the whole UI/HA stack is testable
                   before the local_key exists.

The semantic <-> DP mapping lives in dp_schema.json and is refined by
tools/learn_dps.py once we can actually poll the robot.
"""
from __future__ import annotations
import base64, json, os, re, socket, struct, threading, time
from philips_profile import BOOL_COMMANDS, ENUM_SETTINGS, STATES, VacuumProfile
from tuya_cloud import TuyaCloud
from vacuum_assistant import METRICS, BINDINGS, parse_controls, validate

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

def _load_json(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return default

SCHEMA = _load_json(os.path.join(HERE, "dp_schema.json"), {})

# Canonical states we normalise every backend into (mirrors HA vacuum states)
IDLE, CLEANING, PAUSED, RETURNING, DOCKED, CHARGING, ERROR = \
    "idle", "cleaning", "paused", "returning", "docked", "charging", "error"

FAN_LEVELS = ["quiet", "normal", "strong", "max"]
WATER_LEVELS = ["low", "middle", "high", "closed"]


def _schema_dp(name):
    e = SCHEMA.get(name)
    return e.get("dp") if isinstance(e, dict) else None


# Without a verified dp_schema.json the semantic map comes from the robot's own
# imported Tuya specification (./homerun key). Nothing is guessed: a code the
# device does not advertise stays unmapped and its command does nothing. The
# simulator gets private placeholder ids that never reach a device. (Claude, Runde 16)
SEMANTIC_CODES = {
    "power": ("power_go", "switch_go"),
    "pause": ("pause",),
    "return_home": ("switch_charge", "back_charge"),
    "mode": ("mode", "work_mode"),
    "status": ("status", "device_status", "robot_status"),
    "direction": ("direction_control",),
    "fan": ("suction", "clean_speed"),
    "water": ("cistern", "water_set"),
    "battery": ("battery_percentage", "electricity_left", "residual_electricity"),
    "clean_area": ("clean_area",),
    "clean_time": ("clean_time",),
    "locate": ("seek", "find_robot"),
    "fault": ("fault",),
    "command_trans": ("command_trans",),
    "create_map": ("create_map",),
    "volume": ("volume_set",),
    "language": ("voice_language", "language"),
}


def spec_schema(spec):
    """Semantic DP map from an imported device_spec. Contradictions fail closed."""
    if not isinstance(spec, dict) or spec.get("category") not in (None, "sd"):
        return {}
    by_code = {}
    # "properties": shadow datapoints the specification omits; lowest precedence.
    for section in ("status", "functions", "properties"):
        for item in spec.get(section) or []:
            if not isinstance(item, dict):
                continue
            code, dp = item.get("code"), str(item.get("dp_id", ""))
            if not isinstance(code, str) or not re.fullmatch(r"[1-9][0-9]{0,2}", dp) or int(dp) > 255:
                continue
            known = by_code.get(code, False)
            if known is None or (known and known["dp"] != dp):
                by_code[code] = None
                continue
            entry = {"dp": dp, "code": code, "type": str(item.get("type", "")).lower()}
            values = item.get("values")
            try:
                values = json.loads(values) if isinstance(values, str) else (values or {})
            except ValueError:
                values = {}
            levels = values.get("range") if isinstance(values, dict) else None
            if isinstance(levels, list) and all(isinstance(v, str) for v in levels):
                entry["values"] = levels
            if not known or section == "functions":
                by_code[code] = entry
    dps = {}
    for code, entry in by_code.items():
        if entry:
            dps.setdefault(entry["dp"], []).append(code)
    schema = {code: e for code, e in by_code.items() if e and len(dps[e["dp"]]) == 1}
    semantic = {}
    for name, codes in SEMANTIC_CODES.items():
        found = next((schema[c] for c in codes if c in schema), None)
        if found:
            semantic[name] = found
    for name in SEMANTIC_CODES:
        # A device code that merely shares a semantic name must not stand in for it.
        schema.pop(name, None)
    schema.update(semantic)
    return schema


def _use_schema(schema):
    """A verified dp_schema.json always wins over a derived map."""
    if not SCHEMA and schema:
        SCHEMA.update(schema)


class BaseBackend:
    """Common shape. Subclasses implement _read_raw() and _write(dp, value)."""
    source = "base"
    model = ""
    profile = "xu7100"
    fallback = None  # "lan_unreachable" when the cloud mirror stands in for the LAN

    def capabilities(self):
        features = ["start", "pause", "stop", "home", "locate", "fan", "water", "diagnostics"]
        if self.profile == "xu7100":
            features.extend(["map", "rooms", "goto", "mapping"])
        return {"model": self.model, "profile": self.profile, "features": features,
                "fan_levels": (SCHEMA.get("fan") or {}).get("values") or [],
                "water_levels": (SCHEMA.get("water") or {}).get("values") or []}

    def __init__(self):
        self._lock = threading.Lock()
        self._raw = {}
        self._last_update = 0.0
        self.connected = False

    # ---- semantic state ---------------------------------------------------
    def state(self) -> dict:
        raw = self.raw()
        return {
            "source": self.source,
            "connected": self.connected,
            "state": self._derive_state(raw),
            "battery": self._get(raw, "battery"),
            "fan": self._get(raw, "fan"),
            "water": self._get(raw, "water"),
            "mode": self._get(raw, "mode"),
            "clean_area": self._get(raw, "clean_area"),
            "clean_time": self._get(raw, "clean_time"),
            "fault": self._get(raw, "fault"),
            "raw": raw,
            "last_update": self._last_update,
        }

    # Consumable life counters: value = minutes remaining, max from the Tuya DP spec.
    CONSUMABLES = {
        "17": ("Side brush", 9000),
        "19": ("Main brush", 18000),
        "21": ("Filter", 9000),
        "23": ("Mop cloth", 9000),
    }
    # Toggles worth surfacing in the UI (semantic name -> label)
    TOGGLES = {
        "auto_boost": "Carpet boost", "do_not_disturb": "Do not disturb",
        "child_lock": "Child lock", "y_mop": "Y-pattern mop",
        "vibration": "Vibration mop", "customize_mode": "Custom mode",
        "dust_collect": "Auto-empty dock",
    }
    # Fault bitmap — AUTHORITATIVE labels, pulled from this device's own Tuya
    # DP specification (status 'fault', type Bitmap). Do not guess these.
    FAULT_BITS = [
        "lidar_shelter", "wheel_up", "low_battery", "dust_water", "ground_start",
        "cliff_ir", "co_sensor", "go_dock", "navigation", "escape", "wait_charge",
        "auto_power", "auto_power_b", "side_brush", "follow_ir", "dustbox",
        "water_level", "collection_bag", "dust_bag", "collection", "dust_bag_in",
        "collection_f", "on_collector", "collecting_box", "dust_frequently",
        "water_level_mop",
    ]
    # Human-readable hints for the ones that actually come up.
    FAULT_HINTS = {
        "lidar_shelter": "lidar blocked / dirty — clean the turret window",
        "wheel_up": "a drive wheel is off the ground",
        "auto_power": "motor overload cut-out — usually a jammed brush",
        "auto_power_b": "secondary motor overload cut-out",
        "side_brush": "side brush jammed",
        "dustbox": "dust bin missing or not seated",
        "cliff_ir": "cliff sensor — dirty, or a real drop",
        "navigation": "navigation/localisation failure",
        "go_dock": "could not reach the dock",
        "escape": "trapped, could not escape",
    }

    def diagnostics(self) -> dict:
        """Everything the robot actually exposes about its own health."""
        raw = self.raw()
        d = {"consumables": [], "faults": [], "totals": {}, "device": {}, "components": {}}

        for dp, (name, full) in self.CONSUMABLES.items():
            v = raw.get(dp)
            if isinstance(v, (int, float)):
                d["consumables"].append({
                    "name": name, "remaining_min": int(v), "full_min": full,
                    "percent": round(100.0 * v / full, 1) if full else None,
                    "hours_left": round(v / 60.0, 1),
                })

        f = raw.get("28")
        if isinstance(f, int):
            d["fault_code"] = f
            names = [n for i, n in enumerate(self.FAULT_BITS) if f & (1 << i)]
            d["faults"] = names
            d["fault_detail"] = [
                {"name": n, "hint": self.FAULT_HINTS.get(n, "")} for n in names
            ]

        for dp, key, unit in (("29", "total_area", "m2"), ("30", "total_cleans", "runs"),
                              ("31", "total_time", "min")):
            if dp in raw:
                d["totals"][key] = {"value": raw[dp], "unit": unit}

        # device_info blob (wifi/rssi/ip/mac/firmware) arrives on DP 34 as base64 JSON
        info = raw.get("34")
        if isinstance(info, str):
            try:
                import base64 as _b64
                d["device"] = json.loads(_b64.b64decode(info).decode())
            except Exception:
                pass

        for dp, label in (("40", "mop"), ("41", "work mode"), ("106", "clean type"),
                          ("9", "suction"), ("10", "water"), ("103", "remote mode")):
            if dp in raw:
                d["components"][label] = raw[dp]

        d["toggles"] = {}
        for name, label in self.TOGGLES.items():
            dp = _schema_dp(name)
            if dp and dp in raw:
                d["toggles"][name] = {"label": label, "on": bool(raw[dp])}

        for name, key in (("volume", "volume"), ("map_num", "maps_stored"),
                          ("charge_time_left", "charge_min_left"),
                          ("sweep_count", "passes")):
            dp = _schema_dp(name)
            if dp and dp in raw:
                d.setdefault("settings", {})[key] = raw[dp]
        return d

    def raw(self) -> dict:
        with self._lock:
            return dict(self._raw)

    def _get(self, raw, name):
        dp = _schema_dp(name)
        if dp is None:
            return None
        return raw.get(str(dp))

    def _derive_state(self, raw):
        # Prefer an explicit status DP; fall back to power/return flags.
        st = self._get(raw, "status")
        if st is not None:
            s = str(st).lower()
            # Order matters: "goto_charge" contains "charg", so the returning
            # check MUST come first or a robot driving home reads as "Charging".
            if "goto_charge" in s or "return" in s or "back_charge" in s:
                return RETURNING
            if "done" in s or "full" in s or ("charg" in s and "complet" in s):
                return DOCKED
            if "charg" in s:
                return CHARGING
            # firmware reports states Tuya's spec doesn't document (e.g. "positioning")
            if "position" in s or "locat" in s or "relocat" in s or "goto_pos" in s:
                return CLEANING
            if "paus" in s:
                return PAUSED
            if "clean" in s or "smart" in s or "zone" in s or "part" in s or "spot" in s:
                return CLEANING
            if "sleep" in s or "standby" in s or "idle" in s:
                return IDLE
            if "fault" in s or "error" in s or "alarm" in s:
                return ERROR
        fault = self._get(raw, "fault")
        if fault not in (None, 0, "0", "", "no_fault", "none"):
            return ERROR
        return IDLE

    # ---- commands ---------------------------------------------------------
    def start(self):    self._command("start")
    def pause(self):    self._command("pause")
    def stop(self):     self._command("stop")
    def home(self):     self._command("home")
    def locate(self):   self._command("locate")

    def set_fan(self, level):
        dp = _schema_dp("fan")
        if dp: self._write(dp, level)

    def set_water(self, level):
        dp = _schema_dp("water")
        if dp: self._write(dp, level)

    def set_dp(self, dp, value):
        self._write(str(dp), value)

    # ---- extended controls (all datapoints verified via cloud shadow) --------
    def start_mapping(self):
        """DP 104 create_map — build a fresh map without cleaning."""
        dp = _schema_dp("create_map")
        if dp: self._write(dp, True)

    def drive(self, direction):
        """DP 12 direction_control: forward|backward|turn_left|turn_right|stop.
        Lets us walk the robot home manually instead of carrying it (carrying
        triggers kidnap detection and throws the session map away)."""
        if direction not in ("forward", "backward", "turn_left", "turn_right", "stop"):
            raise ValueError(f"bad direction {direction}")
        dp = _schema_dp("direction")
        if dp: self._write(dp, direction)

    def set_toggle(self, name, on):
        if name not in self.TOGGLES:
            raise ValueError(f"unknown toggle {name}")
        dp = _schema_dp(name)
        if dp: self._write(dp, bool(on))

    def set_volume(self, level):
        dp = _schema_dp("volume")
        if dp: self._write(dp, max(0, min(100, int(level))))

    def reset_consumable(self, which):
        keys = {"edge_brush": "edge_brush_reset", "roll_brush": "roll_brush_reset",
                "filter": "filter_reset", "rag": "rag_reset"}
        if which not in keys:
            raise ValueError(f"unknown consumable {which}")
        dp = _schema_dp(keys[which])
        if dp: self._write(dp, True)

    # ---- room commands (DP 15 command_trans frames) -------------------------
    @staticmethod
    def _frame(cmd, data=b""):
        body = bytes([cmd]) + bytes(data)
        return bytes([0xAA, 0x00, len(body)]) + body + bytes([sum(body) & 0xFF])

    def _send_frame(self, cmd, data=b""):
        f = self._frame(cmd, data)
        dp = _schema_dp("command_trans")
        if dp:
            self._write(dp, f.hex())
        return f.hex()

    def clean_rooms(self, room_ids, passes=1):
        """cmd 0x14: clean selected rooms.
        payload: cleanCount(1) nRooms(1) roomIds…"""
        ids = [int(r) for r in room_ids]
        if not ids:
            raise ValueError("no rooms given")
        frame = self._send_frame(0x14, bytes([int(passes), len(ids)]) + bytes(ids))
        m = _schema_dp("mode")
        if m: self._write(m, "part")
        p = _schema_dp("power")
        if p: self._write(p, True)
        return frame

    def rename_room(self, room_id, name):
        """cmd 0x24: rename a room. payload: id(1) nameLen(1) utf8name…"""
        nb = str(name).encode()[:20]
        return self._send_frame(0x24, bytes([int(room_id), len(nb)]) + nb)

    def merge_rooms(self, room_a, room_b):
        """cmd 0x1e: merge two rooms."""
        return self._send_frame(0x1E, bytes([int(room_a), int(room_b)]))

    def split_room(self, room_id, x1, y1, x2, y2):
        """cmd 0x1c: split a room along a line (command coords, int16 BE)."""
        d = bytes([int(room_id)])
        for v in (x1, y1, x2, y2):
            d += int(v).to_bytes(2, "big", signed=True)
        return self._send_frame(0x1C, d)

    def set_room_attrs(self, room_id, fan=None, water=None, passes=None):
        """cmd 0x22: per-room attributes (suction / water / pass count)."""
        FAN = {"gentle": 0, "normal": 1, "strong": 2, "max": 3}
        WATER = {"closed": 0, "low": 1, "middle": 2, "high": 3}
        d = bytes([int(room_id),
                   FAN.get(fan, 2) if fan else 2,
                   WATER.get(water, 2) if water else 2,
                   int(passes or 1)])
        return self._send_frame(0x22, d)

    def query_rooms(self):
        """cmd 0x15 query — robot echoes its room-clean config on DP 15."""
        return self._send_frame(0x15)

    def goto(self, x, y):
        """DP 15 command_trans, cmd 0x16 — navigate to a map coordinate.
        Frame: AA 00 05 16 <x:int16be> <y:int16be> <chk>. See docs/COMMAND_PROTOCOL.md"""
        body = bytes([0x16]) + int(x).to_bytes(2, "big", signed=True) \
                             + int(y).to_bytes(2, "big", signed=True)
        frame = bytes([0xAA, 0x00, len(body)]) + body + bytes([sum(body) & 0xFF])
        dp = _schema_dp("command_trans")
        if dp:
            self._write(dp, frame.hex())
            m = _schema_dp("mode")
            if m: self._write(m, "pose")
            p = _schema_dp("power")
            if p: self._write(p, True)
        return frame.hex()

    def _command(self, action):
        raise NotImplementedError

    def _write(self, dp, value):
        raise NotImplementedError

    def refresh(self):
        raise NotImplementedError


class TuyaBackend(BaseBackend):
    source = "robot"

    def __init__(self, cfg):
        super().__init__()
        import sys
        sys.path.insert(0, os.path.join(ROOT, "pylib"))
        import tinytuya
        self._tt = tinytuya
        self.cfg = cfg
        self.dev = tinytuya.Device(
            cfg["device_id"], cfg.get("ip", "192.168.3.241"), cfg["local_key"],
            version=float(cfg.get("version", 3.3)),
        )
        self.dev.set_socketPersistent(True)
        self.dev.set_socketTimeout(6)

    def refresh(self):
        data = self.dev.status()
        if isinstance(data, dict) and "dps" in data:
            with self._lock:
                self._raw = {str(k): v for k, v in data["dps"].items()}
                self._last_update = time.time()
                self.connected = True
        else:
            self.connected = False
        return self.raw()

    def _command(self, action):
        # Map semantic action -> DP writes. Values come from dp_schema.json.
        if action == "start":
            dp = _schema_dp("mode");  self._write(dp, "smart") if dp else None
            p = _schema_dp("power");  self._write(p, True) if p else None
        elif action == "pause":
            dp = _schema_dp("pause"); self._write(dp, True) if dp else None
        elif action == "stop":
            p = _schema_dp("power");  self._write(p, False) if p else None
        elif action == "home":
            # The robot IGNORES switch_charge while switch_go is true, so a dock
            # request mid-clean silently does nothing. Stop first, then dock.
            p = _schema_dp("power")
            if p:
                try: self._write(p, False)
                except Exception: pass
                time.sleep(2.0)
            dp = _schema_dp("return_home")
            if dp:
                self._write(dp, True)
        elif action == "locate":
            dp = _schema_dp("locate"); self._write(dp, True) if dp else None

    def _write(self, dp, value):
        if dp is None:
            return
        self.dev.set_value(dp, value, nowait=True)


class GenericTuyaBackend(TuyaBackend):
    """Use only standard datapoints bound to this device by the cloud."""
    profile = "generic"

    def __init__(self, cfg):
        super().__init__(cfg)
        self.spec = VacuumProfile(cfg.get("device_spec"))
        self._device_lock = threading.Lock()

    def refresh(self):
        with self._device_lock:
            try:
                return super().refresh()
            except OSError:
                self.connected = False
                return self.raw()

    def state(self):
        return {"source": self.source, "connected": self.connected,
                "last_update": self._last_update, **self.spec.state(self.raw())}

    def capabilities(self):
        return {"model": self.model, "profile": self.profile, "features": self.spec.features(),
                "fan_levels": self.spec.levels("fan"), "water_levels": self.spec.levels("water")}

    def _write(self, dp, value):
        raise ValueError("Raw datapoints require a model-specific profile")

    def _send_supported(self, name, code, value):
        if name not in self.spec.features():
            raise ValueError("This function is unavailable for this device")
        if not self.connected:
            raise ConnectionError("Robot offline")
        dp = int(self.spec.writable[code]["dp_id"])
        with self._device_lock:
            result = self.dev.set_value(dp, value)
        if not isinstance(result, dict) or "Error" in result or "Err" in result:
            raise ConnectionError("Robot did not acknowledge the command")

    def _command(self, action):
        code, value = BOOL_COMMANDS[action]
        self._send_supported(action, code, value)

    def _set_level(self, name, value):
        if value not in self.spec.levels(name):
            raise ValueError("This level is unavailable for this device")
        self._send_supported(name, ENUM_SETTINGS[name], value)

    def set_fan(self, level):
        self._set_level("fan", level)

    def set_water(self, level):
        self._set_level("water", level)


class CloudMirrorBackend(BaseBackend):
    """Read-only Tuya status mirror; never forwards credentials or device details."""
    source = "cloud"
    profile = "cloud"
    poll_interval = 15.0
    SAFE_CODES = {"status", "battery_percentage", "electricity_left", "suction", "cistern", "mode",
                  "clean_area", "clean_time", "fault"}

    def __init__(self, cfg):
        super().__init__()
        self.cloud = TuyaCloud(cfg)
        self.cloud_map_enabled = cfg.get("cloud_map_enabled") is True
        self.device_id = cfg["device_id"]
        self.model = str(cfg.get("model") or "")
        self._values = {}
        self._stats_lock = threading.Lock()
        self._stats_until = 0.0
        self._stats = None
        self._battery_scales = {}
        # Nur Anzeigename und Online-Flag aus den Gerätedetails (Claude, Runde 12)
        self._name = None
        self._online = None
        self._detail_at = 0.0
        spec = cfg.get("device_spec") or {}
        self._spec_checked = bool(spec)
        self._read_scale(spec)
        # Steuerung über die Tuya-Cloud nur mit cloud_controls_enabled: true (Claude, Runde 13)
        self._controls = cfg.get("cloud_controls_enabled") is True
        # Funktionen aus beiden Beschreibungen: Gerätebeschreibung im Schlüsselsatz und Cloud-Spezifikation
        cloud_spec = _load_json(os.path.join(HERE, "device_specs.json"), {}) or {}
        cloud_spec = cloud_spec.get("result", cloud_spec) if isinstance(cloud_spec, dict) else {}
        self._ranges = {**self._read_ranges(cloud_spec), **self._read_ranges(spec)}
        self._wake = None
        self._assistant_controls = {}
        self._target_modes = {}
        self._settings = {}
        self._spec_due = 0
        self._drive_lock = threading.Lock()

    def _read_scale(self, spec):
        for item in spec.get("status", []) if isinstance(spec, dict) else []:
            if isinstance(item, dict) and item.get("code") in {"battery_percentage", "electricity_left"}:
                try:
                    values = item.get("values") or {}
                    if isinstance(values, str):
                        values = json.loads(values)
                    scale = values.get("scale", 0)
                    if type(scale) is int and 0 <= scale <= 6:
                        self._battery_scales[item["code"]] = scale
                except (ValueError, TypeError, AttributeError):
                    pass

    def capabilities(self):
        features = ["map", "runs"] if self.cloud_map_enabled else []
        if re.fullmatch(r"XU7100(?:/[0-9]{2})?", self.model, re.I):
            features.append("assistant_status")
        fan, water, directions = [], [], []
        if self._controls:
            features += [a for a, cmds in self.CLOUD_COMMANDS.items() if all(self._supports_value(code, value) for code, value in cmds)]
            fan, water = self._ranges.get("suction") or [], self._ranges.get("cistern") or []
            drive = self._ranges.get("direction_control", [])
            if "stop" in drive:
                directions = [d for d in ("forward","backward","turn_left","turn_right") if d in drive]
                if directions: features.append("remote")
            if self._assistant_controls: features.append("assistant")
            if self.cloud_map_enabled and "get_both" in self._assistant_controls.get("request", {}).get("options", []):
                features.append("map_request")
            if self._target_modes: features.append("target_clean")
            if "rooms" in self._target_modes: features.append("room_target")
            if "empty" in self._assistant_controls: features.append("empty")
            if fan: features.append("fan")
            if water: features.append("water")
        return {"model": self.model, "name": self._name, "profile": self.profile,
                "features": features, "remote_directions": directions, "fan_levels": list(fan), "water_levels": list(water)}

    # ---- Steuerung über die Tuya-Cloud (Claude, Runde 13) --------------------
    # wie im lokalen Profil: Start = Modus „smart“ + Fahrt an; zur Station erst anhalten (siehe TuyaBackend)
    CLOUD_COMMANDS = {
        "start": [("mode", "smart"), ("power_go", True)],
        "pause": [("pause", True)],
        "stop": [("power_go", False)],
        "home": [("switch_charge", True)],
        "locate": [("seek", True)],
    }

    @staticmethod
    def _read_ranges(spec):
        """Schreibbare Codes aus der Gerätebeschreibung: Bool -> [], Enum -> erlaubte Werte."""
        out = {}
        for item in spec.get("functions", []) if isinstance(spec, dict) else []:
            if not isinstance(item, dict) or not isinstance(item.get("code"), str):
                continue
            kind = str(item.get("type", "")).lower()
            values = item.get("values") or {}
            if isinstance(values, str):
                try:
                    values = json.loads(values)
                except ValueError:
                    values = {}
            if kind == "boolean":
                out[item["code"]] = []
            elif kind == "enum" and isinstance(values, dict) and isinstance(values.get("range"), list):
                options = [v for v in values["range"] if isinstance(v, str)]
                if options: out[item["code"]] = options
        return out

    def _ready(self):
        if not self._controls:
            raise PermissionError("Cloud-Steuerung ist ausgeschaltet.")
        if not self.connected or self._online is not True or time.time() - self._last_update >= 60:
            raise ConnectionError("Kein aktueller Online-Status")

    def assistant_command(self, key, value):
        self._ready()
        control = self._assistant_controls.get(key) if isinstance(key, str) else None
        if not control:
            raise ValueError("Gerätefunktion nicht verfügbar")
        validate(control, value)
        if key == "empty" and self.state()["state"] not in ("charging", "docked"):
            raise ValueError("Entleeren ist nur an der Station möglich")
        code = BINDINGS[key][0]
        self._issue_property(code, value)
        with self._stats_lock:
            self._stats_until = 0
        if self._wake: self._wake()

    def _issue_property(self, code, value):
        reply = self.cloud.post(f"/v2.0/cloud/thing/{self.device_id}/shadow/properties/issue",
                                {"properties": json.dumps({code: value}, separators=(",", ":"))})
        if not isinstance(reply, dict) or reply.get("success") is not True or reply.get("result") is False:
            raise ConnectionError("Tuya hat die Geräteeinstellung nicht angenommen")

    def target_clean(self, kind, target, passes):
        self._ready()
        if kind not in self._target_modes:
            raise ValueError("Zielmodus wird vom Gerät nicht unterstützt")
        if kind == "rooms":
            cmd, payload = 0x14, bytes([passes, len(target), *target])
        elif kind == "spot":
            cmd, payload = 0x16, struct.pack(">hh", *target)
        else:
            cmd = 0x28
            payload = bytes([passes, 1, 4]) + b"".join(struct.pack(">hh", *point) for point in target)
        frame = base64.b64encode(self._frame(cmd, payload)).decode("ascii")
        self._post_standard([("command_trans", frame)])
        if kind == "rooms":
            self._issue_property("mode", self._target_modes[kind])
        else:
            self._send([("mode", self._target_modes[kind])])
        self._send([("power_go", True)])

    def remote(self, direction):
        if direction not in self.capabilities()["remote_directions"]:
            raise ValueError("Fahrtrichtung nicht verfügbar")
        self._ready()
        if not self._drive_lock.acquire(blocking=False):
            raise ValueError("Fahrimpuls läuft bereits")
        try:
            # Stop delivery is independent of the direction response and its HTTP timeout.
            def stop():
                try:
                    self._post_standard([("direction_control", "stop")])
                except Exception:
                    pass
            timer = threading.Timer(.4, stop)
            timer.start()
            try:
                self._send([("direction_control", direction)])
            finally:
                timer.join()
                self._post_standard([("direction_control", "stop")])
        finally:
            self._drive_lock.release()

    def _supports_value(self, code, value):
        allowed = self._ranges.get(code)
        if allowed == []:
            return type(value) is bool
        return isinstance(value, str) and value in (allowed or ())

    def _send(self, commands):
        self._ready()
        if not all(self._supports_value(code, value) for code, value in commands):
            raise ValueError("Befehl für dieses Gerät nicht verfügbar")
        self._post_standard(commands)

    def _post_standard(self, commands):
        reply = self.cloud.post(f"/v1.0/iot-03/devices/{self.device_id}/commands",
                                {"commands": [{"code": c, "value": v} for c, v in commands]})
        if not isinstance(reply, dict) or reply.get("success") is not True or reply.get("result") is not True:
            raise ConnectionError("Tuya hat den Befehl nicht angenommen")
        if self._wake:
            self._wake()

    def _command(self, action):
        commands = self.CLOUD_COMMANDS.get(action)
        if not commands:
            raise ValueError(f"unknown action {action}")
        if action == "home" and "power_go" in self._ranges:
            # Der Roboter überhört switch_charge, solange er fährt: erst anhalten, dann zur Station
            try:
                self._send([("power_go", False)])
            except ConnectionError:
                pass
            time.sleep(2.0)
        self._send(commands)

    def set_fan(self, level):
        self._send([("suction", level)])

    def set_water(self, level):
        self._send([("cistern", level)])

    def assistant_status(self):
        # The regular Tuya status omits totals and maintenance counters.
        # The XU7100 reports these shadow values in m², minutes and counts.
        with self._stats_lock:
            if time.monotonic() >= self._stats_until:
                self._stats = None
                self._stats_until = time.monotonic() + 10
                reply = self.cloud.get(f"/v2.0/cloud/thing/{self.device_id}/shadow/properties")
                props = (reply.get("result") or {}).get("properties") if reply.get("success") is True else None
                if isinstance(props, list):
                    values = {p["code"]: p.get("value") for p in props if isinstance(p, dict) and isinstance(p.get("code"), str)}
                    metrics = {}
                    for key, code in METRICS.items():
                        value = values.get(code)
                        if key == "mop" and value in ("none", "installed"):
                            metrics[key] = value
                        elif key != "mop" and type(value) is int and value >= 0:
                            metrics[key] = value
                    self._settings = {k: values[code] for k, (code, kind) in BINDINGS.items() if k in self._assistant_controls and kind != "trigger" and type(values.get(code)) in (bool, int, str)}
                    self._stats = metrics
                    self._stats_until = time.monotonic() + 30
            if self._stats is None:
                raise ConnectionError("Gerätestatistik ist gerade nicht verfügbar.")
            return {"controls": {**self._assistant_controls, **{k: {"kind":"map"} for k in self._target_modes}}, "values": self._settings, "metrics": dict(self._stats)}

    def _detail(self):
        """Read the user-visible name and the online flag; nothing else leaves this method."""
        now = time.time()
        if now - self._detail_at < 300:  # name and online flag change rarely (Runde 16: was 60 s)
            return
        self._detail_at = now
        try:
            response = self.cloud.device_detail(self.device_id)
            result = response.get("result") if isinstance(response, dict) and response.get("success") is True else None
            if isinstance(result, dict):
                online = result.get("online")
                self._online = online if isinstance(online, bool) else None
                name = result.get("name")
                if isinstance(name, str) and 0 < len(name.strip()) <= 60:
                    self._name = name.strip()
        except Exception:
            pass

    # Tuya refuses every call while the plan quota is used up (28841004) or the plan
    # expired (28841002). Pause for an hour instead of spending calls on refusals.
    BLOCK_CODES = {28841004: "tuya_quota", 28841002: "tuya_expired"}
    BLOCK_FOR = 3600.0
    blocked = None
    _blocked_until = 0.0

    def _check_block(self, response):
        code = response.get("code") if isinstance(response, dict) else None
        if code in self.BLOCK_CODES:
            self.blocked = self.BLOCK_CODES[code]
            self._blocked_until = time.time() + self.BLOCK_FOR
            return True
        return False

    def refresh(self):
        if time.time() < self._blocked_until:
            return self.raw()
        self._detail()
        if self._controls and time.monotonic() >= self._spec_due:
            self._spec_due = time.monotonic() + 60
            try:
                reply = self.cloud.device_functions(self.device_id)
                if reply.get("success") is True:
                    self._ranges = self._read_ranges(reply.get("result"))
                if re.fullmatch(r"XU7100(?:/[0-9]{2})?", self.model, re.I):
                    model = self.cloud.get(f"/v2.0/cloud/thing/{self.device_id}/model")
                    controls = parse_controls(model)
                    self._assistant_controls = {k: v for k, v in controls.items() if k in BINDINGS}
                    modes = {"rooms": "select_room", "spot": "pose", "zone": "zone"}
                    self._target_modes = {k: v for k, v in modes.items() if self.cloud_map_enabled and k in controls
                                          and (k == "rooms" or self._supports_value("mode", v)) and self._supports_value("power_go", True)}
                if self._ranges and self._assistant_controls:
                    self._spec_due = time.monotonic() + 3600
            except Exception:
                pass
        try:
            response = self.cloud.device_status(self.device_id)
            if self._check_block(response):
                raise ConnectionError("Tuya plan blocks API calls")
            self.blocked = None
            if not isinstance(response, dict) or response.get("success") is not True or not isinstance(response.get("result"), list):
                raise ConnectionError("Tuya status unavailable")
            values = {}
            for item in response["result"]:
                if isinstance(item, dict) and item.get("code") in self.SAFE_CODES:
                    value = item.get("value")
                    if type(value) in (int, float, bool) or isinstance(value, str) and len(value) <= 80:
                        values[item["code"]] = value
            if not self._spec_checked:
                self._spec_checked = True
                try:
                    specs = self.cloud.device_specs(self.device_id)
                    if isinstance(specs, dict) and specs.get("success") is True:
                        self._read_scale(specs.get("result"))
                except Exception:
                    pass
            with self._lock:
                self._values = values
                self._last_update = time.time()
                self.connected = True
        except Exception:
            self.connected = False
        return self.raw()

    def state(self):
        with self._lock:
            values = dict(self._values)
            connected = self.connected
            updated = self._last_update
        status = values.get("status")
        battery_code = "battery_percentage" if "battery_percentage" in values else "electricity_left"
        battery = values.get(battery_code)
        if type(battery) is int:
            battery /= 10 ** self._battery_scales.get(battery_code, 0)
        if type(battery) not in (int, float) or not 0 <= battery <= 100:
            battery = None
        fault = values.get("fault")
        if type(fault) is not int:
            fault = None
        def number(code):
            value = values.get(code)
            return value if type(value) in (int, float) and 0 <= value <= 1000000 else None
        return {"source": self.source, "connected": connected, "online": self._online, "error": self.blocked,
                "state": STATES.get(status, "unknown") if isinstance(status, str) else "unknown",
                "battery": battery, "fan": values.get("suction"),
                "water": values.get("cistern"), "mode": values.get("mode"),
                "clean_area": number("clean_area") if self.model.upper().startswith("XU7100") else None,
                "clean_time": number("clean_time") if self.model.upper().startswith("XU7100") else None,
                "fault": fault, "raw": values, "last_update": updated}


class SimBackend(BaseBackend):
    """Believable robot so the UI/HA work before we have the key.
    Uses the same dp_schema.json so semantics match the real device."""
    source = "sim"
    profile = "sim"

    def __init__(self):
        super().__init__()
        self.connected = True
        self._battery = 82
        self._status = "standby"
        self._fan = "normal"
        self._water = "middle"
        self._mode = "standby"
        self._area = 0
        self._time = 0
        self._t = threading.Thread(target=self._tick, daemon=True)
        self._t.start()

    def _sync_raw(self):
        def put(name, val):
            dp = _schema_dp(name)
            if dp is not None and val is not None:
                self._raw[str(dp)] = val
        with self._lock:
            put("status", self._status)
            put("battery", self._battery)
            put("fan", self._fan)
            put("water", self._water)
            put("mode", self._mode)
            put("clean_area", self._area)
            put("clean_time", self._time)
            put("fault", 0)
            self._last_update = time.time()

    def _tick(self):
        while True:
            if self._status in ("smart_clean", "cleaning"):
                self._battery = max(0, self._battery - 1)
                self._area += 1
                self._time += 1
                if self._battery <= 15:
                    self._status = "goto_charge"
            elif self._status == "goto_charge":
                # simulate travel then docking
                self._status = "charging"
            elif self._status == "charging":
                self._battery = min(100, self._battery + 2)
                if self._battery >= 100:
                    self._status = "charge_done"
            self._sync_raw()
            time.sleep(1.0)

    def refresh(self):
        self._sync_raw()
        return self.raw()

    def _command(self, action):
        if action == "start":
            self._status = "smart_clean"; self._mode = "smart"; self._area = 0; self._time = 0
        elif action == "pause":
            self._status = "paused"
        elif action == "stop":
            self._status = "standby"; self._mode = "standby"
        elif action == "home":
            self._status = "goto_charge"; self._mode = "chargego"
        elif action == "locate":
            pass
        self._sync_raw()

    def _write(self, dp, value):
        with self._lock:
            self._raw[str(dp)] = value
        if dp == _schema_dp("fan"):   self._fan = value
        if dp == _schema_dp("water"): self._water = value


SIM_SCHEMA = {name: {"dp": "sim_" + name}
              for name in ("status", "battery", "mode", "clean_area", "clean_time", "fault")}
SIM_SCHEMA["fan"] = {"dp": "sim_fan", "values": FAN_LEVELS}
SIM_SCHEMA["water"] = {"dp": "sim_water", "values": WATER_LEVELS}
LAN_PORT = 6668
RESELECT_AFTER = 60.0


def _cloud_ready(cfg):
    cloud = cfg.get("cloud") or {}
    credentials = (cloud.get("endpoint"), cloud.get("client_id"), cloud.get("client_secret"), cfg.get("device_id"))
    return all(isinstance(v, str) and v and not v.startswith("your_") for v in credentials)


def lan_reachable(cfg, timeout=1.5):
    """TCP probe of the robot's Tuya port; sends nothing to the device."""
    ip = cfg.get("ip")
    if not isinstance(ip, str) or not ip:
        return False
    try:
        with socket.create_connection((ip, LAN_PORT), timeout=timeout):
            return True
    except OSError:
        return False


def rediscover_ip(device_id):
    """Current LAN address from the robot's own UDP broadcast. Opens no connection, sends no command."""
    import contextlib, io
    try:
        import tinytuya
        with contextlib.redirect_stdout(io.StringIO()):
            found = tinytuya.find_device(dev_id=device_id)
    except Exception:
        return None
    ip = found.get("ip") if isinstance(found, dict) else None
    return ip if isinstance(ip, str) and ip else None


def persist_ip(ip):
    """Write a rediscovered address into the private files that already carry one (mode 0600)."""
    for name in ("robot_secrets.json", "config.json"):
        path = os.path.join(ROOT, name)
        data = _load_json(path, None)
        if not isinstance(data, dict) or "ip" not in data or data["ip"] == ip:
            continue
        data["ip"] = ip
        tmp = path + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        os.replace(tmp, path)


def _hunt(controller, route):
    """Look for the robot under a new address (home network, new DHCP lease). (Claude, Runde 16)"""
    try:
        ip = rediscover_ip(route["device_id"])
        if ip and ip != route.get("ip") and lan_reachable({"ip": ip}):
            persist_ip(ip)
            route["ip"] = ip
            controller._found_ip = ip
    finally:
        controller._hunting = False


def _start_hunt(controller, route):
    if not route.get("device_id") or getattr(controller, "_hunting", False):
        return
    controller._hunting = True
    threading.Thread(target=_hunt, args=(controller, route), daemon=True).start()


def make_controller():
    """Use local control, otherwise configured Tuya status, otherwise simulator.

    With a local key and cloud credentials, a robot that is not reachable on the
    LAN (Mac away from home) is mirrored read-only through Tuya instead of
    showing a dead local connection. (Claude, Runde 16)
    """
    cfg = _load_json(os.path.join(ROOT, "config.json"), {})
    secrets = _load_json(os.path.join(ROOT, "robot_secrets.json"), {})
    if secrets and cfg.get("device_id") and cfg["device_id"] != secrets.get("device_id"):
        raise ValueError("Device ID changed. Retrieve the local key for the configured robot.")
    model = str(cfg.get("model") or "").strip()
    cfg = {**cfg, **secrets}
    prefer_cloud = cfg.get("connection_mode") == "cloud"
    away = (not prefer_cloud and cfg.get("local_key") and _cloud_ready(cfg)
            and not lan_reachable(cfg))
    if prefer_cloud or away or not cfg.get("local_key"):
        if _cloud_ready(cfg):
            controller = CloudMirrorBackend(cfg)
            controller.fallback = "lan_unreachable" if away else None
            controller.refresh()
        elif prefer_cloud:
            raise ValueError("Cloud status requires a configured Tuya project and device.")
        else:
            _use_schema(SIM_SCHEMA)
            controller = SimBackend()
    else:
        _use_schema(spec_schema(cfg.get("device_spec")))
        verified_model = re.fullmatch(r"XU7100(?:/[0-9]{2})?", model, re.I)
        controller = TuyaBackend(cfg) if verified_model else GenericTuyaBackend(cfg)
        try:
            controller.refresh()
        except OSError:
            controller.connected = False
    controller.model = model
    # Only what reselect_due needs; keys and cloud secrets stay out of this object.
    controller._route = {"ip": cfg.get("ip"), "device_id": cfg.get("device_id"),
                         "lan_key": bool(cfg.get("local_key")),
                         "pinned": prefer_cloud, "cloud": _cloud_ready(cfg)}
    controller._next_probe = time.time() + RESELECT_AFTER
    return controller


# Every cloud poll spends Tuya API quota: the trial allows 30,000 calls a month,
# about 1,000 a day, and a 15 s cadence around the clock used 51,200 by 10 December.
# Poll fast only while the robot works and someone is watching; unwatched about
# 200 calls a day (status plus the 5-minute detail). A returning viewer refreshes at once.
CLOUD_RESTING_POLL = 60.0
CLOUD_UNWATCHED_POLL = 900.0
UNWATCHED_AFTER = 120.0


def poll_delay(controller, unwatched_for, watchers):
    """Seconds until the next status poll. LAN and simulator keep their cadence. (Claude, Runde 16)"""
    base = float(getattr(controller, "poll_interval", 2.0))
    if controller.source != "cloud":
        return base
    if watchers == 0 and unwatched_for > UNWATCHED_AFTER:
        return max(base, CLOUD_UNWATCHED_POLL)
    if controller.state().get("state") in ("idle", "docked", "charging", "unknown"):
        return max(base, CLOUD_RESTING_POLL)
    return base


def reselect_due(controller, now=None):
    """True when a fresh start would choose a better connection.

    Only the login autostart acts on this: it exits and launchd starts the
    bridge again, which then picks LAN at home and the read-only cloud mirror
    away from home. Probes at most once a minute.
    """
    route = getattr(controller, "_route", None) or {}
    if not route.get("lan_key") or route.get("pinned") or not route.get("cloud"):
        return False
    now = time.time() if now is None else now
    if now < getattr(controller, "_next_probe", 0):
        return False
    controller._next_probe = now + RESELECT_AFTER
    if getattr(controller, "fallback", None) == "lan_unreachable":
        if lan_reachable(route):
            return True
        # Stored address dead: the robot may sit at another one (home Wi-Fi vs.
        # hotspot). Listen for its broadcast in the background, check next minute.
        _start_hunt(controller, route)
        return False
    if controller.source == "robot" and not controller.connected:
        return not lan_reachable(route)
    return False


if __name__ == "__main__":
    c = make_controller()
    print("backend:", c.source)
    import json as _j
    print(_j.dumps(c.state(), indent=2))
