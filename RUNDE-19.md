# OmegaAtelier · Runde 19

21.12.2026 · main · Basis 30a5793. Ziel ist eine zusammenhängende Architekturpublikation mit einem präzisen Zeichenplatz. Das Modell, der gezeichnete Raum und die Materialprobe sollen den Wechsel der Tätigkeit zeigen. Auf dem Telefon entscheiden die verfügbare Fläche und die Bedienung mit dem Daumen über die Anordnung.

## Reihenfolge und Abnahme

### A · P0 · Ausgangspunkt und Schutz des Bestands
- [x] HANDOFF einschließlich Archiv, RUNDE-18, README und Verlauf ab Runde 17 lesen. Zwischen Film-Nachtrag 2f8117b und 30a5793 liegen Atelier, vier Bereiche, Villa, Möbelstudio und die Korrekturen für Mobil, Decoder und Retina. Keine vorgemerkten oder geänderten Produktquellen. OmegaAtelier.zip (108 MB) und drei lose PNG-Entwürfe sind lokale Exporte und bleiben unberührt.
- [x] Vite lokal starten, Produktionsvorschau getrennt halten. Referenzbilder von Landingpage, Start, Atelier, leerer und eingerichteter Zeichnung, Modell und Stoffprobe auf Desktop und Telefon ansehen. Basisläufe protokollieren. Kein Zugriff auf Geräte, private Konfiguration oder Dienste. In Tests nur synthetische Antworten, Netzwerk abfangen, keine Veröffentlichung.

### B · P1 · Editor als Zeichenplatz, höchste Produktpriorität
- [x] Vier Tätigkeiten behalten, Bedienorte neu aufteilen. Projekt und Verlauf, Wechsel der Tätigkeit, Werkzeug und Eigenschaften erkennbar trennen. Den bisherigen Stapel kleiner schwebender Leisten auflösen. Ein ruhiger Rand für Werkzeuge und Informationen am Desktop, kompakte Bedienung unten auf dem Telefon. Aktive Ebene und Zustand müssen ablesbar sein. Gemeinsame Werte für Papier, Tinte, Akzent, Schrift, Abstände, Kanten, Tiefe und Bewegung. Eigene Zeichnungen für die Auswahl.
- [x] 2D durch eine neue fachliche Ansicht und präzise Navigation aufwerten. Große Pläne auch auf dem Telefon sinnvoll untersuchen können. Leerzustand führt in die erste Handlung. Kontextmenü, Auswahl, Zahlen, Material, Suche ohne Treffer, Lade- und Fehlerauswege prüfen. Keine doppelte Befehlsauslösung über Tastatur. Rückgängig und Escape behalten.
- Abnahme über drawing, workspace und eigene Browserproben. Zeichnen, Maße, Abbruch, Auswahl, Persistenz, Wechsel der Ansicht und Fokus. Bilder bei 1440 × 900, 390 × 844, 320 px und im kurzen Querformat. Keine Kollision mit Zoom, Maßstab, Assistent oder Gerätewerkzeugen.

### C · P1 · Einrichtung, Material, Licht und Kamera
- [x] Konstruktion von Stuhl und Tisch in Nahsicht überarbeiten, gebogene Übergänge und echte Verbindungen. Gemeinsam genutzte Geometrie, Kosten im Überblick begrenzen. Auswahl weiterer Möbel und typgerechte Bemusterung. Original und Probe im selben Blickwinkel vergleichen, Verwerfen darf keine Änderung hinterlassen.
- [x] Kameraführung und Tageslicht direkt an der Szene bedienbar machen. Zwischen Modell, Rundgang, Außenansicht und Smart Home ohne Verlust des Plans wechseln. Laden, Grafikverlust und Rückweg in 2D prüfen.
- Abnahme über furnishing inkl. --orbit, site, smart-home und neue Interaktionen. Detailbilder vor/nach, Drehen, Abbrechen, Übernehmen, Lichtwechsel, Platzieren und Undo. Median und p95 der Bildabstände getrennt von Ladezeit erfassen. Ziel 16,7 ms auf diesem M1, auch bei hoher Pixeldichte. Keine zweite dauerhaft laufende Szene.

### D · P1 · Erste zehn Sekunden, /start und Mein Atelier
- [x] Zimmer und Etage mit räumlich nachvollziehbarer Vorbereitung statt austauschbarer Auswahlflächen. Demo, leerer Plan, Upload, Vorlagen und Wiederaufnahme früh erreichbar. Erste Entscheidung in die Zeichnung mitnehmen. Beim Start mit vorhandenem Plan echte Vorschau erhalten. Atelier als Projektübersicht mit eigener Hierarchie und aufgeräumter Vorlagenwahl gestalten.
- Abnahme über workspace, public-ui und echte Klickwege bei 320, 390 und 1440 px, heller und dunkler Modus. Deutsche Maße, ungültige Werte, Vorlagenfilter, Tastatur, Zurück, Neuladen und archivierter Entwurf. Keine privaten Daten im Bild.

### E · P1 · Öffentliche Architektur und Film
- [x] Erster Blick mit großem Architekturmotiv und eigenständigem Schriftsatz. Film „Haus am Feld“, Zeitregler, Villa mit Geschossen und Materialien, Bungalow, Vergleich und Rundgang als zusammenhängende Folge inszenieren. Navigation, Übergänge, Preis- und Schlussabschnitt bis hinunter auf 320 px. Vorhandene Produktwege erhalten.
- [x] Bewegungen auf Eingabe abstimmen. Druck, Fokus, Werkzeug- und Seitenwechsel, Kamerafahrten, sichtbares Laden. Verdeckte Inhalte pausieren. Reduzierte Bewegung ohne erzwungenes Intro. Keine neue Schrift oder Fremdgrafik ohne Produktlizenz.
- Abnahme per landing-motion und public-ui. Uhr, Pause, Replay, Kapitel, Decoderwechsel und Wiederholen, Wischen, Fokus, WebGL-Ausfall und statisches Bild. Hero und alle Abschnitte im Vergleich prüfen. Horizontale Überstände, Kontrast, Film und Zeitachse auf schmalen Geräten gesondert kontrollieren.

### F · P0 · Laufende Kontrolle und Übergabe
- [ ] Nach jedem größeren integrierten Stand aus app/ npm run typecheck, lint, verify:robot, verify:homerun, verify:robopath, build. Browserläufe drawing, furnishing, workspace, landing-motion, public-ui, site, smart-home, robot und robot-admin mit isolierten Daten. Jeweils Bilder ansehen, Konsolen- und Grafikfehler untersuchen. Zusätzlich zum Abschluss verify:atelier, assistant, site, smart-home, materials, textures, gi, shadow-frustum, viewmorph und synthetische Roboterkarte.
- [ ] Build und Medien byteweise abgleichen. Messgrenzen, ausstehende Safari-/VoiceOver- und echte Hardwaretests, Quellen, Risiken und „Was live ginge“ in HANDOFF. Kleine Commits mit Diff-Prüfung, vor jedem Push git pull --rebase. Kein Force-Push, keine Änderungen an LaunchAgents oder echter Bridge, kein Deployment.

## Verlauf

- Planung abgeschlossen. Referenzbilder der letzten Übergabe zeigen sieben konkurrierende Bediengruppen im Modell, sehr kleine Raumziele auf dem Telefon und eine fast identische Demo auf Start und Atelier. Zuerst reproduzieren, danach B → C → D → E. F begleitet alle Etappen.

- A · Vite lokal auf 5365, Produktionsvorschau auf 5364. Basis 30a5793 in /tmp/oa19/before. Typen, Lint, Build, Roboter und Zeichnung, Einrichtung, Workspace, Film und Lageplan bestanden. In der Demo ist die Wohnung im Telefonfenster nur zu 26 % vergrößert.
- B · Raumregister mit echter Grundfläche, eigener Außenfläche, Möblierung, Etagenwahl, Tastatur und unterbrechbarer Fahrt. Auf dem Telefon über das Plansymbol. Desktop mit festem Zeichentisch und Werkzeugreihe. Objektmenü mit Name und direkter Positionssperre. Prüfungen und Sichtvergleich in /tmp/oa19/desk. Der nächste Lauf enthält die Details der Übersicht und die 3D-Werkstatt.

- C · a2ccac6, 97fdec7. Gebogene Schale, gepolsterte Auflage, Streben und Messing, Tisch ohne schwebende Leuchte in der Nahansicht. Die Probe behält ihren Kamerawinkel beim Umschalten. Lichtverlauf von 5 bis 23 Uhr. Unter /tmp/oa19/scene alle 15 Schritte grün. Die erste Nahaufnahme schnitt einen Fuß ab. Abstand und Blickrichtung korrigiert, Ergebnis unter entry/furnishing-browser.
- D · 486d748, e1e3560. Axonometrische Raumwahl, Atelier mit drei begehbaren Beispielen, Vorlagen mit Ebenenwahl und Möbeloption, neue Demobilder aus dem Renderer. Beim parallelen Test unter entry wurden GLB-Texturen noch beim Verlassen des Fotoplans dekodiert. Bei isolierter Wiederholung des gleichen Pakets auf 5366 alle drei Breiten grün (trace.log). Der Fotoplan zeichnet nun direkt die lokalen Geometrien. Auch in 3D verwenden bemusterte Stücke ihre veränderbaren Bauteile. Den alten Filmtest mit passendem Titel-Selektor gegen die alte Kopie wiederholt, alle Größen und Ausfälle bestanden. Am neuen Hero wird die Hauptüberschrift als h1 geprüft.
- E · Film an erster Stelle, Fassadenzeichnung auf die erste Kameraposition abgestimmt. Villa mit eigenem Abschnitt, Rundgang mit frei ansteuerbarer Zeitspur. Im ersten Lauf unter /tmp/oa19/web geriet der Schalter bei 721 px in den Titelbereich. Titelbreite und Zuschnitt angepasst und beide Überschriften in den Tests nachgezogen. Den Zeitablauf bei Smart Home isoliert erfolgreich wiederholt. Neuer Stand 622ba06, 38438f5, 9372aec. In release sind Film inkl. Ausfall und der Weg von der Startseite bis zum Editor bei 1440, 390 und 320 px bestanden. 13 Breiten von 320 bis 1440 px für die 3D-Bedienung zusätzlich vermessen.

- Nach Sichtprüfung ergänzend in C · Die bisherigen Farbfelder im Materialdialog geben Maserung und Gefüge nur unzureichend wieder. Muster aus den lokalen Texturquellen, vergrößerte Ansicht, Bezug zum Raum, eindeutige Auswahl auch bei alten Plänen. Prüfen über Tastatur, Schließen ohne Änderung, Auswählen und Wiederöffnen in 3D, Bilder bei 320/390/1440. In E den zweiten WebGL-Kontext erst in der Nähe des Sichtbereichs öffnen und das Laden der Villa prüfen. F danach vollständig wiederholen.
