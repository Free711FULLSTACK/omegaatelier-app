#!/bin/zsh
# Startet die private Mac-Vorschau (Wohnung, Karte, Staubi) und öffnet das Profil auf omegaatelier.de.
# Läuft die Vorschau schon, wird nur das Profil geöffnet. (Codex, ergänzt von Claude in Runde 15)
set -eu
cd "${0:A:h}/.."
up() { curl -fsS --max-time 2 http://127.0.0.1:42920/app/profil >/dev/null 2>&1 }
if ! up; then
  if [[ ! -x node_modules/.bin/vite || ! -f dist/index.html ]]; then
    print 'In diesem Checkout ist die gebaute Atelier-App nicht vorhanden. Einmal „npm ci && npm run build“ im Ordner app ausführen.'
    exit 1
  fi
  print 'Private Vorschau wird gestartet …'
  nohup npm run preview -- --host 127.0.0.1 --port 42920 --strictPort >/tmp/omega-private-preview.log 2>&1 &
  for i in {1..40}; do up && break; sleep 0.5; done
  up || { print 'Die Vorschau startet nicht. Protokoll: /tmp/omega-private-preview.log'; exit 1 }
fi
open https://omegaatelier.de/app/profil
