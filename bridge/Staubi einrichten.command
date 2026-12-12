#!/bin/zsh
# Doppelklick im Finder: Staubi mit OmegaAtelier verbinden (Claude, Runde 16).
cd "${0:A:h}" || exit 1
./homerun setup
print
read -k1 "?Taste drücken zum Schließen … "
