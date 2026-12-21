# OmegaAtelier · Runde 18

21.12.2026 · main · Ausgangspunkt 014ff29 mit offenem App-Arbeitsbaum. Status und Prüfergebnisse werden hier fortgeschrieben.

## Arbeitsplan und Abhängigkeiten

Zuerst den unveröffentlichten App-Stand reproduzieren. Seit dem Film-Nachtrag 2f8117b sind 75ba783, f9ceea6, 1a4b9d2, 68e9171 und 014ff29 auf main. Der offene Stand verändert zusätzlich alle drei Einstiege, die Zeichnung, das Einrichten und das öffentliche Erscheinungsbild. Der lokale ZIP-Export und lose Bildentwürfe gehören nicht zum Produkt.

**A · Ausgangspunkt (P0)**
Vor jeder Codeänderung die offenen Pfade mit lokalem Chrome reproduzieren. Arbeitsbaum und Abhängigkeiten einschließlich neuer Dateien und Schriften getrennt nach Funktion erfassen. Defekte des Ausgangsstands nachstellen, korrigieren und die zusammengehörigen Teile in kleinen Commits sichern. Die Prüfung umfasst auch die realen Klickpfade, weil geänderte Tests allein den Funktionsumfang von Runde 17 nicht belegen.

**B · Gemeinsame Gestaltung und Editor (P1)**
Schrift, Materialfarben, Hierarchie, Abstände, Radien, Lichtkanten, Schatten und Bewegung einmal festlegen. Technische Größen als lesbare Maßangaben gestalten. In der Zeichnung die Fläche von Werkzeugen, Auswahl und Eigenschaftsbearbeitung trennen. Art und Maß des bearbeiteten Objekts sichtbar machen. Platzierung, Werkzeugwechsel, Fokus und Abbruch müssen mit Zeiger und Tastatur dieselben Ergebnisse liefern. Auf schmalen Geräten nachmessen, ob der Plan bedienbar bleibt. Leerer und fehlerhafter Zustand bieten einen nächsten Schritt.

**C · Szene und Licht (P1, parallel zu B ab gesicherter Basis)**
Anhand der Demo Proportionen, Oberflächendetail und Nahaufnahmen bewerten. Gemeinsam genutzte Geometrie und begrenzte Zeichenarbeit für den Überblick. Präzise Kameraziele, Lichtwechsel und visuelle Rückmeldung beim Einrichten. Geometrie und Platzierung unabhängig vom Bild prüfen, danach reale WebGL-Bilder, Ausfall, Rundgang und Bildabstände kontrollieren.

**D · Atelier und erster Entwurf (P1, parallel zu B)**
Einen ersten Entwurf in wenigen Entscheidungen erreichbar machen. Aussagekräftige Vorschau und echte Maße begleiten die Wahl von Zimmer oder Etage. Vorlage, leerer Plan, Demo, Import, Rückkehr und letzter lokaler Plan müssen erreichbar bleiben. Deutsche Dezimalwerte, ungültige Eingaben, Suche, Tastatur und Speichern durch Neuladen prüfen.

**E · Öffentliche Seite (P1, parallel zu B)**
Architektur und Film bestimmen die Bildkomposition. Einstieg, Zeitachse und Rundgang als zusammenhängende Geschichte gestalten, Gestaltung bis zum letzten Abschnitt weiterführen. Doppelungen, verdeckte Bildziele und konkurrierende Animationen vermeiden. Interaktionen und Lesbarkeit bei 320, 390 und 1440 px, bei abgeschalteter Bewegung und ohne Grafikbeschleunigung prüfen.

**F · Integration (P0, nach B–E)**
Nach den großen Integrationsschritten die unter 7 genannten Prüfungen und Browserwege wiederholen. Keine realen Geräte in den Tests. Aus dem gebauten Paket Stichproben auf Desktop, Telefon und kurzen Displays, im dunklen und hellen Modus, plus quantitative Bildabstände. Messergebnisse von Hardwarezusagen trennen. Vor Push nur geprüfte Pfade, Rebase und Abgleich mit origin/main. Abschließende Übergabe mit Herkunft der Medien, offenen Risiken und konkretem Umfang des möglichen Releases.

## Protokoll

- Planung abgeschlossen. Die Aufgaben 1 bis 7 unten sind die Abnahmeliste. Der erste Prüfpunkt ist der unveränderte offene App-Stand.
- Plan wiederaufgenommen und mit dem Arbeitsbaum abgeglichen. Reihenfolge A → B und C → D und E → F. Zuerst die Browserwege mit isoliertem Chrome prüfen, dann die Ausgangsarbeit nach Funktionsbereichen sichern. Zusätzliche Abnahme für kurze Fenster, überlappende Bedienleisten, Fokus nach dem Schließen und falsche Raumzuordnung. Konsole, WebGL und Bildabstände getrennt auswerten.
- Ausgangsstand unter /tmp/oa18/before aufgenommen. Typen, Lint, acht Fachprüfungen, Build und öffentliche Seiten grün. Getrennte Commits für Schriften, Villa, Atelier, Szene und Werkzeuge. Parkplatz auf der Modellplatte und CSS für die Überschrift korrigiert. Ältere Lageplan-Testnamen angepasst. Zwei Chrome-Abbrüche und einen fehlgeschlagenen Tablet-Test isoliert.

## Reihenfolge, Abnahme und Nachweise

1. **P0 · Bestand isolieren und sichern** — gesichert und geprüft
   - Übergabe und Historie ab 17fcf9c gelesen. Offene Arbeit nach Abhängigkeiten prüfen, alle benötigten Quellen inkl. OFL erfassen. ZIP, ungenutzte Bilder und lokale Daten bleiben außen vor.
   - Abnahme durch Start des lokalen Vite-Servers, Sichtung von Vorher-Bildern für Desktop und Telefon, statische Prüfungen, Browserwege und Build. Übernommene Arbeit in zusammenhängenden Commits sichern.
2. **P1 · Gestaltung und Bedienung** — geprüft
   - Ein gemeinsames System für Schrift, Abstände, Kontrast, Kanten, Ebenen und zeitlich abgestimmte Übergänge. Architektonische Zeichnungen, Materialproben und echte Projektdaten prägen die Bedienung.
   - Abnahme an hellen und dunklen Flächen, mit Hover, Druck, Tastaturfokus, reduziertem Bewegungsumfang und kleinen Touchscreens. Keine Schleifen außerhalb sichtbarer Bereiche.
3. **P1 · Editor und 2D** — geprüft
   - Arbeitsfläche priorisieren, Modi und Werkzeuge entflechten, gebündelte Aktionen direkt an der Auswahl, klare Navigation zwischen Plan, Einrichtung, Ansicht und Haustechnik. Leer-, Lade- und Fehlerzustände mit Ausweg. Platz für kurze und schmale Displays.
   - Abnahme durch Zeichnen, Auswählen, Kontextaktionen, Abbruch, Rückgängig, Bibliothek, Wechsel zwischen 2D und 3D sowie Neuladen. Überlagerungen, Pfeiltasten, Escape und Fokus prüfen.
4. **P1 · 3D, Einrichtung und Licht** — geprüft
   - Detailgeometrie und Oberflächen für nahe Perspektiven, begrenzte Kosten in großen Modellen, kontrollierbare Kamerafahrten, präzises Platzieren. Material- und Lichtwahl mit sichtbarem Ziel.
   - Abnahme durch Nahbilder, Tageszeit- und Materialwechsel, Tastaturplatzierung, Abbruch, Rundgang, Lageplan, WebGL-Ausfall und Messung der Bildabstände. Ziel 16,7 ms bei 60 Hz. Einschränkungen protokollieren.
5. **P1 · Mein Atelier und /start** — geprüft
   - In den ersten Sekunden klar zu Zimmer, Etage, Vorlage, leerer Zeichnung, Demo und letztem Entwurf. Aussagekräftige maßstäbliche Vorschauen und geführte Übergänge.
   - Abnahme von Desktop bis 320 px anhand der echten Pfade einschließlich Suche ohne Ergebnis, Rückkehr, Speichern, Tastatur und Wiederaufnahme.
6. **P1 · Landingpage und Film** — geprüft
   - Film, Regler, Rundgang und interaktive Architektur aufeinander abstimmen. Typografische Hierarchie, eigene Navigation und Übergänge bis zum Seitenende.
   - Abnahme mit sichtbaren WebGL-Bildern, Pause, Replay, Kapiteln, Fassade, Sonnenstand, Tastatur, reduziertem Modus, Grafik-Fallback und Sichtprüfung auf Desktop und Mobilgeräten.
7. **P0 · Integration und Freigabevorbereitung** — geprüft
   - Nach jedem größeren integrierten Schritt in app/ typecheck, lint, verify:robot, verify:homerun, verify:robopath, Browserprüfungen und build. Zusätzlich Atelier, Assistenz, Smart Home, Lageplan und Produktionsvorschau. Nur isolierte Browser mit synthetischen Roboterdaten. Keine Gerätebefehle, kein Deployment, keine Dienständerungen.
   - Abnahme durch Nachher-Bilder, Vergleich mit Vorher, Prüfung von Konsolen- und Grafikfehlern, Medien und Schriften, git diff --check und synchrones main. Vor jedem Push git pull --rebase. HANDOFF mit Quellen, Risiken, „Was live ginge“ und Runde 19 abschließen.

## Fortsetzung ab 181dd9b · 21.12., nach dem Abbruch

Die obigen Abnahmekriterien gelten weiter. Jeder größere Stand durchläuft die Prüfungen aus 7, dazu verify:atelier, verify:assistant, verify:smart-home, verify:site und die isolierten Browserläufe für Zeichnung, Workspace, Smart Home, Roboter mit Admin-Attrappe, Lageplan, Film und öffentliche Oberfläche. Vorher und Nachher in /tmp/oa18, keine privaten Dateien versionieren. Fehler zuerst am echten Klickweg reproduzieren. Vor jedem Push Rebase, keine Veröffentlichung.

- [x] **P0 / 1** · HANDOFF vollständig gelesen, Verlauf ab 17fcf9c und Diff geprüft. 12 geänderte Produktdateien und 2 neue Quellen, außerdem lokaler Export und Entwürfe. Der letzte Header-Block liegt vollständig vor. Alte Fehlprotokolle für 844 × 390, 320 px und Kameraleiste erneut prüfen.
- [x] **P1 / 2–3 · zuerst** · Zeichen- und Ebenenlogik, Beschriftungen, Tastaturkonflikte, Auswahl und leere Ebene prüfen. Kurze Fenster, Fokus und Dialoge im Screenshot prüfen, Zeichentest samt Rückgängig bis zum zweiten Raum grün. Schmale Kopfzeile separat kontrollieren. Danach Bestand in funktionalen Commits sichern.
- [x] **P1 / 4** · Kameraleisten und Platzierung auf kurzen Displays freihalten. Reale Nahbilder der Demo als Grundlage für konstruktive Details und Materialwahl. Akzeptiert, wenn Platzieren, Drehen, Abbrechen, Material, Tageszeit und Kamerarückkehr mit und ohne Bewegung funktionieren. WebGL, Lageplan und Leistung quantifizieren.
- [x] **P1 / 5** · Start, Atelier und Entwurfswahl anhand der Bilder schärfen. Erreichbarkeit von Demo, Vorlagen, Import und Wiederaufnahme bis 320 px, Tab-Reihenfolge, Kontrast, Fehleingaben und lokale Persistenz im Browser prüfen.
- [x] **P1 / 6** · Villa, Film, Zeit und Rundgang als eine Abfolge prüfen. Übergang, sichtbare Bildziele, Typografie, mobiles Layout und Bewegungsreduktion bis zum Abschluss gestalten. Abnahme per Interaktion, Grafik-Ausfall, Sichtvergleich und Frame-Messung.
- [x] **P0 / 7** · Abschließender Produktionsbuild mit lokalen Medien, Browserproben, Fehler- und Lizenzkontrolle. HANDOFF mit konkreter Release-Liste, Messgrenzen und Folgearbeiten aktualisieren. Remote-Stand abgleichen.

- 2974555, f6cad8c · Vier Zeichengrößen inkl. Querformat, Maßdialog, Platzierung, Abbruch, Fokus und Rückgängig geprüft. 2D-Screenshots unter /tmp/oa18/r/twoD/drawing-browser. Typen, Lint, acht Fachprüfungen, Build grün. Vite meldete nach parallelen SSR-Tests 504 beim dynamischen Import. Weitere Browserläufe deshalb am Build auf 5264.
- 3D · Kamera → Möbelstudio verwendet den Editor-Kontext. Stoff und Holz werden erst beim Übernehmen gespeichert. Keder und wiederverwendete Polstergeometrien, Einzelwand getrennt vom Raum. 1440, 390 und 320 px mit Stoffwahl, Verwerfen, Bett, Abend, Platzierung und Undo im neuen verify-furnishing-browser geprüft. Mobil sind Nordansicht und Rückkehr wieder erreichbar. Der Admin-Test benötigt Vite-Quellmodule und lief mit eigenem Cache auf 5265. Rundgang spielte bei einzelnen Wiederholungen mobil nicht ab, separater Nachtest bei 390 und 320 erfolgreich. Strang 6 bekommt einen Wiederholungsweg.
- 46f2453 · Direktwahl Zimmer oder Etage, neue Etagenroute, Vorlagen und Import. Demo bei Tag und am Abend aus dem eigenen Renderer, abwechselnd mit der Vektorzeichnung. Vergleich unter /tmp/oa18/r/entry. Die Ursache des Filmabbruchs ist ein sporadischer Dekodierfehler nach erfolgreichem WebM-Abruf. Wechsel auf MP4 mit einmaligem Ausweichformat und manuellem Wiederholen.

- 2f8872a, 8fe86b4, f1272df · Überstand beim Wechsel vom Desktop zum Telefon behoben. Villa mit freigelegtem Erdgeschoss, Dach und Inneneinrichtung, Einstieg über /start, Hausfilm und Grundriss, Vergleich mit Direktwahl, Tarifkontraste. Screenshots unter /tmp/oa18/r/web-before und web-after sowie final/landing-motion. Simulierter Decoderfehler nach dem Kapitelsprung behält die Pause und setzt im zweiten Format in der Küche fort. Hero bei 1440, 390 und 320 px jeweils 16,7 ms Median, p95 17,6–17,7 ms. Fallback auf Standbild bei fehlendem WebGL und Kontextverlust geprüft.
- Integration · In app/dist alle 232 Dateien aus Schriften, Produktbildern, Modell-, Textur-, Katalog-, Promo- und Vendor-Verzeichnissen mit ihren Quellen verglichen. Das interne Landing-Labor ist wie in vite.config.ts vorgesehen ausgeschlossen. Noch offen sind die isolierten Bewegungsmessungen im Editor, die Abschlussprüfung nach dem Feinschliff und die Übergabe.

- 59a2a72, bcfe8b1 · Einheitliche Wortmarke und direkt bedienbarer Planvergleich, auch bei laufendem Intro. Die Leisten und Einstiege auf / und /start bei 17 Breiten von 320 bis 1440 px ohne Überstand geprüft. Keine geänderten Tarifdaten.
- 0f532fe · Messung per verify-furnishing-browser.mjs mit --orbit auf dem M1. Die volle Wohnung benötigte vor der Optimierung beim Drehen 32,4 ms im Median. Mit SMAA, angepasster Verdeckung und vorübergehend kleinerem Bildpuffer bei hoher Pixeldichte erreichen Modell und Möbelstudio 16,7 ms Median bei 390 und 1440 px, auch bei doppelter Pixeldichte auf dem Desktop. Der Puffer kehrt nach dem Drehen von 1385 auf 2880 px Breite zurück. Messergebnisse in /tmp/oa18/r/orbit-final.log.
- f29dea2 · Im Belastungstest schlug der WebM-Decoder nach absichtlich ausgelöstem Fehler im ersten Format ebenfalls fehl. Auch „Erneut versuchen“ nimmt jetzt das Kapitel wieder auf. Mit realem Zweitfehler und Tastatur im Produktionsbuild geprüft. Material, Texturen, Himmel, Schatten und Kamerabahn separat grün.

## Abschluss · 21.12.2026

- Produktstand `f29dea2`, Kontrolle unter `/tmp/oa18/r/ready`. 19 erfolgreiche Schritte aus Typprüfung, Lint, Build, acht Fachprüfungen und acht Browserläufen einschließlich Admin-Attrappe. Die zusätzliche isolierte Roboterprüfung lieferte 14 Bilder ohne gemeldeten Fehler. Für alle Geräteinteraktionen wurden ausschließlich Attrappen verwendet. Fünf ergänzende 3D-Prüfungen ebenfalls erfolgreich.
- Produktionspaket und 232 statische Dateien verglichen. Auflösung vor und nach Kamerabewegungen kontrolliert. Die lokale Galerie `/tmp/oa18/Runde-18.html` wurde über alle 15 Ansichten und drei Breiten bedient. Alle 63 Bilder dekodiert, keine gemeldeten Fehler.
- Grenzen der Messungen und offene reale Gerätetests in [HANDOFF.md](HANDOFF.md). Kein Deployment. Keine Änderungen an den LaunchAgents oder Geräteprofilen. Der private Vorschauprozess kann den neuen lokalen Build ausliefern.
