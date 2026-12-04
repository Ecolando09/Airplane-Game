#!/usr/bin/env bash
# Installs or updates play.latlas.lol on this server (Ubuntu/Debian, run as root):
#   - games homepage at https://play.latlas.lol/
#   - Lego Sky at https://play.latlas.lol/legoplane/
#   - phone-controller relay as a systemd service, served at /ws
#
# Works with the web server already on the machine: if nginx is serving ports
# 80/443 it adds a separate nginx site for the domain (other sites untouched)
# and gets its HTTPS certificate with certbot; otherwise it uses Caddy.
#
# First time:  curl -fsSL https://raw.githubusercontent.com/Ecolando09/Airplane-Game/claude/lego-airplane-game-ttd82x/deploy/install-play.sh | sudo bash
# Updates:     run the same command again.
# No GitHub?   copy lego-sky-bundle.tar.gz to the server, then:
#              tar xzf lego-sky-bundle.tar.gz && sudo bash lego-sky/deploy/install-play.sh --bundle
set -euo pipefail

REPO=${REPO:-https://github.com/Ecolando09/Airplane-Game.git}
BRANCH=${BRANCH:-claude/lego-airplane-game-ttd82x}
APP=/opt/latlas-play/Airplane-Game
WEB=/var/www/play
DOMAIN=${DOMAIN:-play.latlas.lol}

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "Please run as root (sudo)."; exit 1; }

say "Checking which web server is running"
PORTS=$(ss -tlnp | grep -E ':(80|443)\s' || true)
# (Matched in bash itself, no pipes: "echo | grep -q" under pipefail came out false on
# a server where nginx was plainly listening.)
OTHER=$(grep -v -e nginx -e caddy <<<"$PORTS" || true)
if [[ $PORTS == *nginx* ]] || { [ -z "$PORTS" ] && systemctl is-active --quiet nginx 2>/dev/null; }; then
  SERVER=nginx
elif [ -z "$PORTS" ] || [ -z "$OTHER" ]; then
  SERVER=caddy
else
  echo "Something other than nginx or Caddy is using port 80 or 443:"
  echo "$PORTS"
  echo "Send this output to Claude for a version that works with it."
  exit 1
fi
echo "Using $SERVER"

say "Installing packages (git, rsync, Node.js) if needed"
apt-get update -qq
apt-get install -y -qq git rsync curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
if [ "$SERVER" = caddy ] && ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi

# --bundle: install from an unpacked lego-sky-bundle.tar.gz (prebuilt site, no GitHub needed).
if [ "${1:-}" = "--bundle" ]; then
  SRC=$(cd "$(dirname "$0")/.." && pwd)
  say "Installing from bundle at $SRC"
  mkdir -p "$APP"
  rsync -a --delete --exclude node_modules "$SRC/" "$APP/"
  cd "$APP"
  npm ci --omit=dev --no-audit --no-fund
else
  say "Getting the code ($BRANCH)"
  if [ -d "$APP/.git" ]; then
    git -C "$APP" fetch --depth 1 origin "$BRANCH"
    git -C "$APP" reset --hard FETCH_HEAD
  else
    mkdir -p "$(dirname "$APP")"
    git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP"
  fi
  say "Building the site"
  cd "$APP"
  npm ci --no-audit --no-fund
  npm run build:play
fi
mkdir -p "$WEB"
rsync -a --delete play-dist/ "$WEB/"

# Google Maps API key for the "Google 3D" look: pass GOOGLE_MAPS_KEY=... once and it
# is kept in /etc/latlas-play/google-maps-key (never in the repository).
KEY_FILE=/etc/latlas-play/google-maps-key
if [ -n "${GOOGLE_MAPS_KEY:-}" ]; then
  mkdir -p /etc/latlas-play
  printf '%s' "$GOOGLE_MAPS_KEY" > "$KEY_FILE"
  chmod 600 "$KEY_FILE"
fi
if [ -s "$KEY_FILE" ]; then
  say "Adding the Google Maps key to the game"
  printf "window.LEGOSKY_CONFIG = { googleMapsKey: '%s' };\n" "$(tr -dc 'A-Za-z0-9_-' < "$KEY_FILE")" > "$WEB/legoplane/config.js"
fi

# Android apps: kept between runs, rebuilt only when what they carry changes;
# a failure here doesn't stop the update.
say "Android apps"
APK_DIR=/opt/latlas-play/apk
mkdir -p "$APK_DIR"
# The phone app shows the live website, and carries a copy of the game for when the
# phone is offline, so it is rebuilt whenever the game changes (where the build tools are here).
GAME_SRC=""
if [ -f vite.config.js ] && [ -d node_modules/vite ]; then GAME_SRC="src public index.html vite.config.js package-lock.json"; fi
APK_HASH=$(find android deploy/build-apk.sh $GAME_SRC -type f | sort | xargs sha256sum | sha256sum | cut -c1-16)
if [ -s "$APK_DIR/lego-sky.apk" ] && [ "$(cat "$APK_DIR/hash" 2>/dev/null)" = "$APK_HASH" ]; then
  echo "Phone app: up to date"
elif { rm -rf dist-app; [ -z "$GAME_SRC" ] || npm run -s build:app >/dev/null || echo "!! Couldn't build the phone app's offline copy"; } && bash deploy/build-apk.sh "$APK_DIR/lego-sky.apk"; then
  echo "$APK_HASH" > "$APK_DIR/hash"
else
  echo "!! Couldn't build the phone app; the website is updated anyway."
fi
if [ -s "$APK_DIR/lego-sky.apk" ]; then
  mkdir -p "$WEB/downloads"
  cp "$APK_DIR/lego-sky.apk" "$WEB/downloads/lego-sky.apk"
  # Lets the app tell players when a newer version of the app is out.
  VC=$(sed -n 's/.*android:versionCode="\([0-9]*\)".*/\1/p' android/AndroidManifest.xml)
  VN=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' android/AndroidManifest.xml)
  printf '{"versionCode":%s,"versionName":"%s","size":%s}\n' "$VC" "$VN" "$(stat -c %s "$APK_DIR/lego-sky.apk")" \
    > "$WEB/downloads/lego-sky.json"
  echo "Download: https://$DOMAIN/downloads/lego-sky.apk"
fi

# The PSG1 app carries the whole game inside it (plays offline), so it is rebuilt
# whenever the game changes. It is offered on the homepage (Download for PSG1).
if [ -f vite.config.js ] && [ -d node_modules/vite ]; then
  PSG1_HASH=$(find android deploy/build-apk.sh src public psg1 index.html vite.config.js package-lock.json -type f | sort | xargs sha256sum | sha256sum | cut -c1-16)
  if [ -s "$APK_DIR/lego-sky-psg1.apk" ] && [ "$(cat "$APK_DIR/psg1-hash" 2>/dev/null)" = "$PSG1_HASH" ]; then
    echo "PSG1 app: up to date"
  elif npm run -s build:psg1 >/dev/null && bash deploy/build-apk.sh "$APK_DIR/lego-sky-psg1.apk" psg1; then
    echo "$PSG1_HASH" > "$APK_DIR/psg1-hash"
  else
    echo "!! Couldn't build the PSG1 app; the website is updated anyway."
  fi
fi
if [ -s "$APK_DIR/lego-sky-psg1.apk" ]; then
  mkdir -p "$WEB/downloads"
  cp "$APK_DIR/lego-sky-psg1.apk" "$WEB/downloads/lego-sky-psg1.apk"
  printf '{"size":%s}\n' "$(stat -c %s "$APK_DIR/lego-sky-psg1.apk")" > "$WEB/downloads/lego-sky-psg1.json"
  echo "PSG1 download: https://$DOMAIN/downloads/lego-sky-psg1.apk"
fi

say "Starting the relay (phone controller + multiplayer)"
# Use whichever Node.js is installed (nvm installs it under /root, which the
# www-data user can't read, so the relay runs as root in that case).
NODE_BIN=$(command -v node)
RELAY_USER=www-data
case "$NODE_BIN" in /root/*) RELAY_USER=root ;; esac
sed -e "s#^WorkingDirectory=.*#WorkingDirectory=$APP#" -e "s#^ExecStart=.*#ExecStart=$NODE_BIN server/relay.js#" \
  -e "s#^User=.*#User=$RELAY_USER#" deploy/lego-sky-relay.service > /etc/systemd/system/lego-sky-relay.service
systemctl daemon-reload
systemctl enable --now lego-sky-relay
systemctl restart lego-sky-relay
sleep 2
# Check the relay answers a WebSocket handshake (101 = OK).
CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 5 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  'http://127.0.0.1:8787/ws?role=mp&room=TEST' || true)
if [ "$CODE" = "101" ]; then
  echo "Relay OK"
else
  echo "!! The relay isn't answering (got: ${CODE:-nothing}). Recent log:"
  journalctl -u lego-sky-relay -n 20 --no-pager || true
fi

IP=$(curl -fsS https://api.ipify.org || echo "")

if [ "$SERVER" = nginx ]; then
  say "Configuring nginx for $DOMAIN"
  if [ -d /etc/nginx/sites-available ]; then
    CONF=/etc/nginx/sites-available/$DOMAIN
    LINK=/etc/nginx/sites-enabled/$DOMAIN
  else
    CONF=/etc/nginx/conf.d/$DOMAIN.conf
    LINK=
  fi
  # Write the site once; on later runs keep it, since certbot adds its HTTPS lines to it.
  if [ ! -f "$CONF" ]; then
    sed -e "s#play.latlas.lol#$DOMAIN#g" -e "s#/var/www/play#$WEB#g" deploy/nginx.conf > "$CONF"
  fi
  [ -n "$LINK" ] && ln -sf "$CONF" "$LINK"
  nginx -t
  systemctl reload nginx

  say "Getting the HTTPS certificate for $DOMAIN"
  if ! command -v certbot >/dev/null; then
    apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  fi
  DNS_IP=$(getent ahostsv4 "$DOMAIN" | awk '{print $1; exit}' || true)
  if [ -z "$DNS_IP" ] || { [ -n "$IP" ] && [ "$DNS_IP" != "$IP" ]; }; then
    echo "DNS for $DOMAIN doesn't point to this server yet (found: ${DNS_IP:-nothing}, this server: ${IP:-unknown})."
    echo "Add the A record in Porkbun, wait a few minutes, then run this script again for HTTPS."
  elif grep -q "ssl_certificate" "$CONF"; then
    echo "Already set up."
  else
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect \
      ${CERTBOT_EMAIL:+-m "$CERTBOT_EMAIL"} ${CERTBOT_EMAIL:---register-unsafely-without-email}
  fi
else
  say "Configuring Caddy for $DOMAIN"
  if ! grep -q "^$DOMAIN" /etc/caddy/Caddyfile 2>/dev/null; then
    # A fresh Caddy install ships a placeholder ":80" site; leave other sites alone.
    if grep -q '^:80' /etc/caddy/Caddyfile 2>/dev/null; then
      cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak
      : > /etc/caddy/Caddyfile
    fi
    { echo; sed "s#^play.latlas.lol#$DOMAIN#" deploy/Caddyfile; } >> /etc/caddy/Caddyfile
  fi
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  systemctl enable --now caddy
  systemctl reload caddy
fi

THRU=$(curl -s -o /dev/null -w '%{http_code}' -m 8 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  "https://$DOMAIN/ws?role=mp&room=TEST" || true)
if [ "$THRU" = "101" ]; then
  echo "Multiplayer/phone relay reachable at https://$DOMAIN/ws: OK"
else
  echo "!! https://$DOMAIN/ws didn't answer the handshake (got: ${THRU:-nothing}); multiplayer won't connect."
fi

say "Done!"
echo "Homepage:  https://$DOMAIN/"
echo "Game:      https://$DOMAIN/legoplane/"
echo "Android:   https://$DOMAIN/downloads/lego-sky.apk"
echo "PSG1:      open the game in the PSG1's browser and press a button (PSG1 mode turns on)"
if [ -s "$APK_DIR/lego-sky-psg1.apk" ]; then
  echo
  echo "PSG1 app: https://$DOMAIN/downloads/lego-sky-psg1.apk (also kept at $APK_DIR/lego-sky-psg1.apk)"
fi
echo
echo "If the site doesn't load yet, check DNS: Porkbun needs an A record for"
echo "'${DOMAIN%%.latlas.lol}' pointing to ${IP:-this server}."
