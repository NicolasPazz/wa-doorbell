#!/bin/sh
# Follows the doorbell live while it runs in the background (npm run autostart).
# Ctrl+C stops following, not the doorbell.
cd "$(dirname "$0")" || exit 1
[ -f doorbell.log ] || echo "No doorbell.log yet: start it with npm run autostart. Waiting for it..."
exec tail -n 20 -F doorbell.log 2>/dev/null
