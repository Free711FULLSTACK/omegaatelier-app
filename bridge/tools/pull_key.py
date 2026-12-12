#!/usr/bin/env python3
"""Import a linked robot's local key and matching Tuya data-point definitions."""
import json
import os
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from tuya_cloud import TuyaCloud, load_cfg


def device_spec(spec, properties):
    """Join by unambiguous code AND numeric ID. Never cache shadow values."""
    ids_by_code = {}
    codes_by_id = {}
    entries = [*spec.get("status", []), *spec.get("functions", []), *properties]
    for item in entries:
        code = item.get("code")
        dp = str(item.get("dp_id", ""))
        if not isinstance(code, str) or not dp.isascii() or not dp.isdigit():
            continue
        dp = int(dp)
        if 1 <= dp <= 255:
            ids_by_code.setdefault(code, set()).add(dp)
            codes_by_id.setdefault(dp, set()).add(code)

    result = {"category": spec.get("category")}
    for group in ("status", "functions"):
        result[group] = []
        for item in spec.get(group, []):
            code = item.get("code")
            ids = ids_by_code.get(code, set())
            if len(ids) != 1:
                continue
            dp = next(iter(ids))
            if len(codes_by_id[dp]) == 1:
                result[group].append({"code": code, "dp_id": dp, "type": item.get("type"),
                                      "values": item.get("values", "{}")})
    # Datapoints the device reports in its shadow but its specification omits
    # (on the XU7100: switch_go=1, battery_percentage=8, create_map=104). Kept
    # apart and only when unambiguous; the generic profile ignores them. (Claude, Runde 16)
    listed = {item["code"] for group in ("status", "functions") for item in result[group]}
    result["properties"] = []
    for item in properties:
        code = item.get("code")
        ids = ids_by_code.get(code, set())
        if not isinstance(code, str) or code in listed or len(ids) != 1:
            continue
        dp = next(iter(ids))
        if len(codes_by_id[dp]) == 1:
            result["properties"].append({"code": code, "dp_id": dp, "type": item.get("type")})
    return result


def main():
    cfg = load_cfg()
    did = cfg.get("device_id")
    cloud = cfg.get("cloud", {})
    if not all([did, cfg.get("ip"), cloud.get("client_id"), cloud.get("client_secret")]):
        sys.exit("Complete device_id, ip, cloud.client_id and cloud.client_secret in config.json first.")
    client = TuyaCloud(cfg)
    detail = client.device_detail(did)
    if not detail.get("success"):
        sys.exit("Device unavailable. Check the linked account, API services, device ID and data center.")
    device = detail["result"]
    if device.get("id") != did or not device.get("local_key"):
        sys.exit("Tuya did not return a matching device with a local key.")
    if device.get("category") and device["category"] != "sd":
        sys.exit("Tuya does not identify this device as a robot vacuum (sd). Check the device ID.")

    secrets = {field: device.get(field) for field in ("name", "product_id", "online", "local_key")}
    secrets.update(device_id=did, ip=cfg["ip"], version=cfg.get("version", 3.3))
    spec = client.device_specs(did)
    if spec.get("success"):
        shadow = client.get(f"/v2.0/cloud/thing/{did}/shadow/properties")
        properties = shadow["result"]["properties"] if shadow.get("success") else []
        definition = spec["result"]
        if not definition.get("category"):
            definition = {**definition, "category": device.get("category")}
        secrets["device_spec"] = device_spec(definition, properties)

    # A reader must see either the previous complete device or the new one.
    with tempfile.NamedTemporaryFile("w", dir=ROOT, delete=False) as tmp:
        try:
            json.dump(secrets, tmp, indent=2)
            tmp.flush()
            os.replace(tmp.name, ROOT / "robot_secrets.json")
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    print("Saved this device's local key privately. Restart the bridge to load it.")
    imported = secrets.get("device_spec", {})
    print(f"Mapped {len(imported.get('status', []))} status and "
          f"{len(imported.get('functions', []))} function definitions, "
          f"{len(imported.get('properties', []))} further reported datapoints.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, KeyError, TypeError):
        sys.exit("Tuya import failed. Check the configuration, account link and network, then retry.")
