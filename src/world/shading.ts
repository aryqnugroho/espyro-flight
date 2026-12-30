import * as THREE from 'three';

/** Direction to the morning sun, ~19 degrees high for sculpted raking light. The strip points 11 degrees east of north, so east is a little toward +z. */
export const SUN = new THREE.Vector3(0.76, 0.285, 0.34).normalize();
export const GOLD = 2.399963; // golden angle
/** Shared by everything that moves with the air: seconds, wind speed near the ground in m/s, and 0 to 1 for the mist at the edge of the map. */
export const air = { time: { value: 0 }, wind: { value: new THREE.Vector2() }, drift: { value: new THREE.Vector2() }, mist: { value: 0 } };

export const GLSL_NOISE = `
  float hash2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.0), f.x), f.y); }`;

interface Patch { colour: string; uniforms?: Record<string, THREE.IUniform>; head?: string; vertexHead?: string; vertex?: string }
/** Adds the world position and own GLSL to a standard material, so light and fog keep working. */
export function patch<M extends THREE.Material>(m: M, { colour, uniforms = {}, head = '', vertexHead = '', vertex = '' }: Patch) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${vertexHead}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;\n${vertex}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld;${GLSL_NOISE}\n${head}`).replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`);
  };
  m.customProgramCacheKey = () => colour + vertex;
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
