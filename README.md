# Ω · Omega Atelier

**Vom Grundriss zum begehbaren Wohnungsmodell.** Zeichne einen Raum, öffne ihn in 3D und sieh dir an, wie Möbel und vernetzte Geräte darin zusammenpassen. Der Grundriss bleibt die gemeinsame Grundlage für Editor, Wohnungszwilling und Roboterkarte.

[Website](https://omegaatelier.de) · [Apple Kurzbefehle](https://omegaatelier.de/app/kurzbefehle) · [App-Quelltext](app/src) · [Lokale HomeRun-Bridge](bridge)

![Architekturstudie aus Omega Atelier](app/public/atelier/render.webp)

## Eine Wohnung, drei Ansichten

| Einstieg | Was du dort machen kannst |
| --- | --- |
| `/konfigurator` | Eine Vorlage wählen und als eigenen Entwurf im Editor öffnen. |
| `/app/smart-home` | Das Demo-Haus im digitalen Zwilling erkunden oder einen eigenen Entwurf öffnen. |
| `/saugroboter` | Die Roboteransicht öffnen. Eigene Gerätedaten benötigen die separat eingerichtete lokale Bridge. |

## Vom Entwurf in den Alltag

- **Apple Kurzbefehle** — signierte Dateien für Atelier, Projekte, Wohnung, Geräte und ein Menü für die Aktionstaste. Ein zusätzlicher Status-Kurzbefehl liest den Roboterstatus über einen persönlichen Zugang vor.
- **Persönliche Gerätezugänge** — ausdrücklich gewählte Aktionen, Ablaufdatum und Widerruf. Aufträge werden einmal reserviert, doppelte Anfragen mit derselben Kennung führen keinen zweiten Gerätebefehl aus.
- **Alexa-Einrichtung** — eine Einrichtungskarte für unterstützte SwitchBot-Szenen, die über den offiziellen Hersteller-Skill mit Alexa verknüpft werden.
- **Omega Signature** — eine zurückhaltende Oberfläche mit eigener Symbolik, großen klaren Überschriften, fein abgestuften Flächen und Layouts für kleine und große Bildschirme.

```mermaid
flowchart LR
    A[Apple Kurzbefehle] -->|Persönlicher Zugang| B[Cloudflare Pages API]
    B --> C[(D1 Auftragswarteschlange)]
    D[Mac-Verbindung] -->|Holt gültige Aufträge ab| C
    D --> E[Vorhandene Philips-Bridge]
    E --> F[Roboter]
```

Die Mac-Verbindung verwendet ausgehende HTTPS-Anfragen. Sie benötigt einen eingeschalteten, verbundenen Mac. Die öffentliche Website enthält keine privaten Wohnungsdateien oder Geräteschlüssel. Die [Kurzbefehle-Dokumentation](app/docs/APPLE-KURZBEFEHLE.md) beschreibt Einrichtung, Berechtigungen und die Grenzen der verifizierten Gerätefunktionen.

## Lokal starten

Mit Node.js und npm im Repository-Ordner:

```sh
cd app
npm ci
npm run dev
```

Öffne die Adresse, die Vite ausgibt. Die Planung funktioniert als Gast im Browser. Für die Cloud-Anmeldung verwendet die App Supabase. Umfangreiche Modelle, Texturen und das optionale Promo-Video gehören nicht zum öffentlichen Quellpaket.

## Unter der Oberfläche

React und TypeScript verwalten die Oberfläche. React Three Fiber zeichnet das Wohnungsmodell mit Three.js. Das [Planmodell](app/src/types.ts) verbindet die Ansichten. Die [Geräteanbindungen](app/src/connectors) und der [Wohnungszwilling](app/src/twin) liegen getrennt vom [3D-Renderer](app/src/components/3d).

Die lokale Bridge verbindet einen Philips HomeRun XU7100 über Tuya. Zugangsdaten, private Grundrisse und Kartenexporte bleiben außerhalb dieses Repositorys.

## Build

Im Ordner `app/` prüft `npm run typecheck` die Typen. `npm run build` erzeugt die Website in `app/dist/`. Hinweise zur Konfiguration stehen in der [App-Dokumentation](app/README.md).

Entwickelt von [Nico Zimmermann](https://github.com/Free711FULLSTACK).
