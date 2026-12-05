# Omega Atelier · Umbau der lokalen App

Arbeitsbasis ist der Quellstand Redesign-Schritt-1/app aus der Übergabe vom 22. November 2026. Das Paket enthält Quellcode, vorgebaute Medien und Abhängigkeiten. Weder die Übergabe noch der Arbeitsordner enthält eine Git-Historie. Der frühere Durchgang hat die öffentlichen Marketingseiten überarbeitet. Seine Architekturserie ist im Asset-Manifest als Konzeptillustration ausgewiesen.

| Bereich | Vorhandene Grundlage | Geplante Umsetzung |
|---|---|---|
| Start, Navigation, Intro, Mehr | App.tsx, useAuthStore, ui/useModalA11y | Eigene helle App unter /app, responsive Navigation, Sitzungsintro, zugängliche Dialoge |
| Meine Entwürfe, Suche, Weiter | usePlanStore, parsePlanJSON, Plans, plans-Tabelle | Lokale Projekte einzeln sichern, sortieren und wieder öffnen. Bestehende Cloud-Verwaltung und Import erreichbar halten |
| Erstellen, Raumwahl, Grundriss | createBlankPlan, TEMPLATES, materials, furniture | 20 Presets, sechs geschlossene Formen, freies Zeichnen und kalibrierte Bildunterlage |
| 2D-Vollbild, Material, Maße, Katalog | OmegaFloorCanvas, PropertyPanel, LibraryPanel, updateDoc, undo/redo | Schwebende Werkzeuge, exakte Maße in Metern, Oberflächen aus dem Katalog, Expertenansicht |
| Puppenhaus, Rundgang, Assistenz, Foto | ThreeDView, WalkJoystick, CaptureHelper, autoFurnishActiveFloor | Vier Entscheidungen über Material, Möbel und Licht. Fotos lokal in der Galerie sammeln |
| KI-Studio und Galerie | Supabase-Client, lokaler Browser-Canvas | Bildvorbereitung und Maske lokal, Generierung über privaten Upload und serverseitigen Job. Anbieter und Konto sind Voraussetzungen für den End-to-End-Test |
| Abos, Credits, Angebote | PLANS, useTier, öffentliche Preisseite | Monatsangaben wiederverwenden. Weitere Intervalle und Guthaben benötigen bestätigte Konditionen. Anbieterzugänge und Zahlungsabwicklung ausschließlich serverseitig |
| Erkunden, Ideen, Nachrichten, Benachrichtigungen | Auth, lokaler Beispielkatalog | Eigene Beispiele und echte Leerzustände. Für öffentliche Daten werden Zugriffstests mit zwei Testkonten benötigt |
| Smart Home | DigitalTwinView, ModesPanel, ConnectorManager, setActiveMode/applyMode | Gleichrangiger Einstieg mit Omega-Haus und eigenen Entwürfen, Moduswahl und Geräteverwaltung |
| Website, Login, alte Links | Landing, MarketingPages, Legal, AuthGate, /konfigurator, /plan/:id | Bestehende Einstiege erhalten, alte Übersichtslinks mit Suchparametern weiterleiten |

## Abnahme und offene Abhängigkeiten

Die Referenzen 01–25 dienen dem Bedienvergleich. Die eigene Oberfläche verwendet eine Architekturserie, eine eigenständige Typografie und die Materialien des Omega-Katalogs. Editor, Speicherung, Tarifübersicht und Smart Home müssen unabhängig von einem KI-Dienst funktionieren. Die Übergabe enthält keine versionierte Backend-Baseline. Ein Produktivzugriff folgt aus den Angaben in der Übergabe nicht. Lokale Datenmigrationen müssen das alte aktuelle Dokument bewahren. Die drei geforderten Laufzeiten sind erst mit festgelegten Preisen und Credit-Mengen vollständig darstellbar.
