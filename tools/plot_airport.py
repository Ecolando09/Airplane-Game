"""Draw a city's airport data (public/cities/<city>-airport.json) to a PNG, to check it.
Usage: python tools/plot_airport.py <city> <out.png>"""
import json, sys, math
from PIL import Image, ImageDraw
c, outp = sys.argv[1], sys.argv[2]
d = json.load(open(f'public/cities/{c}-airport.json'))
xs, zs = [], []
for r in d['boundary']:
    xs += r[0::2]; zs += r[1::2]
x0, x1, z0, z1 = min(xs) - 200, max(xs) + 200, min(zs) - 200, max(zs) + 200
S = 2000 / max(x1 - x0, z1 - z0)
im = Image.new('RGB', (int((x1 - x0) * S), int((z1 - z0) * S)), (120, 170, 90))
g = ImageDraw.Draw(im)
P = lambda x, z: ((x - x0) * S, (z - z0) * S)
ring = lambda f: [P(f[i], f[i + 1]) for i in range(0, len(f), 2)]
for r in d['boundary']: g.line(ring(r) + ring(r)[:1], fill=(60, 90, 50), width=2)
for a in d['aprons']: g.polygon(ring(a), fill=(150, 152, 155))
for t in d['taxiways']: g.line(ring(t['p']), fill=(90, 92, 95), width=max(1, int(t['w'] * S)))
for t in d['taxiways']: g.line(ring(t['p']), fill=(240, 200, 40), width=1)
for r in d['runways']: g.line(ring(r['p']), fill=(50, 50, 50) if not r.get('main') else (20, 20, 120), width=max(2, int(r['w'] * S)))
col = {'terminal': (240, 240, 240), 'concourse': (220, 230, 255), 'hangar': (120, 140, 170), 'garage': (160, 150, 140), 'hotel': (230, 200, 150), 'fire': (220, 60, 60), 'cargo': (180, 140, 90), 'other': (200, 190, 170)}
for b in d['buildings']:
    for p in b['p']: g.polygon(ring(p), fill=col[b['k']], outline=(40, 40, 40))
w = d.get('walkin')
if w:
    pts = [(w['x'] + w['ux'] * u * w['len'] / 2 + w['vx'] * v * w['depth'] / 2, w['z'] + w['uz'] * u * w['len'] / 2 + w['vz'] * v * w['depth'] / 2) for u, v in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    g.polygon([P(*q) for q in pts], outline=(255, 0, 255), width=3)
for i, s in enumerate(d['stands']):
    x, z = P(s['x'], s['z'])
    f = (math.sin(s['yaw']) * 0, 0)
    mine = w and i in w['stands']
    g.ellipse([x - 4, z - 4, x + 4, z + 4], fill=(255, 0, 255) if mine else (30, 90, 220))
    g.line([P(s['x'], s['z']), P(s['wx'], s['wz'])], fill=(30, 90, 220), width=1)
for br in d['bridges']: g.line(ring(br), fill=(255, 255, 255), width=2)
for p in d['helipads']: x, z = P(p['x'], p['z']); g.text((x - 3, z - 6), 'H', fill=(255, 255, 255))
for p in d['tiedowns']: x, z = P(p['x'], p['z']); g.rectangle([x - 2, z - 2, x + 2, z + 2], fill=(255, 255, 0))
t = d['tower']; x, z = P(t['x'], t['z']); g.ellipse([x - 6, z - 6, x + 6, z + 6], fill=(255, 120, 0))
if d.get('hold') is not None:
    x, z = P(*d['net']['nodes'][d['hold']]); g.ellipse([x - 7, z - 7, x + 7, z + 7], outline=(255, 0, 0), width=3)
for s in (d.get('train') or {}).get('stations', []): x, z = P(s['x'], s['z']); g.rectangle([x - 6, z - 6, x + 6, z + 6], fill=(0, 200, 0))
im.save(outp)
print(outp, im.size)
