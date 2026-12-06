#!/bin/zsh
set -eu
cd "${0:A:h}/../.."
if [[ ! -f .git/omega-private/shortcut-agent.json || ! -f .git/omega-private/shortcut-bridge.mjs ]]; then
  print 'Die persönliche Kurzbefehle-Verbindung ist in diesem Checkout noch nicht eingerichtet.'
  exit 1
fi
exec node .git/omega-private/shortcut-bridge.mjs .git/omega-private/shortcut-agent.json
