#!/bin/zsh
# Staubi-Bridge beim Login starten (launchd). Claude, Runde 16.
#   tools/autostart.sh install    Python-Umgebung prüfen, LaunchAgent schreiben und laden
#   tools/autostart.sh restart    Bridge neu starten (z. B. nach ./homerun setup)
#   tools/autostart.sh status     Zustand von launchd und /api/health
#   tools/autostart.sh uninstall  LaunchAgent entladen und entfernen
# Die Bridge lauscht hier nur auf 127.0.0.1, außer config.json setzt listen_host.
set -eu
BRIDGE="${0:A:h:h}"
LABEL="de.omegaatelier.homerun-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/omega-homerun-bridge.log"
PY="$BRIDGE/.venv/bin/python"
DOMAIN="gui/$(id -u)"
PORT="${PORT:-8787}"

ensure_venv() {
  if [[ -x "$PY" ]] && "$PY" -c 'import flask, tinytuya' 2>/dev/null; then return; fi
  local base
  base="$(command -v python3.12 2>/dev/null || true)"
  [[ -z "$base" && -x "$HOME/.local/bin/python3.12" ]] && base="$HOME/.local/bin/python3.12"
  [[ -z "$base" ]] && base="$(command -v python3)"
  print -r -- "→ Python-Umgebung anlegen mit $base"
  "$base" -m venv "$BRIDGE/.venv"
  "$PY" -m pip install -q --disable-pip-version-check -r "$BRIDGE/requirements.txt"
}

write_plist() {
  mkdir -p "${PLIST:h}" "${LOG:h}"
  "$PY" - "$PLIST" "$BRIDGE" "$PY" "$LOG" "$LABEL" "$PORT" <<'EOF'
import plistlib, sys
plist, bridge, py, log, label, port = sys.argv[1:]
data = {
    "Label": label,
    "ProgramArguments": [py, "backend/server.py"],
    "WorkingDirectory": bridge,
    "EnvironmentVariables": {"HOMERUN_HOST": "127.0.0.1", "HOMERUN_SUPERVISED": "1",
                             "PORT": port, "PYTHONUNBUFFERED": "1"},
    "RunAtLoad": True,
    "KeepAlive": {"SuccessfulExit": False},
    "ThrottleInterval": 10,
    "StandardOutPath": log,
    "StandardErrorPath": log,
}
with open(plist, "wb") as f:
    plistlib.dump(data, f)
EOF
  /usr/bin/plutil -lint "$PLIST" >/dev/null
}

health() { /usr/bin/curl -s -m 2 "http://127.0.0.1:$PORT/api/health" 2>/dev/null || true; }

wait_up() {
  local h=""
  for i in {1..25}; do
    h="$(health)"
    if [[ -n "$h" ]]; then print -r -- "✓ Bridge antwortet: $h"; return 0; fi
    sleep 1
  done
  print -r -- "✗ Keine Antwort auf Port $PORT. Protokoll: $LOG"
  tail -n 15 "$LOG" 2>/dev/null || true
  return 1
}

case "${1:-status}" in
  install)
    ensure_venv
    write_plist
    /bin/launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    /bin/launchctl bootstrap "$DOMAIN" "$PLIST"
    print -r -- "✓ Autostart eingerichtet: $PLIST"
    wait_up ;;
  restart)
    /bin/launchctl kickstart -k "$DOMAIN/$LABEL"
    wait_up ;;
  status)
    /bin/launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E '^\s*(state|pid|last exit code) =' || print -r -- "Autostart nicht geladen."
    h="$(health)"; print -r -- "Health: ${h:-keine Antwort auf Port $PORT}" ;;
  uninstall)
    /bin/launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    /bin/rm -f "$PLIST"
    print -r -- "✓ Autostart entfernt." ;;
  *)
    grep '^#' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
