# Übergabe Runde 18 → Runde 19

21.12.2026 · `main` · lokaler Produktionsbuild in `app/dist` · **nicht deployt**. Die letzte dokumentierte Veröffentlichung stammt vom 07.12. Der Stand auf omegaatelier.de wurde in dieser Runde weder verändert noch live überprüft. Veröffentlichung erst nach Nicos ausdrücklichem OK im Chat.

## Was live ginge

- Auf **/** steht die frei drehbare Villa mit Sonnenstand, drei Fassaden, trennbaren Geschossen und eingerichtetem Erdgeschoss. „Haus am Feld“ führt zum Film mit Zeitregler. „Grundriss“ öffnet den interaktiven Bungalow. Die Besucher können Räume wählen, Licht schalten, dem Rundgang auf der Minikarte folgen und den Grundriss mit dem 3D-Bild vergleichen. Die Überschriften, Preiszeilen und mobilen Menüs wurden überarbeitet.
- **/start und Mein Atelier** führen zu Zimmer, ganzer Etage, Vorlage, leerer Zeichnung, Upload, Demo und vorhandenem Entwurf. Die Demo zeigt Plan, Tag und Abend. Sie öffnet in 2D oder direkt in 3D. Der bisherige lokale Plan wird beim Wechsel in einen neuen Entwurf archiviert.
- **Editor** mit vier Arbeitsbereichen für Grundriss, Einrichten, Außenansicht und Smart Home. Die Tätigkeiten bestimmen, welche Werkzeuge neben der Zeichnung oder der Auswahl erscheinen. Maße, Ausrichtung, Sperren, Kopieren und Rückgängig lassen sich direkt am Objekt bedienen. Im 3D-Modell können Möbel vor dem Platzieren gedreht werden. Für geeignete Stücke gibt es über die Auswahl oder die Kamera das Möbelstudio. „Übernehmen“ speichert die Ausführung. Escape oder Verwerfen lässt das Original unverändert.
- Ebenfalls enthalten wären die noch ausstehenden Änderungen aus Runde 15–17 und dem anschließenden UI-Durchgang. Dazu zählen Lageplan und Verkehr, Raumlicht, Fotoplan, Smart Home, Roboterkarte, Simulation und die geschützte HomeRun-Bedienung. Die bisherigen Rollengrenzen und die Bestätigung von Aufträgen gelten weiter. Ein akzeptierter Auftrag wäre noch kein Beleg für eine tatsächliche Fahrt.
- **Betriebsgrenzen** bleiben die produktive Eigentümerprüfung, das Cloudflare-Ticket, die Netzfreigabe und die Erreichbarkeit von Bridge und privater Vorschau auf dem Mac. Auf dem Telefon zeigt localhost auf das Telefon. Für Raumaufträge werden ein passendes Profil mit `room_target` und eine passende Karte benötigt. Keine Live-Anmeldung, keine Gerätebefehle und keine Änderung an den LaunchAgents. Die private Vorschau kann den aktualisierten lokalen Build ausliefern.

## Änderungen und Einstieg in den Code

Der fortgeschriebene Arbeitsplan steht in [RUNDE-18.md](RUNDE-18.md). Der erste Teil bis `181dd9b` hatte Typografie, Wortmarke, Villa und Editorstruktur bereits übernommen. Beim Wiedereinstieg lagen 14 offene Produktdateien vor. Der schmale Header am Ende von `room-hero.css` war vollständig vorhanden. Der lokale ZIP-Export und lose Bildentwürfe blieben unberührt.

- `2974555`, `f6cad8c` · In `PlanWorkspace`, `PlanTools`, `PlanInstruments`, `RoomInspector` und dem 2D-Canvas liegen die Änderungen an Flächen, Beschriftungen, Ausrichtung und Bedienung. Geprüft sind auch zweite Raumecke im Querformat, fehlende Suchtreffer, Abbrechen, Fokus und Neustart nach dem Speichern.
- `8d04d78`, `9bf28ab` · `DetailFurniture` erzeugt geformte Polster, Textilschichten und Keder. Identische Formen werden wiederverwendet. `FinishBench` und `FinishStage` zeigen die echte Geometrie im bestehenden WebGL-Kontext. Stoff-, Leder- oder Holzproben hängen vom Möbeltyp ab. Boden, einzelne Wand und Raum bleiben getrennte Bearbeitungsziele.
- `46f2453`, `2f8872a`, `59a2a72` · `ProjectEntry`, `StartScreen` und `AtelierHome` teilen sich die Entwurfswahl. Die neue Etagenroute lautet `/app/erstellen/etage`. Die Vorschau des letzten Projekts verwendet seine Zeichnung. Die beiden Renderbilder gehören ausschließlich zur Demo.
- `8fe86b4`, `f1272df`, `bcfe8b1` · `RoomHero`, `VillaStudy` und `villa.ts` steuern das Hausmodell, `AtelierHero` und `PlanShowcase` den Film und den Rundgang. Die Planansicht lässt sich sofort wechseln. Die Animation gibt die Kontrolle bei der ersten Eingabe ab. `interaction.css` enthält die gemeinsamen Werte für Schrift, Farben, Abstände, Radien, Schatten und Bewegung. Der Roboterbereich behält seine eigenen Zustandsfarben.
- `0f532fe` · In der normalen hohen Qualitätsstufe der Modellansicht übernimmt SMAA die Kantenglättung, die Umgebungsverdeckung arbeitet mit halber Kantenlänge. `StudioResolution` begrenzt während Kamerabewegungen auf großen Flächen die Pixelzahl. Nach der Bewegung und vor einem Foto kehrt der Renderer zur aktuellen vollen Auflösung zurück. Fotoplan, Außenwelt und die manuell gewählte maximale Qualitätsstufe behalten ihre eigenen Renderpfade.

## Medien und Lizenzen

- Lokal in `app/public/fonts` liegen die variablen WOFF2-Dateien von [Instrument Sans](https://github.com/Instrument/instrument-sans) und [Bodoni Moda Italic](https://github.com/indestructible-type/Bodoni). Beide stehen unter der SIL Open Font License 1.1. Die vollständigen Texte sind als `instrument-sans-OFL.txt` und `bodoni-moda-OFL.txt` dabei. [Inter](https://github.com/rsms/inter) und [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) samt OFL-Dateien bleiben im Paket.
- `app/public/atelier/demo-day.webp` und `demo-evening.webp` wurden lokal aus `createDemoPlan()` in der eigenen Three.js-Ansicht bei 15 und 19 Uhr ohne Bedienoberfläche gerendert. Villa, Vektorsymbole, Planzeichnungen und neue Möbelgeometrie entstehen im Projektcode. Hausbilder, Film, Rundgang und Promo stammen aus dem bestehenden Bestand. Die sechs lokalen GLB-Modelle und PBR-Texturen sind mit ihren [Poly-Haven-Quellen und CC0-Lizenzen](app/public/models/README.md) aufgeführt.

## Prüfstand und Messgrenzen

- Geprüfter Produktstand `f29dea2`. Bei einem Dekodierfehler probiert `useFilmRecovery` einmal das andere Format und bewahrt Zeitposition und Pause. Meldet auch der zweite Decoder einen Fehler, startet „Erneut versuchen“ per Klick oder Tastatur im zuletzt erreichten Kapitel. Das wurde in der Küche nach einem künstlichen ersten und einem realen zweiten Fehler geprüft. Ein Gerät ohne beide Decoder kann nur das Standbild anzeigen.
- In `app/` liefen `npm run typecheck`, `npm run lint`, `npm run build` sowie die Prüfungen `verify:robot`, `verify:homerun`, `verify:robopath`, `verify:atelier`, `verify:assistant`, `verify:site` und `verify:smart-home`. Zusätzlich bestanden `verify:materials`, `verify:textures`, `verify:gi`, `verify:shadow-frustum` und `verify:viewmorph`. Der isolierte Roboter-Test lädt ohne Cloud-Anmeldung. Die Konfiguration für den Produktionsmodus ist lokal vorhanden. Eine echte Anmeldung oder Bestellung wurde nicht ausgeführt.
- Browserläufe über Playwright mit lokalem Chromium und ANGLE Metal auf dem MacBook Air M1 mit 8 GB. Für diesen Lauf wurde der Browserkanal über einen temporären Node-Import auf Chromium gesetzt. `verify-robot-admin.mjs` benötigt die Vite-Quellmodule und lief auf 5265. `verify-public-ui.mjs` startet eine eigene Vorschau. Die übrigen Browserläufe nutzen die gebaute App auf 5264. Zur Reproduktion aus `app/` nach dem Build z. B. `npm run preview -- --host 127.0.0.1 --port 5264 --strictPort` und separat `node scripts/verify-furnishing-browser.mjs http://127.0.0.1:5264 /tmp/oa-orbit --orbit`. Die Browser-Skripte verwenden standardmäßig den Kanal Chrome.
- Die acht Browserläufe (einschließlich der separaten Admin-Prüfung) decken Zeichnung, Einrichtung, Workspace, öffentliche Seiten, Landingpage mit Film, Lageplan, Smart Home und Roboter ab. Zusätzlich wurde die simulierte Roboterkarte mit `robot-map-shots.mjs` in 14 Zuständen aufgenommen. Hauptbreiten 1440, 390 und 320 px, Zeichnung zusätzlich 844 × 390, Prüfung von Kopfzeilen und Werkzeugen bei 17 Breiten. Escape, Tastaturfokus, Pfeile, reduzierte Bewegung, gespeicherter Plan, fehlerhafte Eingaben, Kontextverlust und Rückkehr nach 2D sind Teil der Prüfpunkte.
- Stichprobe der Bildabstände über `requestAnimationFrame` in Millisekunden. Beim Drehen der Wohnung bei 1440 × 900 lag der Median vor der Optimierung bei 32,4 ms. Die isolierten Messungen danach umfassen je 159–184 Intervalle. Die Messung erfasst geplante Browserbilder, keine garantierte Bildrate am Display.

| Ansicht | Fensterbreite | Median | 95. Perzentil |
| --- | --- | ---: | ---: |
| Demo-Wohnung drehen | 1440 px, 1× und 2× | 16,7 | 18,6 |
| Möbelstudio drehen | 1440 px, 1× und 2× | 16,7 | 18,5–18,6 |
| Wohnung und Möbelstudio | 390 px, 1× | 16,7 | 18,6–18,7 |
| Haus am Feld | 1440, 390 und 320 px | 16,6–16,7 | 18,6–18,7 |
| Roboter-Simulation | Desktop und Mobilansicht | 16,7 | 17,7 |
| Lageplan | 1430 und 390 px | 17 | 19 |

- Paketkontrolle von 232 lokalen Dateien durch Bytevergleich zwischen `app/public` und `app/dist`. Darin sind Schriften samt Lizenztexten, Produktbilder, Filme, GLBs, Texturen, Katalog und lokale Bibliotheken enthalten. Das Entwicklungslabor ist absichtlich vom Build ausgeschlossen. Der Service Worker führt 157 Einträge im Precache. Die größte Datei im Paket ist rund 4,5 MiB groß.
- Lokale Prüfbilder unter `/tmp/oa18/before` und `/tmp/oa18/r/ready`, isolierte Messungen unter `/tmp/oa18/r/orbit-final.log`. Die Galerie `/tmp/oa18/Runde-18.html` enthält 63 geprüfte Aufnahmen aus 15 Ansichten in drei Breiten direkt und kann zur Ansicht separat aufbewahrt werden. Diese temporären Dateien sind kein Teil des Produktpakets.

## Offen und Vorschläge für Runde 19

1. **Echte Geräte** · Safari auf iPhone und iPad mit VoiceOver, Pinch auf der Roboterkarte und Geste am Modell prüfen. Die mobilen Chrome-Fenster simulieren die Größe und Touch-Eingabe. Im parallelen Abschlusslauf brauchte der Lageplan 7,85 s am Desktop und 3,19 s im Mobilfenster bis zur Bereitschaft. Ladezeit und Bildrate getrennt untersuchen. MacBook unter Dauerlast, sehr große Etagen und höchste manuelle Grafikstufe separat messen.
2. **3D und Film** · Stuhl- und Tischvarianten mit eigenen Verbindungen und Materialproben ausbauen. Möbelstudio um eine Vorher-Nachher-Ansicht mit den Originalfarben erweitern. Auf mobilen Geräten das Dekodieren nach dem Kapitelsprung bei knappem Speicher untersuchen.
3. **Freigabe** · Erst nach Nicos ausdrücklicher Entscheidung veröffentlichen. Danach die Eigentümerkette im freigegebenen Profil zunächst nur lesend prüfen. Für reale Bewegungsrichtungen ausschließlich eine freigegebene Aufzeichnung auswerten. Kein echter Fahrversuch ohne gesonderte Freigabe. Die offenen Betriebsfragen zu Cloud, Profilen, Tuya und privaten Dateien aus der vorherigen Übergabe bleiben bestehen.

---

## Archiv · Übergabe Runde 17 → Runde 18

Stand 13.12.2026 · Branch `main` · geprüfter Code `8555707` · **nicht deployt**.
Die Produktion vom 07.12. ist laut letzter Übergabe unverändert. Direct Upload bleibt Nicos Entscheidung
im Chat mit Claude. Der gesonderte Deployment-Ordner ist unverändert. Die private
Mac-Vorschau verwendet das neu gebaute `app/dist`. Die Anleitung und die
Betriebsdetails unter „Neu seit 20:20“ weiter unten gelten weiterhin.

### Damaliger Freigabeumfang der Runde 17

- **Besucher** erleben beim Öffnen der Startseite eine kurze Fahrt auf das Haus zu.
  Die Sonne geht unter, in den Zimmern geht das Licht an. Der Einstieg lässt sich
  anhalten, über einen Zeitregler steuern und wiederholen. Wer weniger Bewegung
  eingestellt hat, sieht zuerst das Standbild. Licht und Fassade sind direkt am
  Haus verlinkt. Beim Rundgang zeigt der Grundriss den Standort. „Mein Atelier“ zeigt
  den letzten Grundriss und führt direkt zur Roboterkarte. Auf `/start` kann man
  die eingerichtete Demo in 2D oder 3D öffnen oder mit einem leeren Plan beginnen.
  Dazu kämen alle noch ausstehenden Änderungen aus Runde 15–16b, u. a. der
  Lageplan mit Verkehr, Licht pro Raum und das Roboterstudio mit Simulation.
- **Nico** kann über „Staubis Karte“ die HomeRun-Bridge am Mac öffnen. Das
  bestätigte Eigentümerkonto sieht Start, Pause, Finden, Rückfahrt und Raumwahl.
  Im Studio wird vor dem Senden der Auftrag angezeigt. Bei einer gespeicherten Karte ist
  zusätzlich die Etage zu bestätigen. Eine positive Meldung bestätigt die Übergabe
  an die Bridge. Ob Staubi fährt, zeigt erst der folgende Gerätestatus.
  Andere Konten bekommen die Ansicht mit Erklärung und können die Demo nutzen.
- **Risiken** sind das noch nicht bestätigte Speichern des Cloudflare-Secrets,
  lokaler Netzwerkzugriff im Browser und die aktuelle Freigabe der Bridge. Auch
  bei „Cloud · unterwegs“ müssen Bridge und private Vorschau auf demselben Mac
  erreichbar sein. Auf einem Smartphone ist localhost das Telefon. Raumaufträge
  setzen das Cloud-Profil mit `room_target` und einer passenden Karte voraus.
  Das aktive Geräteprofil und die Produktionskette sind noch ungeprüft.

## Nachtrag zu Runde 17 · Filmische Landingpage

- Das „Haus am Feld“ wechselt im Titelbild in 8,8 Sekunden von 18 bis 21 Uhr.
  Die Kamera fährt vom ursprünglichen Bild aus nach vorn. Die Sonne verschwindet
  hinter dem Dach, Räume und Fassadenbeleuchtung gehen zeitversetzt an. Die
  Lichtstimmung ist für die Startseite inszeniert. Die Uhr zeigt die Zeit der Szene.
  Mit dem Zeitregler lässt sich die Szene anhalten, zurücksetzen oder abspielen.
- `2dd87f5` · Die Kamera projiziert die vorhandene Hausansicht auf ein
  vereinfachtes Modell aus Geschossen, Seitenwänden, Sockel und Feld. Eine
  separate WebGL2-Komponente zeichnet die Beleuchtung. Bei einem Bildwechsel
  muss die Projektion in `houseCamera.ts` und `houseLight.glsl` angepasst werden.
  Das kleine Modul lädt bei sichtbarer Szene. Mit reduzierter Bewegung oder
  Datensparmodus startet es erst nach Klick. Ohne WebGL oder bei Verlust des
  Grafikkontexts bleibt das ursprüngliche Hausbild mit bedienbaren Links erhalten.
- `daecedc`, `7f2dffb` · Beim Rundgang wird die Draufsicht zur Minikarte.
  Kapitel, Standort und Fortschritt folgen dem Videobild. Die Kamera und
  beide Filme pausieren beim Verlassen des Sichtbereichs. Tageszeiten und
  Fassaden sind per Pfeiltasten wählbar. Der automatische Lichtwechsel ist
  abschaltbar. Intro und Filme sind stumm.
- `458abd6` · Neue Browserprüfung aus `app/` mit
  `node scripts/verify-landing-motion.mjs http://127.0.0.1:5216 /tmp/oa-film/check`.
  Sie prüft sichtbare WebGL-Bilder, Zeitregler, Wiederholung, reduzierte
  Bewegung, Rundgang, Kapitelwahl, Tageszeit, Fassade und Ausfall der Grafik.
- `8555707` · Die erste Kameraposition stimmt mit dem Standbild überein.
  Auf hochkant gehaltenen Tablets sitzt der Lichtpunkt neben dem Titel.
  22 Fenstergrößen von 320 bis 2560 px geprüft. Im isolierten Chrome-Lauf mit
  je 120 Bildabständen bei 1440, 390 und 320 px lag der Median bei 16,7 ms,
  das 95. Perzentil bei 16,7 bis 16,8 ms. Keine Konsolen- oder GL-Fehler.
  Bei 810 px zusätzlich ohne WebGL geprüft. Das sind lokale Messungen mit
  simulierten Mobilgrößen. Sie erlauben keine Aussage über die Leistung auf iOS.
- Lokale Vorschauen aus dem Produktionsbuild unter
  `/tmp/oa-film/OmegaAtelier-Desktop.mp4` und `/tmp/oa-film/OmegaAtelier-Mobil.mp4`.
  Die Videos zeigen nur den Einstieg und gehören nicht zum ausgelieferten Paket.
  Für die nächste Runde bleiben echte iOS-/Safari- und VoiceOver-Tests offen.

## Runde 17 im Repo

- `d443eb8`, `9f9455a`, `2fad2f9` · Vorlauf übernommen und erweitert. Die
  gespeicherte Karte wurde **einmal** erfolgreich ohne Zwangsabruf gelesen.
  Nur lokal unter `/tmp/robo-shots/r17/map.json` (0600). Fünf Räume, 1.229
  Wandpixel, Station, 2.159 Punkte der letzten Fahrt. Lange Laserkanten haben
  Vorrang, einzelne Treffer erscheinen flach. Keine Veränderung der Messdaten
  oder Zielkoordinaten. Namensschilder suchen freie Stellen im Raumraster, der
  Stationshinweis zeigt auf den gemeldeten Ladepunkt. Animierter Zoom, zwei
  Finger, Tastatur (+/−, Pfeile, 0), reduzierte Bewegung. `3b8453b` hält die
  fünf Raumschilder auch auf 320 px getrennt. Der Test tippt jedes Schild an
  und prüft die Auswahl. Der Stationszeiger trifft die gemeldete Position
  im simulierten Zustand „An der Station“ mit weniger als einem Pixel Abstand.
- `bb59be3`, `6f5ad84` · Das Studio fordert beim Öffnen keinen Laser-POST an.
  Keine regelmäßigen Kartenabrufe im Ruhezustand. Beim bestätigten Raumauftrag
  prüft der Client die Karte einmal frisch wegen der 30-s-Regel der Bridge.
  Während einer Fahrt kann das sichtbare Studio die Karte alle 30 Sekunden
  ohne erzwungene Aktualisierung abrufen. Die lokale Detailansicht behält ihre eigene
  aktive Laserabfrage. Für Sichttests nur die isolierten Mocks verwenden.
  Bestätigung, veraltete Etage, fehlende Rechte, Ticket, Mac-Vorschau
  und Bridge werden getrennt behandelt. Kein direkter POST als Ausweichweg auf
  der Website. Nur die vorgesehene lokale Standard-Bridge ist dort steuerbar.
  Die private Vorschau meldet bei Ablehnung und fehlender Erreichbarkeit
  jeweils HTTP 502. In beiden Fällen deshalb „Keine Bestätigung“ und kein automatischer
  zweiter Versuch. `f6989f7` lässt beim Start mit ausgeschalteter Bridge die
  Steuerleiste sichtbar. „Neu verbinden“ und „Karte aktualisieren“ helfen bei
  Ausfall oder geänderter Karte. Erfolgsanzeige nur bei `ok: true`. Die
  Station wird auch bei gleichbleibender Kartenrevision aktualisiert.
  `app/server`, `app/functions`, `bridge` und LaunchAgents unverändert.
- `b964d12`, `43ce2ef`, `ad41697` · Aufgeräumter Einstieg und Vorschau aus dem
  tatsächlichen Grundriss als SVG. Die Demo erhält eine eigene Entwurfs-ID.
  Das Video wird erst bei Bedarf geladen. Tastensteuerung und Wischen im Hero,
  benannte Bildpunkte, Titelbild bis zum Abspielen, keine automatische Wiedergabe
  bei reduzierter Bewegung. `6bc2cd7` speichert neue Entwürfe direkt vor
  dem Wechsel zum Editor. Auch sofortiges Neuladen ist damit abgedeckt.

## Prüfungen und Betrieb

- Prüfbefehle in `app/` · `npm run typecheck`, `npm run lint`, `npm run verify:robot`,
  `npm run verify:homerun`, `npm run verify:robopath`, `npm run verify:assistant`,
  `npm run verify:atelier`, `npm run verify:smart-home`, `npm run verify:site` und
  `npm run build` sind grün. Die isolierten SSR-Tests verwenden keine
  Supabase-Anmeldung. Der Hinweis auf fehlende Werte betrifft nur diese Tests.
- Im Produktionsbundle ist die lokale Anmeldekonfiguration enthalten. 501
  Dateien in `dist`. Alle 7 Modelle, 32 Texturen und beide Filmformate samt
  Titelbild stimmen bytegenau mit `public` überein. Ausgeschlossene Stadtmodelle
  bleiben draußen. In einer lokalen Vorschau des Builds mit blockiertem externem
  Netzwerk wurden Landingpage, Roboterdemo, Start und „Sofort in 3D“ bei
  390 × 844 ohne Konsolen- oder GL-Fehler geprüft. Kein echter Login.
- Vite mit `npm run dev -- --host 127.0.0.1 --port 5216 --strictPort`. Browserläufe
  per `node scripts/<skript>.mjs http://127.0.0.1:5216 /tmp/robo-shots/r17/<lauf>`.
  Skripte `verify-robot-browser`, `verify-robot-admin`, `robot-map-shots`,
  `verify-workspace-browser`, `verify-smart-home-browser`, `verify-site-browser`.
  Die optionale Variable `ROBOT_MAP_FILE=/tmp/robo-shots/r17/map.json` vor
  `robot-map-shots` spielt die gespeicherte Antwort wieder ein, solange sie noch
  existiert. Status und Befehle sind Attrappen. Ohne Variable rein synthetisch.
  Private Screenshots unter `/tmp/robo-shots/r17/` belassen, nie veröffentlichen.
  Vorher in `before/`, Karten und Produktionsvorschau in `release/`, Start und
  Entwürfe in `finish/`, Wohnmodi in `smart/` und WebGL in `gl/`.
- `verify-robot-admin` öffnet den Link aus „Mein Atelier“ und der privaten
  Ansicht (`/saugroboter?live&plan=geraet`). Konto, Ticketstelle und private
  Vorschau sind im Browser simuliert. Netzwerkzugriffe beschränken sich
  auf den lokalen Vite-Server. Geprüft sind Gast, Eigentümer, sechs Fehlerfälle, Abbruch,
  ausstehende Bestätigung, Bridge aus und wieder an, vier Gerätebefehle und
  ein Raumauftrag mit Raum-ID 0. Zusätzlich Start, Pause, Finden und Rückfahrt
  in Chrome mit `node scripts/homerun-mock.mjs 8797` samt Statusstrom geprüft.
  Die Attrappe wurde danach beendet. Keine echten Befehle, kein zweiter
  Kartenabruf bei Staubi. Keine Änderungen an den Hintergrunddiensten.
- Chrome auf Apple M1 hat Lageplan, Innenraum, Rundgang, Wiederherstellung und
  Rückkehr zu 2D geprüft. Keine schwarzen Messbilder, keine GL-Fehler. Im
  Lageplan 17 ms Median und p95 auf Desktop und bei 390 px. Die vier Wohnmodi,
  Dimmen und Etagenwechsel sind in vier Fenstergrößen geprüft. Im letzten
  Lauf der Roboterdemo lagen die Bildabstände bei 16,7 ms im Median und
  16,8 ms bei p95 (120 Bilder je Ansicht bei 1440 und 390 px). Diese Messung gilt für die
  lokale Simulation. Start und Entwürfe bei 1440, 390 und 320 px grün.
  Einzelne frühe Chrome-Läufe wurden unterbrochen, die Wiederholungen und
  der abschließende Durchlauf waren erfolgreich.

## Offen und Vorschläge für Runde 18

1. Nur nach Freigabe von Nico den aktuell geprüften Stand bereitstellen. Erstes
   Live-Signal danach nur lesend im Admin-Profil über „Status abrufen“
   (`robot-state`). Ein echter Auftrag braucht gesondertes OK. Falls der
   Mac-Status ausbleibt, Ticket, private Vorschau und Bridge getrennt prüfen.
2. Live-Richtung bleibt unbekannt. Für die nächste Sichtprüfung eine freigegebene
   Aufzeichnung einer laufenden Fahrt verwenden. Keine Fahrtrichtung erfinden.
   Auf iPhone/Safari Pinch und Einhandbedienung auf echter Hardware testen.
   Die Tastatur und zugängliche Namen wurden im Browser geprüft. Ein manueller
   VoiceOver-Durchgang steht aus.
3. Fehlende private Wohnungsdateien, Fotos und SwitchBot-Zugang bleiben lokal
   einzurichten. Tuya-Kontingent und Ablauf des IoT-Core-Testmonats im Blick behalten.

---

## Archiv · Übergabe Runde 16b → Runde 17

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

## Ursprünglicher Auftrag für Runde 17 (Archiv)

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
