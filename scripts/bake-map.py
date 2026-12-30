"""Builds public/map from open data around the team's practice field near Raci, Pasuruan.

Run once: python scripts/bake-map.py <data folder>. The folder holds
  bands.npy     red, green, blue, nir of Sentinel-2 scene S2B_49MFM_20260424 and the same pass over 49MGM, 1200 x 1360 px of 10 m (Copernicus)
  ndvi_dry.npy  greenness of three dry-season scenes (12 Aug, 21 Sep, 16 Oct 2026): what stays green then is a tree
  near.npz, far.npz  heights, Terrarium tiles at zoom 13 and 10 (SRTM)
  osm.json      rivers of OpenStreetMap (Overpass)
  osm2.json     roads and railway of OpenStreetMap (Overpass)
  bld.csv       building footprints as hex WKB (Overture Maps)
Needs numpy, scipy, Pillow and pyproj or rasterio.

Game axes: the runway lies on z and points to -z, so the whole world is turned by HEADING. Origin: middle of the strip.
"""
import csv, json, math, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from rasterio.warp import transform

SRC, OUT = Path(sys.argv[1]), Path(__file__).parent.parent / 'public/map'
OUT.mkdir(parents=True, exist_ok=True)
MARK = (112.8460462, -7.6179969)  # pin of the owner on the strip
HEADING, CELL = math.radians(11), 48
X0, X1, Z0, Z1 = -4800, 6720, -4800, 4800  # the map; `MAP` in src/world/terrain.ts holds the same numbers
NX, NZ = (X1 - X0) // CELL, (Z1 - Z0) // CELL
utm = lambda lon, lat: np.array(transform('EPSG:4326', 'EPSG:32749', list(lon), list(lat)))
E0, N0 = utm([MARK[0]], [MARK[1]])[:, 0] - (0, 11)
c, s = math.cos(HEADING), math.sin(HEADING)
to_game = lambda e, n: ((e - E0) * c - (n - N0) * s, -((e - E0) * s + (n - N0) * c))
to_utm = lambda x, z: (E0 + x * c - z * s, N0 - x * s - z * c)

# ---- Satellite: colour of the ground, trees and water ----
bands, dry = np.load(SRC / 'bands.npy').astype(float), np.load(SRC / 'ndvi_dry.npy').min(0)
def pixel(x, z):
    e, n = to_utm(x, z)
    return np.array([(9200020 - n) / 10 - 0.5 - (4252 - 580), (e - 600000) / 10 - 0.5 - (10365 - 580)])
def sample(a, x, z, order=1): return ndi.map_coordinates(a, pixel(x, z), order=order, mode='nearest')
def grid(step): return np.meshgrid(np.arange(X0 + step / 2, X1, step), np.arange(Z0 + step / 2, Z1, step))
PX = 4.8  # metres in a pixel of the picture
gx, gz = grid(PX)
rgb = np.stack([sample(b, gx, gz, 3) for b in bands[:3]], -1)
rgb = np.clip(rgb / (2500, 2450, 2350), 0, 1.2) ** 0.52
grey = rgb.mean(-1, keepdims=True)
rgb = np.clip(grey + (rgb - grey) * 0.8, 0, 1) * (1.1, 1.03, 0.86)
ndwi = (bands[1] - bands[3]) / (bands[1] + bands[3] + 1)
gx, gz = grid(10)
water = ndi.uniform_filter((sample(ndwi, gx, gz) > 0.02).astype(float), 2)[1::2, 1::2] > 0.6
tree = ndi.uniform_filter((sample(dry, gx, gz) > 0.52).astype(float), 2)[1::2, 1::2]
labels, _ = ndi.label(water); sea = labels == labels[60, 470]  # the strait in the north-east
print('water %.3f, sea %.3f, wooded %.3f' % (water.mean(), sea.mean(), (tree > 0.5).mean()))

# ---- Heights ----
def mosaic(name):
    d = np.load(SRC / name); size = 256 * 2 ** int(d['z'])
    def at(lon, lat):
        lat = np.radians(np.asarray(lat)); return np.array([(1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * size - 256 * d['y0'] - 0.5, (np.asarray(lon) + 180) / 360 * size - 256 * d['x0'] - 0.5])
    return d['h'], at
near, at = mosaic('near.npz')
near = ndi.gaussian_filter(ndi.median_filter(np.clip(near, 0, 150), 5), 3)  # radar heights jump by a few metres on flat ground
gx, gz = np.meshgrid(np.arange(NX + 1) * CELL + X0, np.arange(NZ + 1) * CELL + Z0); e, n = to_utm(gx, gz)
lon, lat = (np.array(a).reshape(gx.shape) for a in transform('EPSG:32749', 'EPSG:4326', e.ravel().tolist(), n.ravel().tolist()))
h = np.maximum(1, ndi.map_coordinates(near, at(lon, lat), order=1, mode='nearest'))
i, j = -X0 // CELL, -Z0 // CELL; FIELD = float(round(h[j - 1:j + 2, i - 1:i + 2].mean()))
away = np.maximum(np.abs(gx) - 110, np.abs(gz) - 170); t = np.clip(1 - away / 260, 0, 1); t = t * t * (3 - 2 * t)
h = h + (FIELD - h) * t
at_sea = ndi.map_coordinates(sea.astype(float), [(gz - Z0) / 20 - 0.5, (gx - X0) / 20 - 0.5], order=1, mode='nearest')
h = np.where(at_sea > 0.5, -4, h)

# ---- Sungai Welang: the line of OpenStreetMap with the width seen in the picture and a level that only falls toward the sea ----
line = next(w for w in json.load(open(SRC / 'osm.json', encoding='utf-8'))['elements'] if w['id'] == 142790104)['geometry']
p = np.array(to_game(*utm([q['lon'] for q in line], [q['lat'] for q in line]))).T
d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; fine = np.arange(0, d[-1], 2)
p = np.array([ndi.gaussian_filter1d(np.interp(fine, d, p[:, k]), 7) for k in (0, 1)]).T[::6]  # a point every 12 m
p = p[(np.abs(p[:, 1]) < Z1 + 200) & (p[:, 0] > 1000)]
wide = np.interp(p[:, 1], [-4600, -4200, -2800, -1100, 560, 4800], [74, 54, 42, 34, 30, 24])
bank = ndi.map_coordinates(h, [(p[:, 1] - Z0) / CELL, (p[:, 0] - X0) / CELL], order=1, mode='nearest')
level = ndi.gaussian_filter1d(np.minimum.accumulate(ndi.gaussian_filter1d(np.maximum(bank, 1), 30)) , 20) - 3.1
level = np.maximum(level, 0.12)
river = np.column_stack([p, wide, level])
near_river, by = cKDTree(p).query(np.stack([gx, gz], -1))
t = np.clip(1 - (near_river - 60) / 220, 0, 1); t = t * t * (3 - 2 * t)  # radar heights of trees and roofs must not make cliffs
h = np.where(h > -3.5, h + (np.maximum(1.05, np.clip(h, level[by] + 1.2, level[by] + 3.3)) - h) * t, h)
print('river: %d points, level %.1f to %.1f, bank above it %.1f to %.1f' % (len(p), level.max(), level.min(), (bank - level).min(), (bank - level).max()))
gx, gz = grid(20)
from_river = cKDTree(p).query(np.stack([gx, gz], -1))[0]
water &= sea | (from_river > 48)  # the river has its own bed and water
cover = np.where(water, 255, (tree * 100)).astype('uint8')
def reach(x, z):
    'Distance from the strip, or a longer one along the mapped part of the river, so both keep their small houses and lanes.'
    return np.minimum(np.hypot(x, z), 900 + 3.4 * MAPPED.query(np.stack([x, z], -1))[0])
MAPPED = cKDTree(p[(p[:, 1] > -500) & (p[:, 1] < 3000)])
print('field height', FIELD, 'range', h.min().round(1), h.max().round(1))

# ---- Roads, railway, water lines ----
KIND = {'motorway': 0, 'motorway_link': 2, 'trunk': 1, 'primary': 1, 'trunk_link': 2, 'secondary': 2, 'tertiary': 2, 'tertiary_link': 2, 'unclassified': 3, 'residential': 3, 'living_street': 3, 'service': 3, 'track': 4}
def simplify(p, tol):
    if len(p) < 3: return p
    a, b = p[0], p[-1]; d = b - a; L = math.hypot(*d)
    off = np.abs(d[0] * (p[:, 1] - a[1]) - d[1] * (p[:, 0] - a[0])) / L if L > 1e-6 else np.hypot(*(p - a).T)
    k = int(off.argmax())
    return np.array([a, b]) if off[k] < tol else np.vstack([simplify(p[:k + 1], tol)[:-1], simplify(p[k:], tol)])
roads = []
for w in json.load(open(SRC / 'osm2.json', encoding='utf-8'))['elements']:
    tags = w.get('tags', {}); kind = 5 if tags.get('railway') else KIND.get(tags.get('highway'))
    if kind is None or w['type'] != 'way': continue
    p = np.array(to_game(*utm([q['lon'] for q in w['geometry']], [q['lat'] for q in w['geometry']]))).T
    inside = (p[:, 0] > X0 + 60) & (p[:, 0] < X1 - 60) & (np.abs(p[:, 1]) < Z1 - 60)
    if kind in (3, 4) and reach(*p.T).min() > 3300: continue  # far lanes stay in the picture of the ground
    for run in np.split(np.arange(len(p)), np.flatnonzero(np.diff(inside.astype(int))) + 1):
        if inside[run[0]] and len(run) > 1: roads.append([kind, *simplify(p[run], 0.6).round(1).ravel().tolist()])

# ---- Buildings: each footprint becomes the smallest rectangle around it ----
def ring(blob):
    order = '<' if blob[0] else '>'; kind = struct.unpack(order + 'I', blob[1:5])[0] % 1000; k = 5
    if kind == 6: k = 14  # first part of a multipolygon
    m = struct.unpack(order + 'I', blob[k + 4:k + 8])[0]
    return np.frombuffer(blob, order + 'f8', m * 2, k + 8).reshape(-1, 2)
rings = [ring(bytes.fromhex(r['g'])) for r in csv.DictReader(open(SRC / 'bld.csv'))]
flat = np.concatenate(rings); xy = np.array(to_game(*utm(flat[:, 0], flat[:, 1]))).T
houses, k = [], 0
for r in rings:
    p = xy[k:k + len(r)]; k += len(r); best = None
    for d in np.diff(p, axis=0):
        a = math.atan2(d[1], d[0]); q = p @ np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]); lo, hi = q.min(0), q.max(0); size = hi - lo
        if best is None or size.prod() < best[0]: best = (size.prod(), size, a, (lo + hi) / 2)
    area, (w, l), a, mid = best; x, z = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]) @ mid; far = float(reach(x, z))
    if not (X0 + 80 < x < 6500 and abs(z) < Z1 - 80) or area < 24 or (far > 2600 and area < 300) or far < 30: continue
    k_ = np.hypot(river[:, 0] - x, river[:, 1] - z); i = k_.argmin()
    if k_[i] < river[i, 2] / 2 + 8 + math.hypot(w, l) / 2: continue  # in the bed or on its bank
    if w < l: w, l, a = l, w, a + math.pi / 2
    houses.append((x, z, w, l, a % math.pi, area))
# Large roofs that the open footprints miss, taken from the picture itself
gx, gz = grid(10); shine = np.stack([sample(b, gx, gz) for b in bands[:3]]).mean(0) > 2100
def stamp(step, items, grow):
    m = Image.new('L', (round((X1 - X0) / step), round((Z1 - Z0) / step))); draw = ImageDraw.Draw(m)
    for x, z, w, l, a, *_ in items:
        u, v = np.array([math.cos(a), math.sin(a)]) * (w / 2 + grow), np.array([-math.sin(a), math.cos(a)]) * (l / 2 + grow)
        draw.polygon([tuple((np.array([x, z]) + i * u + j * v - (X0, Z0)) / step) for i, j in ((1, 1), (1, -1), (-1, -1), (-1, 1))], fill=255)
    return np.asarray(m) > 0
shine &= ~stamp(10, houses, 8) & ~water.repeat(2, 0).repeat(2, 1); parts, count = ndi.label(shine); extra = 0
for i, box in enumerate(ndi.find_objects(parts), 1):
    q = np.argwhere(parts[box] == i)
    if len(q) < 10: continue
    p = np.column_stack([gx[box][tuple(q.T)], gz[box][tuple(q.T)]]); best = min((((np.ptp(p @ np.array([math.cos(a), math.sin(a)])) + 8) * (np.ptp(p @ np.array([-math.sin(a), math.cos(a)])) + 8), a) for a in np.arange(0, math.pi / 2, 0.05)))
    if len(q) * 100 < best[0] * 0.62: continue  # not a rectangle: a cloud, a yard or bare soil
    a = best[1]; u, v = p @ np.array([math.cos(a), math.sin(a)]), p @ np.array([-math.sin(a), math.cos(a)]); cu, cv = (u.min() + u.max()) / 2, (v.min() + v.max()) / 2
    w, l, x, z = np.ptp(u) + 8, np.ptp(v) + 8, cu * math.cos(a) - cv * math.sin(a), cu * math.sin(a) + cv * math.cos(a)
    if math.hypot(x, z) < 300 or x > 6500: continue  # the concrete of the airfield
    if w < l: w, l, a = l, w, a + math.pi / 2
    houses.append((x, z, w, l, a % math.pi, w * l)); extra += 1
print('large roofs from the picture:', extra)
houses = np.array(houses)
tone = np.stack([sample(ndi.maximum_filter(b, 1), houses[:, 0], houses[:, 1]) for b in bands[:3]], -1)
bright, red, blue = tone.mean(1), tone[:, 0] / (tone[:, 2] + 1), tone[:, 2] / (tone[:, 0] + 1)
roof = np.select([blue > 1.35, bright > 2300, (red > 1.25) | (houses[:, 5] < 180)], [2, 1, 0], 3)  # tiles, light metal, blue metal, grey
order = np.argsort(reach(houses[:, 0], houses[:, 1])); houses, roof = houses[order], roof[order]
print(len(rings), 'footprints,', len(houses), 'kept, within 1 km', int((np.hypot(houses[:, 0], houses[:, 1]) < 1000).sum()), 'roofs', np.bincount(roof))
table = np.column_stack([houses[:, 0] * 5, houses[:, 1] * 5, houses[:, 2] * 10, houses[:, 3] * 10, houses[:, 4] * 1000, roof]).round().astype('<i2')
(OUT / 'buildings.bin').write_bytes(table.tobytes())

# ---- Cover: 0 to 100 trees, 101 to 201 the same inside a village, 255 water ----
village = ndi.gaussian_filter(stamp(20, houses, 12).astype(float), 1.2) > 0.3
cover = np.where((cover <= 100) & village, cover + 101, cover).astype('uint8')
(OUT / 'ground.bin').write_bytes((h * 100).round().astype('<i2').tobytes() + cover.tobytes())

# ---- Picture of the ground, without what the game builds itself: the strip and the houses ----
hide = stamp(PX, [(0, 0, 10, 148, 0)], 14) | stamp(PX, houses, 7)
weight = ndi.gaussian_filter((~hide).astype(float), 5); fill = np.stack([ndi.gaussian_filter(rgb[..., k] * ~hide, 5) / np.maximum(weight, 1e-3) for k in range(3)], -1)
fill = np.minimum(fill, np.quantile(rgb[1000 - 40:1000 + 40, 1000 - 40:1000 + 40], 0.6, axis=(0, 1)) * 1.15); wide_ = ndi.gaussian_filter((~hide).astype(float), 24)
deep = np.stack([ndi.gaussian_filter(rgb[..., k] * ~hide, 24) / np.maximum(wide_, 1e-3) for k in range(3)], -1) * (1.04, 0.97, 0.9)  # trodden earth in the middle of a dense village
t = np.clip(weight / 0.12, 0, 1)[..., None]; fill = fill * t + deep * (1 - t)
soft = ndi.gaussian_filter(hide.astype(float), 1.2)[..., None]; rgb = rgb * (1 - soft) + fill * soft
image = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype('uint8'))
image.save(OUT / 'ground.webp', quality=76, method=6); image.resize((1200, 1000), Image.LANCZOS).save(OUT / 'ground-s.webp', quality=76, method=6)

# ---- Skyline: highest angle in every direction, in three distances ----
far, at = mosaic('far.npz'); far = ndi.median_filter(far, 9); skyline = []  # single wrong heights stand in the sea
lon0, lat0 = MARK
for a, b in ((7, 19), (19, 32), (32, 62)):
    line = []
    for deg in np.arange(0, 360, 0.75):
        d = np.arange(a, b, 0.1) * 1000; way = math.radians(deg) + HEADING  # 0 is the runway direction, clockwise
        y = ndi.map_coordinates(far, at(lon0 + d * math.sin(way) / (111320 * math.cos(math.radians(lat0))), lat0 + d * math.cos(way) / 111320), order=1, mode='constant')
        line.append(max(0.0, float(((np.maximum(y, 0) - 40 - d * d / 1.48e7) / d).max())))
    skyline.append([round(v, 4) for v in line]); print('skyline', a, b, 'km: up to %.1f deg at %d' % (math.degrees(math.atan(max(line))), np.argmax(line) * 0.75))
(OUT / 'features.json').write_text(json.dumps({'field': FIELD, 'roads': roads, 'river': river.round(2).tolist(), 'skyline': skyline}, separators=(',', ':')))
print(len(roads), 'road pieces,', sum(len(r) // 2 for r in roads), 'points'); print({p.name: p.stat().st_size // 1024 for p in OUT.iterdir()}, 'KB')
