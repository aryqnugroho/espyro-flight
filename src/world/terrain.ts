import { bankHeight, riverNear } from './river';

/**
 * The ground around the practice field near Raci, Pasuruan, from the files of `scripts/bake-map.py`.
 * Drawing and flight read the same triangles, so the aircraft touches what the player sees.
 * The map is turned by 11 degrees: the strip lies on the z axis and its heading 01 points to -z.
 */
export const CELL = 48; // metres
/** Edges of the map. It reaches farther east than west, to the river and the first quarters of Pasuruan. */
export const MAP = { x0: -4800, x1: 6720, z0: -4800, z1: 4800 };
export const WIDE = MAP.x1 - MAP.x0, LONG = MAP.z1 - MAP.z0, COLUMNS = WIDE / CELL, ROWS = LONG / CELL;
const COVER = 20, COVER_W = WIDE / COVER, COVER_H = LONG / COVER, WATER = 255;

/** The concrete strip as measured in the satellite picture. Landings go to -z. */
export const FIELD = { x: 0, z: 0, length: 148, width: 10, height: 16 };
/** Where the glide path meets the strip, and its angle in radians. */
export const TOUCHDOWN = { z: FIELD.z + FIELD.length / 2 - 25, slope: 0.105 };

let heights = new Float32Array((COLUMNS + 1) * (ROWS + 1)), cover = new Uint8Array(COVER_W * COVER_H);
export function setGround(file: ArrayBuffer) { const n = heights.length; heights = Float32Array.from(new Int16Array(file, 0, n), (h) => h / 100); cover = new Uint8Array(file, n * 2, COVER_W * COVER_H); }
export const gridHeight = (i: number, j: number) => heights[j * (COLUMNS + 1) + i];
export const gridX = (i: number) => i * CELL + MAP.x0, gridZ = (j: number) => j * CELL + MAP.z0;

/** Height of the land as if no river had cut into it: roads and rails cross the river at this height. Cells are split from (0, 0) to (1, 1). */
export function landHeight(x: number, z: number) {
  const fx = (x - MAP.x0) / CELL, fz = (z - MAP.z0) / CELL, i = Math.min(COLUMNS - 1, Math.max(0, Math.floor(fx))), j = Math.min(ROWS - 1, Math.max(0, Math.floor(fz)));
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j)), a = gridHeight(i, j), d = gridHeight(i + 1, j + 1);
  return u > v ? a + (gridHeight(i + 1, j) - a) * u + (d - gridHeight(i + 1, j)) * v : a + (gridHeight(i, j + 1) - a) * v + (d - gridHeight(i, j + 1)) * u;
}
/** Height of the ground, of the water in the river, or of the sea floor. */
export function groundHeight(x: number, z: number) {
  const land = landHeight(x, z), r = riverNear(x, z);
  return !r ? land : r.out < 0 ? r.level : bankHeight(r, land);
}
/** The same with the bed of the river below its water. */
export function bedHeight(x: number, z: number) { const land = landHeight(x, z), r = riverNear(x, z); return r ? bankHeight(r, land) : land; }
function coverAt(x: number, z: number) {
  const i = Math.floor((x - MAP.x0) / COVER), j = Math.floor((z - MAP.z0) / COVER);
  return i < 0 || j < 0 || i >= COVER_W || j >= COVER_H ? 0 : cover[j * COVER_W + i];
}
/** Ponds, the river and the sea. */
export const isWater = (x: number, z: number) => coverAt(x, z) === WATER || (riverNear(x, z)?.out ?? 1) < 0;
/** Share of the place covered by trees, 0 to 1. */
export const wooded = (x: number, z: number) => { const c = coverAt(x, z); return c === WATER ? 0 : (c > 100 ? c - 101 : c) / 100; };
/** For the ground shader: water in the first channel, villages in the second. */
export const coverMap = () => ({ width: COVER_W, height: COVER_H, data: Uint8Array.from({ length: cover.length * 2 }, (_, i) => { const c = cover[i >> 1]; return (i & 1 ? c > 100 && c !== WATER : c === WATER) ? 255 : 0; }) });
/** GLSL: a place (x, z) in the pictures that cover the whole map. */
export const MAP_UV = (at: string) => `((${at} - vec2(${MAP.x0.toFixed(1)}, ${MAP.z0.toFixed(1)})) / vec2(${WIDE.toFixed(1)}, ${LONG.toFixed(1)}))`;
