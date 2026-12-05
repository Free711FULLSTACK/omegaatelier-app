"""Standard Tuya vacuum datapoints advertised by the paired device."""
import json
import re

# Only these codes have a meaning in the generic adapter. Map data, vendor
# frames, and raw writes require a separate model-specific implementation.
BOOL_COMMANDS = {
    "start": ("switch_go", True), "stop": ("switch_go", False),
    "pause": ("pause", True), "home": ("switch_charge", True),
    "locate": ("seek", True),
}
ENUM_SETTINGS = {"fan": "suction", "water": "cistern"}
STATES = {
    "standby": "idle", "idle": "idle", "sleep": "idle", "paused": "paused",
    "cleaning": "cleaning", "smart": "cleaning", "zone_clean": "cleaning",
    "select_room": "cleaning", "part_clean": "cleaning", "mapping": "cleaning", "positioning": "cleaning",
    "goto_charge": "returning", "charging": "charging",
    "charge_done": "docked", "fault": "error", "error": "error",
    # Absaugstation leert den Staubbehälter (Claude, Runde 12)
    "collecting_dust": "emptying", "dust_collecting": "emptying",
}


def _properties(item):
    values = item.get("values", {})
    if isinstance(values, str):
        try:
            values = json.loads(values)
        except ValueError:
            return {}
    return values if isinstance(values, dict) else {}


class VacuumProfile:
    def __init__(self, spec):
        self.readable = {}
        self.writable = {}
        if not isinstance(spec, dict) or spec.get("category") != "sd":
            return
        by_id, by_code = {}, {}
        entries = []
        for section, target in (("status", self.readable), ("functions", self.writable)):
            items = spec.get(section)
            for item in items if isinstance(items, list) else ():
                if not isinstance(item, dict):
                    continue
                dp, code = str(item.get("dp_id", "")), item.get("code")
                if not isinstance(code, str) or not re.fullmatch(r"[1-9][0-9]{0,2}", dp) or int(dp) > 255:
                    continue
                by_id.setdefault(dp, set()).add(code)
                by_code.setdefault(code, set()).add(dp)
                entries.append((target, item, dp, code))
        for target, item, dp, code in entries:
            if len(by_id[dp]) == len(by_code[code]) == 1:
                # Ambiguous duplicate declarations in the same section fail closed.
                if code in target and target[code] != item:
                    target[code] = {}
                else:
                    target[code] = item

    def levels(self, name):
        item = self.writable.get(ENUM_SETTINGS[name], {})
        levels = _properties(item).get("range")
        if str(item.get("type")).lower() == "enum" and isinstance(levels, list) and all(isinstance(v, str) for v in levels):
            return levels
        return []

    def features(self):
        commands = [name for name, (code, _) in BOOL_COMMANDS.items()
                    if str(self.writable.get(code, {}).get("type")).lower() in ("bool", "boolean")]
        return commands + [name for name in ENUM_SETTINGS if self.levels(name)]

    def read(self, raw, code, accepted_types):
        item = self.readable.get(code, {})
        if str(item.get("type")).lower() in accepted_types:
            return raw.get(str(item["dp_id"]))
        return None

    def state(self, raw):
        battery = self.read(raw, "battery_percentage", ("integer", "value", "int"))
        scale = _properties(self.readable.get("battery_percentage", {})).get("scale", 0)
        if type(battery) is int and type(scale) is int and 0 <= scale <= 6:
            battery /= 10 ** scale
        else:
            battery = None
        status = self.read(raw, "status", ("enum",))
        fault = self.read(raw, "fault", ("bitmap",))
        return {
            "state": STATES.get(status, "unknown") if isinstance(status, str) else "unknown",
            "battery": battery if battery is not None and 0 <= battery <= 100 else None,
            "fan": self.read(raw, "suction", ("enum",)),
            "water": self.read(raw, "cistern", ("enum",)),
            "mode": self.read(raw, "mode", ("enum",)),
            "clean_area": None, "clean_time": None,
            "fault": fault if type(fault) is int else None,
        }
