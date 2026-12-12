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

## Stand Saugroboter (20:10)

- **Staubi ist verbunden.** Neues Tuya-Konto und Projekt „Omega Atelier Staubi“
  (Central Europe, IoT Core Basispaket, App-Konto per QR verknüpft). Das alte
  Projekt „Omega Atelier HomeRun“ hat sein Dezember-Kontingent verbraucht
  (51.200 von 30.000 Aufrufen bis 10.12.).
- `bridge/config.json` und `bridge/robot_secrets.json` (0600, nicht in Git) mit
  lokalem Schlüssel. Lokale Belegung vollständig aus Spezifikation plus Geräte-Schatten
  (`device_spec.properties`): power=DP1, battery=DP8, create_map=DP104 u. a.
- Gerade im iPhone-Hotspot (Staubi 172.20.10.12, Mac 192.0.0.2): Port 6668 ist nicht
  erreichbar, die Bridge spiegelt den Status über die Cloud (`fallback: lan_unreachable`).
  Zu Hause findet sie Staubi per Broadcast und wechselt von selbst auf lokal.
- Kontingent-Schutz: ein Tuya-Client für den Kartenpfad, Karte 5 min im Cache
  (15 s in Fahrt), Status 15 s nur in Fahrt mit Zuschauer, sonst 60 s, ohne Zuschauer
  15 min. Bei Tuya-Code 28841004/28841002 Pause für eine Stunde, `error` in state/health.
- Karte: „Sweeping Robot Open Service“ ist im neuen Projekt abonniert (kostenlos)
  und freigegeben. `/api/map/vector` liefert Staubis echte gespeicherte Etage
  (196 × 125 px à 5 cm, 5 Räume, Wände, Ladestation, letzte Fahrt). Dafür fehlten
  `tuya-vacuum` und `pillow` in `requirements.txt`, jetzt eingetragen.
- Neue IoT-Core-Testphase läuft einen Monat; rechtzeitig verlängern.

## Runde 16b – Claude Code, Roboterkarte

Ziel: Staubis Studio-Karte hochwertig und für Endkunden sofort verständlich.

**Codex-Stand `8c93f4c` geprüft:** lief, aber alle Wände lagen in einem Pfad über
allen Möbeln (Möbel vor hinteren Wänden wurden übermalt), vordere Wände (68 cm)
verdeckten ganze Räume, die Kamera war trotz Commit-Text nicht steiler (nur
gedreht), und virtuelle Wände wurden als Fläche gezeichnet.

**Geändert** (`04207ea`, `d0fb187` und Legenden-Commit):
- Schnittmodell: Wandhöhe folgt den Raumpolygonen (hintere Außenwand 68 cm,
  Innenwand 38, Wand vor einem Raum 18; Fenster 72 %), stufenlos beim Drehen.
  Wände in 60-cm-Abschnitten, mit Möbeln, Station und Zäunen von hinten nach
  vorn sortiert (`studioGeometry.ts`: `wallChunks`, `wallShape`, `chunkHeight`).
- Kamera mit stetigen Parametern (`cameraAt`, `viewFor`): 720-ms-Übergang
  2D ↔ 3D und beim Drehen, bei `prefers-reduced-motion` sofort.
- Vier gestapelte SVG-Ebenen (Boden, Spur, Struktur, Namen/Roboter): beim Fahren
  werden nur Spur und Roboter neu gezeichnet. Frame-Abstand in der laufenden
  Simulation 16,7 ms Median / 16,8 ms p95 (Desktop und Mobil, Headless-Chrome
  auf diesem M1).
- Spur: gereinigte Bahnen als helle Bürstenbreite mit Goldlinie, Transfer
  gepunktet, geplante Bahnen fein (nur solange sie zur Raumauswahl passen).
  Live: Gerätespur, gespeicherte „Letzte Fahrt“ verblasst und gestrichelt.
- Auswahl: Material bleibt, Goldrand und Tönung, übrige Räume gedimmt;
  Raumnamen mit Fläche, Schrittnummer bzw. Haken für fertige Räume (auch in der
  Liste, mit Screenreader-Hinweis „gereinigt“). Auf schmalen Karten ohne Fläche.
- Sperrzone / Kein Wischen mit gestrichelten Rändern und Chips, virtuelle Wand
  als roter Zaun, Legende nur mit dem, was die Daten hergeben (inkl. Station).
- Neuer Roboter (Porzellan-Puck, LiDAR-Turm, Richtung nur in der Simulation)
  und Station (Graphit-Turm, Kontakte, LED; leuchtet gold beim Laden). Live wird
  keine Station gezeichnet ohne `charger_px`.
- Zustände: Ladeskelett, Fehler mit „Erneut versuchen“, Pille „Route wird
  berechnet …“; Live ohne Karte bleibt im Studio (`LiveStudioEmpty`) statt in die
  alte Cyan-Ansicht zu springen.

**Prüfungen:** `npm run typecheck`, `npm run lint`, `npm run verify:robot`
(jetzt mit Schnittmodell- und Spurprüfungen), `verify:homerun`, `verify:robopath`
und `node scripts/verify-robot-browser.mjs http://127.0.0.1:5216 /tmp/robo-shots/after`
grün, keine Konsolen- oder GL-Fehler. Neu: `node scripts/robot-map-shots.mjs <dev-url> <ordner>`
fotografiert alle Kartenzustände (Demo Desktop/Mobil, 2D, Zoom, Übergang, Fahrt,
Live gespeichert/reinigend/leer) mit synthetischen Mocks; `ONLY=demo` bzw.
`ONLY=live` für Teilläufe. Vorher/Nachher lokal in `/tmp/robo-shots/before`
und `/tmp/robo-shots/after` (nicht im Repo).

**Offen:**
- Staubis echte Karte (jetzt über die Bridge verfügbar) bewusst nicht abgerufen
  (Tuya-Kontingent, Vorgabe synthetische Daten). Nächster Schritt: einmal echt
  ansehen, v. a. Wandabschnitte aus Laserpixeln, Station und Raumnamen.
- Headless-Chrome auf diesem Mac wird gelegentlich von außen beendet (Google
  Updater); `robot-map-shots.mjs` startet pro Szenario neu, der offizielle
  Browser-Test braucht manchmal einen zweiten Lauf.
- Zoom springt noch (kein animiertes viewBox), Pinch-Zoom fehlt.
- Echtes Pfad-Heading live unbekannt, darum zeigt der Roboter live keine Richtung.

## Vorschläge für Runde 17

1. Roboter-Studio-Karte: erledigt in Runde 16b (siehe oben). Als Nächstes mit
   Staubis echter Karte prüfen und Zoom animieren.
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
