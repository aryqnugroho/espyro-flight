/** Widths in metres, in bake-map.py kind order. Include the railway in clearance tests. */
export const WIDTH = [11, 8.5, 7, 4.2, 3, 3.4];
type Segment = { x: number; z: number; dx: number; dz: number; length: number; radius: number };
const cell = (v: number) => Math.floor(v / 48);
const key = (i: number, j: number) => i * 1024 + j;

export function roadNetwork(roads: number[][]) {
  const grid = new Map<number, Segment[]>(), candidates: [number, number, number][] = [];
  for (const [kind, ...line] of roads) {
    let next = 34;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [x, z, u, v] = line.slice(i, i + 4), length = Math.hypot(u - x, v - z);
      if (!length) continue;
      const dx = (u - x) / length, dz = (v - z) / length, radius = WIDTH[kind] / 2;
      const segment = { x, z, dx, dz, length, radius }, pad = radius + 4;
      for (let a = cell(Math.min(x, u) - pad); a <= cell(Math.max(x, u) + pad); a++) {
        for (let b = cell(Math.min(z, v) - pad); b <= cell(Math.max(z, v) + pad); b++) {
          const id = key(a, b);
          if (!grid.has(id)) grid.set(id, []);
          grid.get(id)!.push(segment);
        }
      }
      if (kind > 2) continue;
      // The left shoulder is the outer edge of the divided highway in Raci.
      for (; next < length; next += 68) {
        candidates.push([x + dx * next + dz * (radius + 2.4), z + dz * next - dx * (radius + 2.4), Math.atan2(dx, dz)]);
      }
      next -= length;
    }
  }
  function paved(x: number, z: number, extra = 0.5) {
    const nearby = grid.get(key(cell(x), cell(z)));
    if (!nearby) return false;
    for (const s of nearby) {
      const a = x - s.x, b = z - s.z, t = Math.max(0, Math.min(s.length, a * s.dx + b * s.dz));
      if ((a - t * s.dx) ** 2 + (b - t * s.dz) ** 2 <= (s.radius + extra) ** 2) return true;
    }
    return false;
  }
  const poles: typeof candidates = [];
  for (const p of candidates) {
    const [x, z] = p;
    if (x * x + z * z > 2600 ** 2 || paved(x, z, 2) || poles.some(([u, v]) => (x - u) ** 2 + (z - v) ** 2 < 22 ** 2)) continue;
    poles.push(p);
  }
  return { paved, poles };
}
