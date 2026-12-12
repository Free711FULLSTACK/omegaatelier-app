![Philips HomeRun Local](docs/banner.svg)

# Philips HomeRun XU7100 Local (unofficial)

> Unofficial, community-built project. Not affiliated with, endorsed by, or supported by Philips (Versuni) or Tuya. "Philips" and "HomeRun" are trademarks of their respective owners and are used here only to say which device this controls.

Local control for the Philips HomeRun XU7100 robot vacuum. It talks to the robot directly over the LAN using the Tuya protocol, so cleaning, mapping, diagnostics, and custom voice packs all work without the cloud. There is a web UI, a JSON API, and a Home Assistant integration.

## Compatibility

Built and verified on the **Philips HomeRun XU7100** (ODM name "Dustin 7100", firmware 4.6.49). It has not been tested on other units.

The rest of the Philips HomeRun line (for example the XU3000, XU5000, and XU9000 series) and other Tuya-based laser vacuums share the same protocol family, so most of this is likely to apply with some datapoint adjustments. The exact datapoint numbers and command frames were read from one specific robot, so treat them as a strong starting point rather than a guarantee for another model. Use `./homerun learn` and `./homerun sniff` to confirm the datapoints on your unit before writing to them.

### OmegaAtelier on this Mac

**Kurzweg (Runde 16):** Im Finder `bridge/Staubi einrichten.command` doppelklicken
oder `./homerun setup` ausführen. Der Assistent sucht Staubi im WLAN, fragt Access ID
und Access Secret des Tuya-Projekts ab (Secret verdeckt), prüft beides bei Tuya,
schreibt `config.json` nur für dich lesbar, holt den lokalen Schlüssel und startet
die Bridge neu. Dem Roboter sendet er dabei keine Befehle.

`./homerun autostart install` startet die Bridge bei jedem Login über launchd
(`~/Library/LaunchAgents/de.omegaatelier.homerun-bridge.plist`, Protokoll
`~/Library/Logs/omega-homerun-bridge.log`). Der Autostart lauscht nur auf
`127.0.0.1`. Für das iPhone im WLAN im Assistenten zustimmen oder
`"listen_host": "0.0.0.0"` samt `cors_origins` setzen.

Verbindungsweg: Zu Hause steuert die Bridge Staubi lokal per WLAN. Ist der Roboter
nicht erreichbar (Mac unterwegs), spiegelt sie den Status über die Tuya-Cloud,
nur lesend. `/api/health` meldet dann `"fallback": "lan_unreachable"`. Unter dem
Autostart prüft sie das höchstens einmal pro Minute und wechselt per Neustart
automatisch zurück. `"connection_mode": "cloud"` legt den Cloud-Weg fest.

Ohne geprüfte `backend/dp_schema.json` leitet die Bridge die Datenpunkte aus der
Gerätebeschreibung ab, die `./homerun key` vom Roboter importiert. Nicht gemeldete
Funktionen bleiben unbelegt, es wird nichts geraten. `./homerun test` prüft das
offline.

In this local edition, set `model` in `config.json` to the model number on the
robot's label, including any regional suffix. The field accepts any Philips
model number. The bridge serves one configured robot at a time.

1. For a robot that supports Tuya LAN, link its existing app account to your
   Tuya Smart Home project and verify that the exact robot appears in Devices.
   Fill in its device ID, LAN IP, LAN protocol version and cloud credentials in
   the private `config.json`. A Wi-Fi or BLE radio alone does not establish
   protocol compatibility. Philips SmartPro and Philips-only app accounts
   require separate confirmation of the applicable integration.
2. Run `./homerun key` in this directory. It reads the linked device's key and
   joins its Tuya function/status definitions to numeric data-point IDs from
   the same device. Repeat this step after changing devices or re-pairing.
3. Restart `./homerun start`. Check `/api/state` for the source and connection
   and `/api/capabilities` for the active profile and available controls.
   The XU7100 profile contains the model-specific map decoder. Other robot
   models use their own reported capabilities. With a linked Tuya device and
   cloud credentials but no local key, the bridge mirrors status from Tuya
   about every 15 seconds. Without either, it runs the simulator.

## Why this exists

The robot stopped returning to its dock and got stuck on an old map. A factory reset did not help, and there was no local repair option. This project came out of reverse-engineering how it talks on the network, so it can run entirely from the LAN instead of being replaced.

The original problem turned out to be mechanical rather than a sensor fault. The full write-up is in [docs/ROOT_CAUSE.md](docs/ROOT_CAUSE.md). Short version: the dock ramp lip sat slightly proud of the floor, the bumper read it as a wall, and every failed dock made the robot think it had been kidnapped, which discarded the session map. A thin shim under the ramp fixed it.

## What it does

- **Direct LAN control.** Start, pause, stop, dock, and locate over Tuya 3.3 on port 6668. No cloud round-trip for control.
- **Live status.** State, battery, suction, water, current job, and faults, streamed to the UI over Server-Sent Events.
- **Interactive map.** The robot stores rooms as per-pixel ids with no polygons, so the map is decoded from the raster and the room outlines are traced from it. You can select rooms, set per-room suction and passes, rename, and merge.
- **Custom voice packs.** Replace any of the robot's 75 spoken prompts with custom audio, served from the host machine over the LAN. Includes a Voice Studio that writes lines, generates them with ElevenLabs, and installs the pack to the robot. Details in [docs/VOICE_PACKS.md](docs/VOICE_PACKS.md).
- **Diagnostics.** Consumable wear, lifetime totals, mode toggles, and the decoded fault bitmap.
- **Home Assistant.** A custom component under `homeassistant/` exposes the vacuum entity.
- **Simulator.** With no `local_key` configured, the whole stack runs against an in-memory robot so you can develop against it.

## How it works

The robot runs on a Tuya Linux SDK board. Control datapoints travel over the LAN as small AES-encrypted frames, which is why direct control works without the cloud. The map is the exception: laser vacuums stream maps over Tuya P2P or the cloud rather than the LAN datapoint channel, so the stored map is fetched through the Tuya cloud API and rendered locally.

```mermaid
flowchart TD
    UI["Web UI<br/>Svelte 5 + Tailwind"] -->|REST + SSE| SRV
    HA["Home Assistant"] -->|REST| SRV["backend/server.py<br/>Flask API"]
    SRV --> CTRL["controller<br/>real robot or simulator"]
    CTRL -->|"LAN · tinytuya · AES · port 6668"| ROBOT(["Robot<br/>Tuya 3.3"])
    SRV -->|stored-map fetch| CLOUD["Tuya cloud OpenAPI"]
    CLOUD --> MAP["map_vector.py<br/>decode raster + trace rooms"]
    MAP --> SRV
```

Key modules:

- `backend/controller.py` maps semantic actions to Tuya datapoints, with a real backend and a simulator behind one interface.
- `backend/voice_studio.py` and `backend/custom_voice.py` build and install voice packs.
- `backend/room_overrides.py` stores your renames and merges locally, since the robot will not apply those over the LAN.
- `backend/map_vector.py` traces room outlines from the raster.
- `backend/tuya_cloud.py` signs and calls the Tuya cloud OpenAPI for the stored map.

The command protocol, datapoint map, and voice frame format are documented in [docs/COMMAND_PROTOCOL.md](docs/COMMAND_PROTOCOL.md).

## Setup

Requirements: Python 3.12, Node 22, and a Tuya IoT cloud project linked to the app account the robot is paired with.

```bash
# 1. Python deps
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

# 2. Configure
cp config.example.json config.json
#    fill in your device id, ip, and Tuya cloud client id/secret

# 3. Import the robot's local key and device-specific data points
./homerun key            # writes private robot_secrets.json

# 4. Build the web UI
cd web/app && npm install && npm run build && cd ../..

# 5. Run
./homerun start          # http://localhost:8787
```

Set `"connection_mode": "cloud"` in the private `config.json` to read status
through Tuya when the robot's LAN port is unavailable. The local key can stay
in place. Remove this setting and restart the bridge to use LAN control again.

With no `local_key`, complete Tuya cloud credentials and a linked device switch
the server to a read-only status mirror. Check `/api/health` for `source: cloud`
and `/api/state` for the reported status. If Tuya is unreachable, the cloud
profile stays visible but reports `connected: false`; it never silently shows
simulated values as real. Cloud mode starts read-only. For an XU7100 project
with Tuya’s Sweeping Robot Open Service enabled, set `"cloud_map_enabled": true`
and restart. The vector-map endpoint queries the real-time feed and falls back
to the saved floor and the last matching cleaning record. To allow only the
controls advertised by the linked device, set `"cloud_controls_enabled": true`.
Cloud commands can move the real robot; verify its identity before enabling them.
If the linked device advertises `switch_charge`, the Station control sends
`power_go=false` before `switch_charge=true` while cleaning. If it advertises
`direction_control` including `stop`, OmegaAtelier offers a virtual remote:
each tap sends one 0.65-second direction pulse followed by `stop`. These
actions require a current online device status. Confirm physical movement at
the robot before relying on them.
Zone cleaning requires a fresh real-time map. The saved map remains visible for
reference, but cannot be used to send movement coordinates.
With no key or cloud credentials, the server starts the simulator. Keep
`config.json` private: cloud credentials stay on this Mac, while OmegaAtelier
reads only the local bridge API at `http://localhost:8787`.

The `homerun` script is the entry point for everything else too: `homerun build`, `homerun cloud`, `homerun voice <folder>`, `homerun sniff`, and more. Run it with no known command to see the list.

## Home Assistant

Install via **HACS** (recommended): HACS → three-dot menu → Custom repositories → add `https://github.com/Bewinxed/philips-homerun-xu7100-local` with category **Integration**, then install "Philips HomeRun (Local)" and restart. Or copy `custom_components/homerun_local` into your Home Assistant `custom_components` directory by hand.

Then add the integration (Settings → Devices & Services → Add Integration → "Philips HomeRun (Local)") and point it at the backend host and port. It exposes the robot as one device: a vacuum entity, a water-flow select, switches for every mode toggle, a volume number, buttons for empty-bin and mapping, sensors for battery, consumable wear and lifetime totals, and a map camera. Everything runs through the backend, so Home Assistant never contends with the web UI for the robot's single connection. Details in [custom_components/homerun_local/README.md](custom_components/homerun_local/README.md).

### Interactive map card

For a live, tappable map inside Lovelace (colour-filled rooms, robot and dock markers, tap rooms to clean), there is a custom card in [lovelace/homerun-map-card.js](lovelace/homerun-map-card.js). Copy it into `<config>/www/`, add it as a dashboard resource (`/local/homerun-map-card.js`, type module), then use:

```yaml
type: custom:homerun-map-card
# url: http://192.168.1.50:8787   # optional; defaults to <this-host>:8787
```

The card talks to the backend directly from the browser, which is why the backend sends permissive CORS headers on `/api/*`.

## Documentation

- [docs/COMMAND_PROTOCOL.md](docs/COMMAND_PROTOCOL.md) covers the datapoint map, navigation frames, and the voice frame family, verified on this robot.
- [docs/VOICE_PACKS.md](docs/VOICE_PACKS.md) covers how custom voices were reverse-engineered, the exact pack format, and the ElevenLabs Voice Studio.
- [docs/ROOT_CAUSE.md](docs/ROOT_CAUSE.md) covers the docking failure investigation.
- [docs/API_CONTRACT.md](docs/API_CONTRACT.md) covers the backend HTTP API.

## Safety and scope

This project is not affiliated with Philips or Tuya. It was built by observing traffic to and from one robot, so the datapoint numbers and command frames are specific to this model and firmware and may differ on yours. Some frames were confirmed by watching the robot move rather than from an official spec. Treat the undocumented datapoints as unsafe to write blindly, since one of them is plausibly a map reset.

Secrets stay out of the repo. `config.json`, `robot_secrets.json`, the ElevenLabs key, and the saved home map are all gitignored. Copy the `.example` files and fill in real values before running.

## License

MIT. See [LICENSE](LICENSE).

## Gemini für die Raumauswahl

Öffne auf dem Mac im Bridge-Ordner **Gemini einrichten.command**, oder führe `./homerun gemini` aus. Die verdeckte Eingabe speichert den API-Schlüssel in der lokalen, von Git ausgeschlossenen Datei `gemini_api_key` mit Modus 0600. Alternativ liest die Bridge `GEMINI_API_KEY` aus ihrer Prozessumgebung.

In OmegaAtelier unter **KI → Auftrag** den Wunsch eingeben und **Mit Gemini planen** wählen. Die Bridge sendet den eingegebenen Text und die verfügbaren Aktionsarten an Google. Bei „Reinige die Küche“ wird die Raumzuordnung auf dem Mac anhand der geladenen Gerätekarte geprüft. Den Start löst die Schaltfläche auf der Karte aus. Bei der gespeicherten Etage muss die Raumliste mit der letzten Fahrt übereinstimmen, und die angezeigte Etage wird vor dem Start bestätigt.
