import * as THREE from 'three';
import { LENS, photoFloor, type Mapping } from '../missions/mapping';
import { groundHeight } from '../world/terrain';
import { drawGroundBase, drawScaleAndNorth, type MapView } from './plan-map';

const MARGIN = 130, SOFT = 0.16; // m around the river, part of a photograph that fades into its neighbours
const MAGNIFY = 9; // times the whole map

/**
 * The orthophoto: every photograph of the gimbal is laid on the ground where the camera saw it, over the ones before.
 * What was missed stays dark, and a photograph from a tilted camera shows leaning houses, as on a real map.
 */
export class Orthophoto {
  private mission: Mapping | null = null; private photo: THREE.WebGLRenderTarget; private map: THREE.WebGLRenderTarget | null = null; private sheet: HTMLCanvasElement | null = null; private stale = false;
  private camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(Math.atan(LENS.high) * 2), LENS.wide / LENS.high, 0.4, 2000); private gaze = new THREE.Euler(0, 0, 0, 'YXZ');
  private stage = new THREE.Scene(); private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; private flat = new THREE.Camera(); private box = { x: 0, z: 0, w: 1, h: 1 };
  private view: MapView = { w: 1, h: 1, cx: 0, cz: 0, scale: 1 }; private whole = 1; private cost = { calls: 0, triangles: 0 };

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private ground: HTMLImageElement, private canvas: HTMLCanvasElement, small: boolean, hdr: boolean, private hidden: () => THREE.Object3D[]) {
    this.photo = new THREE.WebGLRenderTarget(small ? 384 : 640, small ? 288 : 480, { type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.grain = small ? 1.1 : 0.75;
    const material = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { photo: { value: this.photo.texture }, eye: { value: new THREE.Matrix4() }, box: { value: new THREE.Vector4() }, level: { value: 0 }, exposure: { value: 1 } },
      vertexShader: 'uniform vec4 box; varying vec2 ground; void main() { ground = box.xy + vec2(uv.x, 1. - uv.y) * box.zw; gl_Position = vec4(position.xy * 2., 0., 1.); }',
      // The same tone curve as on the screen (ACES of three.js), which it leaves out for pictures that are not shown at once.
      fragmentShader: `uniform sampler2D photo; uniform mat4 eye; uniform float level, exposure; varying vec2 ground;
        vec3 curve(vec3 c) {
          c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (c * exposure / 0.6);
          c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
          return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0., 1.);
        }
        void main() {
          vec4 p = eye * vec4(ground.x, level, ground.y, 1.); if (p.w <= 0.) discard;
          vec2 q = p.xy / p.w; float edge = 1. - max(abs(q.x), abs(q.y)); if (edge <= 0.) discard;
          gl_FragColor = vec4(sRGBTransferOETF(vec4(curve(texture2D(photo, q * .5 + .5).rgb), 1.)).rgb, smoothstep(0., ${SOFT.toFixed(2)}, edge));
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material); this.quad.frustumCulled = false; this.stage.add(this.quad); this.steer();
    new ResizeObserver(() => { if (canvas.clientWidth && this.map) this.fit(); }).observe(canvas);
  }
  private grain: number;
  /** For the tests: what the last photograph cost. */
  get spent() { return this.cost; }

  /** Takes a photograph for this mission. Another mission starts with an empty sheet. */
  shoot(mission: Mapping, eye: THREE.Vector3, tilt: number, heading: number) {
    const { renderer, scene, camera, quad, photo, box } = this, back = renderer.getRenderTarget(), auto = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate, clear = renderer.getClearAlpha();
    if (this.mission !== mission) {
      this.mission = mission; const xs = mission.samples.map((s) => s.x), zs = mission.samples.map((s) => s.z);
      box.x = Math.min(...xs) - MARGIN; box.z = Math.min(...zs) - MARGIN; box.w = Math.max(...xs) + MARGIN - box.x; box.h = Math.max(...zs) + MARGIN - box.z;
      this.map ??= new THREE.WebGLRenderTarget(Math.round(box.w / this.grain), Math.round(box.h / this.grain), { depthBuffer: false });
      renderer.setRenderTarget(this.map); renderer.setClearAlpha(0); renderer.clear(); renderer.setClearAlpha(clear);
    }
    camera.position.copy(eye); camera.quaternion.setFromEuler(this.gaze.set(-tilt, -heading, 0)); camera.updateMatrixWorld();
    const hidden = this.hidden().filter((o) => o.visible); for (const o of hidden) o.visible = false;
    renderer.shadowMap.autoUpdate = false; renderer.autoClear = true; const { calls, triangles } = renderer.info.render; // the shadows of the last frame are good enough
    renderer.setRenderTarget(photo); renderer.render(scene, camera); this.cost = { calls: renderer.info.render.calls - calls, triangles: renderer.info.render.triangles - triangles };
    for (const o of hidden) o.visible = true;
    const u = quad.material.uniforms; u.eye.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); u.box.value.set(box.x, box.z, box.w, box.h); u.level.value = photoFloor(eye.x, eye.z, groundHeight(eye.x, eye.z)); u.exposure.value = renderer.toneMappingExposure;
    renderer.autoClear = false; renderer.setRenderTarget(this.map); renderer.render(this.stage, this.flat);
    renderer.setRenderTarget(back); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = shadows; this.stale = true;
  }

  /** Shows the map of this mission on the result screen. False when there is no photograph. */
  show(mission: Mapping | null) {
    if (!mission || mission !== this.mission || !this.map) return false;
    if (this.stale) this.develop(); return true;
  }
  /** The whole map in the middle of its frame. */
  private fit() { const { box, canvas, view } = this; view.w = canvas.clientWidth; view.h = canvas.clientHeight; view.cx = box.x + box.w / 2; view.cz = box.z + box.h / 2; view.scale = this.whole = Math.min(view.w / box.w, view.h / box.h) * 0.97; this.draw(); }

  /** Brings the picture from the graphics card. */
  private develop() {
    const { width, height } = this.map!, raw = new Uint8Array(width * height * 4), sheet = (this.sheet ??= document.createElement('canvas')); this.renderer.readRenderTargetPixels(this.map!, 0, 0, width, height, raw);
    sheet.width = width; sheet.height = height; const g = sheet.getContext('2d')!, image = g.createImageData(width, height), out = image.data;
    for (let y = 0; y < height; y++) for (let x = 0, a = (height - 1 - y) * width * 4, b = y * width * 4; x < width; x++, a += 4, b += 4) { const alpha = raw[a + 3]; if (!alpha) continue; for (let c = 0; c < 3; c++) out[b + c] = (raw[a + c] * 255) / alpha; out[b + 3] = alpha; }
    g.putImageData(image, 0, 0); this.stale = false;
  }
  private paint(g: CanvasRenderingContext2D, v: MapView) {
    const { box, sheet } = this; drawGroundBase(g, this.ground, v); g.fillStyle = 'rgba(7,24,42,0.72)'; g.fillRect(0, 0, v.w, v.h);
    if (sheet) { g.imageSmoothingQuality = 'high'; g.drawImage(sheet, v.w / 2 + (box.x - v.cx) * v.scale, v.h / 2 + (box.z - v.cz) * v.scale, box.w * v.scale, box.h * v.scale); }
    drawScaleAndNorth(g, v);
  }
  private draw() {
    const { canvas, view } = this, dense = Math.min(2, devicePixelRatio), g = canvas.getContext('2d')!; if (!view.w || !view.h) return;
    canvas.width = view.w * dense; canvas.height = view.h * dense; g.setTransform(dense, 0, 0, dense, 0, 0); this.paint(g, view);
  }
  /** Zooms around a place on the canvas and moves the map, and never lets it leave the frame. */
  private move(zoom: number, x: number, y: number, dx = 0, dy = 0) {
    const { view: v, box } = this, scale = THREE.MathUtils.clamp(v.scale * zoom, this.whole, this.whole * MAGNIFY), px = x - v.w / 2, py = y - v.h / 2;
    v.cx += px / v.scale - px / scale - dx / scale; v.cz += py / v.scale - py / scale - dy / scale; v.scale = scale;
    const keep = (at: number, from: number, long: number, seen: number) => { const half = seen / scale / 2; return long <= half * 2 ? from + long / 2 : THREE.MathUtils.clamp(at, from + half, from + long - half); };
    v.cx = keep(v.cx, box.x, box.w, v.w); v.cz = keep(v.cz, box.z, box.h, v.h); this.draw();
  }
  private steer() {
    const { canvas } = this, fingers = new Map<number, { x: number; y: number }>();
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.move(Math.exp(-e.deltaY * 0.0016), e.offsetX, e.offsetY); }, { passive: false });
    canvas.addEventListener('dblclick', (e) => this.move(this.view.scale > this.whole * 1.05 ? 0 : 4, e.offsetX, e.offsetY));
    canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      const last = fingers.get(e.pointerId); if (!last) return; const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1], x = e.offsetX, y = e.offsetY;
      const zoom = other ? Math.hypot(x - other.x, y - other.y) / Math.max(1, Math.hypot(last.x - other.x, last.y - other.y)) : 1, share = other ? 0.5 : 1;
      this.move(zoom, other ? (x + other.x) / 2 : x, other ? (y + other.y) / 2 : y, (x - last.x) * share, (y - last.y) * share); fingers.set(e.pointerId, { x, y });
    });
    for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => fingers.delete(e.pointerId));
    canvas.addEventListener('keydown', (e) => {
      const { w, h } = this.view, way = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key], zoom = e.key === '+' || e.key === '=' ? 1.5 : e.key === '-' ? 1 / 1.5 : 0; if (!way && !zoom) return;
      e.preventDefault(); this.move(zoom || 1, w / 2, h / 2, way?.[0], way?.[1]);
    });
  }
  /** The map as a file, one pixel for each pixel of the sheet, with its scale, its name and the sources. */
  async save(title: string, credit: string) {
    const { box, sheet } = this; if (!sheet) return; const foot = 56, c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = sheet.width; c.height = sheet.height + foot;
    this.paint(g, { w: sheet.width, h: sheet.height, cx: box.x + box.w / 2, cz: box.z + box.h / 2, scale: sheet.width / box.w });
    g.fillStyle = '#0a1e33'; g.fillRect(0, sheet.height, c.width, foot); g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '600 18px Sora, sans-serif'; g.fillText(title, 16, sheet.height + 19); g.font = '12px Inter, sans-serif'; g.fillText(credit, 16, sheet.height + 41);
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png')); if (!blob) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'espyro-river-mapping.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
}
