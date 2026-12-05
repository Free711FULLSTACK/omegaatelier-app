# Bildherkunft

Die App verwendet die in der Übergabe enthaltene Architekturserie aus public/marketing. Render, Grundriss, Skizze, Prozessbild und Schnitt sind lokale Omega-Konzeptillustrationen gemäß Redesign-Uebergabe/asset-manifest.json. Die Beispielgrundrisse entstehen direkt aus den Koordinaten der Omega-Vorlagen. Bilder in der persönlichen Galerie stammen von der Person, die den lokalen Entwurf bearbeitet. Die Vergleichsbilder in der Abnahme verweisen auf die separate Übergabe.

Die WebP-Raumkarten entstehen aus Omega-Raumpresets, Katalogmöbeln und der vorhandenen ThreeDView. Der reproduzierbare Einstieg ist scripts/render-roomcards.tsx. Die Architekturserie wird für die App nach WebP konvertiert. PDF.js 5.6.205 stammt aus der vorhandenen Codex-Laufzeit. Die gebündelten Browsermodule und die Apache-2.0-Lizenz liegen unter public/vendor/pdfjs.


## Stadtkulissen (public/models/city, Claude 22.11.2026)

`amsterdam.glb`/`amsterdam-2k.glb` und `paris.glb`/`paris-2k.glb` sind aus Nicos Ordner „3D Assets" (SketchUp-Collada, Herkunft 3D Warehouse) mit `_claude/tools/citybuild.py` erzeugt: Rückseiten entfernt, Texturen in einen Atlas gepackt (Alpha = Fenstermaske für die Nacht), meshopt-komprimiert. **Lizenz vor jeder Veröffentlichung klären:** Die 3D-Warehouse-Lizenz erlaubt die Nutzung in eigenen Projekten, aber nicht ohne Weiteres die Weitergabe des Modells selbst — eine öffentlich ausgelieferte Web-App liefert die GLB-Dateien an jeden Browser aus. Bis zur Klärung nur intern/lokal verwenden oder durch eigene bzw. CC0-Modelle ersetzen (die Pipeline funktioniert mit jedem Collada-Stadtmodell).

## Landing-Labor (`public/marketing/lab/`, 22.11.2026)
Zwölf Bilder (`puppenhaus-{morgen,tag,abend,nacht}-{1280,1920}.webp`, `-1920.jpg`): eigene Aufnahmen aus OmegaAtelier, Vorlage „Einfamilienhaus", Umgebung **„Modell"** (prozedurale Nachbarschaft und Katalogmöbel des Projekts — keine Stadtmodelle, keine Fremdbilder), aufgenommen mit `_claude/tools/shots-wk.cjs` (WebKit), farbkorrigiert in Python/Pillow. Nur im Dev-Server genutzt; `vite.config.ts` entfernt den Ordner aus jedem Produktions-Build.

## Startseite (`public/marketing/hero/`, 26.11.2026)
Fünfzehn Bilder (`haus-tag-*`, `licht-{morgen,tag,abend,nacht}-*`, je 1280/1920 WebP und 1920 JPEG): eigene Aufnahmen aus OmegaAtelier, Vorlage „Einfamilienhaus“, Umgebung „Modell“ (eigene Assets, keine Stadtmodelle), feste Kamera, aufgenommen mit `_claude/tools/shots-wk.cjs`, farbkorrigiert in Python/Pillow. Für den Produktions-Build freigegeben.

## Hero-Film (`public/marketing/hero/film-*`, 26.11.2026)
`film-{1600,960}.{mp4,webm}` (12,4 s Schleife, 24 fps) und `film-poster-*`: Kamerafahrt um das Puppenhaus der Vorlage „Einfamilienhaus“, Umgebung „Modell“, je 150 Einzelbilder bei Tag und am Abend (`_claude/tools/film-wk.cjs`, WebKit), überblendet und hin-und-zurück geschnitten (Python/Pillow, ffmpeg H.264/VP9). Eigene Aufnahmen, keine Fremdassets.

## Runde 7 (27.11.2026) — Bungalow, Vorführung, Rundgang
- `public/marketing/plan/plan-{morgen,tag,abend,nacht}-{an,aus}-{1280,1920}.webp`, `plan-tag-aus-1920.jpg`: Draufsicht der Vorlage „Bungalow 142 m²" aus der Echtzeit-Engine (`_claude/tools/plan-wk.cjs top`), Umgebung „Modell", Varianten nur über Tageszeit, Leuchten an/aus und Grundlicht (Abend 35 %, Nacht 15 %); Zuschnitt Hausfläche + 41 px, verkleinert in Pillow. Keine Nachbearbeitung, kein KI-Bild.
- `iso-tag-aus-*.webp`, `iso-abend-an-*.webp`: Puppenhaus-Schrägansicht derselben Szene (`plan-wk.cjs iso`).
- `swatch-fischgraet.webp`, `swatch-schiefer.webp`: 128-px-Ausschnitte aus der Draufsicht (Bodenkacheln für Raum-Leiste und Vorführung). Fischgrät- und Dielen-Texturen sind prozedural (`lib/textures.ts`).
- `walk-{1280,960}.{mp4,webm}`, `walk-poster-*.jpg`: 12-s-Rundgang in Ich-Perspektive (`plan-wk.cjs walk`, 300 Bilder Tag + 300 Abend), überblendet und kodiert mit ffmpeg (`_claude/tools/walk-encode.sh`).
- `public/marketing/hero/film-*`, `licht-*`, `haus-tag-*`: neu mit dem Bungalow aufgenommen (`film-wk.cjs`/`shots-wk.cjs` mit `TPL=house-bungalow`), farbkorrigiert mit `film-blend.py`/`shot-grade.py`. Vorgänger in `_claude/runde7-start/hero-film-alt/` und `hero-alt/`.
Alles eigene Aufnahmen aus OmegaAtelier, keine Fremdassets, keine Stadtmodelle — für den Produktions-Build freigegeben.


## Runde 8 (Claude, 27.11.2026)
- `public/katalog/moebel/<id>.webp` (81 Dateien, 256 px, transparent, 335 KB): Katalogbilder aus der eigenen Engine — dieselben prozeduralen Modelle bzw. die vorhandenen Poly-Haven-GLBs (CC0, siehe oben) mit denselben Materialien wie in der 3D-Ansicht. Gerendert über die Laborseite `/lab/katalog` (nur Dev-Server) mit `_claude/tools/catalog-wk.cjs`, umgewandelt mit `_claude/tools/catalog-publish.py`. Keine Fremdbilder, keine KI-Bilder.
- `public/fonts/inter-*.woff2`, `public/fonts/jetbrains-mono-*.woff2`: Inter und JetBrains Mono als variable Schriften aus Fontsource 5.3.0 (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`), Lizenz SIL Open Font License 1.1 — Lizenztexte liegen daneben (`LICENSE-Inter-OFL.txt`, `LICENSE-JetBrainsMono-OFL.txt`). Nur Latin + Latin Extended. Ersetzen den Abruf bei Google Fonts.
- Flammenbild des Kamins: zur Laufzeit gezeichnet (`flameTexture` in `ThreeDView.tsx`), kein Bildmaterial.

## Runde 9 (27.11.2026, Claude)
- `public/marketing/hero/fassade-{putz,klinker,abend}-*`: eigene Aufnahmen aus OmegaAtelier (Render-Bereich, Vorlage Bungalow,
  `_claude/tools/facade-wk.cjs`), keine Fremdbilder, keine KI-Generierung.
- `public/marketing/plan/plan-*`: neu gerendert mit `_claude/tools/plan-wk.cjs` (eigene Engine), ersetzt die Runde-7/8-Fassung
  (Original in `_claude/runde9-start/marketing/`).
- Fassaden-, Kies-, Hecken- und Rasenoberflächen: prozedural im Code (`lib/proceduralTextures.ts`), keine Dateien.
- `plant-tall` / `plant-large` nutzen nicht mehr das Poly-Haven-Modell `potted_plant_04` (CC0), sondern eine prozedurale Rosette;
  `plant` (klein) weiterhin CC0 Poly Haven.
