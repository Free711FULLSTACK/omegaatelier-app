"""Typed controls from the paired vacuum's Tuya thing model."""
import json

# Public control name -> device property, type. Never accept an arbitrary DP.
BINDINGS = {
    "fan": ("suction", "enum"), "water": ("cistern", "enum"), "work": ("work_mode", "enum"),
    "y_mop": ("y_mop", "bool"), "vibration": ("vibration_switch", "bool"),
    "boost": ("auto_boost", "bool"), "passes": ("sweep_count", "value"),
    "no_mop": ("no_mopping_zones", "enum"), "mapping": ("create_map", "trigger"),
    "request": ("request", "enum"), "empty": ("dust_collection_switch", "trigger"),
    "auto_empty": ("dust_collection_num", "value"), "volume": ("volume_set", "value"),
    "language": ("language", "enum"), "dnd": ("do_not_disturb", "bool"),
    "child_lock": ("child_lock", "bool"), "resume_after": ("break_clean", "bool"),
    "reset_side": ("edge_brush_life_reset", "trigger"), "reset_main": ("roll_brush_life_reset", "trigger"),
    "reset_filter": ("filter_reset", "trigger"), "reset_mop": ("rag_life_reset", "trigger"),
}
METRICS = {"total_area": "clean_area_total", "total_time": "clean_time_total", "total_runs": "clean_count_total",
           "side_minutes": "edge_brush_life", "main_minutes": "roll_brush_life", "filter_minutes": "filter_life",
           "mop_minutes": "rag_life", "mop": "mop_state", "fault": "fault"}
LIMITS = {"passes": (1, 5), "volume": (0, 100), "auto_empty": (0, 1)}


def parse_controls(reply):
    if not isinstance(reply, dict) or reply.get("success") is not True:
        return {}
    model = (reply.get("result") or {}).get("model")
    if isinstance(model, str):
        model = json.loads(model)
    props = {}
    for service in (model or {}).get("services", []):
        for prop in service.get("properties", []):
            code = prop.get("code")
            # Duplicate codes cannot be addressed unambiguously.
            props[code] = None if code in props else prop
    controls = {}
    for key, (code, kind) in BINDINGS.items():
        prop = props.get(code) or {}
        spec = prop.get("typeSpec") or {}
        if prop.get("accessMode") not in ("rw", "wr", "wo") or spec.get("type") != ("bool" if kind == "trigger" else kind):
            continue
        info = {"kind": kind}
        if kind == "enum":
            options = spec.get("range")
            if not isinstance(options, list) or not options or not all(isinstance(x, str) for x in options):
                continue
            info["options"] = options
        if kind == "value":
            lo, hi, step = spec.get("min"), spec.get("max"), spec.get("step")
            if not all(type(x) is int for x in (lo, hi, step)) or step < 1 or spec.get("scale", 0) != 0:
                continue
            lower, upper = LIMITS[key]
            options = [n for n in range(lower, upper + 1) if lo <= n <= hi and (n - lo) % step == 0]
            if not options:
                continue
            info["options"] = options
        controls[key] = info
    mode = props.get("mode") or {}
    raw = props.get("command_trans") or {}
    if (mode.get("accessMode") == "rw" and raw.get("accessMode") == "rw"
            and raw.get("typeSpec", {}).get("type") == "raw"):
        allowed = mode.get("typeSpec", {}).get("range", [])
        for name, value in (("rooms", "select_room"), ("spot", "pose"), ("zone", "zone")):
            if value in allowed:
                controls[name] = {"kind": "map"}
    return controls


def shadow_values(reply):
    if not isinstance(reply, dict) or reply.get("success") is not True:
        return {}
    keys = {code for code, kind in BINDINGS.values() if kind != "trigger"} | set(METRICS.values())
    return {p["code"]: p["value"] for p in (reply.get("result") or {}).get("properties", [])
            if p.get("code") in keys and type(p.get("value")) in (bool, str, int, float)}


def validate(control, value):
    kind = control["kind"]
    if kind == "trigger":
        valid = value is True
    elif kind == "bool":
        valid = type(value) is bool
    else:
        valid = type(value) is (int if kind == "value" else str) and value in control["options"]
    if not valid:
        raise ValueError("Wert wird vom Gerät nicht unterstützt")
