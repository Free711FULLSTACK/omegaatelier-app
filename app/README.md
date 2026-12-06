# Omega Atelier entwickeln

Die App liegt in diesem Ordner. Vom Repository-Root aus führt `cd app` zum npm-Projekt.

## Start und Build

```sh
npm ci
npm run dev
```

Vite gibt die lokale Adresse aus. Mit `npm run typecheck` prüfst du die TypeScript-Typen. `npm run build` schreibt den statischen Build nach `dist/`. Mit `npm run preview` kannst du ihn lokal öffnen.

Für einen Git-basierten Cloudflare-Pages-Build sind der Arbeitsordner `app`, der Buildbefehl `npm run build` und das Ausgabeverzeichnis `dist` vorgesehen. Weitere Modelle, Texturen und Promo-Medien können beim Start aus dem übergeordneten Ordner übernommen werden.

## Anmeldung

Für Supabase müssen `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` beim Build gesetzt sein. Nutze den öffentlichen Client-Schlüssel. Gastentwürfe funktionieren auch ohne Cloud-Verbindung. Der lokale Kontodienst auf dem Mac ist ein eigener Anmeldeweg.

Apple Kurzbefehle, persönliche API-Zugänge und die Mac-Verbindung sind unter [Apple Kurzbefehle](docs/APPLE-KURZBEFEHLE.md) beschrieben. Persönliche Verbindungsdaten liegen außerhalb des Webroots in `.git/omega-private/` und gehören nicht in Git.

## Architektur in Kurzform

| Ordner | Rolle |
|---|---|
| `src/types.ts` | Das Plan-Modell — gemeinsame Sprache aller Schichten |
| `src/domain/` | Geräte-, Capability- und Connector-Domäne (herstellerneutral) |
| `src/connectors/` | Je ein Ökosystem pro Ordner, implementiert `Connector` |
| `src/twin/` | Digital-Twin-Runtime, Szenen, Sprachbefehle |
| `src/lib/` | Reine Domänenmodule ohne Renderer (Umgebung, Jahreszeit, Materialien …) |
| `src/lib/world/` | **Living World** — der prozedurale Nachbarschafts-Generator |
| `src/lib/composer/` | AI Home Composer — Analyse-Pipeline vom Kartentipp zum Projekt |
| `src/components/3d/` | Der three.js-Renderer (liest die Domänen, entscheidet nichts) |

Die Trennlinie, die überall gilt: **Domänenmodule sind rein und rendererfrei,
der Renderer trifft keine fachliche Entscheidung.** Deshalb kann derselbe
`lib/world`-Datensatz heute die 3D-Ansicht und morgen eine Verschattungs- oder
Lärmanalyse speisen.
