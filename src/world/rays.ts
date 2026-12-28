import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SUN } from './shading';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', LENGTH = 0.85, TAPS = 9;
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform vec2 sun; uniform float aspect, strength, reach; ${fragmentShader}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...more }));

/**
 * Crepuscular rays: the bright sky around the sun is drawn out away from it, and trees, clouds, roofs and the aircraft cut dark lanes into it.
 * It works on a copy of the finished picture at one sixth of its size, and only while the sun is near the picture.
 */
export class Rays {
  private copy = new THREE.FramebufferTexture(4, 4); private small = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }));
  private shared = { sun: { value: new THREE.Vector2() }, aspect: { value: 1 }, strength: { value: 0 } }; private at = new THREE.Vector3(); private size = new THREE.Vector2();
  private bright = pass(`void main() { vec3 c = texture2D(map, vUv).rgb; float far = length((vUv - sun) * vec2(aspect, 1.0)); gl_FragColor = vec4(c * smoothstep(0.7, 1.0, dot(c, vec3(0.3, 0.6, 0.1))) * exp(-far * far * 9.0), 1.0); }`, { map: { value: null }, ...this.shared });
  private drawn = [LENGTH, LENGTH / TAPS].map((reach) => pass(`void main() { vec2 step_ = (sun - vUv) * reach / ${TAPS}.0, at = vUv; vec3 sum = vec3(0.0); float weight = 0.0; for (int i = 0; i < ${TAPS}; i++) { float w = 1.0 - 0.07 * float(i); sum += texture2D(map, at).rgb * w * step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0); weight += w; at += step_; } gl_FragColor = vec4(sum / weight, 1.0); }`, { map: { value: null }, reach: { value: reach }, ...this.shared }));
  private add = pass('void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb * vec3(1.0, 0.9, 0.7) * strength, 1.0); }', { map: { value: null }, ...this.shared }, { blending: THREE.AdditiveBlending, transparent: true });

  draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    const { at, size, small, shared } = this, ahead = camera.getWorldDirection(at).dot(SUN), wide = Math.cos(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.hypot(1, camera.aspect))); // cosine from the middle to a corner
    shared.strength.value = 0.65 * THREE.MathUtils.smoothstep(ahead, wide - 0.16, wide + 0.06); if (shared.strength.value < 0.01 || ahead < 0.05) return false;
    renderer.getDrawingBufferSize(size); if (this.copy.image.width !== size.x || this.copy.image.height !== size.y) { this.copy.dispose(); this.copy = new THREE.FramebufferTexture(size.x, size.y); this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter; for (const t of small) t.setSize(Math.ceil(size.x / 6), Math.ceil(size.y / 6)); }
    renderer.copyFramebufferToTexture(this.copy); at.copy(SUN).multiplyScalar(5000).add(camera.position).project(camera); shared.sun.value.set(at.x / 2 + 0.5, at.y / 2 + 0.5); shared.aspect.value = camera.aspect;
    const run = (quad: FullScreenQuad, from: THREE.Texture, to: THREE.WebGLRenderTarget | null) => { (quad.material as THREE.ShaderMaterial).uniforms.map.value = from; renderer.setRenderTarget(to); quad.render(renderer); }, clear = renderer.autoClear; renderer.autoClear = false;
    run(this.bright, this.copy, small[0]); run(this.drawn[0], small[0].texture, small[1]); run(this.drawn[1], small[1].texture, small[0]); run(this.add, small[0].texture, null); renderer.autoClear = clear;
    return true;
  }
}
