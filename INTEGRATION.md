# OmegaAtelier: lokaler Assistent und Side-Bubble

## Herkunft und Umfang

Die angehängte Datei `omegaatelier-ki-side-bubble-bundle.zip` war weder am übermittelten temporären Pfad noch über die lokale Dateisuche verfügbar. Entsprechend der Folgeanweisung wurde eine **kompatible Ersatzimplementierung** im Repository erstellt. Sie ist keine Extraktion oder exakte Rekonstruktion des unbekannten ZIP-Inhalts.

Die Ersatz-Engine ist ein typisierter, deterministischer Intent-Router. Sie verwendet weder Manus-verwaltete Dienste noch einen neuen LLM-/KI-Cloudanbieter. Die bereits vorhandene HomeRun-/Python-Bridge bleibt unverändert. Deren bestehende Tuya-Verbindung und eventuelle Cloud-Kartenbeschaffung werden nicht neu konfiguriert; „lokal“ bedeutet hier, dass die neue Web-Integration die vorhandene Bridge im privaten Heimnetz anspricht.

Die zuletzt bestätigte Arbeitsanweisung beschränkt sich auf Web-App und Bridge. Deshalb wurden keine `apps/mobile/`-Dateien oder künstliche `apps/web/`-Parallelstruktur angelegt.

## Dateien und Anbindung

| Datei | Aufgabe |
| --- | --- |
| `app/src/services/universalIntentRouter.ts` | Gemeinsame Typen und lokale Erkennung von Reinigungsaufträgen und Grundrissänderungen. |
| `app/src/services/omegaAssistantActions.ts` | Anbindung an `HomeRun`, `loadConfig()` und `usePlanStore.updateDoc()`. Wird erst bei Benutzung dynamisch geladen. |
| `app/src/components/assistant/OmegaSideBubble.tsx` | Globaler, schwebender Assistent mit Vorschau, Bestätigung, Fehleranzeige und sicheren Fallbacks bei fehlenden Callbacks. |
| `app/src/components/assistant/OmegaSideBubble.css` | Ausschließlich auf die neue Komponente begrenztes Charcoal-/Gold-Styling. |
| `app/src/App.tsx` | Nur neue Imports, Callback-Brücken und `<OmegaSideBubble />` am Ende des bestehenden BrowserRouter-Roots. |
| `bridge/tuyaMapDecoder.ts` | Validiert bereits durch `backend/map_vector.py` dekodiertes Vektorkarten-JSON; unbekannte Binärformate werden abgelehnt. |
| `bridge/tuyaAdapter.ts` | Rein lesender HTTP-Adapter zur existierenden Python-Bridge auf Loopback. |
| `bridge/server.ts` | Optionaler, rein lesender Sidecar auf `127.0.0.1:8788`, nicht Ersatz für `backend/server.py`. |
| `bridge/.env.example` | Leere, unkritische Beispielkonfiguration. Echte `.env`-Dateien bleiben von Git ausgeschlossen. |
| `bridge/package.json`, `bridge/tsconfig.json` | Lokaler Start- und Typprüfungsrahmen ohne zusätzliche Laufzeitabhängigkeiten. |
| `app/scripts/verify-omega-assistant.mjs` | Isolierte Regressionstests mit Speicher-/HTTP-Mocks; kein Zugriff auf echte Roboter oder private Pläne. |

Die Root-`.gitignore` wurde lediglich um `!bridge/.env.example` ergänzt. Manifest und Lockdatei der Web-App wurden nicht geändert.

## Oberfläche und Positionierung

Die neue Komponente ist vollständig aus dem Dokumentfluss genommen. Bestehende Layouts, Routes, Navigation, Grundriss-Canvas, Zoom-Funktionen und vorhandene Stylesheets werden nicht verändert. Alle neuen CSS-Regeln verwenden `omega-side-bubble`-spezifische Selektoren; globale Tokens werden nicht überschrieben.

Die Bubble verwendet `#181715` mit Amber-Gold `#c7a24e` und verwandten zurückhaltenden Akzentfarben. Der geschlossene 42-px-Button trägt die gewünschten Klassen `right-[236px] bottom-3.5`; die isolierte CSS-/Inline-Positionierung garantiert die Wirkung auch bei dem bereits kompilierten Tailwind-Stylesheet dieser App. Der Grundabstand beträgt **rechts 236 px, unten 14 px**.

**Kollisionsschutz:** Die tatsächliche Zoom-Leiste dieser Arbeitskopie ist breiter als 220 px. Falls sich Button und Zoom-Leiste bei der Basisposition geometrisch überlappen, verschiebt sich ausschließlich die neue Bubble so weit nach links, dass 8 px Abstand verbleiben. Die Zoom-Leiste und alle bestehenden UI-Elemente werden nicht verschoben. Ohne Kollision bleibt der rechte Basisabstand bei 236 px.

Das geöffnete Panel ist nicht modal: Es legt keinen Backdrop an, sperrt keinen Scrollbereich und verändert keine Hintergrundfläche. Escape schließt das Panel und gibt den Fokus an den Button zurück. Tastendrücke innerhalb des Panels werden nicht an Editor-Hotkeys weitergereicht. Auf kleinen Viewports wird das Panel auf die verfügbare Breite/Höhe begrenzt.

## Unterstützte lokale Aufträge

- `Reinige Küche`
- `Reinige Küche und Flur zweimal`
- `Reinige die ganze Wohnung`
- `Reinigung pausieren`, `Reinigung stoppen`, `Zur Ladestation`, `Roboter suchen`
- `Benenne Raum Küche in Kochbereich um`
- `Verschiebe Auswahl 20 cm nach rechts` (genau ein ausgewähltes, entsperrtes Möbelstück)

Raumnamen für Reinigungen werden **ausschließlich** gegen die Gerätekarte aufgelöst, nicht gegen die IDs des Atelier-Grundrisses. Mehrere genannte Räume werden als ein atomarer Kartenauftrag übermittelt. Die Ersatzimplementierung startet keine zeitversetzte Folgefahrt und keine ungesicherte Kette mehrerer Jobs. Verneinte, mehrdeutige, nicht unterstützte oder zeitversetzte Anweisungen haben keine schreibende Wirkung.

## Sicherheits- und Fallback-Verhalten

1. „Auftrag prüfen“ erzeugt eine Vorschau. Eine Aktion wird nur durch die zusätzliche Bestätigung ausgelöst. Die Vorschau wird bei Texteingabe oder Navigation verworfen.
2. Raumreinigung verwendet die vorhandene, revisionsgeprüfte Methode `HomeRun.cleanMapRooms()`. Der tatsächliche Endpunkt `/api/map/target-clean` dieser Bridge benötigt das Cloud-Profil mit `room_target`. Ohne diese überprüfte Fähigkeit bleibt die Aktion gesperrt und verweist auf die vorhandene Roboteransicht.
3. Verbindung, aktuelle Gerätebereitschaft, Fähigkeiten, Kartenquelle, Etage, Karten-ID, Revision, Raum-IDs und Raumnamen werden vor dem Start geprüft. Bei gespeicherten Karten ist eine zusätzliche Bestätigung der tatsächlichen Roboteretage erforderlich.
4. Ein fehlender oder unpassender Raum startet **niemals ersatzweise die ganze Wohnung**.
5. Ein Auftrag wird vor dem Schreiben aus der Vorschau entfernt; Doppelklicks werden abgefangen. Fehlgeschlagene Schreibanfragen werden nicht automatisch wiederholt.
6. Neue Roboteraufrufe sind auf Loopback/private IPv4-Netze beziehungsweise `.local`-Adressen begrenzt. Öffentliche oder mit URL-Zugangsdaten versehene Bridge-Adressen werden abgelehnt.
7. Grundrissänderungen prüfen Dokument, aktive Etage und den Vorschau-Stand und verwenden `updateDoc()` mit der vorhandenen Undo-/Redo-Historie. Sie ändern weder Viewport noch Werkzeug, Auswahl oder Navigation.
8. Fehlt ein Ausführungs-Callback, erscheint eine nachvollziehbare No-Op-Meldung statt einer fingierten Erfolgsmeldung.
9. Der optionale Sidecar bietet nur `GET /api/health`, `/api/state`, `/api/capabilities`, `/api/map/vector` sowie `OPTIONS`. Schreibende HTTP-Methoden werden abgelehnt; Host- und Origin-Prüfung schützen den Loopback-Dienst.

## Lokal prüfen und starten

Im Repository:

```sh
cd app
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
node scripts/verify-omega-assistant.mjs
cd ../bridge
npm run typecheck
```

Für die Web-Vorschau bleibt der bestehende Weg unverändert:

```sh
cd app
npm run dev
```

Der neue TypeScript-Sidecar ist für die Bubble **nicht erforderlich** und wird nicht automatisch gestartet. Die Bubble nutzt den existierenden HomeRun-Client und dessen gespeicherte Verbindung. Falls der rein lesende Sidecar separat benötigt wird, kann er mit Node.js ab 22.18 gestartet werden:

```sh
cd bridge
cp .env.example .env
# Falls erforderlich: eigenen Bridge-Token nur in der privaten .env eintragen.
node --env-file=.env server.ts
```

Keine tatsächliche Roboterfahrt wurde während der Integration ausgelöst. Ein Test am realen Gerät sowie die Verfügbarkeit privater Schlüssel/Karten sind damit ausdrücklich nicht nachgewiesen.

## Verifizierter Abschlussstand (8. Dezember 2026)

| Prüfung | Ergebnis |
| --- | --- |
| Ausgangsstand `npm run typecheck` und `npm run build` | Erfolgreich vor Änderungen. |
| Finaler Web-Typecheck `npm run typecheck` (`tsc --noEmit`) | Exit 0. |
| Bridge-Typecheck `npm --prefix bridge run typecheck` | Exit 0. |
| Finaler Produktionsbuild `npm run build` | Exit 0; Website und PWA-Service-Worker erzeugt. |
| `node app/scripts/verify-omega-assistant.mjs` (aus Repository-Root) | 43 Checks bestanden; sämtliche Gerätezugriffe gemockt. |
| Isolierter Headless-Chrome-Vorher/Nachher-Vergleich bei 1440 × 1000 | 444 bestehende Editor-Elemente mit exakt identischen Positionen, Größen und geprüften Styles. |
| Desktop-Button und Zoom-Leiste | Keine Überlappung; tatsächlich rechts 274 px, unten 14 px, 8 px Abstand zur unveränderten 250-px-Zoom-Leiste. |
| Echte App-Callback-Anbindung im Testbrowser | Raumumbenennung nach separater Bestätigung erfolgreich. |
| Tastaturbedienung | Escape schließt das Panel; Fokus kehrt zum Button zurück. |
| Kleiner Viewport 390 × 844 | Panel vollständig im Viewport; Button ohne Überlappung mit bestehenden mobilen Unterleisten. |
| JavaScript-Laufzeitfehler im UI-Test | Keine. |
| Bestehende Style-, Atelier-, Editor-, Seiten-, Store- und Python-Bridge-Dateien | 76 Dateien bytegenau unverändert gegenüber Git-HEAD. |
| `git diff --check` | Keine Whitespace-Fehler. |

Auf Mobilgeräten weicht ausschließlich die neue Bubble bei einer Kollision zusätzlich nach oben aus; das Panel folgt oberhalb des Buttons. Es werden keine bestehenden Unterleisten verschoben oder umgestylt. Auf Desktop bleibt der untere Abstand bei 14 px.

Der Build meldet dieselben bereits im Ausgangsstand fehlenden optionalen Medien (`models`, `textures`, Promo-Videos und -Poster). Diese Hinweise sind keine Buildfehler und wurden nicht durch die Integration verursacht. Vorhandene Paketwarnungen wurden nicht durch sachfremde Dependency-Upgrades behoben.

Die Browserprüfung verwendet eine neue temporäre Headless-Chrome-Instanz mit leerem Profil und blockiert nicht-lokale Netzwerkzugriffe. Sie verändert weder das normale Browserprofil noch private Nutzerdaten. Alle Testprozesse wurden nach dem Lauf beendet; kein zusätzlicher Dauerbetrieb wurde eingerichtet.
