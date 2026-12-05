#!/bin/zsh
set -eu
app_dir=${0:A:h:h}
build_dir="$app_dir/macos/build"
web_dir=${1:-"$app_dir/dist"}
web_dir=${web_dir:A}
project_root=$app_dir
while [[ ! -f "$project_root/privat/wohnung-nico.json" && "$project_root" != / ]]; do
  project_root=${project_root:h}
done
wohnung="$project_root/privat/wohnung-nico.json"
if [[ ! -f "$wohnung" || ! -f "$web_dir/index.html" ]]; then
  print -u2 'Die lokale Wohnungsdatei oder der gebaute Web-Ordner fehlt.'
  exit 1
fi
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
bundle="$scratch/Omega Wohnung.app"
contents="$bundle/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
# Some Command Line Tools installations retain a partial SDK alongside a complete one.
sdk=${SDKROOT:-$(xcrun --sdk macosx --show-sdk-path)}
header=System/Library/Frameworks/CoreFoundation.framework/Headers/CFURL.h
if [[ -z "${SDKROOT:-}" && ! -r "$sdk/$header" ]]; then
  for candidate in "${sdk:h}"/MacOSX[0-9]*.sdk(NOn); do
    if [[ -r "$candidate/$header" ]]; then sdk=$candidate; break; fi
  done
fi
xcrun swiftc -sdk "$sdk" -parse-as-library -O -framework Cocoa -framework WebKit "$app_dir/macos/OmegaWohnung.swift" -o "$contents/MacOS/OmegaWohnung"
/usr/bin/python3 - "$contents/Info.plist" "$app_dir" "$web_dir" "$wohnung" <<'PY'
import plistlib, sys
from pathlib import Path
Path(sys.argv[1]).write_bytes(plistlib.dumps(dict(
    CFBundleExecutable="OmegaWohnung", CFBundleName="Omega Wohnung",
    CFBundleDisplayName="Omega Wohnung", CFBundleIdentifier="dev.omegaatelier.wohnung",
    CFBundlePackageType="APPL", CFBundleShortVersionString="1.0", CFBundleVersion="1",
    LSMinimumSystemVersion="13.0", NSHighResolutionCapable=True,
    NSAppTransportSecurity={"NSAllowsLocalNetworking": True}, OmegaAppDirectory=sys.argv[2],
    OmegaWebDirectory=sys.argv[3], OmegaApartmentFile=sys.argv[4],
    CFBundleIconFile="OmegaWohnung.icns",
)))
PY
iconset="$scratch/icons"
mkdir -p "$iconset"
mkdir "$iconset/Omega.iconset"
for side in 16 32 128 256 512; do
  sips -z "$side" "$side" "$app_dir/public/icon-512.png" --out "$iconset/Omega.iconset/icon_${side}x${side}.png" >/dev/null
  sips -z "$((side*2))" "$((side*2))" "$app_dir/public/icon-512.png" --out "$iconset/Omega.iconset/icon_${side}x${side}@2x.png" >/dev/null
done
iconutil -c icns "$iconset/Omega.iconset" -o "$contents/Resources/OmegaWohnung.icns"
# Sign in the compiler's temporary directory before Finder adds iCloud metadata.
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
mkdir -p "$build_dir"
ditto --noextattr --norsrc "$bundle" "$build_dir/Omega Wohnung.app"
codesign --verify "$build_dir/Omega Wohnung.app"
