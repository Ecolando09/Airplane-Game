#!/bin/bash
# Run from a local checkout on the nginx host.
set -euo pipefail
cd "$(dirname "$0")"
site=${PLAY_CONF:-/etc/nginx/sites-available/play.latlas.lol}
if [[ -z ${PLAY_CONF:-} && ! -f "$site" ]]; then site=/etc/nginx/conf.d/play.latlas.lol.conf; fi
admin=/etc/nginx/conf.d/admin.latlas.lol.conf
dir=/var/lib/play-stats
app=/opt/play-stats
domain=admin.latlas.lol
cert=/etc/letsencrypt/live/$domain
[ "$(id -u)" = 0 ] && [ -f "$site" ] && systemctl is-active --quiet nginx || {
  echo "Run as root on the nginx host with PLAY_CONF set to the active Play site file."; exit 1; }
grep -q 'root /var/www/play;' "$site" || { echo "Check the Play root directive"; exit 1; }
if [ -e "$admin" ] && ! grep -q '^# Managed by play-stats' "$admin"; then
  echo "Existing admin configuration found"; exit 1
fi
if [ ! -f "$admin" ] && nginx -T 2>/dev/null | grep -E '^[[:space:]]*server_name[[:space:]].*admin[.]latlas[.]lol([;[:space:]]|$)' >/dev/null; then
  echo "Another nginx site already owns admin.latlas.lol. Review before installing."; exit 1
fi
apt-get update -qq
apt-get install -y python3-maxminddb apache2-utils certbot curl
id play-stats >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin play-stats
install -d -m755 "$app" /var/www/play-acme
install -d -o play-stats -g www-data -m710 "$dir"
install -d -o play-stats -g www-data -m750 "$dir/public"
if [ ! -f "$dir/key" ]; then
  head -c32 /dev/urandom | install -o play-stats -m400 /dev/stdin "$dir/key"
fi
install -m644 report.py "$app/"
install -m644 play-stats.service /etc/systemd/system/
install -m644 log.conf /etc/nginx/conf.d/play-metrics.conf
for month in "$(date -u +%Y-%m)" "$(date -u -d "$(date +%Y-%m-01) -1 month" +%Y-%m)"; do
  if curl -fsSL "https://download.db-ip.com/free/dbip-country-lite-$month.mmdb.gz" | gzip -dc > "$app/new.mmdb" &&
    python3 -c 'import maxminddb; maxminddb.open_database("/opt/play-stats/new.mmdb").close()'; then
    mv "$app/new.mmdb" "$app/country.mmdb"
    break
  fi
done
[ -s "$app/country.mmdb" ] || { echo "Country database unavailable"; exit 1; }
chmod 644 "$app/country.mmdb"
if [ ! -s /etc/nginx/play.htpasswd ]; then
  htpasswd -BcC 12 /etc/nginx/play.htpasswd admin
fi
chown root:www-data /etc/nginx/play.htpasswd
chmod 640 /etc/nginx/play.htpasswd
systemctl daemon-reload
systemctl enable play-stats
systemctl restart play-stats
sleep 2
systemctl is-active --quiet play-stats
test -S /run/play-stats/nginx.sock
if ! grep -q 'tag=playstats' "$site"; then
  cp -n "$site" /etc/nginx/play.before-stats
  sed -i '/root \/var\/www\/play;/a\    access_log syslog:server=unix:/run/play-stats/nginx.sock,tag=playstats play_metrics if=$play_count;' "$site"
fi
cat > "$admin" <<'EOF'
# Managed by play-stats
server {
  listen 80;
  listen [::]:80;
  server_name admin.latlas.lol;
  location /.well-known/acme-challenge/ { root /var/www/play-acme; }
  location / { return 301 https://admin.latlas.lol$request_uri; }
}
EOF
if [ ! -s "$cert/fullchain.pem" ]; then
  nginx -t
  systemctl reload nginx
  certbot certonly --webroot -w /var/www/play-acme -d "$domain" --deploy-hook "systemctl reload nginx"
fi
cat >> "$admin" <<'EOF'
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name admin.latlas.lol;
  ssl_certificate /etc/letsencrypt/live/admin.latlas.lol/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/admin.latlas.lol/privkey.pem;
  auth_basic "Latlas Play";
  auth_basic_user_file /etc/nginx/play.htpasswd;
  add_header Cache-Control "private, no-store" always;
  add_header X-Robots-Tag "noindex" always;
  add_header Content-Security-Policy "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" always;
  root /var/lib/play-stats/public;
  location = / { try_files /index.html =404; }
  location / { return 404; }
}
EOF
nginx -t
systemctl reload nginx
sleep 1
test "$(curl -sS --resolve "$domain:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$domain/")" = 401
echo "Sign in at https://$domain/ as admin"
install -m644 update.sh "$app/"
install -m644 play-stats-update.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now play-stats-update.timer
