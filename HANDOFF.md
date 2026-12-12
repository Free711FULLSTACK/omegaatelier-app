# Übergabe Runde 16 → Runde 17

Stand: 12.12.2026, 19:00. Branch `main`, alles gepusht.

## Runde 16 im Überblick

**Codex (gpt-6.3-astra), 18:23–18:35**, dann Nutzungslimit (wieder frei ab 23:23):

- `ad7ac60` gemeinsames Texturladen, gebündelte statische Meshes
- `7e4aca0` vite-node-Testrunner, Workspace-Regressionssuiten
- `1b6ca6a` Nachbargrundstücke, Eingangsgarten, Straßen am Grundstück ausgerichtet
- `49799eb` Lageplan mit eigener Kamera, Live-Übersicht, Verkehr, WebGL-Recovery
- `be2509a` Routen-Studio aus der aktuellen Etage
- `dd85a55` Vermessung bleibt bei Ortswechsel stabil
- `279de0f` Licht pro Raum dimmen, Etagenlicht wiederherstellen

Unfertiger Codex-Stand bei Limit, von Claude geprüft (tsc, lint, verify:robot,
verify:homerun grün) und unverändert gesichert:

- `8c93f4c` Roboter-Studio-Karte: Materialien, Möbelbeine, Fensterrahmen, steilere Kamera
  (`StudioModel.tsx` neu, `StudioMap.tsx`, `StudioFurniture.tsx`, `studioGeometry.ts`)
- `862cdb5` Landing-Hero verfeinert, `verify-workspace-browser.mjs`

**Claude, 18:35–19:00: Saugroboter Staubi (Philips HomeRun XU7100)**

- `31fde62` Bridge startet beim Login aus `~/omegaatelier-app/bridge` (launchd,
  `bridge/tools/autostart.sh`), nur auf 127.0.0.1, Neustart bei Absturz.
  Einrichtungsassistent `./homerun setup` bzw. `bridge/Staubi einrichten.command`.
  Datenpunkte ohne `dp_schema.json` aus der importierten Gerätebeschreibung,
  nichts geraten. Unterwegs liest die Bridge den Status nur über die Tuya-Cloud
  und wechselt zu Hause automatisch zurück auf lokal. `/api/capabilities` im
  Simulator repariert (lieferte vorher Fehler 500). Offline-Tests: `./homerun test`.
- `3a423df` App zeigt „Cloud · unterwegs“ und führt im Verbindungsdialog zuerst
  durch die Ein-Schritt-Einrichtung. Helfer `omegarobo://` neu gebaut
  (`bridge/tools/install-helper.sh`, installiert in `~/Applications`).

## Stand Saugroboter (19:40)

- Tuya-Zugang ist eingerichtet und gespeichert (`bridge/config.json`, 0600, nicht
  in Git). Geräte-ID …afeptz, Modell XU7100, Karte an, Cloud-Steuerung aus.
- **Blocker:** Tuya antwortet mit Code 28841004 „Your quota of Trial Edition is
  used up“. Nico muss die IoT-Core-Testphase verlängern (Cloud → Cloud Services →
  IoT Core → View Details → Extend Trial Period). Danach `./homerun setup --quick`:
  Secret ist gespeichert, holt den lokalen Schlüssel.
- Ursache laut Tuya-Usage (Dezember, Stand 10.12.): 51.200 API-Aufrufe bei 30.000
  pro Monat erlaubt. Die Statusabfrage alle 15 s rund um die Uhr (30.019) und je ein
  neuer Tuya-Login pro Kartenabruf (8.872 Token-Abrufe) waren die Hauptverbraucher.
  Behoben: ein gemeinsamer Tuya-Client in `stored_map`, Karte 5 min im Cache (15 s
  nur in Fahrt), Status 15 s nur in Fahrt mit Zuschauer, sonst 60 s, ohne Zuschauer
  15 min (etwa 200 Aufrufe am Tag). Bei Tuya-Code 28841004/28841002 pausiert die
  Bridge eine Stunde und meldet `error: tuya_quota` bzw. `tuya_expired`.
- IoT Core läuft bis 29.12.2026, Verlängerung vorher beantragen.
- Staubi hängt gerade im iPhone-Hotspot (172.20.10.12, Tuya 3.3). Der Mac sieht
  seinen Broadcast, erreicht aber Port 6668 nicht (Hotspot isoliert die Geräte).
  Zu Hause findet die Bridge die neue Adresse selbst (`_hunt`, UDP-Broadcast).
- Idee für später: Tuya-Fehlercodes (Kontingent, abgelaufen) bis in die App
  durchreichen, damit dort nicht nur „Tuya Cloud nicht erreichbar“ steht.

## Vorschläge für Runde 17

1. Roboter-Studio-Karte fertigstellen (Codex-Roboteragent brach mitten im
   Materialpass ab). Mit `npm run verify:robot` und
   `node scripts/verify-robot-browser.mjs <dev-url> <ordner>` samt Screenshots prüfen.
2. Landing Page weiter (AtelierHero).
3. Sobald Staubi eingerichtet ist: `./homerun learn spec`, Belegung prüfen,
   danach gezielt Live-Funktionen testen.
4. Private Vorschau (Port 42920, `app/src/components/twin/privateApi.ts`): Autostart
   läuft seit 19:00 aus `~/omegaatelier-app/app`. Es fehlen die privaten Daten aus dem
   gelöschten Ordner (`.git/omega-private`: ticket-key, switchbot.json, home-files.json,
   Fotos; `app/.env` mit VITE_SUPABASE_*). Die Vorschau zeigt den Stand des letzten Builds.

## Regeln für den echten Roboter

- Keine Fahr- oder Reinigungsbefehle an Staubi ohne Nicos Bestätigung im Chat.
- Keine Datenpunkte raten oder blind beschreiben (siehe `bridge/README.md`).
- `config.json`, `robot_secrets.json`, `gemini_api_key` nie committen.
