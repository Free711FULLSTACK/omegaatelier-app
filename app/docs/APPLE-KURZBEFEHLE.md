# Apple Kurzbefehle in Omega Atelier

Die Einrichtung liegt unter `/app/kurzbefehle`. Die Downloads enthalten von Apples macOS-Werkzeug signierte Kurzbefehle für Atelier, Projekte, Wohnung, Geräte und ein Auswahlmenü für die Aktionstaste. Der bestehende JSON-Geräteexport ist als Geräterezept separat verfügbar.

## iPhone und Aktionstaste

Die Datei in Apple Kurzbefehle öffnen, Aktionen prüfen und hinzufügen. Auf einem unterstützten iPhone unter Einstellungen → Aktionstaste → Kurzbefehl den importierten „Omega Action Button“ wählen. Siri startet einen Kurzbefehl anhand seines Namens. Für NFC, Tageszeit oder Fokus unter Kurzbefehle → Automation den verfügbaren Auslöser und „Kurzbefehl ausführen“ auswählen. Die Anforderungen an Entsperrung und Bestätigung hängen vom iOS-Auslöser ab.

Der zusätzliche Download „Omega Roboterstatus“ verwendet diese API bereits. Die Importfrage nimmt den persönlichen Zugang auf. Der Schlüssel ist nicht in der öffentlichen Datei enthalten. Nach der Einrichtung den persönlichen Kurzbefehl nicht weitergeben.

## Zugriff auf die Geräte-API

Im bestätigten Eigentümerkonto eine Bezeichnung und die benötigten Aktionen auswählen. Der erzeugte Zugang wird einmal angezeigt und gilt 90 Tage. Omega speichert dessen SHA-256-Hash. Der Klartext gehört in den privaten Apple-Kurzbefehl. Über „Widerrufen“ lässt sich der Zugang deaktivieren. Berechtigungen werden bei jedem Auftrag geprüft.

In Apple Kurzbefehle folgende Aktionen einrichten.

1. GET `https://omegaatelier.de/api/shortcuts/v1/request-id` mit demselben Authorization-Header liefert eine neue Auftragskennung im Feld `id`. Sie wird für den folgenden Auftrag gespeichert. Eine zusätzliche iPhone-App ist dafür nicht nötig.
2. „Inhalte von URL abrufen“ ruft `https://omegaatelier.de/api/shortcuts/v1/run` mit POST auf.
3. Unter Header `Authorization` den Wert `Bearer <persönlicher Zugang>` eintragen. `Idempotency-Key` erhält die gespeicherte Auftragskennung. Der Anfragetext ist JSON.
4. Für eine Statusabfrage `action` als Text `robot.status` und `parameters` als leeres Wörterbuch eintragen.
5. Das Antwortfeld `ok` prüfen. Bei Erfolg liefert `data.speech` den vorlesbaren Text. Diesen an „Text sprechen“ übergeben.

Ein Wiederholungsversuch desselben Auftrags muss dieselbe Auftragskennung verwenden. Ein erfolgreicher HTTP-Transport allein bestätigt keine Geräteausführung. `ok: true` wird erst mit dem Ergebnis der lokalen Bridge ausgegeben. Nach 18 Sekunden kann HTTP 202 mit `error: result_pending` und `job` zurückkommen. Dann mit GET `/api/shortcuts/v1/jobs/<job>` und demselben Authorization-Header das Ergebnis abfragen. Die Zustände sind `pending`, `running`, `succeeded`, `failed`, `cancelled` oder `expired`.

## Aktionen und Parameter

| Aktion | Parameter | Ergebnis oder Wirkung |
| --- | --- | --- |
| `robot.status` | `{}` | Erreichbarkeit, Zustand, Akku, verfügbare Fläche und Dauer, Fehler und Sprachtext |
| `robot.capabilities` | `{}` | Aktuell vom Adapter unterstützte Aktionen |
| `robot.rooms` | `{}` | Raum-IDs, Namen und Kartenrevision |
| `robot.last-cleaning` | `{}` | Jüngster verfügbarer Reinigungseintrag |
| `robot.start` | `{}` | Gesamtreinigung starten |
| `robot.pause` | `{}` | Pausieren |
| `robot.stop` | `{}` | Beenden |
| `robot.home` | `{}` | Zur Ladestation |
| `robot.fan` | `{"level":"normal"}` | Eine vom Adapter unterstützte Saugstärke |
| `robot.water` | `{"level":"low"}` | Eine vom Adapter unterstützte Wasserstufe |
| `robot.clean-rooms` | `{"rooms":[7],"revision":"<aktuelle Revision>","confirmedFloor":true}` | Einen oder mehrere tatsächlich vorhandene Räume reinigen |
| `robot.clean-zone` | `{"rect":[x1,y1,x2,y2],"revision":"<aktuelle Revision>","confirmedFloor":true}` | Ein Rechteck in Kartenpixeln reinigen |

Die Raum-ID 7 ist ein Beispiel. Die aktuelle ID kommt aus `robot.rooms`. Eine geänderte Kartenrevision führt zum Abbruch. Die Etage muss vom Nutzer bestätigt werden. Saug- und Wasserstufen werden gegen die Capabilities der Bridge geprüft. Separate Fortsetzung wird nur angeboten, wenn der Adapter sie ausdrücklich unterstützt. Reinigungsfortschritt, Verschleiß und Modi hängen vom Geräteadapter ab.

## Cloudflare und Mac

Pages bindet die D1-Datenbank `SHORTCUTS_DB` über `wrangler.jsonc`. Das Schema liegt unter `server/shortcuts/schema.sql`. Serverseitige Geheimnisse sind `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SHORTCUTS_BRIDGE_KEY` und `SHORTCUTS_BRIDGE_OWNER`.

Der Mac-Adapter unter `scripts/shortcuts/bridge.ts` holt Aufträge über ausgehende HTTPS-Anfragen ab und verwendet die bestehende Loopback-Bridge auf Port 8787. Die persönliche Konfiguration liegt in `.git/omega-private/shortcut-agent.json`. Der Starter `macos/Kurzbefehle verbinden.command` startet den gebauten Adapter. Der Mac muss laufen und Internetzugang haben. Es gibt keine automatische Installation eines Hintergrunddienstes.

Aufträge sind 60 Sekunden gültig. Eine atomare Datenbankänderung reserviert jeden Auftrag einmal. Nach einem Verbindungsabbruch wird eine Geräteaktion nicht automatisch erneut ausgeführt. Ergebnisse dürfen erneut übermittelt werden. Pro Zugang werden maximal 20 Aufträge pro Minute angenommen. Ausführungsprotokolle mit Zeitpunkt, Aktion und Ergebnis werden nach einem Tag beim nächsten Poll gelöscht. Kartenbilder und Grundrissdateien sind kein Bestandteil der Auftragswarteschlange.

## Tests

Die automatisierten Tests prüfen Authentifizierung, Rechte, Widerruf, Offline-Zustand, Idempotenz, einmalige Reservierung, Ergebnisabfragen, Ratenbegrenzung sowie Raum- und Parameterprüfung. Gerätebefehle werden dabei durch Testadapter ersetzt. Ein realer Statusabruf prüft die Verbindung, ohne eine Reinigung zu starten. Ein vollständiger Test auf einem physischen iPhone muss separat dokumentiert werden.


## Alexa als Ergänzung

Das Studio enthält eine Einrichtungskarte für vorhandene SwitchBot-Szenen. Sprachbefehl und Szenenname werden nur im geöffneten Formular verwendet. Die Schaltfläche kopiert eine Anleitung für die Alexa-App. Die Kontoverknüpfung erfolgt über den offiziellen Skill „SwitchBot Smart“. Omega Atelier erstellt keine Alexa-Routine automatisch und zeigt keinen unbestätigten Verbindungsstatus an. Geräte und Szenen müssen vom Hersteller unterstützt werden. Die Anleitung verlinkt auf die SwitchBot-Dokumentation.

## Regressionstest ausführen

Aus `app/` mit Node 24 oder neuer und dem vorhandenen esbuild:

```sh
npx --no-install esbuild scripts/shortcuts/verify.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/omega-shortcuts.test.mjs
OMEGA_TEST_OWNER_EMAIL='<bestätigte Testadresse>' node node_modules/.cache/omega-shortcuts.test.mjs
```

Die Adresse muss zum Eigentümer-Fingerprint passen. Der Test ersetzt Supabase und die Gerätekommunikation vollständig durch lokale Testadapter und verändert keine echten Geräte oder Konten. Er prüft zusätzlich die Sprecherausgabe, die Auftrags-ID sowie ungültige Raum- und Zonenparameter.

Verifikation am 6. Dezember 2026: Die echte Statusabfrage über Cloudflare, Wiederverwendung derselben Auftragskennung, Ablehnung nicht erlaubter Aktionen und anschließender Widerruf des temporären Testzugangs waren erfolgreich. Physische Reinigungsaktionen und die Einrichtung auf einem iPhone wurden dabei nicht ausgeführt.
