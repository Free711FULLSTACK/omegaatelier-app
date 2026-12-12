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

## Stand Saugroboter

- Bridge läuft, aber im **Simulator**: Die privaten Zugangsdaten (`config.json`,
  `robot_secrets.json`) lagen im gelöschten Ordner
  `~/Documents/ChatGPT/Imega/omegaatelier/philips-homerun-xu7100-local` und sind
  nirgends mehr auf dem Mac.
- Nico muss einmal `Staubi einrichten` ausführen (Tuya Access ID und Secret).
- Beim Test war der Mac nicht im Heim-WLAN (Netz 192.0.0.x), deshalb fand die
  WLAN-Suche nichts. Zuletzt bekannte Roboter-IP: 192.168.3.241.

## Vorschläge für Runde 17

1. Roboter-Studio-Karte fertigstellen (Codex-Roboteragent brach mitten im
   Materialpass ab). Mit `npm run verify:robot` und
   `node scripts/verify-robot-browser.mjs <dev-url> <ordner>` samt Screenshots prüfen.
2. Landing Page weiter (AtelierHero).
3. Sobald Staubi eingerichtet ist: `./homerun learn spec`, Belegung prüfen,
   danach gezielt Live-Funktionen testen.
4. Autostart `de.omegaatelier.private-preview` (Port 42920, genutzt von
   `app/src/components/twin/privateApi.ts`) zeigt auf den gelöschten Ordner
   `~/Documents/ChatGPT/omegaatelier/app`. Mit Nico klären, ob er auf das Repo
   umgestellt werden soll.

## Regeln für den echten Roboter

- Keine Fahr- oder Reinigungsbefehle an Staubi ohne Nicos Bestätigung im Chat.
- Keine Datenpunkte raten oder blind beschreiben (siehe `bridge/README.md`).
- `config.json`, `robot_secrets.json`, `gemini_api_key` nie committen.
