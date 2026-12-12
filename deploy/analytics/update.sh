#!/bin/bash
# Installed root-owned. Never run downloaded code as root.
set -euo pipefail
cd /opt/play-stats
candidate=$(mktemp .candidate.XXXXXXXX)
trap 'rm -f "$candidate"' EXIT
curl --proto '=https' --max-time 45 --max-filesize 262144 -fsS \
  https://raw.githubusercontent.com/Ecolando09/Airplane-Game/deploy/play-analytics/deploy/analytics/report.py \
  -o "$candidate"
test -s "$candidate"
cmp -s "$candidate" report.py && exit 0
chmod 644 "$candidate"
cp -p report.py previous.py
mv -f "$candidate" report.py
healthy() {
  systemctl restart play-stats || return 1
  sleep 3
  systemctl is-active --quiet play-stats && test -S /run/play-stats/nginx.sock &&
    test /var/lib/play-stats/public/index.html -nt report.py
}
if ! healthy; then
  mv -f previous.py report.py
  systemctl restart play-stats
  echo "Analytics update failed. Previous version restored." >&2
  exit 1
fi
