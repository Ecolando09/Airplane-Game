"""Turn a city's real airport (tools/fetch_airport.py) into public/cities/<city>-airport.json.

In the city's local metres (x east, z south, origin at the map's centre, as build_city.py):
runways, taxiways (and a taxi network), aprons, gates and the stands in front of them,
jet bridges, helipads, floodlight masts, fuel tanks, the airport's buildings with a kind,
height and roof style, the control tower, the walk-in terminal's place, tie-down spots,
and (DIA) the concourse train's stations. See docs/plans/11-real-airports.md.

Usage: python tools/build_airport.py <city>
"""
import json, math, os, re, sys
import pyarrow.parquet as pq, shapely
from shapely.geometry import LineString, Point, Polygon, MultiPolygon, box
from shapely.affinity import rotate, translate
from shapely.ops import unary_union, nearest_points

CITY = sys.argv[1]
CFG = json.load(open(os.path.join(os.path.dirname(__file__), 'cities', f'{CITY}.json')))
D = f'tools/data/{CITY}'
OUT = f'public/cities/{CITY}-airport.json'
W, S, E, N = CFG['bbox']
LON0, LAT0 = (W + E) / 2, (S + N) / 2
MX = 111320 * math.cos(math.radians(LAT0))
MZ = 110574


def xy(lon, lat):
    return ((lon - LON0) * MX, -(lat - LAT0) * MZ)


def proj(g):
    return shapely.transform(g, lambda c: [[(x - LON0) * MX, -(y - LAT0) * MZ] for x, y in c])


def flat(coords, nd=1):
    out = []
    for x, z in coords:
        out += [round(x, nd), round(z, nd)]
    return out


def tags(r):
    return dict(r['source_tags'] or [])


def name(r):
    return ((r.get('names') or {}).get('primary') or '').strip()


def metres(v, default):
    """A length tag ("150'", "45 m", "45") in metres."""
    if not v:
        return default
    m = re.match(r"\s*([\d.]+)\s*(ft|'|m)?", str(v))
    if not m:
        return default
    n = float(m.group(1))
    return n * 0.3048 if m.group(2) in ('ft', "'") else n


# The game's runway (as build_city.py places it).
rwc = CFG['runway']
RX, RZ = xy(rwc['lon'], rwc['lat'])
H = math.radians(rwc['heading'])
FX, FZ = math.sin(H), -math.cos(H)
RL = rwc['length']

inf = pq.read_table(f'{D}/airport-infra.parquet').to_pylist()
bld = pq.read_table(f'{D}/airport-bld.parquet').to_pylist()
out = {'city': CITY}

# ---- the aerodrome's outline
aero = None
for r in inf:
    t = tags(r)
    if t.get('aeroway') == 'aerodrome':
        g = proj(shapely.from_wkb(r['geometry']))
        if g.geom_type in ('Polygon', 'MultiPolygon') and (aero is None or g.area > aero.area):
            aero = g
rws = [r for r in inf if r['class'] == 'runway']
if aero is None or aero.distance(Point(RX, RZ)) > 50:
    aero = unary_union([proj(shapely.from_wkb(r['geometry'])) for r in rws] + [Point(RX, RZ)]).convex_hull.buffer(900)
aero = aero.buffer(0)
inside = aero.buffer(150)
out['boundary'] = [flat(p.exterior.simplify(5).coords, 0) for p in getattr(aero, 'geoms', [aero])]

# ---- runways, taxiways, aprons
out['runways'] = []
for r in rws:
    g = proj(shapely.from_wkb(r['geometry']))
    t = tags(r)
    if g.geom_type == 'Polygon':
        rr = g.minimum_rotated_rectangle
        cs = list(rr.exterior.coords)[:4]
        e1 = math.dist(cs[0], cs[1])
        e2 = math.dist(cs[1], cs[2])
        (a, b), wd = ((cs[0], cs[1]), e2) if e1 > e2 else ((cs[1], cs[2]), e1)
        mid = lambda p, q: ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        g = LineString([mid(cs[0], cs[3]) if e1 > e2 else mid(cs[0], cs[1]), mid(cs[1], cs[2]) if e1 > e2 else mid(cs[2], cs[3])])
        width = wd
    else:
        width = metres(t.get('width'), 45)
    if g.geom_type != 'LineString' or not g.intersects(inside):
        continue
    c = g.interpolate(0.5, normalized=True)
    main = c.distance(Point(RX, RZ)) < 250
    out['runways'].append({'p': flat(g.coords), 'w': round(min(80, max(20, width)), 1), 'ref': t.get('ref', ''), **({'main': True} if main else {})})

TAXI = []
out['taxiways'] = []
for r in inf:
    if r['class'] not in ('taxiway', 'taxilane'):
        continue
    g = proj(shapely.from_wkb(r['geometry']))
    if g.geom_type != 'LineString' or not g.intersects(inside):
        continue
    t = tags(r)
    w = metres(t.get('width'), 23 if r['class'] == 'taxiway' else 16)
    w = min(40, max(12, w))
    g = g.simplify(1)
    TAXI.append((g, w))
    out['taxiways'].append({'p': flat(g.coords), 'w': round(w, 1), **({'ref': t['ref']} if t.get('ref') else {})})

APRONS = []
out['aprons'] = []
for r in inf:
    if r['class'] != 'apron':
        continue
    g = proj(shapely.from_wkb(r['geometry']))
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon' or not p.intersects(inside) or p.area < 300:
            continue
        p = p.simplify(1)
        APRONS.append(p)
        out['aprons'].append(flat(p.exterior.coords))
PAVED = unary_union(APRONS + [g.buffer(w / 2) for g, w in TAXI] +
                    [LineString([(rr['p'][i], rr['p'][i + 1]) for i in range(0, len(rr['p']), 2)]).buffer(rr['w'] / 2) for rr in out['runways']])

# ---- buildings: kind, height, roof style
STYLE = {k.lower(): v for k, v in CFG.get('airportStyles', {}).items()}
KINDS = [
    ('tower', r'control tower|atc tower|air traffic control tower|north atc tower|管制'),
    ('hotel', r'hotel|\binn\b|westin|hyatt|marriott|hilton|crowne|regal|sheraton|novotel|suites|crowne|lodge'),
    ('garage', r'garage|parking|car ?park|carpark'),
    ('fire', r'fire|消防'),
    ('hangar', r'hangar|格納庫'),
    ('cargo', r'cargo|fedex|\bups\b|dhl|freight|mail|貨|catering|maintenance|維修|operation'),
    ('concourse', r'concourse|\bpier\b|satellite|midfield|\bgates?\b|客運廊|sky bridge'),
    ('terminal', r'terminal|main hall|jewel|departure|arrival|ターミナル|客運大樓'),
]
DEF_H = {'terminal': 20, 'concourse': 15, 'hangar': 18, 'garage': 16, 'hotel': 30, 'tower': 60, 'fire': 8, 'cargo': 10, 'other': 8}
gates_raw = []
for r in inf:
    t = tags(r)
    if t.get('aeroway') == 'gate':
        g = proj(shapely.from_wkb(r['geometry']))
        gates_raw.append({'pt': g.centroid, 'ref': t.get('ref', '')})
BLD = []
for r in bld:
    g = proj(shapely.from_wkb(r['geometry']))
    nm = name(r)
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon' or p.area < 25:
            continue
        c = p.centroid
        if not inside.contains(c):
            continue
        kind = 'other'
        for k, rx in KINDS:
            if nm and re.search(rx, nm, re.I):
                kind = k
                break
        cls = r['class'] or ''
        if kind == 'other':
            if cls == 'hangar':
                kind = 'hangar'
            elif cls == 'parking':
                kind = 'garage'
            elif cls == 'hotel':
                kind = 'hotel'
            elif cls == 'fire_station':
                kind = 'fire'
        if kind in ('other', 'cargo', 'hotel') and p.area > 1500 and sum(1 for q in gates_raw if q['pt'].distance(p) < 45) >= 3:
            kind = 'concourse'
        if kind == 'other' and cls == 'transportation' and p.area > 6000:
            kind = 'terminal'
        h = r['height'] or ((r['num_floors'] or 0) * 3.6) or DEF_H[kind]
        if kind == 'hangar':
            h = max(h, 12)
        BLD.append({'poly': p.simplify(0.5), 'name': nm, 'kind': kind, 'h': round(min(h, 120), 1), 'roof': r['roof_shape'] or '',
                    'colour': r['roof_color'] or '', 'id': r['id']})
# Things mapped as buildings on a runway or taxiway (antenna huts, signs, an underpass): left out.
RWY = unary_union([LineString([(rr['p'][i], rr['p'][i + 1]) for i in range(0, len(rr['p']), 2)]).buffer(rr['w'] / 2 + 3) for rr in out['runways']])
TWY = unary_union([g.buffer(w / 2) for g, w in TAXI]) if TAXI else Polygon()
BLD = [b for b in BLD if not b['poly'].intersects(RWY) and not (b['poly'].intersects(TWY) and (b['poly'].area < 600 or b['poly'].intersection(TWY).area > 0.3 * b['poly'].area))]
for b in BLD:
    b['style'] = STYLE.get(b['name'].lower(), '')

# ---- gates and stands: a jet parked nose-in, 21 m out from the nearest terminal or concourse wall
FRONTS = [b for b in BLD if b['kind'] in ('terminal', 'concourse')]
BLD_UNION = unary_union([b['poly'] for b in BLD]) if BLD else Polygon()
stands = []
for q in gates_raw:
    best = None
    for b in FRONTS:
        d = b['poly'].exterior.distance(q['pt'])
        if d < 70 and (best is None or d < best[0]):
            best = (d, b)
    if not best:
        continue
    b = best[1]
    ring = b['poly'].exterior
    wall = ring.interpolate(ring.project(q['pt']))
    # The wall's outward normal there.
    a = ring.interpolate(max(0, ring.project(q['pt']) - 2))
    c2 = ring.interpolate(min(ring.length, ring.project(q['pt']) + 2))
    tx, tz = c2.x - a.x, c2.y - a.y
    L = math.hypot(tx, tz) or 1
    nx, nz = -tz / L, tx / L
    if b['poly'].contains(Point(wall.x + nx * 3, wall.y + nz * 3)):
        nx, nz = -nx, -nz
    cx, cz = wall.x + nx * 21, wall.y + nz * 21
    sp = Point(cx, cz)
    if BLD_UNION.distance(sp) < 15 or any(math.hypot(s['x'] - cx, s['z'] - cz) < 38 for s in stands):
        continue
    stands.append({'x': round(cx, 1), 'z': round(cz, 1), 'yaw': round(math.atan2(nx, nz), 3), 'ref': q['ref'], 'wx': round(wall.x, 1), 'wz': round(wall.y, 1),
                   'b': BLD.index(b)})
out['stands'] = stands
# Every stand is on pavement (the map's aprons don't always reach the gates): a paved patch
# from the wall out past the jet's tail where the aprons leave a gap.
patches = []
for st in stands:
    fx, fz = -math.sin(st['yaw']), -math.cos(st['yaw'])
    rx, rz = -fz, fx
    corners = [(st['wx'] + fx * a + rx * b, st['wz'] + fz * a + rz * b) for a, b in [(-2, -24), (-2, 24), (-72, 24), (-72, -24)]]
    # (f points at the building, so the patch runs from the wall back along -f.)
    patch = Polygon(corners)
    if PAVED.intersection(patch).area < 0.85 * patch.area:
        patches.append(patch)
if patches:
    merged = unary_union(patches)
    for q in getattr(merged, 'geoms', [merged]):
        if q.geom_type == 'Polygon' and q.area > 200:
            q = q.simplify(1)
            APRONS.append(q)
            out['aprons'].append(flat(q.exterior.coords))
    PAVED = unary_union([PAVED] + patches)
out['standPatches'] = len(patches)
# Real jet bridges.
out['bridges'] = []
for r in inf:
    if tags(r).get('aeroway') == 'jet_bridge':
        g = proj(shapely.from_wkb(r['geometry']))
        if g.geom_type == 'LineString' and g.intersects(inside):
            out['bridges'].append(flat(g.coords))

# ---- the walk-in terminal: a rectangle the full depth of the gate-richest building
def walkin_for(b):
    """Along a long straight wall with gates in front of it: a rectangle reaching in across the building."""
    p = b['poly']
    mine = [s for s in stands if BLD[s['b']] is b]
    if len(mine) < 2:
        return None
    pts = list(p.exterior.coords)
    best = None
    for k in range(len(pts) - 1):
        (ax, az), (bx, bz) = pts[k], pts[k + 1]
        L = math.hypot(bx - ax, bz - az)
        if L < 70:
            continue
        ux, uz = (bx - ax) / L, (bz - az) / L
        # Inward normal.
        vx, vz = -uz, ux
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        if not p.contains(Point(mx + vx * 2, mz + vz * 2)):
            vx, vz = -vx, -vz
        # Stands in front of this wall (outside it, within 45 m, along its length).
        front = [s for s in mine if -45 < (s['x'] - mx) * vx + (s['z'] - mz) * vz < -8 and abs((s['x'] - mx) * ux + (s['z'] - mz) * uz) < L / 2]
        if not front:
            continue
        for Lw in [210, 180, 150, 120, 100, 80]:
            if Lw > L - 8:
                continue
            us = sorted((s['x'] - mx) * ux + (s['z'] - mz) * uz for s in front)
            um = max(-L / 2 + Lw / 2 + 2, min(L / 2 - Lw / 2 - 2, us[len(us) // 2]))
            # How deep the building is behind this stretch of wall (the least of it).
            depth = 1e9
            for q in range(int(Lw // 6) + 1):
                u = um - Lw / 2 + q * Lw / int(Lw // 6)
                ox, oz = mx + ux * u + vx * 0.5, mz + uz * u + vz * 0.5
                cut = p.intersection(LineString([(ox, oz), (ox + vx * 200, oz + vz * 200)]))
                seg = None
                for sg in getattr(cut, 'geoms', [cut]):
                    if sg.geom_type == 'LineString' and sg.length > 0.5 and Point(sg.coords[0]).distance(Point(ox, oz)) < 1.5:
                        seg = sg
                if seg is None:
                    depth = 0
                    break
                depth = min(depth, seg.length)
            if depth < 20:
                continue
            D = min(depth, 80)
            # v (the layout's) runs from the landside (deep inside) to the airside (this wall): -inward.
            cx = mx + ux * um + vx * (0.5 + D / 2)
            cz = mz + uz * um + vz * (0.5 + D / 2)
            rect = Polygon([(cx + ux * a + vx * c, cz + uz * a + vz * c) for a, c in [(-Lw / 2, -D / 2), (Lw / 2, -D / 2), (Lw / 2, D / 2), (-Lw / 2, D / 2)]])
            if not p.buffer(2).contains(rect):
                continue
            gates = [s for s in front if abs((s['x'] - mx) * ux + (s['z'] - mz) * uz - um) < Lw / 2 - 6]
            if not gates:
                continue
            score = len(gates) * 1000 + Lw + D
            if best is None or score > best[0]:
                best = (score, {'x': round(cx, 1), 'z': round(cz, 1), 'ux': round(ux, 5), 'uz': round(uz, 5), 'vx': round(-vx, 5), 'vz': round(-vz, 5),
                                'len': Lw, 'depth': round(D, 1), 'b': BLD.index(b), 'rect': rect, 'stands': [stands.index(s) for s in gates]})
            break
    return best[1] if best else None


pref = CFG.get('walkinBuilding', '').lower()
cands = sorted(FRONTS, key=lambda b: (b['name'].lower() != pref, -sum(1 for s in stands if BLD[s['b']] is b)))
walk = None
for b in cands:
    walk = walkin_for(b)
    if walk:
        break
if not walk and APRONS:
    # No real terminal fits (a small regional one, or no gates mapped): a walk-in terminal
    # beside the main apron, on its landside edge, facing the apron, with two stands.
    ap0 = max(APRONS, key=lambda a: a.area)
    ref = Point(RX, RZ)
    rr = ap0.minimum_rotated_rectangle
    cs = list(rr.exterior.coords)[:4]
    edges = [(cs[i], cs[(i + 1) % 4]) for i in range(4)]
    best = None
    for (a, b2) in edges:
        mx, mz = (a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2
        L = math.dist(a, b2)
        if L < 70:
            continue
        ux, uz = (b2[0] - a[0]) / L, (b2[1] - a[1]) / L
        # Outward normal (away from the apron's middle): the landside.
        nx, nz = -uz, ux
        if (mx - rr.centroid.x) * nx + (mz - rr.centroid.y) * nz < 0:
            nx, nz = -nx, -nz
        far = Point(mx, mz).distance(LineString([(RX - FX * RL, RZ - FZ * RL), (RX + FX * RL, RZ + FZ * RL)]))
        Lw = min(110, L - 10)
        depth = 34
        # Step back from the apron's edge until it's clear of the taxiways (by 20 m).
        for off in [2, 12, 24, 36, 50]:
            cx, cz = mx + nx * (depth / 2 + off), mz + nz * (depth / 2 + off)
            rect = Polygon([(cx + ux * u + nx * v, cz + uz * u + nz * v) for u, v in [(-Lw / 2, -depth / 2), (Lw / 2, -depth / 2), (Lw / 2, depth / 2), (-Lw / 2, depth / 2)]])
            if rect.distance(TWY) < 20 or rect.intersects(RWY):
                continue
            clash = sum(b['poly'].intersection(rect).area for b in BLD) + PAVED.intersection(rect).area
            score = clash * 10 - far + off * 20
            if best is None or score < best[0]:
                best = (score, cx, cz, ux, uz, nx, nz, Lw, depth, rect, mx - nx * 0 + nx * (off - 2), mz + nz * (off - 2))
            break
    if best:
        _, cx, cz, ux, uz, nx, nz, Lw, depth, rect, mx, mz = best
        # Stands on the apron in front of it (v points from the landside to the airside).
        made = []
        for k in range(2 if Lw < 150 else 3):
            u = (k - (1 if Lw >= 150 else 0.5)) * 42
            sx, sz = mx + ux * u - nx * 21, mz + uz * u - nz * 21
            made.append({'x': round(sx, 1), 'z': round(sz, 1), 'yaw': round(math.atan2(-nx, -nz), 3), 'ref': f'{k + 1}', 'wx': round(mx + ux * u, 1), 'wz': round(mz + uz * u, 1), 'b': -1})
        for st in made:
            stands.append(st)
            sfx, sfz = -math.sin(st['yaw']), -math.cos(st['yaw'])
            srx, srz = -sfz, sfx
            patch = Polygon([(st['wx'] + sfx * a + srx * b2, st['wz'] + sfz * a + srz * b2) for a, b2 in [(-2, -24), (-2, 24), (-72, 24), (-72, -24)]])
            if PAVED.intersection(patch).area < 0.85 * patch.area:
                APRONS.append(patch)
                out['aprons'].append(flat(patch.exterior.coords))
                PAVED = unary_union([PAVED, patch])
        walk = {'x': round(cx, 1), 'z': round(cz, 1), 'ux': round(ux, 5), 'uz': round(uz, 5), 'vx': round(-nx, 5), 'vz': round(-nz, 5), 'len': Lw, 'depth': depth,
                'b': -1, 'rect': rect, 'stands': [stands.index(s) for s in made], 'built': True}
        # Real buildings it stands on are left out.
        for b in BLD:
            if b['poly'].intersects(rect) and b['kind'] not in ('tower',):
                b['skip'] = True
if walk:
    rect = walk.pop('rect')
    if walk['b'] >= 0:
        b = BLD[walk['b']]
        # An open passage from the walk-in's landside doors out through the rest of the
        # building (where the building is deeper than the walk-in), so the doors open outside.
        ux, uz, vx, vz = walk['ux'], walk['uz'], walk['vx'], walk['vz']
        far = 0
        for x, z in b['poly'].exterior.coords:
            far = max(far, -((x - walk['x']) * vx + (z - walk['z']) * vz))
        L2 = walk['len'] / 2
        D2 = walk['depth'] / 2
        strip = Polygon([(walk['x'] + ux * a + vx * c, walk['z'] + uz * a + vz * c) for a, c in [(-L2, -D2 + 1), (L2, -D2 + 1), (L2, -far - 8), (-L2, -far - 8)]])
        # (and the bits of building just outside its airside wall, so its gates open onto the apron)
        air = Polygon([(walk['x'] + ux * a + vx * c, walk['z'] + uz * a + vz * c) for a, c in [(-L2, D2 - 1), (L2, D2 - 1), (L2, D2 + 30), (-L2, D2 + 30)]])
        rest = b['poly'].difference(rect.buffer(0.2)).difference(strip).difference(air)
        b['rest'] = [p for p in getattr(rest, 'geoms', [rest]) if p.geom_type == 'Polygon' and p.area > 20]
        walk['name'] = b['name']
    else:
        walk['name'] = CFG.get('airport', '')
out['walkin'] = walk

# ---- the control tower
tw = None
for b in BLD:
    if b['kind'] == 'tower':
        tw = {'x': round(b['poly'].centroid.x, 1), 'z': round(b['poly'].centroid.y, 1), 'h': max(b['h'], 40), 'r': round(min(9, max(4, math.sqrt(b['poly'].area / math.pi))), 1), 'from': 'map'}
        b['skip'] = True
        if b['h'] >= 30:
            break
if not tw and CFG.get('airportTower'):
    t = CFG['airportTower']
    x, z = xy(t['lon'], t['lat'])
    tw = {'x': round(x, 1), 'z': round(z, 1), 'h': t.get('h', 60), 'r': 5.5, 'from': 'config'}
if not tw:
    # Open ground near the main terminal, clear of pavement and buildings.
    ref = Point(walk['x'], walk['z']) if walk else Point(RX, RZ)
    best = None
    for rad in range(150, 900, 30):
        for k in range(24):
            a = k / 24 * math.tau
            p = Point(ref.x + math.cos(a) * rad, ref.y + math.sin(a) * rad)
            if PAVED.distance(p) < 25 or BLD_UNION.distance(p) < 25 or not aero.contains(p):
                continue
            best = p
            break
        if best:
            break
    best = best or Point(RX + 300, RZ)
    tw = {'x': round(best.x, 1), 'z': round(best.y, 1), 'h': 55 if len(stands) > 20 else 32, 'r': 5.5, 'from': 'placed'}
out['tower'] = tw

out['buildings'] = []
for i, b in enumerate(BLD):
    if b.get('skip'):
        continue
    polys = b.get('rest', [b['poly']]) if 'rest' in b else [b['poly']]
    out['buildings'].append({'k': b['kind'], 'h': b['h'], 'n': b['name'], **({'s': b['style']} if b['style'] else {}), **({'roof': b['roof']} if b['roof'] else {}),
                             'p': [flat(p.exterior.coords) for p in polys], 'all': flat(b['poly'].exterior.coords), 'i': i,
                             **({'walkin': True} if walk and walk['b'] == i else {})})
if walk and walk['b'] >= 0:
    walk['b'] = next(j for j, x in enumerate(out['buildings']) if x.get('walkin'))
for s in stands:
    s['b'] = next((j for j, x in enumerate(out['buildings']) if x['i'] == s['b']), -1) if s['b'] >= 0 else -1

# ---- helipads, masts, tanks
def pts(pred):
    res = []
    for r in inf:
        if pred(r):
            g = proj(shapely.from_wkb(r['geometry']))
            if inside.contains(g.centroid):
                res.append((g, r))
    return res
pads = [{'x': round(g.centroid.x, 1), 'z': round(g.centroid.y, 1)} for g, r in pts(lambda r: tags(r).get('aeroway') == 'helipad')]
masts = [{'x': round(g.centroid.x, 1), 'z': round(g.centroid.y, 1), 'h': round(metres(tags(r).get('height'), 22), 1)} for g, r in pts(lambda r: tags(r).get('tower:type') == 'lighting')]
tanks = [{'x': round(g.centroid.x, 1), 'z': round(g.centroid.y, 1), 'r': round(min(30, max(4, math.sqrt(g.area / math.pi) if g.area > 1 else 7)), 1)} for g, r in pts(lambda r: tags(r).get('man_made') == 'storage_tank')]
# Spots on the aprons away from the gates: tie-downs for small planes, and helipads where none are mapped.
free_aprons = sorted(APRONS, key=lambda a: (any(a.buffer(30).contains(Point(s['x'], s['z'])) for s in stands), -a.area))
spots = []
for a in free_aprons[:4]:
    inner = a.buffer(-15)
    if inner.is_empty:
        continue
    minx, miny, maxx, maxy = inner.bounds
    step = 26
    y = miny
    while y < maxy and len(spots) < 40:
        x = minx
        while x < maxx and len(spots) < 40:
            p = Point(x, y)
            if inner.contains(p) and BLD_UNION.distance(p) > 15 and all(math.hypot(s['x'] - x, s['z'] - y) > 55 for s in stands) and (not walk or math.hypot(walk['x'] - x, walk['z'] - y) > walk['len'] / 2 + 40):
                spots.append({'x': round(x, 1), 'z': round(y, 1)})
            x += step
        y += step
if not pads:
    pads = spots[:3]
    spots = spots[3:]
out['helipads'] = pads[:8]
out['tiedowns'] = spots[:10]
out['masts'] = masts[:200]
out['tanks'] = tanks[:60]

# ---- the taxi network (noded at crossings) and a hold point by the game runway's start
net = unary_union([g for g, w in TAXI]) if TAXI else None
nodes, edges, index = [], [], {}
def node(x, z):
    k = (round(x), round(z))
    if k not in index:
        index[k] = len(nodes)
        nodes.append([round(x, 1), round(z, 1)])
    return index[k]
for ln in (getattr(net, 'geoms', [net]) if net is not None else []):
    if ln.geom_type != 'LineString':
        continue
    cs = list(ln.coords)
    for (x0, z0), (x1, z1) in zip(cs, cs[1:]):
        i, j = node(x0, z0), node(x1, z1)
        if i != j:
            edges.append([i, j, round(math.dist((x0, z0), (x1, z1)), 1)])
out['net'] = {'nodes': nodes, 'edges': edges}
# The biggest connected piece of the network (the hold point must be on it).
adj = [[] for _ in nodes]
for i, j, l in edges:
    adj[i].append(j)
    adj[j].append(i)
comp = [-1] * len(nodes)
sizes = []
for i0 in range(len(nodes)):
    if comp[i0] >= 0 or not adj[i0]:
        continue
    c = len(sizes)
    stack = [i0]
    comp[i0] = c
    n = 0
    while stack:
        i = stack.pop()
        n += 1
        for j in adj[i]:
            if comp[j] < 0:
                comp[j] = c
                stack.append(j)
    sizes.append(n)
main_comp = max(range(len(sizes)), key=lambda c: sizes[c]) if sizes else -1
# Paved links where the map leaves a gap between a stand's pushback spot and the taxiways
# (an apron that isn't mapped right up to the taxiway): a short taxiway, joined to the network.
links = 0
for st in stands:
    fx, fz = -math.sin(st['yaw']), -math.cos(st['yaw'])
    px, pz = st['x'] - fx * 43, st['z'] - fz * 43
    best = None
    for i, (nx, nz) in enumerate(nodes):
        if comp[i] != main_comp:
            continue
        d = math.hypot(nx - px, nz - pz)
        if d < 220 and (best is None or d < best[0]):
            seg = LineString([(px, pz), (nx, nz)])
            if not seg.intersects(BLD_UNION):
                best = (d, i, seg)
    if not best:
        continue
    d, i, seg = best
    gap = seg.difference(PAVED).length
    if gap < 8:
        continue
    j = node(px, pz)
    comp.append(main_comp) if j >= len(comp) else None
    edges.append([j, i, round(d, 1)])
    out['taxiways'].append({'p': flat(seg.coords), 'w': 23.0, 'link': True})
    links += 1
out['links'] = links
start = (RX - FX * (RL / 2 - 70), RZ - FZ * (RL / 2 - 70))
hold = None
best = None
for i, (x, z) in enumerate(nodes):
    ox, oz = x - RX, z - RZ
    along = ox * FX + oz * FZ
    across = -ox * FZ + oz * FX
    if comp[i] == main_comp and 55 <= abs(across) <= 160 and -RL / 2 - 60 <= along <= -RL / 2 + 450:
        d = math.hypot(x - start[0], z - start[1])
        if best is None or d < best:
            best, hold = d, i
out['hold'] = hold

# ---- (DIA) the concourse train: stations along the underground line
train = []
for r in inf:
    t = tags(r)
    if t.get('railway') == 'station' and name(r) in CFG.get('trainStations', []):
        g = proj(shapely.from_wkb(r['geometry']))
        train.append({'n': name(r), 'x': round(g.x, 1), 'z': round(g.y, 1)})
if train:
    order = CFG['trainStations']
    train.sort(key=lambda s: order.index(s['n']))
    out['train'] = {'stations': train, 'label': CFG.get('trainLabels', {})}

json.dump(out, open(OUT, 'w'), separators=(',', ':'))
print(CITY, 'runways', len(out['runways']), 'taxiways', len(out['taxiways']), 'aprons', len(out['aprons']), 'buildings', len(out['buildings']),
      'stands', len(stands), 'bridges', len(out['bridges']), 'walkin', walk and (walk['name'], walk['len'], walk['depth'], len(walk['stands'])),
      'tower', tw['from'], 'pads', len(pads), 'net', len(nodes), 'hold', hold, 'train', len(train), f'{os.path.getsize(OUT) // 1024} KB')
