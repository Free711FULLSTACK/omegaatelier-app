#!/usr/bin/env python3
"""Staubi einrichten: Philips HomeRun mit OmegaAtelier verbinden (Claude, Runde 16).

    ./homerun setup

Sucht den Roboter im WLAN, fragt die Tuya-Projektdaten ab (Secret verdeckt),
schreibt die private config.json (Modus 0600, nie in Git), holt den lokalen
Schlüssel samt Gerätebeschreibung und startet die Bridge neu. Enter behält
jeden gespeicherten Wert. Der Assistent sendet dem Roboter keine Befehle.
"""
import getpass
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config.json"
sys.path.insert(0, str(ROOT / "backend"))

REGIONS = [
    ("eu", "Mitteleuropa", "https://openapi.tuyaeu.com"),
    ("weaz", "Westeuropa", "https://openapi-weaz.tuyaeu.com"),
    ("us", "USA West", "https://openapi.tuyaus.com"),
    ("ueaz", "USA Ost", "https://openapi-ueaz.tuyaus.com"),
    ("cn", "China", "https://openapi.tuyacn.com"),
    ("in", "Indien", "https://openapi.tuyain.com"),
]


def ask(label, current=""):
    shown = f" [{current}]" if current else ""
    value = input(f"  {label}{shown}: ").strip()
    return value or current


def placeholder(value):
    return not isinstance(value, str) or not value or value.startswith("your_")


def scan():
    print("\n1/5  Staubi im WLAN suchen (etwa 10 Sekunden) …")
    import contextlib, io, logging
    logging.disable(logging.WARNING)
    try:
        import tinytuya
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            found = tinytuya.deviceScan(verbose=False, maxretry=10, color=False, poll=False) or {}
    except Exception:
        found = {}
    finally:
        logging.disable(logging.NOTSET)
    devices = [d for d in found.values() if d.get("gwId") and d.get("ip")]
    for i, d in enumerate(devices, 1):
        print(f"  [{i}] {d['ip']}  Geräte-ID …{d['gwId'][-6:]}  Tuya {d.get('version', '?')}")
    if not devices:
        print("  Kein Tuya-Gerät gefunden. Steht der Mac im selben WLAN wie Staubi?\n"
              "  Weiter geht es trotzdem: Ohne WLAN-Verbindung zeigt die Bridge den Status über die Cloud.")
    return devices


def choose_device(cfg, devices):
    if devices:
        pick = ask("Nummer wählen, m = manuell", "1" if len(devices) == 1 else "")
        if pick.isdigit() and 1 <= int(pick) <= len(devices):
            d = devices[int(pick) - 1]
            return d["gwId"], d["ip"], float(d.get("version") or 3.3)
    print("  Geräte-ID steht in der Tuya IoT Platform unter Cloud → Projekt → Devices.")
    did = ask("Geräte-ID", "" if placeholder(cfg.get("device_id")) else cfg["device_id"])
    ip = ask("IP-Adresse im Heim-WLAN (leer = nur Cloud)", "" if placeholder(cfg.get("ip")) or cfg.get("ip") == "192.168.1.50" else cfg["ip"])
    return did, ip, float(cfg.get("version") or 3.3)


def choose_region(cloud):
    print("\n2/5  Tuya-Rechenzentrum deines Projekts")
    current = next((i for i, r in enumerate(REGIONS, 1) if r[2] == cloud.get("endpoint")), 1)
    for i, (_, name, _) in enumerate(REGIONS, 1):
        print(f"  [{i}] {name}")
    pick = ask("Nummer", str(current))
    region = REGIONS[int(pick) - 1] if pick.isdigit() and 1 <= int(pick) <= len(REGIONS) else REGIONS[current - 1]
    return region[0], region[2]


def credentials(cloud):
    print("\n3/5  Zugang zum Tuya-Projekt (iot.tuya.com → Cloud → Projekt → Overview)")
    client_id = ask("Access ID", "" if placeholder(cloud.get("client_id")) else cloud["client_id"])
    stored = not placeholder(cloud.get("client_secret"))
    secret = getpass.getpass("  Access Secret (verdeckt" + (", Enter behält das gespeicherte" if stored else "") + "): ").strip()
    return client_id, secret or (cloud.get("client_secret") if stored else "")


def save(cfg):
    fd, tmp = tempfile.mkstemp(dir=ROOT, prefix=".config.", suffix=".json")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
        os.chmod(tmp, 0o600)
        os.replace(tmp, CONFIG)
    finally:
        Path(tmp).unlink(missing_ok=True)


def verify(cfg):
    from tuya_cloud import TuyaCloud
    try:
        detail = TuyaCloud(cfg).device_detail(cfg["device_id"])
    except Exception:
        return None, "Tuya ist nicht erreichbar. Internetverbindung prüfen."
    if not detail.get("success"):
        return None, ("Tuya kennt das Gerät in diesem Projekt nicht. Prüfe Access ID/Secret, Rechenzentrum "
                      "und ob die Philips-/Smart-Life-App mit dem Projekt verknüpft ist (Devices → Link App Account).")
    device = detail.get("result") or {}
    if device.get("category") not in (None, "sd"):
        return None, "Diese Geräte-ID gehört zu keinem Saugroboter."
    return device, None


def restart():
    plist = Path.home() / "Library/LaunchAgents/de.omegaatelier.homerun-bridge.plist"
    if plist.exists():
        subprocess.run([str(ROOT / "tools/autostart.sh"), "restart"], check=False)
    else:
        print("  Autostart ist nicht eingerichtet. Einrichten mit: ./homerun autostart install")


def main():
    print("Staubi einrichten · Philips HomeRun ↔ OmegaAtelier")
    cfg = json.loads(CONFIG.read_text()) if CONFIG.exists() else {}
    cloud = dict(cfg.get("cloud") or {})
    did, ip, version = choose_device(cfg, scan())
    region, endpoint = choose_region(cloud)
    client_id, secret = credentials(cloud)
    print("\n4/5  Gerät")
    model = ask("Modell laut Etikett", cfg.get("model") or "XU7100")
    phone = ask("Auch vom iPhone im selben WLAN erreichbar machen? j/n", "j" if cfg.get("listen_host") == "0.0.0.0" else "n")
    if not (did and client_id and secret):
        sys.exit("\nAbgebrochen: Geräte-ID, Access ID und Access Secret werden gebraucht.")

    cfg.update(model=model, device_id=did, version=version)
    if ip:
        cfg["ip"] = ip
    else:
        cfg.pop("ip", None)
    cfg["cloud"] = {**cloud, "region": region, "endpoint": endpoint, "client_id": client_id, "client_secret": secret}
    if phone.lower().startswith("j"):
        cfg["listen_host"] = "0.0.0.0"
    else:
        cfg.pop("listen_host", None)
    cfg.pop("local_key", None)  # lives in robot_secrets.json
    cfg.pop("_note", None)

    print("\n5/5  Prüfen und speichern …")
    device, problem = verify(cfg)
    if problem:
        sys.exit("  ✗ " + problem + "\n  Nichts gespeichert.")
    save(cfg)
    print(f"  ✓ Tuya kennt „{device.get('name') or 'Staubi'}“ · {'online' if device.get('online') else 'gerade offline'}")
    print("  ✓ config.json gespeichert (nur für dich lesbar, nicht in Git)")
    if ip:
        key = subprocess.run([sys.executable, str(ROOT / "tools/pull_key.py")], cwd=ROOT)
        if key.returncode != 0:
            print("  ! Lokaler Schlüssel nicht geladen. Die Bridge zeigt den Status dann über die Cloud.")
    restart()
    print("\nFertig. In OmegaAtelier unter Roboter steht jetzt „Lokal“ (zu Hause) oder „Cloud“ (unterwegs).")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nAbgebrochen. Nichts geändert.")
