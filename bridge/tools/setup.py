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


# --quick: take every stored or default value and ask only for what is missing,
# in practice the Access Secret. (Claude, Runde 16)
QUICK = "--quick" in sys.argv


# Pages of the OmegaAtelier app allowed to send commands (and read with Private
# Network Access). Without them the app's buttons are refused with 403.
APP_ORIGINS = ["https://omegaatelier.de", "https://www.omegaatelier.de", "https://omegaatelier.online",
               "https://www.omegaatelier.online", "https://omegaatelier.pages.dev"] + [
    f"http://{host}:{port}" for port in (5173, 5216, 4173, 4216, 42920) for host in ("127.0.0.1", "localhost")]


def ask(label, current="", optional=False, confirm=False):
    """confirm=True: decisions with real-world effect are asked even in --quick."""
    if QUICK and not confirm and (current or optional):
        print(f"  {label}: {current or '–'}")
        return current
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


def cloud_devices(cfg):
    """Robot vacuums visible to the Tuya project. Best effort; any failure means manual entry."""
    from tuya_cloud import TuyaCloud
    found = {}
    try:
        client = TuyaCloud(cfg)
        for path in ("/v2.0/cloud/thing/device?page_size=20",
                     "/v1.0/iot-01/associated-users/devices?size=20"):
            try:
                res = client.get(path)
            except Exception:
                continue
            result = res.get("result") if isinstance(res, dict) and res.get("success") else None
            items = result if isinstance(result, list) else (result or {}).get("devices") or (result or {}).get("list") or []
            for d in items:
                if isinstance(d, dict) and isinstance(d.get("id"), str) and d.get("category") in (None, "sd"):
                    found[d["id"]] = str(d.get("name") or d.get("customName") or "Gerät")
            if found:
                break
    except Exception:
        return []
    return list(found.items())


def choose_device(cfg, devices, listed):
    version = float(cfg.get("version") or 3.3)
    known_ip = "" if placeholder(cfg.get("ip")) or cfg.get("ip") == "192.168.1.50" else cfg["ip"]
    print("\n4/5  Gerät")
    stored = None if placeholder(cfg.get("device_id")) else cfg["device_id"]
    if devices:
        same = next((i for i, d in enumerate(devices, 1) if d["gwId"] == stored), None)
        pick = ask("Nummer aus der WLAN-Suche, m = manuell", str(same or (1 if len(devices) == 1 else "")))
        if pick.isdigit() and 1 <= int(pick) <= len(devices):
            d = devices[int(pick) - 1]
            return d["gwId"], d["ip"], float(d.get("version") or 3.3)
    if listed:
        print("  Im Tuya-Projekt gefunden:")
        for i, (did, name) in enumerate(listed, 1):
            print(f"  [{i}] {name}  Geräte-ID …{did[-6:]}")
        same = next((i for i, (did, _) in enumerate(listed, 1) if did == stored), None)
        pick = ask("Nummer wählen, m = manuell", str(same or (1 if len(listed) == 1 else "")))
        if pick.isdigit() and 1 <= int(pick) <= len(listed):
            return listed[int(pick) - 1][0], ask("IP-Adresse im Heim-WLAN (leer = nur Cloud)", known_ip, True), version
    print("  Geräte-ID steht in der Tuya IoT Platform unter Cloud → Projekt → Devices.")
    did = ask("Geräte-ID", stored or "")
    return did, ask("IP-Adresse im Heim-WLAN (leer = nur Cloud)", known_ip, True), version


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
    if QUICK and stored:
        print("  Access Secret: gespeichert")
        return client_id, cloud["client_secret"]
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
    """Returns (device, problem, access_ok). access_ok means Tuya accepted Access ID and Secret."""
    from tuya_cloud import TuyaCloud
    try:
        client = TuyaCloud(cfg)
        client._access_token()
    except RuntimeError as e:
        return None, f"Tuya lehnt Access ID oder Secret ab ({e}). Rechenzentrum und Kopie prüfen.", False
    except Exception:
        return None, "Tuya ist nicht erreichbar. Internetverbindung prüfen.", False
    try:
        detail = client.device_detail(cfg["device_id"])
    except Exception:
        return None, "Tuya ist nicht erreichbar. Internetverbindung prüfen.", True
    if not detail.get("success"):
        return None, (f"Zugang stimmt, aber Tuya gibt Staubi für dieses Projekt nicht frei "
                      f"(Tuya-Code {detail.get('code', '?')}: {detail.get('msg', 'ohne Text')}). "
                      "Prüfe unter Devices → Link App Account, ob das App-Konto mit Staubi verknüpft ist, "
                      "und unter Service API, ob IoT Core aktiv ist."), True
    device = detail.get("result") or {}
    if device.get("category") not in (None, "sd"):
        return None, "Diese Geräte-ID gehört zu keinem Saugroboter.", True
    return device, None, True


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
    devices = scan()
    region, endpoint = choose_region(cloud)
    client_id, secret = credentials(cloud)
    probe = {**cfg, "cloud": {**cloud, "endpoint": endpoint, "client_id": client_id, "client_secret": secret}}
    listed = cloud_devices(probe) if client_id and secret and not devices else []
    did, ip, version = choose_device(cfg, devices, listed)
    model = ask("Modell laut Etikett", cfg.get("model") or "XU7100")
    phone = ask("Auch vom iPhone im selben WLAN erreichbar machen? j/n", "j" if cfg.get("listen_host") == "0.0.0.0" else "n")
    maps = ask("Karte über Tuya laden (Sweeping Robot Open Service im Projekt)? j/n",
               "n" if cfg.get("cloud_map_enabled") is False else "j")
    controls = ask("Start, Pause und Heimfahrt auch über die Cloud erlauben? Das bewegt den echten Roboter. j/n",
                   "j" if cfg.get("cloud_controls_enabled") is True else "n", confirm=True)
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
    cfg["cloud_map_enabled"] = maps.lower().startswith("j")
    cfg["cloud_controls_enabled"] = controls.lower().startswith("j")
    cfg["cors_origins"] = sorted(set((cfg.get("cors_origins") or []) + APP_ORIGINS))
    cfg.pop("local_key", None)  # lives in robot_secrets.json
    cfg.pop("_note", None)

    print("\n5/5  Prüfen und speichern …")
    device, problem, access_ok = verify(cfg)
    if problem and access_ok:
        save(cfg)  # Tuya accepted the access; keep it so the Secret need not be pasted again
        sys.exit("  ✗ " + problem + "\n  Zugang gespeichert. Danach erneut: ./homerun setup --quick")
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
