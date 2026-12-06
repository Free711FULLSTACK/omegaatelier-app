# Übergabe Runde 15 · Claude → GPT/Codex

Stand: 6. Dezember 2026. Grundlage: Design-Kritik zum Feature-Plan (Landing wie Luxusmarke, Engine wie Architektursoftware, Bedienung wie Apple).

## Geprüft (Stand Runde 14 + angefangene Runde 15)

- `npm run typecheck` fehlerfrei, `npm run build` läuft.
- `vite-node` fehlte in den devDependencies, deshalb lief kein `verify:*`-Skript. Ist jetzt eingetragen (2.1.8).
- Die Community-Galerie veröffentlicht nur eine Projektion (Wände, Räume, Möbel, keine Geodaten). Das ist korrekt und bleibt so.

## In dieser Runde erledigt

| Punkt | Datei | Nachweis |
|---|---|---|
| Übergang 2D→3D: Die Kamera startet exakt im Grundriss-Ausschnitt, dann Dolly-Zoom ins Puppenhaus (`omega`-Kurve, 1,35 s, per Tippen/Esc abbrechbar, aus bei Reduced Motion) | `lib/viewMorph.ts`, `ThreeDView.tsx` (CameraFit), `useUIStore.setViewMode` | `npm run verify:viewmorph`: 9/9 |
| Vorher-Nachher auf der Startseite: Die Platte zeichnet wie bisher den Grundriss und baut daraus das Haus. Danach wird sie zu einem Plan↔3D-Regler. Natives Range-Element: Ziehen, Tippen, Pfeiltasten, Screenreader. Griff 44 px. | `pages/Landing.tsx` (`ComparePlate`), `styles/landing.css` | Playwright 1440/390: Ziehen → 80, Pfeil → 79; Reduced Motion startet bei 50; keine Konsolenfehler |
| Datenschutz: Wer einen Plan mit Standort (`doc.geo`) per Link öffentlich schaltet, bekommt eine Warnung mit der Adresse und muss ausdrücklich bestätigen | `components/plans/ShareDialog.tsx` | Typecheck |

| Nachtfenster wie Referenz 1: Die Fassade leuchtet nachts deutlich warm (Erdgeschoss-Glas 0,16 → 0,34, Obergeschoss 0,35 → 0,85). Dämmerung und Golden Hour bleiben wie bisher. | `components/3d/HouseFacade.tsx` | Screenshot Fassade/Nacht |
| **Roboter „Failed to fetch“** (Nicos Meldung): drei Ursachen behoben, siehe unten | `bridge/backend/server.py`, `controller.py`, `features/robomap/homerun.ts` | Simulator-Bridge + Browser: freigegeben → „Verbunden“; falsche Origin → klare Meldung + Log; Bridge aus → „nicht erreichbar“ |

### Roboter-Verbindung: Ursachen
1. `/api/capabilities` stürzte ohne `dp_schema.json` (entsteht erst durch `./homerun key`, nie im Repo) mit `KeyError: 'fan'` ab. Bei einem Absturz übergeht Flask `after_request`, die Antwort hat also keinen CORS-Header, und der Browser meldet nur „Failed to fetch“. Jetzt gibt es Standardstufen als Rückfall plus einen `errorhandler`, der jeden Fehler als JSON **mit** CORS ausliefert.
2. `Access-Control-Allow-Headers` erlaubte nur `Content-Type`. Mit eingetragenem Token sendet die App `Authorization`, und der Preflight scheiterte. Jetzt sind beide erlaubt.
3. `Access-Control-Allow-Private-Network` kam nur, wenn `cors_origins` gesetzt war. Ohne den Header blockiert Chrome den Weg von der HTTPS-Seite zu localhost/LAN. Jetzt wird er immer gesendet.
Zusätzlich: Die App prüft bei Netzfehlern per `no-cors`, ob die Bridge überhaupt antwortet, und nennt die konkrete Ursache (Origin fehlt / nicht erreichbar / Safari blockiert HTTP / localhost auf dem Handy). Die Bridge loggt abgelehnte Origins.

Verworfen: eine eigene Lichtfläche hinter den Puppenhaus-Fenstern. Im Puppenhaus sieht man die Scheiben von innen oder die Wand ist ausgeblendet, die Fläche wäre also nie sichtbar gewesen.

Falle, die gefixt wurde: Die `figure.lp-rv` bekommt `is-in` imperativ von `useReveal`. Eine dynamische `className` auf diesem Element löscht `is-in` beim Re-Render, die Platte wird dann unsichtbar. **Dynamische Klassen nie auf `.lp-rv`-Elemente legen.**

## Offen für dich (Reihenfolge = Priorität)

1. **🔴 Serverseitig, bevor Supabase live geht:** `plans.is_public = true` gibt das komplette `doc` frei, inklusive `geo.lat/lng/label`. Die Client-Warnung reicht nicht, weil jeder mit Anon-Key direkt abfragen kann. Lösung: Spalte `public_doc jsonb`, die beim Freigeben ohne `geo`, Geräte und Fotos befüllt wird, dazu eine `security definer`-View `public_plans(id, title, public_doc)`. Öffentliche SELECT-Policy auf `plans` entfernen. Die Definition von `plans` und den Policies liegt **nicht** im Repo, also zuerst ins Repo holen.
2. **Nachtfenster auf echter GPU abnehmen:** Das Ergebnis wurde nur mit Software-Rendering geprüft. Mit Bloom (`high`/`ultra`) darf das Obergeschoss-Glas nicht ausbrennen, sonst 0,85 → 0,6.
3. **Floating-Toolbar je ausgewähltem Objekt:** mit Text-Labels, ≥44 px, Tastaturpfad. Kein Radialmenü als einziger Weg.
4. **Morph auf echtem Gerät abnehmen** (iOS Safari, Android Chrome): Wechsel 2D→3D→2D mitten im Morph, Nebel/FOV müssen sauber zurückgesetzt sein.
5. **KI-Robo-Map:** Sprachbefehl → strukturierte Aktion → Vorschau auf der Karte → Bestätigung per Tap. Gegen den simulierten Roboter bauen, die Staubi-Bridge bleibt austauschbar.

## Bewusst nicht gemacht (laut Kritik später oder gestrichen)

Echtzeit-GI, Glasbrechung, echte Spiegel, Displacement, Vorhang-Simulation, 8K, WebGPU, Light Mode, eigene Modul-Identitäten. Ein Hero-Assembly per WebGL auf der Landing ist nicht nötig, solange der Film-Hero mit Poster steht (LCP).
