#!/bin/zsh
# Staubi per Knopfdruck verbinden. Aufgerufen vom Helfer „OMEGA Robo verbinden.app“ (omegarobo://).
# Runde 14: Bridge in screen starten. Runde 16 (Claude): Pfad relativ zum Repo, Start über den
# Login-Autostart (tools/autostart.sh), damit es genau eine Bridge-Instanz gibt.
set -u
DIR="${0:A:h:h}"
LOG="$HOME/Library/Logs/omega-robo-verbinden.log"
note() { /usr/bin/osascript -e "display notification \"$1\" with title \"OMEGA Robo\"" >/dev/null 2>&1; print -r -- "$(date '+%F %T') $1" >> "$LOG"; }
health() { /usr/bin/curl -s -m 2 http://127.0.0.1:8787/api/health 2>/dev/null; }
describe() {
  case "$1" in
    *'"source":"robot"'*) print -r -- "Staubi ist lokal verbunden." ;;
    *'"source":"cloud"'*) print -r -- "Staubi ist über die Tuya-Cloud verbunden (nur Status)." ;;
    *'"source":"sim"'*)   print -r -- "Bridge läuft im Simulator. Zum Verbinden „Staubi einrichten“ öffnen." ;;
    *)                    print -r -- "Bridge läuft." ;;
  esac
}
h="$(health)"
if [[ -n "$h" ]]; then note "$(describe "$h")"; exit 0; fi
[[ -d "$DIR" ]] || { note "Bridge-Ordner fehlt: $DIR"; exit 1; }
note "Starte die Staubi-Bridge …"
if [[ -f "$HOME/Library/LaunchAgents/de.omegaatelier.homerun-bridge.plist" ]]; then
  "$DIR/tools/autostart.sh" restart >> "$LOG" 2>&1
else
  "$DIR/tools/autostart.sh" install >> "$LOG" 2>&1
fi
h="$(health)"
if [[ -n "$h" ]]; then note "$(describe "$h")"; exit 0; fi
note "Die Bridge antwortet nicht. Protokoll: ~/Library/Logs/omega-homerun-bridge.log"
exit 1
