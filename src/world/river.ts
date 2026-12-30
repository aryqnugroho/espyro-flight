/**
 * Sungai Welang, east of the field: its line, banks and level from `scripts/bake-map.py`. Pure numbers, so flight and drawing agree on them.
 * A place near the river is given by its distance along the flow and its distance from the middle; the banks rise from the water to the land beside it.
 */
export interface Reach { /** Metres along the flow. */ along: number; /** Metres from the middle, positive on the left bank seen downstream (east). */ off: number; /** Half the width of the water. */ half: number; /** Height of the water. */ level: number; /** Metres outside the water line, negative in the river. */ out: number; /** Direction of the flow. */ dx: number; dz: number }
/** Width of the sloping bank, and of the strip on both sides that the river draws itself, in metres. */
export const BANK = 7.5, STRIP = 15;
const CELL = 64, FAR = 96; // m: cells of the search table, distance up to which a place knows the river

interface Segment { x: number; z: number; dx: number; dz: number; long: number; along: number; a: number[]; b: number[] }
let segments: Segment[] = [], table = new Map<number, Segment[]>();
const key = (i: number, j: number) => i * 4096 + j, cell = (v: number) => Math.floor(v / CELL) + 1024;
/** Points `[x, z, width, level]` in the direction of the flow. Without them the land is whole. */
export function setRiver(points: number[][] = []) {
  segments = []; table = new Map(); let along = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], long = Math.hypot(b[0] - a[0], b[1] - a[1]); if (long < 0.01) continue;
    const s = { x: a[0], z: a[1], dx: (b[0] - a[0]) / long, dz: (b[1] - a[1]) / long, long, along, a, b }; along += long; segments.push(s);
    for (let j = cell(Math.min(a[1], b[1]) - FAR); j <= cell(Math.max(a[1], b[1]) + FAR); j++) for (let k = cell(Math.min(a[0], b[0]) - FAR); k <= cell(Math.max(a[0], b[0]) + FAR); k++) { const at = key(k, j), list = table.get(at); if (list) list.push(s); else table.set(at, [s]); }
  }
}
export const riverLength = () => { const s = segments.at(-1); return s ? s.along + s.long : 0; };

/** The nearest part of the river, or null when it is farther than 96 m. */
export function riverNear(x: number, z: number): Reach | null {
  const list = table.get(key(cell(x), cell(z))); if (!list) return null;
  let best: Segment | null = null, least = FAR * FAR, at = 0;
  for (const s of list) { const ex = x - s.x, ez = z - s.z, t = Math.min(s.long, Math.max(0, ex * s.dx + ez * s.dz)), d = (ex - t * s.dx) ** 2 + (ez - t * s.dz) ** 2; if (d < least) { least = d; best = s; at = t; } }
  if (!best) return null;
  const { a, b, long, dx, dz } = best, t = at / long, d = Math.sqrt(least), half = (a[2] + (b[2] - a[2]) * t) / 2, side = (x - best.x) * dz - (z - best.z) * dx > 0 ? -1 : 1;
  return { along: best.along + at, off: d * side, half, level: a[3] + (b[3] - a[3]) * t, out: d - half, dx, dz };
}
/** A point of the river by its distance along the flow, moved `off` metres to the side. */
export function riverPoint(along: number, off = 0) {
  let lo = 0, hi = segments.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (segments[m].along <= along) lo = m; else hi = m - 1; }
  const s = segments[lo], t = Math.min(1, Math.max(0, (along - s.along) / s.long)), before = segments[Math.max(0, lo - 1)], after = segments[Math.min(segments.length - 1, lo + 1)];
  // Turn the side direction gradually from one segment to the next.
  const f = t < 0.5 ? t + 0.5 : 1.5 - t, o = t < 0.5 ? before : after; let dx = s.dx * f + o.dx * (1 - f), dz = s.dz * f + o.dz * (1 - f); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  return { x: s.x + s.dx * s.long * t + dz * off * -1, z: s.z + s.dz * s.long * t + dx * off, dx, dz, half: (s.a[2] + (s.b[2] - s.a[2]) * t) / 2, level: s.a[3] + (s.b[3] - s.a[3]) * t };
}

const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** Height of the bank or the bed at a place whose untouched land lies at `land`. */
export function bankHeight(r: Reach, land: number) {
  if (r.out >= BANK) return land;
  if (r.out < 0) return r.level - 2.4 * smooth(-r.out / 7) - 0.12 * Math.min(1, -r.out);
  const t = r.out / BANK, ragged = 0.5 + 0.5 * Math.sin(r.along * 0.21 + Math.sign(r.off) * 1.7) * Math.sin(r.along * 0.057); // here a mud flat, there a steep edge
  return r.level + (land - r.level) * (smooth(t) * (0.55 + 0.45 * ragged) + smooth(t * t) * (0.45 - 0.45 * ragged));
}

/** Distance from the water line in a picture: red is metres outside the water / 0.5 + 64, green the level / 0.05. For the shaders and for the light. */
export function riverPicture(step: number) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const s of segments) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); z0 = Math.min(z0, s.z); z1 = Math.max(z1, s.z); }
  if (!segments.length) x0 = x1 = z0 = z1 = 0;
  x0 -= 110; z0 -= 110; const w = Math.ceil((x1 + 110 - x0) / step), h = Math.ceil((z1 + 110 - z0) / step), data = new Uint8Array(w * h * 2);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const r = riverNear(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step), k = (j * w + i) * 2; data[k] = r ? Math.min(255, Math.max(0, Math.round(r.out * 2 + 64))) : 255; data[k + 1] = r ? Math.min(255, Math.round(r.level * 20)) : 0; }
  return { data, w, h, x0, z0, x1: x0 + w * step, z1: z0 + h * step };
}
