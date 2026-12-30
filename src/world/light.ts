import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SUN, glow } from './shading';
import { LONG, MAP_UV, WIDE } from './terrain';

/** What stands on the land and takes or throws light: a tree or a house, `high` metres tall. Trees have no `l` and are round. */
export interface Body { x: number; z: number; w: number; l?: number; turn?: number; high: number }

/**
 * Global illumination of a scene in which neither the sun nor the houses move, so it is worked out once on the graphics card while the game loads:
 * 1. the heights of all trees and houses are drawn into a map, 2. each place looks toward the sun and notes up to which height it lies in shade,
 * 3. each place looks around in eight directions, measures how much of the sky it sees and gathers the light that sunlit ground, walls and crowns throw back.
 * `patch()` in `shading.ts` puts the result on every material, and the mist over the river reads the shade of step 2.
 */
export function bakeLight(renderer: THREE.WebGLRenderer, small: boolean, ground: THREE.Texture, bodies: Body[]) {
  const w = small ? 1200 : 2400, h = small ? 1000 : 2000;
  const map = (mips = false) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const tops = map(), shade = map(), bounce = map(true), before = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();

  // 1. Heights, the tallest thing wins.
  const box = new THREE.PlaneGeometry(1, 1), shape = new Float32Array(bodies.length * 4), size = new Float32Array(bodies.length * 2), quads = new THREE.InstancedBufferGeometry();
  quads.index = box.index; quads.setAttribute('position', box.getAttribute('position'));
  bodies.forEach((b, i) => { shape.set([b.x, b.z, b.turn ?? 0, b.l ? b.high : -b.high], i * 4); size.set([b.w, b.l ?? b.w], i * 2); });
  quads.setAttribute('shape', new THREE.InstancedBufferAttribute(shape, 4)); quads.setAttribute('size', new THREE.InstancedBufferAttribute(size, 2)); quads.instanceCount = bodies.length;
  const stamp = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `attribute vec4 shape; attribute vec2 size; varying vec2 at; varying float high;
      void main() { at = position.xy * 2.0; high = shape.w; vec2 p = position.xy * size, a = vec2(cos(shape.z), sin(shape.z)), q = shape.xy + vec2(p.x * a.x - p.y * a.y, p.x * a.y + p.y * a.x); gl_Position = vec4(${MAP_UV('q')} * 2.0 - 1.0, 0.0, 1.0); }`,
    fragmentShader: 'varying vec2 at; varying float high; void main() { float r = dot(at, at); if (high < 0.0 && r > 1.0) discard; gl_FragColor = vec4(abs(high) * (high < 0.0 ? 1.0 - 0.45 * r : 1.0) / 25.5, high < 0.0 ? 1.0 : 0.0, 0.0, 1.0); }',
  });
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(quads, stamp), camera = new THREE.Camera(); mesh.frustumCulled = false; scene.add(mesh);
  renderer.setClearColor(0, 0); renderer.setRenderTarget(tops); renderer.clear(); renderer.render(scene, camera);

  const flat = Math.hypot(SUN.x, SUN.z), run = (to: THREE.WebGLRenderTarget, uniforms: Record<string, THREE.IUniform>, body: string) => {
    const quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `varying vec2 vUv; const vec2 SIZE = vec2(${WIDE.toFixed(1)}, ${LONG.toFixed(1)}), SIDE = vec2(${(SUN.x / flat).toFixed(5)}, ${(SUN.z / flat).toFixed(5)}); const float RISE = ${(SUN.y / flat).toFixed(5)}; ${body}` }));
    renderer.setRenderTarget(to);
    // In bands, so that a slow card never holds one draw for long.
    to.scissorTest = true; for (let i = 0; i < 8; i++) { to.scissor.set(0, (h / 8) * i, w, h / 8); renderer.setRenderTarget(to); quad.render(renderer); } to.scissorTest = false;
    quad.material.dispose(); quad.dispose();
  };
  // 2. Shade: the height up to which something toward the sun covers this place.
  run(shade, { tops: { value: tops.texture } }, `uniform sampler2D tops;
    void main() { float own = texture2D(tops, vUv).r * 25.5, top = 0.0; for (int i = 1; i <= 20; i++) { float d = float(i) * 3.7; top = max(top, texture2D(tops, vUv + SIDE * d / SIZE).r * 25.5 - d * RISE); } gl_FragColor = vec4(own, top, texture2D(tops, vUv).g * 25.5, 25.5) / 25.5; }`);
  // 3. Sky and bounce. The horizon only rises, so nothing behind a wall is counted.
  run(bounce, { shade: { value: shade.texture }, ground: { value: ground } }, `uniform sampler2D shade, ground;
    void main() {
      float own = 0.0, sky = 0.0; vec3 sum = vec3(0.0); float turn = fract(52.98 * fract(dot(floor(vUv * SIZE / 4.8), vec2(0.067, 0.0058)))) * 0.785;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398 + turn, horizon = 0.0; vec2 way = vec2(cos(a), sin(a));
        for (int k = 0; k < 4; k++) {
          float d = k == 0 ? 5.0 : k == 1 ? 12.0 : k == 2 ? 26.0 : 55.0; vec2 uv = vUv + way * d / SIZE; vec4 s = texture2D(shade, uv) * 25.5; float up = max(0.0, s.r - 0.8) / d, high = up / sqrt(1.0 + up * up);
          vec3 tone = textureLod(ground, vec2(uv.x, 1.0 - uv.y), 1.0).rgb; float lit = smoothstep(-0.8, 0.8, s.r - s.g);
          // Its side toward us is lit when the sun stands behind us. Between two things the sunlit ground itself shines.
          if (high > horizon) { sum += (high - horizon) * mix(tone, s.b > 12.0 ? vec3(0.10, 0.15, 0.045) : vec3(0.52, 0.42, 0.32), 0.7) * max(0.0, -dot(way, SIDE)) * lit * 2.6; horizon = high; }
          else sum += (1.0 - horizon) * tone * (1.0 - smoothstep(0.2, 2.0, s.g)) * 0.05;
        }
        sky += 1.0 - horizon * horizon * 0.5 - horizon * 0.5;
      }
      gl_FragColor = vec4(min(sum / 8.0 * 2.4, 1.0), sky / 8.0);
    }`);
  tops.dispose(); quads.dispose(); stamp.dispose(); box.dispose();
  renderer.setRenderTarget(before); renderer.setClearColor(clear, alpha);
  glow.giMap.value = bounce.texture; glow.topMap.value = shade.texture; glow.giOn.value = 1;
}
