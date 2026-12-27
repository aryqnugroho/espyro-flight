/**
 * The ground around the practice field near Raci, Pasuruan, from the files of `scripts/bake-map.py`.
 * Drawing and flight read the same triangles, so the aircraft touches what the player sees.
 * The map is turned by 11 degrees: the strip lies on the z axis and its heading 01 points to -z.
 */
export const CELL = 48, CELLS = 200, HALF = (CELL * CELLS) / 2; // metres, cells
const COVER = 480, WATER = 255;

/** The concrete strip as measured in the satellite picture. Landings go to -z. */
export const FIELD = { x: 0, z: 0, length: 148, width: 10, height: 16 };
/** Where the glide path meets the strip, and its angle in radians. */
export const TOUCHDOWN = { z: FIELD.z + FIELD.length / 2 - 25, slope: 0.105 };

let heights = new Float32Array((CELLS + 1) ** 2), cover = new Uint8Array(COVER ** 2);
export function setGround(file: ArrayBuffer) { heights = Float32Array.from(new Int16Array(file, 0, (CELLS + 1) ** 2), (h) => h / 100); cover = new Uint8Array(file, (CELLS + 1) ** 2 * 2, COVER ** 2); }
export const gridHeight = (i: number, j: number) => heights[j * (CELLS + 1) + i];
export const gridAt = (i: number) => i * CELL - HALF;

/** Height of the ground, or of the sea floor. Cells are split from (0, 0) to (1, 1). */
export function groundHeight(x: number, z: number) {
  const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL, i = Math.min(CELLS - 1, Math.max(0, Math.floor(fx))), j = Math.min(CELLS - 1, Math.max(0, Math.floor(fz)));
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j)), a = gridHeight(i, j), d = gridHeight(i + 1, j + 1);
  return u > v ? a + (gridHeight(i + 1, j) - a) * u + (d - gridHeight(i + 1, j)) * v : a + (gridHeight(i, j + 1) - a) * v + (d - gridHeight(i, j + 1)) * u;
}
function coverAt(x: number, z: number) {
  const i = Math.floor(((x + HALF) / (2 * HALF)) * COVER), j = Math.floor(((z + HALF) / (2 * HALF)) * COVER);
  return i < 0 || j < 0 || i >= COVER || j >= COVER ? 0 : cover[j * COVER + i];
}
/** Ponds, rivers and the sea. */
export const isWater = (x: number, z: number) => coverAt(x, z) === WATER;
/** Share of the place covered by trees, 0 to 1. */
export const wooded = (x: number, z: number) => { const c = coverAt(x, z); return c === WATER ? 0 : (c > 100 ? c - 101 : c) / 100; };
/** For the ground shader: water in the first channel, villages in the second. */
export const coverMap = () => ({ size: COVER, data: Uint8Array.from({ length: cover.length * 2 }, (_, i) => { const c = cover[i >> 1]; return (i & 1 ? c > 100 && c !== WATER : c === WATER) ? 255 : 0; }) });
