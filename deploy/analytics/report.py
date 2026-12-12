"""Receive local nginx page requests and publish a private rolling report."""
import hashlib
import hmac
import html
import json
import os
import re
import socket
import sqlite3
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlsplit

PAGES = {'/':'Homepage', '/lego-sky.html':'Lego Sky details',
         '/zepplins.html':'Zepplins details', '/legoplane/':'Lego Sky',
         '/zepplins/':'Zepplins', '/astra/':'Astra',
         '/downloads/lego-sky.apk':'Android download',
         '/downloads/lego-sky-psg1.apk':'PSG1 download'}
BOT = re.compile('bot|crawler|spider|preview|headless|curl|wget|python|facebookexternalhit', re.I)


def setup(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS visitors(day TEXT, visitor TEXT, PRIMARY KEY(day,visitor));
        CREATE TABLE IF NOT EXISTS counts(day TEXT, category TEXT, label TEXT, n INTEGER,
            PRIMARY KEY(day,category,label));
    """)


def record(db, raw, now, key, geo):
    if b'playstats: ' not in raw:
        return
    ip, method, status, path, ref, ua = json.loads(raw.split(b'playstats: ', 1)[1])
    path = path.removesuffix('index.html')
    if method != 'GET' or status not in ('200','304') or path not in PAGES or not ua or BOT.search(ua):
        return
    try:
        host = urlsplit(ref).hostname or ''
    except ValueError:
        host = ''
    if not re.fullmatch(r'[a-z0-9.-]{1,120}', host):
        host = 'Direct / unknown'
    day = now.date().isoformat()
    visitor = hmac.digest(key, json.dumps([day,ip,ua]).encode(), hashlib.sha256)[:16]
    country = (geo.get(ip) or {}).get('country',{}).get('iso_code','Unknown') if geo else 'Unknown'
    browser = next((name for token,name in [('Edg','Edge'),('Firefox','Firefox'),('FxiOS','Firefox'),
                    ('Chrome','Chrome'),('CriOS','Chrome'),('Safari','Safari')] if token in ua),'Other')
    device = 'Mobile / tablet' if re.search('Android|iPhone|iPad|Mobile',ua) else 'Desktop / other'
    labels = {'Pages and downloads':PAGES[path], 'Countries':country, 'Browsers':browser,
              'Devices':device, 'Hour (UTC)':now.strftime('%H:00')}
    if host != 'play.latlas.lol':
        labels['External sources and direct requests'] = host
    with db:
        db.execute('INSERT OR IGNORE INTO visitors VALUES (?,?)',(day,visitor))
        db.executemany('INSERT INTO counts VALUES (?,?,?,1) ON CONFLICT DO UPDATE SET n=n+1',
                       [(day,k,v) for k,v in labels.items()])


def render(db, now):
    start = (now.date()-timedelta(days=29)).isoformat()
    with db:
        db.execute('DELETE FROM visitors WHERE day < ?', (start,))
        db.execute('DELETE FROM counts WHERE day < ?', (start,))
    daily = db.execute("""SELECT day, count(*), (SELECT sum(n) FROM counts c
        WHERE c.day=v.day AND category='Pages and downloads') FROM visitors v
        GROUP BY day ORDER BY day DESC""").fetchall()
    today = daily[0][1:] if daily and daily[0][0]==now.date().isoformat() else (0,0)
    out = f"""<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width">
    <meta http-equiv=refresh content=60><title>Latlas Play · Traffic</title>
    <style>body{{background:#09121b;color:#edf6fc;font:16px system-ui;margin:5% auto;width:92%;max-width:1100px}}
    h1,b{{color:#65f7ca}}main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:16px}}
    section{{background:#142330;padding:20px;border-radius:16px}}h2{{font-size:18px;margin-top:0}}
    p{{color:#acc2d5;line-height:1.6}}div{{display:flex;justify-content:space-between;gap:10px;padding:6px 0;
    border-bottom:1px solid #294050;overflow-wrap:anywhere}}b{{white-space:nowrap}}</style>
    <h1>Latlas Play</h1><p>Today · <b>{today[0]:,}</b> estimated visitors · <b>{today[1]:,}</b> requests
    <br>Last 30 days · {sum(r[2] for r in daily):,} requests · Updated {now:%Y-%m-%d %H:%M UTC}</p>
    <main><section><h2>Daily visitors / requests</h2>"""
    out += ''.join(f'<div>{d}<b>{u:,} / {n:,}</b></div>' for d,u,n in daily) or 'Waiting for traffic'
    for cat, in db.execute('SELECT DISTINCT category FROM counts ORDER BY category'):
        out += f'</section><section><h2>{html.escape(cat)}</h2>'
        for label,n in db.execute('SELECT label,sum(n) FROM counts WHERE category=? GROUP BY label ORDER BY 2 DESC,label LIMIT 30',(cat,)):
            out += f'<div>{html.escape(label)}<b>{n:,}</b></div>'
    return out + """</section></main><p>Breakdowns count requests over 30 UTC days. Game loads and download requests
    do not confirm playtime or installs. Visitors are estimated daily by network address and browser.
    Shared networks, VPNs and bots can skew results. IP geolocation by <a style="color:inherit"
    href="https://db-ip.com">DB-IP</a> (Country Lite, CC BY 4.0).</p>"""


def main():
    import maxminddb
    db = sqlite3.connect('traffic.db')
    setup(db)
    key = Path("key").read_bytes()
    sock = socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM)
    path = Path('/run/play-stats/nginx.sock')
    path.unlink(missing_ok=True)
    sock.bind(str(path))
    path.chmod(0o620)
    sock.settimeout(5)
    deadline = 0
    with maxminddb.open_database('/opt/play-stats/country.mmdb') as geo:
        while True:
            now = datetime.now(timezone.utc)
            if time.monotonic() >= deadline:
                tmp = Path('public/report.tmp')
                tmp.write_text(render(db,now))
                tmp.replace('public/index.html')
                deadline = time.monotonic()+30
            try:
                raw = sock.recv(8192)
                record(db,raw,datetime.now(timezone.utc),key,geo)
            except (socket.timeout, ValueError, TypeError):
                continue


if __name__ == '__main__':
    main()
