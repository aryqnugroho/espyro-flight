import { riverNear } from './river';

/** Widths in metres, in bake-map.py kind order. Include the railway in clearance tests. */
export const WIDTH = [11, 8.5, 7, 4.2, 3, 3.4];
type Opening = [start: number, end: number, side: number];
type Segment = { road: number[]; start: number; last: boolean; x: number; z: number; dx: number; dz: number; length: number; radius: number };
const cell = (v: number) => Math.floor(v / 48);
const key = (i: number, j: number) => i * 1024 + j;

export function roadNetwork(roads: number[][]) {
  const grid = new Map<number, Segment[]>(), candidates: [number, number, number][] = [];
  const cuts = new Map<number[], Opening[]>();
  for (const road of roads) {
    const [kind, ...line] = road;
    let next = 34, start = 0;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [x, z, u, v] = line.slice(i, i + 4), length = Math.hypot(u - x, v - z);
      if (!length) continue;
      const dx = (u - x) / length, dz = (v - z) / length, radius = WIDTH[kind] / 2;
      const segment = { road, start, last: i + 4 === line.length, x, z, dx, dz, length, radius }, pad = radius + 4;
      start += length;
      const seen = new Set<Segment>();
      for (let a = cell(Math.min(x, u) - pad); a <= cell(Math.max(x, u) + pad); a++) {
        for (let b = cell(Math.min(z, v) - pad); b <= cell(Math.max(z, v) + pad); b++) {
          const id = key(a, b);
          if (!grid.has(id)) grid.set(id, []);
          const bucket = grid.get(id)!;
          // A segment can share several cells with the same crossing.
          for (const other of bucket) {
            if (kind === 5 || other.road[0] === 5 || other.road === road || seen.has(other)) continue;
            seen.add(other);
            const cross = dx * other.dz - dz * other.dx;
            if (Math.abs(cross) < .24) continue; // parallel carriageways
            const a = other.x - x, b = other.z - z;
            const t = (a * other.dz - b * other.dx) / cross, u = (a * dz - b * dx) / cross;
            if (t < -other.radius || t > length + other.radius || u < -radius || u > other.length + radius) continue;
            const opening = (s: Segment, at: number, branch: Segment, hit: number, direction: number) => {
              if (s.road[0] > 2) return;
              const reach = (branch.radius + .35) / Math.abs(cross);
              // At a T, preserve the opposite shoulder and through-lane dashes.
              const nearStart = hit < .6 && branch.start === 0;
              const nearEnd = hit > branch.length - .6 && branch.last;
              const side = nearStart ? Math.sign(direction) : nearEnd ? -Math.sign(direction) : 0;
              if (!cuts.has(s.road)) cuts.set(s.road, []);
              cuts.get(s.road)!.push([s.start + at - reach, s.start + at + reach, side]);
            };
            opening(segment, t, other, u, cross);
            opening(other, u, segment, t, -cross);
          }
          bucket.push(segment);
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
  return { paved, poles, cuts };
}

/** Sample both edges of each opening, keeping the fade short even on long straights. */
export function roadPoints(road: number[], cuts: Opening[] = []) {
  const points: [number, number, number, number, number][] = [];
  const breaks = new Set(cuts.flatMap(([a, b]) => [a - .45, a, b, b + .45]));
  let along = 0;
  for (let i = 1; i + 3 < road.length; i += 2) {
    const x = road[i], z = road[i + 1], dx = road[i + 2] - x, dz = road[i + 3] - z;
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const steps = Math.ceil(length / 24), samples = [];
    for (let j = 0; j < steps; j++) {
      const at = (j + .5) / steps, fine = riverNear(x + dx * at, z + dz * at) ? 6 : 1; // a bridge follows its arch
      for (let k = 0; k < fine; k++) samples.push(along + (j + k / fine) * length / steps);
    }
    for (const t of breaks) if (t > along && t < along + length) samples.push(t);
    if (i + 5 >= road.length) samples.push(along + length);
    for (const t of samples.sort((a, b) => a - b)) {
      if (points.length && t - points.at(-1)![2] < .02) continue;
      const f = (t - along) / length;
      let left = 1, right = 1;
      for (const [a, b, side] of cuts) {
        const fade = Math.max(a - t, t - b, 0) / .45;
        if (side >= 0) left = Math.min(left, fade);
        if (side <= 0) right = Math.min(right, fade);
      }
      points.push([x + dx * f, z + dz * f, t, left, right]);
    }
    along += length;
  }
  return points;
}
