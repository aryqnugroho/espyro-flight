import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SKY, SUNLIGHT } from './atmosphere';
import { BASE, SUN, WEATHER, air, glow, random } from './shading';

const TOP = 2050, TILES = 8; // m, tiles along one side of the picture of the sky
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Billows in three sizes that repeat in all directions: inverted distance to the nearest of many random points. */
function billows(n: number) {
  const rnd = random(61), out = new Float32Array(n ** 3);
  for (const [cells, share] of [[4, 0.62], [8, 0.26], [16, 0.12]]) {
    const p = Float32Array.from({ length: cells ** 3 * 3 }, rnd), wrap = (v: number) => (v + cells) % cells;
    for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
      const u = (x / n) * cells, v = (y / n) * cells, w = (z / n) * cells, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w); let least = 9;
      for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const q = ((wrap(k + c) * cells + wrap(j + b)) * cells + wrap(i + a)) * 3, d = (i + a + p[q] - u) ** 2 + (j + b + p[q + 1] - v) ** 2 + (k + c + p[q + 2] - w) ** 2; if (d < least) least = d; }
      out[o] += (1 - Math.min(1, Math.sqrt(least))) * share;
    }
  }
  const low = out.reduce((a, b) => Math.min(a, b)), top = out.reduce((a, b) => Math.max(a, b));
  const map = new THREE.Data3DTexture(Uint8Array.from(out, (v) => ((v - low) / (top - low)) * 255), n, n, n); map.format = THREE.RedFormat; map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping; map.minFilter = map.magFilter = THREE.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true;
  return map;
}
/** Where clouds stand: fair weather in loose rows, seen from above. */
function weather(n: number) {
  const out = new Float32Array(n * n), rnd = random(29);
  for (const [cells, share] of [[5, 0.36], [11, 0.34], [23, 0.30]]) {
    const g = Float32Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), a = smooth(u - i), b = smooth(v - j), at = (p: number, q: number) => g[((q % cells) * cells) + (p % cells)]; out[y * n + x] += share * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b); }
  }
  const map = new THREE.DataTexture(Uint8Array.from(out, (v) => Math.min(255, Math.max(0, (v - 0.5) * 1.7 + 0.5) * 255)), n, n, THREE.RedFormat); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.unpackAlignment = 1; map.needsUpdate = true;
  return map;
}

/** The upper half of all directions folded into a square, so one picture holds the sky without a seam. */
const FOLD = `vec2 foldSky(vec3 d) { vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z)); return vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5; }`;
const sky = { cloudsNow: { value: null as THREE.Texture | null }, cloudsLast: { value: null as THREE.Texture | null }, cloudsMix: { value: 1 }, cloudsGain: { value: 1 } };
/** For shaders that show or mirror the clouds: `cloudsAt(way)` gives their light, already dimmed, and in alpha what is left of the sky behind them. */
export const CLOUDS = { uniforms: sky, glsl: `uniform sampler2D cloudsNow, cloudsLast; uniform float cloudsMix, cloudsGain; ${FOLD} vec4 cloudsAt(vec3 way) { vec2 at = foldSky(vec3(way.x, max(way.y, 0.0), way.z)); return mix(textureLod(cloudsLast, at, 0.0), textureLod(cloudsNow, at, 0.0), cloudsMix) * vec4(vec3(cloudsGain), 1.0); }` };

/**
 * Volumetric clouds: rays are marched through a layer from 1150 to 2050 m, and from each sample toward the sun. The sky as seen from the map goes into a
 * square picture, one tile per frame. Two finished pictures are blended while the third is painted, so clouds drift and grow while a frame pays for one small tile only.
 */
export class Clouds {
  private targets: THREE.WebGLRenderTarget[]; private quad: FullScreenQuad; private tile = 0; private side: number; private before = { value: null as THREE.Texture | null }; private keep = { value: 0 }; private turn = { value: 0 }; private seconds = { value: 0 };
  /** Tiles per second: weak devices repaint the sky more slowly. */ pace = 60; private due = 0;
  constructor(private renderer: THREE.WebGLRenderer, small: boolean) {
    const half = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'), scale = half ? 1 : 0.4; this.side = small ? 512 : 1024;
    sky.cloudsGain.value = 1 / scale; this.targets = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(this.side, this.side, { depthBuffer: false, type: half ? THREE.HalfFloatType : THREE.UnsignedByteType }));
    glow.weatherMap.value = weather(small ? 128 : 256);
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, uniforms: { ...SKY.uniforms, shape: { value: billows(small ? 32 : 48) }, weatherMap: glow.weatherMap, weatherAt: glow.weatherAt, before: this.before, keep: this.keep, turn: this.turn, seconds: this.seconds, light: { value: SUNLIGHT } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp sampler3D; varying vec2 vUv; uniform sampler2D weatherMap; uniform sampler3D shape; uniform sampler2D before; uniform vec2 weatherAt; uniform float keep, turn; uniform vec3 light; uniform float seconds; ${SKY.glsl}
        const vec3 SUNWAY = vec3(${SUN.toArray().map((v) => v.toFixed(5)).join()});
        float thick(vec3 p, bool fine) {
          float high = (p.y - ${BASE.toFixed(1)}) / ${(TOP - BASE).toFixed(1)}; if (high < 0.0 || high > 1.0) return 0.0;
          float cover = textureLod(weatherMap, (p.xz + weatherAt) / ${WEATHER.toFixed(1)}, 0.0).r;
          // Flat below, heaped above; a tall heap needs a dense spot in the weather.
          float heap = smoothstep(0.50, 0.82, cover), body = smoothstep(0.46, 0.76, cover) * smoothstep(0.0, 0.06, high) * (1.0 - smoothstep(0.08 + 0.25 * heap, 0.24 + 0.80 * heap, high)); if (body <= 0.02) return 0.0;
          vec3 q = (p + vec3(weatherAt.x, 0.0, weatherAt.y)) / 1650.0 + vec3(0.0, -seconds * 0.0011, 0.0);
          float d = textureLod(shape, q, 0.0).r - (1.0 - body) * 0.98; if (d <= 0.0 || !fine) return clamp(d * 2.4, 0.0, 1.0);
          // Fine billows eat into the rim, most of all at the ragged underside.
          float rag = textureLod(shape, q * 3.7 + 0.37, 0.0).r * 0.62 + textureLod(shape, q * 11.3 + 0.11, 0.0).r * 0.38;
          return clamp((d - (1.0 - rag) * mix(0.44, 0.27, high)) * 3.4, 0.0, 1.0);
        }
        float lobe(float c, float g) { return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
        void main() {
          vec2 q = vUv * 2.0 - 1.0; vec2 f = vec2(q.x + q.y, q.x - q.y) * 0.5; vec3 way = normalize(vec3(f.x, max(0.0, 1.0 - abs(f.x) - abs(f.y)), f.y));
          if (way.y < 0.018) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
          float from = ${BASE.toFixed(1)} / way.y, to = min(${TOP.toFixed(1)} / way.y, from + 9000.0); const int STEPS = ${small ? 26 : 44}; float piece = (to - from) / float(STEPS), t = from + piece * fract(turn + 52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float c = dot(way, SUNWAY), phase = mix(lobe(c, 0.72), lobe(c, -0.18), 0.52) * 12.566; vec4 sum = vec4(0.0, 0.0, 0.0, 1.0); float reach = 0.0, seen = 0.0;
          vec3 above = skyAt(vec3(0.0, 1.0, 0.0)), below = vec3(0.30, 0.31, 0.27);
          for (int i = 0; i < STEPS; i++) {
            vec3 p = way * t; float d = thick(p, true); t += piece; if (d <= 0.0) continue;
            float deep = 0.0; for (int k = 1; k <= 4; k++) deep += thick(p + SUNWAY * (35.0 * float(k * k)), false) * float(2 * k - 1) * 35.0;
            float high = (p.y - ${BASE.toFixed(1)}) / ${(TOP - BASE).toFixed(1)}, a = 1.0 - exp(-d * piece * 0.013);
            // Light that is scattered many times gets through farther than light that came straight.
            vec3 lit = light * (exp(-deep * 0.0115) * phase * 0.62 + exp(-deep * 0.0026) * 0.44) * (0.55 + 0.45 * (1.0 - exp(-d * 5.0))) + mix(below, above * 1.25, smoothstep(0.0, 0.8, high)) * 0.55;
            sum.rgb += sum.a * a * lit; reach += sum.a * a * t; seen += sum.a * a; sum.a *= 1.0 - a; if (sum.a < 0.02) break;
          }
          if (seen > 0.0) { // the air in front of a far cloud
            float far = reach / seen; vec3 clear = exp(-vec3(0.62, 0.84, 1.3) * 7.6e-5 * far * 0.62); sum.rgb = sum.rgb * clear + skyAt(way) * (1.0 - clear) * (1.0 - sum.a);
          }
          // Every pass starts its rays a little farther. Mixed with the passes before, the steps blur into soft billows.
          float low = smoothstep(0.018, 0.075, way.y); gl_FragColor = vec4(sum.rgb * low * ${scale.toFixed(2)}, mix(1.0, sum.a, low)); if (keep > 0.0) gl_FragColor = mix(gl_FragColor, textureLod(before, vUv, 0.0), keep);
        }`,
    }));
    this.side /= TILES; for (let pass = 0; pass < 2; pass++) {
      this.pass(pass / (pass + 1)); [this.now, this.into] = [this.into, this.now]; for (let i = 0; i < TILES * TILES; i++) this.paint(this.now, i);
    }
    this.pass(KEEP);
    sky.cloudsNow.value = sky.cloudsLast.value = this.targets[this.now].texture;
    glow.cloudShade.value = 0.3;
  }
  /** Before a new picture: the one it is mixed with, and where the rays start. */
  private pass(keep: number) { this.before.value = this.targets[this.now].texture; this.keep.value = keep; this.turn.value = (this.turn.value + 0.618) % 1; }
  private last = 0; private now = 1; private into = 2;
  private paint(target: number, tile: number) {
    const { renderer, side } = this, to = this.targets[target], before = renderer.getRenderTarget(), clear = renderer.autoClear;
    to.scissorTest = true; to.scissor.set((tile % TILES) * side, Math.floor(tile / TILES) * side, side, side); renderer.autoClear = false; renderer.setRenderTarget(to); this.quad.render(renderer); renderer.setRenderTarget(before); renderer.autoClear = clear;
  }
  /** Moves the weather and paints what is due. */
  update(dt: number) {
    glow.weatherAt.value.addScaledVector(DRIFT, dt); if (!this.pace) return;
    this.due = Math.min(2, this.due + dt * this.pace);
    while (this.due >= 1) {
      this.due--; if (!this.tile) this.seconds.value = air.time.value;
      this.paint(this.into, this.tile++); sky.cloudsMix.value = this.tile / (TILES * TILES);
      if (this.tile < TILES * TILES) continue;
      // The blend has arrived at `now`. From there it goes on to the picture that is just finished.
      [this.last, this.now, this.into] = [this.now, this.into, this.last]; this.tile = 0; sky.cloudsMix.value = 0;
      sky.cloudsLast.value = this.targets[this.last].texture; sky.cloudsNow.value = this.targets[this.now].texture; this.pass(KEEP);
    }
  }
}
const KEEP = 0.62; // share of the older pictures
const DRIFT = new THREE.Vector2(-1.2, -7.5); // m/s, with the sea breeze
