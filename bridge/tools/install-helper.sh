#!/bin/zsh
# Baut den Mac-Helfer „OMEGA Robo verbinden“ für die URL omegarobo:// (Claude, Runde 16).
# OmegaAtelier ruft ihn über „Mac-Helfer starten“ auf; er startet die Bridge per Autostart
# und meldet per Mitteilung, ob Staubi lokal, über die Cloud oder im Simulator läuft.
#   tools/install-helper.sh            nach ~/Applications installieren
#   tools/install-helper.sh uninstall  entfernen
set -eu
BRIDGE="${0:A:h:h}"
APP="$HOME/Applications/OMEGA Robo verbinden.app"
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

if [[ "${1:-}" == "uninstall" ]]; then
  [[ -d "$APP" ]] && "$LSREG" -u "$APP" 2>/dev/null || true
  /bin/rm -rf "$APP"
  print -r -- "✓ Helfer entfernt."; exit 0
fi

SCRIPT="$BRIDGE/tools/staubi-verbinden.sh"
SRC="$(mktemp -t omegarobo).applescript"
cat > "$SRC" <<EOF
on run
	do shell script quoted form of "$SCRIPT" & " >/dev/null 2>&1 &"
end run
on open location theURL
	if theURL starts with "omegarobo:" then do shell script quoted form of "$SCRIPT" & " >/dev/null 2>&1 &"
end open location
EOF
mkdir -p "${APP:h}"
/bin/rm -rf "$APP"
/usr/bin/osacompile -o "$APP" "$SRC"
/bin/rm -f "$SRC"
PL="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier de.omegaatelier.robo-verbinden" "$PL" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string de.omegaatelier.robo-verbinden" "$PL"
/usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLName string OMEGA Robo" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string omegarobo" "$PL"
/usr/bin/codesign --force --sign - "$APP" >/dev/null 2>&1
"$LSREG" -f "$APP"
print -r -- "✓ Helfer installiert: $APP (omegarobo://)"
