# Play analytics

For Debian 12+ or Ubuntu 22.04+ running the Play nginx site with www-data workers.
On the VPS, from a checkout containing these files, run

    sudo bash deploy/analytics/install.sh

For a conf.d installation use `sudo PLAY_CONF=/etc/nginx/conf.d/play.latlas.lol.conf bash deploy/analytics/install.sh`.
Both domain names must point here and ports 80 and 443 must be reachable.
Check that admin.latlas.lol is available and nginx has no custom routing for it.
Enter a unique password at the prompt. Certbot may ask for contact information and terms.
Visit https://admin.latlas.lol/ as **admin**. To rotate the password use
`sudo htpasswd -BC 12 /etc/nginx/play.htpasswd admin`. Rerun the installer to refresh DB-IP Country Lite.
Certbot manages renewal. Verify with `sudo certbot renew --dry-run`.

The installer leaves game files alone. It adds a filtered Unix socket access log to the Play virtual host,
which supersedes inherited access logging there. Explicit logs elsewhere are unchanged.
Requires direct client addresses in nginx. Behind a proxy, counts and countries may reflect the proxy.
The collector reads request metadata in memory. SQLite stores daily HMACs of IP and user agent
plus aggregate counts for 30 UTC days. No cookies. Review site privacy disclosures before enabling.
Only listed paths count. Update both log.conf and report.py when adding games.
The dashboard refreshes every minute. Check `systemctl status play-stats` if the timestamp stops advancing.

To disable, remove the access_log line containing tag=playstats from the Play site,
move admin.latlas.lol.conf and play-metrics.conf out of /etc/nginx/conf.d,
run `sudo nginx -t && sudo systemctl reload nginx`, then `sudo systemctl disable --now play-stats`.
Data remains under /var/lib/play-stats until removed.

Run tests in this directory with `python3 -B -m unittest`.

## Dedicated deployment channel

The installer enables a timer that checks the public branch `deploy/play-analytics` every ten minutes.
Only changes to deploy/analytics/report.py deploy automatically. Anyone with push access to
that branch can change the collector and dashboard. Limit branch writes to trusted maintainers.
The collector runs as play-stats with private networking and no internet sockets.
Updates restart it briefly. If startup fails the updater restores the previous file.
Use `sudo systemctl disable --now play-stats-update.timer` to stop updates before uninstalling.
To check immediately run `sudo systemctl start play-stats-update.service`.
Review logs with `journalctl -u play-stats-update.service`.
Run the installer manually for changes to configuration, dependencies or services.
