# Übergabe Runde 16b → Runde 17

Stand: 13.12.2026, 01:15. Branch `main`, alles gepusht. Schwerpunkt Runde 17
(Nico): Frontend und Roboterkarte. Zuerst „Neu seit 20:20“ lesen.

## Neu seit 20:20 (Claude im Chat): Admin-Steuerung auf omegaatelier.de, Deployment

**Live ist noch der Stand vom 07.12.** Cloudflare-Pages-Projekt `omegaatelier`
(omegaatelier.de, www, omegaatelier.pages.dev). Bereitgestellt wird per Direct
Upload mit Wrangler aus `app/` (`app/wrangler.jsonc`: Ausgabe `dist`, D1-Bindung
`SHORTCUTS_DB`, Functions aus `app/functions`). Letzte Produktion `f153ef6b`
vom 07.12., 22:11. Nichts aus Runde 15 bis 16b ist live.

**Steuerung nur fürs Admin-Konto** (Code ist da, wartet aufs Deployment):
omegaatelier.de liest Staubi direkt bei der Bridge (GET, Seiten in `cors_origins`
der `bridge/config.json`). Befehle (POST) gehen über `privateApi('bridge-command')`:
`POST /api/local-access` prüft das Supabase-Konto gegen den Eigentümer
(`matchesOwner`) und signiert ein Ticket (HMAC mit dem Cloudflare-Secret
`MAC_TICKET_KEY`, 45 s, einmalig) → Browser → `http://127.0.0.1:42920/api/private-switchbot`
(private Vorschau, LaunchAgent `de.omegaatelier.private-preview`) prüft das Ticket
mit `.git/omega-private/ticket-key` und den Eigentümer (Datei `owner`, entsteht
beim ersten gültigen Ticket) → Bridge `127.0.0.1:8787`. Andere Konten: 403.
- `ticket-key` am 12.12. neu erzeugt (0600). Nico hat ihn in Cloudflare als
  `MAC_TICKET_KEY` (Production) eingefügt, Speichern noch unbestätigt. Cloudflare
  übernimmt Secrets erst mit dem nächsten Deployment.
- Test nach dem Deployment, nur lesend: als Admin auf omegaatelier.de
  „Status abrufen“ (`PrivateHome`, Aktion `robot-state`) muss 200 liefern.
  Befehle erst mit Nico.

**Build-Voraussetzungen** (lokal, von Git ignoriert, liegen bereit, nicht löschen):
- `app/.env.production.local`: öffentliche Supabase-Client-Werte
  (`VITE_SUPABASE_URL`/`_ANON_KEY`), identisch mit dem Live-Bundle. Ohne sie
  baut die App ohne Anmeldung.
- Medien in `app/public/` (`models/`, `textures/`, `omega-promo.*`), Datei für
  Datei größengleich mit live. `scripts/sync-media.mjs` sucht sie in der
  Repo-Wurzel, wo es sie in diesem Repo nicht gibt. Zweite Quelle:
  `~/Documents/NobleFrame/OMEGA-Atelier/Übergabe/Redesign-Schritt-1/app/public`
  (iCloud, sehr langsam). Ohne Medien: prozedurale Möbel, kein Promo-Video.
- `npm run build` bei `3b3de59` grün (484 Dateien, Struktur wie live). Dieser
  Build liegt unverändert in `~/omegaatelier-deploy/3b3de59/app` (außerhalb des
  Repos, für ein Deployment ohne laufende Arbeit). Die private Vorschau liefert
  `app/dist` aus und hat seit dem Neustart auch die Supabase-Werte.

**Deployment nur mit Nicos ausdrücklichem OK** (Produktion, öffentlich):
`cd app && npm run build && npx wrangler pages deploy dist --project-name omegaatelier --branch main --commit-message "<Runde>"`.
Der Wrangler-Login liegt auf dem Mac. Stand 13.12., 01:15: **nicht freigegeben**.
Nicht deployen, sondern deploybereit übergeben (Build und Prüfungen grün,
Abschnitt „Was live ginge“).

**Mac** wurde am 12.12. um 22:10 neu gestartet. Bridge und private Vorschau liefen
von selbst wieder an (Bridge: Cloud, `fallback: lan_unreachable`, kein Fehler).
Nach dem Neustart synchronisiert iCloud stark (hohe Last), Builds dauern länger.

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

## Runde 17 (Codex): Schwerpunkt Frontend und Roboterkarte

1. Roboterkarte mit Staubis echter Karte prüfen: einmal `GET /api/map/vector`
   (ohne `force=1`), Antwort nach `/tmp` legen (nicht ins Repo) und damit
   arbeiten. Wandabschnitte aus Laserpixeln, Station, Raumnamen, Zoom animieren,
   Pinch-Zoom.
2. Steuerleiste (Start, Pause, Finden, Zur Station, Räume) auf omegaatelier.de:
   fürs Admin-Konto sichtbar, mit klaren Zuständen (Ticket abgelehnt, private
   Mac-Vorschau aus, Bridge aus, Cloud unterwegs); für andere Konten erklärt
   statt verschwunden. Testen nur mit Mocks.
3. Landing Page (AtelierHero), Startbildschirm, Mobil, Barrierefreiheit.
4. Deploybereit übergeben, nicht selbst deployen (siehe oben).
5. Private Vorschau: es fehlen weiter `switchbot.json`, `home-files.json` und die
   Fotos in `.git/omega-private`. Was davon abhängt, meldet 404/503; nicht
   nachbauen, nur sauber erklären.

## Regeln für den echten Roboter

- Keine Fahr- oder Reinigungsbefehle an Staubi ohne Nicos Bestätigung im Chat.
  Gegen die echte Bridge (`127.0.0.1:8787`) nur GET; Mocks auf anderem Port
  (`node scripts/homerun-mock.mjs 8797`), die Browser-Tests nutzen eigene
  Attrappen (Port 49377, Netz abgefangen).
- Tuya-Kontingent schonen: kein `force=1`, kein Dauer-Polling, Karte kommt aus
  dem 5-min-Cache. Neues Projekt: 30.000 Aufrufe/Monat, Testphase einen Monat.
- Keine Datenpunkte raten oder blind beschreiben (siehe `bridge/README.md`).
- LaunchAgents (Bridge, private Vorschau) nicht stoppen oder umbauen.
- Nie committen oder ausgeben: `bridge/config.json`, `robot_secrets.json`,
  `gemini_api_key`, `.git/omega-private/*`, `app/.env*`, Cloudflare-Secrets.
- Kein Deployment ohne Nicos ausdrückliches OK.
