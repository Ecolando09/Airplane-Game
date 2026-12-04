"""Download the real airport around a city's runway into tools/data/<city>/airport-*.parquet
(run before build_airport.py). From Overture Maps (OpenStreetMap-derived):
 - infrastructure: runways, taxiways, aprons, gates, helipads, floodlight masts, fuel tanks...
 - buildings: terminals, concourses, hangars, garages, the tower, with heights and roof shapes.

Usage:  python tools/fetch_airport.py <city>        (city config: tools/cities/<city>.json)
"""
import json, math, os, sys
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq

CITY = sys.argv[1]
CFG = json.load(open(os.path.join(os.path.dirname(__file__), 'cities', f'{CITY}.json')))
RELEASE = os.environ.get('OVERTURE_RELEASE', '2026-11-18.0')
OUT = f'tools/data/{CITY}'
os.makedirs(OUT, exist_ok=True)
rw = CFG['runway']
R = CFG.get('airportRadius', 5000)  # metres around the runway's centre
dlat = R / 110574
dlon = R / (111320 * math.cos(math.radians(rw['lat'])))
W, S, E, N = rw['lon'] - dlon, rw['lat'] - dlat, rw['lon'] + dlon, rw['lat'] + dlat
proxy = os.environ.get('HTTPS_PROXY')
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', **({'proxy_options': proxy} if proxy else {}))
ROOT = f'overturemaps-us-west-2/release/{RELEASE}/'
for name, path, cols in [
    ('airport-infra', 'theme=base/type=infrastructure/', ['id', 'geometry', 'subtype', 'class', 'names', 'height', 'level', 'source_tags', 'bbox']),
    ('airport-bld', 'theme=buildings/type=building/', ['id', 'geometry', 'height', 'num_floors', 'class', 'subtype', 'names', 'roof_shape', 'roof_height', 'roof_direction', 'roof_orientation', 'facade_color', 'roof_color', 'facade_material', 'roof_material', 'min_height', 'bbox']),
    ('airport-parts', 'theme=buildings/type=building_part/', ['id', 'geometry', 'height', 'num_floors', 'names', 'roof_shape', 'roof_height', 'facade_color', 'roof_color', 'min_height', 'min_floor', 'building_id', 'bbox']),
]:
    d = ds.dataset(ROOT + path, filesystem=s3, format='parquet')
    f = ((ds.field('bbox', 'xmin') < E) & (ds.field('bbox', 'xmax') > W) & (ds.field('bbox', 'ymin') < N) & (ds.field('bbox', 'ymax') > S))
    t = d.to_table(columns=cols, filter=f)
    pq.write_table(t, f'{OUT}/{name}.parquet')
    print(CITY, name, t.num_rows)
