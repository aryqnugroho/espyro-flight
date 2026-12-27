/** The island as a height grid. Drawing and flight read the same triangles, so the aircraft touches what the player sees. */
export const CELL = 24, NX = 200, NZ = 160; // metres, cells
const X0 = (-NX * CELL) / 2, Z0 = (-NZ * CELL) / 2;
export const SEA_FLOOR = -14;

/** Grass strip in the south. Landings go north (-z), from the sea. */
export const FIELD = { x: 0, z: 1000, length: 240, width: 20, height: 12 };
/** Where the glide path meets the strip, and its angle in radians. */
export const TOUCHDOWN = { z: FIELD.z + FIELD.length / 2 - 45, slope: 0.105 };

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(x: number, z: number) { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** Smooth noise from 0 to 1. */
export function noise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
const hills = (x: number, z: number) => 0.55 * noise(x / 420, z / 420) + 0.3 * noise(x / 170 + 9, z / 170) + 0.15 * noise(x / 70, z / 70 + 5);

function shape(x: number, z: number) {
  const coast = Math.hypot(x / 2000, z / 1450) + 0.26 * (noise(x / 520 + 3, z / 520 + 7) - 0.5) + 0.06 * (noise(x / 130, z / 130) - 0.5);
  const land = smooth(1.02, 0.8, coast);
  const ridge = 330 * Math.exp(-(((z + 720 + 130 * Math.sin(x / 480)) / 270) ** 2)) * smooth(1750, 850, Math.abs(x)) * (0.55 + 0.45 * hills(x * 1.7, z * 1.7));
  const wild = SEA_FLOOR + land * (-SEA_FLOOR + 3 + 34 * hills(x, z) + ridge);
  const away = Math.max(Math.abs(x - FIELD.x) - 80, Math.abs(z - FIELD.z) - FIELD.length / 2 - 60); // level ground for the airfield
  return wild + (FIELD.height - wild) * smooth(170, 0, away);
}

const heights = new Float32Array((NX + 1) * (NZ + 1));
for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) heights[j * (NX + 1) + i] = shape(X0 + i * CELL, Z0 + j * CELL);
export const gridHeight = (i: number, j: number) => heights[j * (NX + 1) + i];
export const gridX = (i: number) => X0 + i * CELL, gridZ = (j: number) => Z0 + j * CELL;

/** Height of the ground, or of the sea floor. Cells are split from (0, 0) to (1, 1). */
export function groundHeight(x: number, z: number) {
  const fx = (x - X0) / CELL, fz = (z - Z0) / CELL, i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= NX || j >= NZ) return SEA_FLOOR;
  const u = fx - i, v = fz - j, a = gridHeight(i, j), d = gridHeight(i + 1, j + 1);
  return u > v ? a + (gridHeight(i + 1, j) - a) * u + (d - gridHeight(i + 1, j)) * v : a + (gridHeight(i, j + 1) - a) * v + (d - gridHeight(i, j + 1)) * u;
}
