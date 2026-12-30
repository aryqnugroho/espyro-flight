import * as THREE from 'three';
import { MAP_UV } from './terrain';

/** Direction to the morning sun, ~19 degrees high for sculpted raking light. The strip points 11 degrees east of north, so east is a little toward +z. */
export const SUN = new THREE.Vector3(0.76, 0.285, 0.34).normalize();
export const GOLD = 2.399963; // golden angle
/** Shared by everything that moves with the air: seconds, wind speed near the ground in m/s, and 0 to 1 for the mist at the edge of the map. */
export const air = { time: { value: 0 }, wind: { value: new THREE.Vector2() }, drift: { value: new THREE.Vector2() }, mist: { value: 0 } };

export const GLSL_NOISE = `
  float hash2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.0), f.x), f.y); }`;

/**
 * Light that is shared by everything on the ground. `light.ts` fills the first group once while loading, `clouds.ts` the weather, and `world.ts` moves the mist.
 * Until then the pictures are neutral, so a material never waits for them.
 */
const flat = (...v: number[]) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1); t.needsUpdate = true; return { value: t as THREE.Texture }; };
export const glow = {
  /** Colour of the sunlit things around a place, and in alpha the share of the sky it sees. */ giMap: flat(0, 0, 0, 255), giOn: { value: 0 },
  /** Height of the things on a place, and height up to which they keep the sun away, in 0.1 m. */ topMap: flat(0, 0, 0, 0),
  /** Distance to the water line and level of the river, see `riverPicture`. */ riverMap: flat(255, 0, 0, 0), riverBox: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** Share of the sky that clouds cover, repeating. */ weatherMap: flat(0, 0, 0, 0), weatherAt: { value: new THREE.Vector2() }, cloudShade: { value: 0 },
  mistBox: { value: new THREE.Vector4() }, mistTop: { value: 0 }, mistSteps: { value: 0 }, mistDense: { value: 0 }, mistGlow: { value: new THREE.Vector3() }, mistSky: { value: new THREE.Vector3() }, mistDrift: air.drift,
};
/** Metres that one picture of the weather covers, and height of the cloud base. */
export const WEATHER = 11000, BASE = 1150;
const SUN_GLSL = `vec3(${SUN.toArray().map((v) => v.toFixed(5)).join()})`;
const GLOW = `
  uniform sampler2D giMap, topMap, riverMap, weatherMap; uniform vec4 riverBox, mistBox; uniform vec2 weatherAt, mistDrift; uniform vec3 mistGlow, mistSky; uniform float giOn, cloudShade, mistTop, mistSteps, mistDense;
  vec2 mapUv(vec2 at) { return ${MAP_UV('at')}; }
  /** Metres outside the water line, and the level of the water. */
  vec2 riverAt(vec2 at) { vec2 uv = (at - riverBox.xy) / (riverBox.zw - riverBox.xy); if (min(uv.x, uv.y) <= 0.0 || max(uv.x, uv.y) >= 1.0) return vec2(95.0, 0.0); vec2 v = textureLod(riverMap, uv, 0.0).rg * 255.0; return vec2(v.x * 0.5 - 32.0, v.y * 0.05); }
  float sunThrough(vec2 at) { return 1.0 - cloudShade * smoothstep(0.50, 0.72, texture2D(weatherMap, (at + ${(BASE / SUN.y).toFixed(1)} * vec2(${SUN.x.toFixed(4)}, ${SUN.z.toFixed(4)}) + weatherAt) / ${WEATHER.toFixed(1)}, 1.0).r); }
  /** Thin mist that lies on the river, marched from the eye to the surface. Trees and boats cut the low sun out of it, which draws the shafts. */
  vec4 riverMist(vec3 eye, vec3 to) {
    vec3 ray = to - eye; float t0 = 0.0, t1 = 1.0, up = (mistTop - eye.y) / (abs(ray.y) < 0.001 ? 0.001 : ray.y);
    if (ray.y < 0.0) t0 = max(t0, up); else t1 = min(t1, up);
    vec2 inv = 1.0 / (abs(ray.xz) + 0.0001) * (step(0.0, ray.xz) * 2.0 - 1.0), a = (mistBox.xy - eye.xz) * inv, b = (mistBox.zw - eye.xz) * inv, lo = min(a, b), hi = max(a, b);
    t0 = max(t0, max(lo.x, lo.y)); t1 = min(t1, min(hi.x, hi.y)); if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
    float piece = (t1 - t0) / mistSteps, metres = piece * length(ray), t = t0 + piece * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), c = dot(normalize(ray), ${SUN_GLSL});
    float forward = 0.32 + 1.5 * pow(0.5 + 0.5 * c, 7.0); vec4 sum = vec4(0.0, 0.0, 0.0, 1.0);
    for (int i = 0; i < 8; i++) {
      if (float(i) >= mistSteps) break;
      vec3 p = eye + ray * t; t += piece; vec2 r = riverAt(p.xz); float h = p.y - r.y; if (r.x > 34.0) continue;
      float wisp = noise2((p.xz - mistDrift * 0.45) * 0.043 + p.y * 0.11) * 0.65 + noise2((p.xz - mistDrift * 0.6) * 0.13 - p.y * 0.2) * 0.35;
      float thick = smoothstep(34.0, -6.0, r.x) * exp(-max(0.0, h) * 0.24) * smoothstep(0.26, 0.86, wisp) * mistDense;
      float kept = textureLod(topMap, mapUv(p.xz), 0.0).g * 25.5, lit = smoothstep(-1.2, 1.2, h - 3.0 - kept), gone = exp(-thick * metres);
      sum.rgb += sum.a * (1.0 - gone) * (mistGlow * lit * forward + mistSky); sum.a *= gone;
    }
    return sum;
  }`;
const SHADED = `reflectedLight.directDiffuse *= 1.0 - 0.72 * smoothstep(0.8, 3.4, textureLod(topMap, mapUv(vWorld.xz), 0.0).g * 25.5);`;
/** Light that other things throw back, after the lamps and the sky have been added. `share` is how much of the shade at the foot counts for this material. */
const BOUNCE = (share: number) => `
  { vec4 gi = texture2D(giMap, mapUv(vWorld.xz)); vec3 up_ = inverseTransformDirection(normal, viewMatrix); float seen = mix(1.0, gi.a, giOn * ${share.toFixed(2)});
    reflectedLight.directDiffuse *= sunThrough(vWorld.xz);
    reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * seen + diffuseColor.rgb * gi.rgb * giOn * (0.9 * (1.0 - gi.a) * ${share.toFixed(2)} + 0.34 * (0.5 - 0.5 * up_.y)); }`;
const MIST = `if (mistSteps > 0.5) { vec4 mist_ = riverMist(cameraPosition, vWorld); gl_FragColor.rgb = gl_FragColor.rgb * mist_.a + mist_.rgb; }`;

interface Patch { /** Light added on top of the lit surface, such as a mirrored sky: works on `outgoingLight`. */ finish?: string; /** Share of the shade on the ground around it that this material takes, 0 to 1. */ shade?: number; /** Reads the shade of trees and houses from the baked map, where no painted shadow lies. */ shaded?: boolean; colour: string; uniforms?: Record<string, THREE.IUniform>; head?: string; vertexHead?: string; vertex?: string }
/** Adds the world position and own GLSL to a standard material, so light and fog keep working. */
export function patch<M extends THREE.Material>(m: M, { colour, uniforms = {}, head = '', vertexHead = '', vertex = '', finish = '', shade = 0, shaded = false }: Patch) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, glow, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${vertexHead}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_INSTANCING\nvWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;\n#else\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;\n#endif\n${vertex}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld;${GLSL_NOISE}\n${GLOW}\n${head}`).replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`)
      .replace('#include <aomap_fragment>', (m as unknown as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial ? '' : BOUNCE(shade) + (shaded ? SHADED : '')).replace('#include <opaque_fragment>', `${finish}\n#include <opaque_fragment>`).replace('#include <tonemapping_fragment>', `${MIST}\n#include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => colour + vertex + finish + shade + shaded;
  return m;
}

/** Repeatable random numbers, so every player gets the same map. */
export function random(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A picture that is painted while the game loads. `data` pictures hold numbers for a shader instead of colours. */
export function painted(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, data = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const map = new THREE.CanvasTexture(c); map.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

/** Dark once per spot, however many parts lie above it. For the shadows of things that never move. */
export const stillShadow = (opacity: number) => new THREE.MeshBasicMaterial({
  color: '#0c191c', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -90,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
});

// A single repeating aggregate tile shared by the strip, roads and exposed soil.
// Red holds fine asphalt grain, green holds larger gravel with a sunlit rim.
let aggregate: THREE.Texture | undefined;
export function mineralTile() {
  if (aggregate) return aggregate;
  const tile = painted(256, 256, g => {
    const rnd = random(739), pixels = g.createImageData(256, 256);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 38 + 91 * (rnd() + rnd());
      data[i + 1] = 62 + 92 * rnd();
      data[i + 3] = 255;
    }
    for (let i = 0; i < 1800; i++) {
      const cx = Math.floor(256 * rnd()), cy = Math.floor(256 * rnd());
      const radius = .8 + 3.4 * rnd() ** 3, shade = 78 + 115 * rnd();
      for (let y = -4; y <= 4; y++) for (let x = -5; x <= 5; x++) {
        const d = (x + y * .34) ** 2 + 1.6 * y * y;
        if (d > radius * radius) continue;
        const index = 4 * (((cy + y) & 255) * 256 + ((cx + x) & 255));
        data[index + 1] = shade + 58 * (x - y * .4) / radius;
      }
    }
    g.putImageData(pixels, 0, 0);
  }, true);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  return aggregate = tile;
}
