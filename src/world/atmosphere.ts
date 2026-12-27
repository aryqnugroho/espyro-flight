import * as THREE from 'three';
import { SUN } from './shading';

/**
 * Light scattered by the air. Molecules (Rayleigh) turn it blue overhead and warm near a low sun, dust and moisture (Mie) make the glow around the sun.
 * The sun stands still in this game, so the sky is worked out once while loading and kept in two small tables. The haze over the land and the light on
 * every object come from the same numbers.
 */
type Colour = [number, number, number];
const EARTH = 6.36e6, TOP = 6.42e6, HIGH_R = 8000, HIGH_M = 1200; // m: radius, end of the air, height over which the air and the dust thin out
const RAYLEIGH: Colour = [5.8e-6, 13.5e-6, 33.1e-6], MIE = 6.8e-6, FORWARD = 0.82; // per metre at the ground; a golden hazy morning at the coast
const SIZE = 48, HORIZON = 0.72; // cells of a table, brightness of the horizon at right angles to the sun

const phaseR = (c: number) => (3 / (16 * Math.PI)) * (1 + c * c);
const phaseM = (c: number) => { const g = FORWARD; return ((3 / (8 * Math.PI)) * (1 - g * g) * (1 + c * c)) / ((2 + g * g) * (1 + g * g - 2 * g * c) ** 1.5); };

/** Air between a point and the end of the atmosphere along a direction: metres at ground density for molecules and dust. */
function depth(y: number, up: number, steps: number): [number, number] {
  const r = EARTH + y, long = -r * up + Math.sqrt(Math.max(0, r * r * (up * up - 1) + TOP * TOP)), d = long / steps; let a = 0, b = 0;
  for (let i = 0; i < steps; i++) { const t = (i + 0.5) * d, h = Math.sqrt(r * r + t * t + 2 * r * t * up) - EARTH; a += Math.exp(-h / HIGH_R) * d; b += Math.exp(-h / HIGH_M) * d; }
  return [a, b];
}
const through = ([a, b]: [number, number]) => RAYLEIGH.map((k) => Math.exp(-k * a - 1.1 * MIE * b)) as Colour;

/** Light that arrives from a direction with this rise (`up`, sine) and this cosine toward the sun: from molecules with their phase, and from dust without it. */
export function scatter(up: number, toSun: number): { r: Colour; m: Colour } {
  const from = 60, start = EARTH + from, long = -start * up + Math.sqrt(start * start * (up * up - 1) + TOP * TOP), steps = 24, r: Colour = [0, 0, 0], m: Colour = [0, 0, 0]; let a = 0, b = 0, before = 0;
  for (let i = 0; i < steps; i++) {
    const end = long * ((i + 1) / steps) ** 2, d = end - before, t = before + d / 2, high = Math.sqrt(start * start + t * t + 2 * start * t * up) - EARTH, da = Math.exp(-high / HIGH_R) * d, db = Math.exp(-high / HIGH_M) * d; before = end; // short steps in the dense air
    const light = through(((q) => [q[0] + a + da / 2, q[1] + b + db / 2])(depth(high, SUN.y, 6)) as [number, number]); a += da; b += db;
    for (let k = 0; k < 3; k++) { r[k] += light[k] * da * RAYLEIGH[k]; m[k] += light[k] * db * MIE; }
  }
  const p = phaseR(toSun); return { r: r.map((v) => v * p) as Colour, m };
}
const flat = Math.hypot(SUN.x, SUN.z), cosine = (up: number, side: number) => SUN.y * up + flat * Math.sqrt(1 - up * up) * side;
/** Colour of the clear sky; `side` is the cosine between the compass directions of the view and the sun. */
export function sky(up: number, side: number): Colour { const c = cosine(up, side), { r, m } = scatter(up, c), p = phaseM(Math.min(c, 0.97)); return r.map((v, k) => (v + m[k] * p) * EXPOSURE) as Colour; }
const at90 = scatter(0.02, cosine(0.02, 0)), EXPOSURE = HORIZON / (at90.r[1] + at90.m[1] * phaseM(cosine(0.02, 0)));

/** Colour of the sun after its way through the air, brightest channel 1. */
export const SUNLIGHT = (() => { const c = through(depth(0, SUN.y, 24)), top = Math.max(...c); return new THREE.Color(...(c.map((v) => v / top) as Colour)); })();

const vec = (c: number[], k = 1) => `vec3(${c.map((v) => (v * k).toFixed(5)).join()})`, sunWay = vec(SUN.toArray()), sunSide = `vec2(${(SUN.x / flat).toFixed(5)}, ${(SUN.z / flat).toFixed(5)})`;
const PHASE = `float phaseM(float c) { float q = ${(1 + FORWARD ** 2).toFixed(4)} - ${(2 * FORWARD).toFixed(4)} * c; return ${((3 / (8 * Math.PI)) * (1 - FORWARD ** 2) / (2 + FORWARD ** 2)).toFixed(5)} * (1.0 + c * c) / (q * sqrt(q)); }`;

/** The two tables: compass angle from the sun across, square root of the rise upward. */
function tables() {
  const r = new Uint16Array(SIZE * SIZE * 4), m = new Uint16Array(SIZE * SIZE * 4), half = THREE.DataUtils.toHalfFloat, one = half(1);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const up = (j / (SIZE - 1)) ** 2, s = scatter(up, cosine(up, Math.cos((i / (SIZE - 1)) * Math.PI))), k = (j * SIZE + i) * 4;
    r.set([...s.r.map((v) => half(v * EXPOSURE)), one], k); m.set([...s.m.map((v) => half(v * EXPOSURE)), one], k);
  }
  return [r, m].map((data) => { const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return { value: t }; });
}
const [skyR, skyM] = tables();
/** For shaders that show the sky or mirror it: `skyAt(way)` for a unit vector. */
export const SKY = {
  uniforms: { skyR, skyM },
  glsl: `uniform sampler2D skyR, skyM; ${PHASE}
    vec3 skyAt(vec3 way) {
      vec2 at = (vec2(acos(clamp(dot(normalize(way.xz + 1e-5), ${sunSide}), -1.0, 1.0)) / 3.14159265, sqrt(max(way.y, 0.0))) * ${(SIZE - 1).toFixed(1)} + 0.5) / ${SIZE.toFixed(1)};
      return texture2D(skyR, at).rgb + texture2D(skyM, at).rgb * phaseM(0.95 * dot(way, ${sunWay})); // softer than true around the sun, where a screen would only show white
    }`,
};

// ---- Haze: the same light, gathered between the eye and the land. It replaces the fog of three.js in every material and is added before the tone mapping, as light is ----
const ring = [-1, 0, 1].map((side) => scatter(0.03, cosine(0.03, side))), fit = (get: (s: { r: Colour; m: Colour }) => Colour) => { const [a, b, c] = ring.map(get); return [b, b.map((_, k) => (c[k] - a[k]) / 2), b.map((v, k) => (c[k] + a[k]) / 2 - v)].map((v) => vec(v, EXPOSURE)); };
const [r0, r1, r2] = fit((s) => s.r), [m0, m1, m2] = fit((s) => s.m), chunk = THREE.ShaderChunk;
chunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vHazeWay;\n#endif'; chunk.fog_vertex = '#ifdef USE_FOG\nvHazeWay = mvPosition.xyz * mat3(viewMatrix);\n#endif'; // back into world directions
chunk.fog_pars_fragment = `#ifdef USE_FOG\nuniform float fogDensity; varying vec3 vHazeWay; ${PHASE.replace('phaseM', 'hazePhase')}\n#endif`; chunk.fog_fragment = '';
chunk.tonemapping_fragment = `#ifdef USE_FOG
  { float far = length(vHazeWay), mist = fogDensity * fogDensity; vec3 way = vHazeWay / far; float side = dot(normalize(way.xz + 1e-5), ${sunSide});
    vec3 light = ${r0} + side * (${r1} + side * ${r2}) + (${m0} + side * (${m1} + side * ${m2})) * hazePhase(min(dot(way, ${sunWay}), 0.93));
    vec3 clear = exp(-${vec([0.62, 0.84, 1.3], 7.6e-5 * 1e3)} * 0.001 * far * (1.0 + far / 3600.0) - 0.0035 * mist * far);
    gl_FragColor.rgb = mix(mix(light, vec3(0.66, 0.74, 0.78), mist), gl_FragColor.rgb, clear); }
#endif\n${chunk.tonemapping_fragment}`;
