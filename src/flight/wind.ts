import { Vector3 } from 'three';

/** The team also flies over the river: distances count from a line that runs from the strip 1.8 km toward it. West of the strip nothing changes. */
const ARM = { x: 1800, z: 300 };
function nearest(x: number, z: number) { const t = Math.min(1, Math.max(0, (x * ARM.x + z * ARM.z) / (ARM.x ** 2 + ARM.z ** 2))); return [x - t * ARM.x, z - t * ARM.z] as const; }
/** Metres from the strip, or from the line toward the river. */
export const reach = (x: number, z: number) => Math.hypot(...nearest(x, z));
/** Limits of `reach` in metres: the air gets rough from EDGE on and pushes back fully at LIMIT. */
export const EDGE = 3600, LIMIT = 4400;
/** Where the wind comes from, in radians east of the strip direction. */
export const FROM = 0.14;
const STEADY = 3, GUST = 1.1, PUSH = 9; // m/s: a light sea breeze, mostly along the strip
const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** 0 inside the map, 1 at its limit. The mist follows the same number. */
export const edge = (x: number, z: number) => smooth((reach(x, z) - EDGE) / (LIMIT - EDGE));

/** Slow waves that never repeat together, about -1 to 1. */
const wave = (t: number, a: number, b: number, c: number) => (Math.sin(t * a) + 0.7 * Math.sin(t * b + 1.3) + 0.5 * Math.sin(t * c + 4.1)) / 1.7;

/** Movement of the air at a place and time. `above` is the height over the ground: near it the wind is weaker and the gusts are flatter. */
export function windAt(p: Vector3, above: number, t: number, on: boolean, out: Vector3) {
  const near = 0.5 + 0.5 * smooth(above / 45), far = edge(p.x, p.z), rough = GUST * near * (1 + 2.2 * far), along = t + (p.x * 0.6 + p.z) * 0.02; // gusts travel over the ground
  out.set(0, 0, 0);
  if (on) {
    const v = (STEADY + 1.1 * wave(along, 0.23, 0.41, 0.09)) * near;
    out.set(-Math.sin(FROM) * v + rough * wave(along, 0.9, 1.7, 2.9), rough * 0.55 * smooth(above / 25) * wave(along + 9, 1.1, 2.1, 3.3), Math.cos(FROM) * v + rough * 0.8 * wave(along + 30, 0.8, 1.9, 2.7));
    const eddy = (p.x * 0.8 - p.z * 0.45) / 26 + t * 0.72;
    const shear = smooth(above / 12) * rough;
    out.x += 0.23 * shear * Math.sin(eddy);
    out.y += 0.18 * shear * Math.cos(eddy + p.y / 18);
  }
  if (far) { const [x, z] = nearest(p.x, p.z), d = Math.hypot(x, z); out.x -= (x / d) * PUSH * far; out.z -= (z / d) * PUSH * far; }
  return out;
}
