#!/bin/zsh
# Staubi per Knopfdruck verbinden (Claude, Runde 14): Bridge im Hintergrund starten, falls sie nicht läuft,
# auf Antwort warten und per Mitteilung Bescheid geben. Wird von „OMEGA Robo verbinden.app“ (omegarobo://) aufgerufen.
set -u
DIR="/Users/nico/Documents/ChatGPT/Imega/omegaatelier/philips-homerun-xu7100-local"
LOG="$HOME/Library/Logs/omega-robo-verbinden.log"
note() { /usr/bin/osascript -e "display notification \"$1\" with title \"OMEGA Robo\"" >/dev/null 2>&1; print -r -- "$(date '+%F %T') $1" >> "$LOG"; }
up() { /usr/bin/curl -s -m 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/api/state | grep -q '^2'; }
if up; then note "Bridge läuft – Staubi ist verbunden."; exit 0; fi
cd "$DIR" || { note "Projektordner fehlt: $DIR"; exit 1; }
note "Starte die Staubi-Bridge …"
if ! /usr/bin/screen -ls 2>/dev/null | grep -q '\.homerun-bridge'; then
  /usr/bin/screen -dmS homerun-bridge "$DIR/homerun" start
fi
for i in {1..40}; do sleep 1; if up; then note "Staubi verbunden."; exit 0; fi; done
note "Die Bridge antwortet nicht. Protokoll: ~/Library/Logs/omega-robo-verbinden.log"
exit 1
