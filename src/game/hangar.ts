import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Aircraft } from '../aircraft/aircraft';
import { Bay } from '../aircraft/bay';
import { TILT_MAX } from '../aircraft/gimbal';
import { AIRFRAMES, type AirframeId, type FlightModel } from '../flight/airframes';
import { approach, mix, servos } from '../flight/mixer';
import type { Input } from '../input/input';
import { HANGAR_FLOOR, INSIDE, STAND } from '../world/hangar';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T, DEG = Math.PI / 180;
// Camera places: direction from the aircraft (nose toward -z), the width that has to fit in metres, and what it looks at.
const VIEWS: [string, [number, number, number], number, [number, number, number]?][] = [['Side', [-0.62, 0.36, -0.95], 2.5], ['Nose', [-0.55, -0.02, -1], 0.66, [0, -0.04, -0.38]], ['Belly', [0.75, -0.62, -0.4], 1.15, [0, -0.06, 0]], ['Tail', [-0.2, 0.42, 1], 2.7, [0, 0.02, 0.1]]];
/** Name and short name of every surface, and what its two directions are called. */
const LIFT = ['up', 'down'], TAGS = {
  v: { ailL: ['Left Aileron', 'AIL L', LIFT], ailR: ['Right Aileron', 'AIL R', LIFT], rudL: ['Left Ruddervator', 'RUDV L', LIFT], rudR: ['Right Ruddervator', 'RUDV R', LIFT] },
  t: { ailL: ['Left Aileron', 'AIL L', LIFT], ailR: ['Right Aileron', 'AIL R', LIFT], rudL: ['Elevator', 'ELEV', LIFT], rudR: ['Rudder', 'RUD', ['right', 'left']] },
} as const, SURFACES = ['ailL', 'ailR', 'rudL', 'rudR'] as const;
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2); // nose to the opening, toward the strip
const write = (e: Element, text: string) => { if (e.textContent !== text) e.textContent = text; };

/** The aircraft on its stand beside the pit. Stick, throttle and keys work as in flight, but nothing takes off. */
export const BENCH_CAMERA = 2;
export class Hangar {
  /** The player is here. */ on = false; power = 0;
  /** Where the camera of the game should be. */ readonly view = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
  private orbit: OrbitControls; private bay = new Bay(); private surfaces = mix({ roll: 0, pitch: 0, yaw: 0 }); private tilt = 0; private angle = Math.PI / 2; private fall = 0;
  private fallen: THREE.Object3D; private lens = new THREE.PerspectiveCamera(62, 16 / 9, 0.02, 9500); private place = 0; private goal: { eye: THREE.Vector3; at: THREE.Vector3; fov: number } | null = null; private free = { x: 1, y: 1 };
  private tags: { id: (typeof SURFACES)[number]; e: HTMLElement; label: Element; now: Element }[]; private tail: FlightModel['tail'] = 'v'; private crafts: [AirframeId, HTMLButtonElement][]; private buttons: HTMLButtonElement[]; private spot = new THREE.Vector3(); private gaze = new THREE.Euler(0, Math.PI / 2, 0, 'YXZ');
  private yawInput = $<HTMLInputElement>('yaw-set'); private tiltInput = $<HTMLInputElement>('tilt-set'); private door = $<HTMLButtonElement>('door'); private release = $<HTMLButtonElement>('release');

  constructor(scene: THREE.Scene, canvas: HTMLElement, private craft: Aircraft, private input: Input, private still: () => boolean, cue: (name: 'doors' | 'release' | 'click') => void, choose: (id: AirframeId) => void) {
    this.orbit = new OrbitControls(this.view, canvas); Object.assign(this.orbit, { enableDamping: true, enablePan: false, minDistance: 0.45, maxDistance: 7, enabled: false }); this.orbit.addEventListener('start', () => { this.goal = null; this.mark(-1); });
    this.lens.layers.set(BENCH_CAMERA);
    this.fallen = craft.payload.clone(); this.fallen.traverse(o => o.layers.enable(BENCH_CAMERA)); this.fallen.scale.setScalar(0.001); this.fallen.visible = false; scene.add(this.fallen);
    this.buttons = VIEWS.map(([name], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.onclick = () => this.look(i); $('views').append(b); return b; });
    this.tags = SURFACES.map((id) => {
      const e = document.createElement('p'), now = document.createElement('b'), label = document.createElement('span');
      e.append(label, now);
      $('tags').append(e);
      return { id, e, label, now };
    });
    this.crafts = Object.values(AIRFRAMES).map(({ id, name }) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.onclick = () => { cue('click'); choose(id); }; $('crafts').append(b); return [id, b]; });
    this.yawInput.addEventListener('pointerup', () => { this.yawInput.value = '0'; }); // springs back like the stick; from the keyboard it stays
    this.door.onclick = () => { this.bay.toggle(); cue('doors'); }; this.release.onclick = () => { if (this.bay.drop()) cue('doors'); }; this.dropped = () => cue('release');
  }
  /** Another aircraft stands here: names its surfaces, marks its button and closes the bay. */
  show({ id, tail }: FlightModel) {
    this.tail = tail; this.surfaces = mix({ roll: 0, pitch: 0, yaw: 0 }, tail); this.bay = new Bay(); this.fallen.visible = false; this.note('');
    for (const t of this.tags) { const [name, short] = TAGS[tail][t.id]; write(t.label, name); t.e.dataset.short = short; }
    for (const [i, b] of this.crafts) b.setAttribute('aria-pressed', String(i === id));
  }
  /** Tells how the download of another aircraft goes. */
  note(text: string) { write($('craft-note'), text); $('craft-note').hidden = !text; }
  private dropped = () => {};
  private mark(i: number) { this.place = i; this.buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i))); }
  private look(i: number, now = this.still()) {
    const [, direction, width, at = [0, 0.02, 0.06]] = VIEWS[i], target = new THREE.Vector3(...at).applyQuaternion(TURN).add(STAND), { aspect } = this.view, { x, y } = this.free, need = Math.max(width / 2 / (aspect * x), width / 4 / y); // half of the picture at one metre
    const eye = new THREE.Vector3(...direction).normalize().applyQuaternion(TURN).multiplyScalar(need / Math.tan(22.5 * DEG)).add(target); INSIDE.clampPoint(eye, eye); this.mark(i);
    const fov = THREE.MathUtils.clamp((2 * Math.atan(need / eye.distanceTo(target))) / DEG, 40, 78); // a wall may keep the camera closer than it wants to be
    if (now) { this.view.position.copy(eye); this.orbit.target.copy(target); this.view.fov = fov; this.goal = null; } else this.goal = { eye, at: target, fov };
  }
  /** The shape of the screen, and the shares of its width and height that no panel covers. */
  shape(aspect: number, x: number, y: number) { this.view.aspect = aspect; this.free = { x, y }; if (this.on && this.place >= 0) this.look(this.place, true); }
  enter() { this.on = this.orbit.enabled = true; this.bay = new Bay(); this.fallen.visible = false; this.power = this.tilt = 0; this.tiltInput.value = this.yawInput.value = '0'; this.input.setThrottle(0); this.look(0, true); }
  leave() { this.on = this.orbit.enabled = this.fallen.visible = false; this.craft.payload.visible = true; this.craft.setDoors(0); this.craft.setTilt(0); }
  /** Puts the aircraft on the stand. */
  seat() { this.craft.root.position.copy(STAND); this.craft.root.quaternion.copy(TURN); }

  update(dt: number) {
    const { input, craft, bay, orbit, view, fallen } = this, stick = input.read(dt);
    this.surfaces = servos(this.surfaces, mix({ ...stick, yaw: stick.yaw + Number(this.yawInput.value) / 100 }, this.tail), dt);
    if (input.tilt) this.tiltInput.value = String(Number(this.tiltInput.value) + input.tilt * 60 * dt);
    this.tilt = approach(this.tilt, Number(this.tiltInput.value) * DEG, 2.2 * dt); this.power = approach(this.power, stick.throttle, 1.4 * dt);
    if (this.power > 0) this.angle += (4 + this.power * 48) * dt;
    if (bay.update(dt)) { this.fall = 0; craft.payload.getWorldPosition(fallen.position); fallen.visible = true; this.dropped(); }
    if (fallen.visible) { this.fall += 9.81 * dt; fallen.position.y = Math.max(HANGAR_FLOOR + 0.045, fallen.position.y - this.fall * dt); }
    craft.setSurfaces(this.surfaces); craft.setDoors(bay.door); craft.payload.visible = bay.loaded; craft.setTilt(Math.min(TILT_MAX, this.tilt)); craft.setProp(this.angle, this.power);
    if (this.goal) { const k = 1 - Math.exp(-7 * dt); view.position.lerp(this.goal.eye, k); orbit.target.lerp(this.goal.at, k); view.fov += (this.goal.fov - view.fov) * k; if (view.position.distanceTo(this.goal.eye) < 0.003) this.goal = null; }
    orbit.update(); INSIDE.clampPoint(view.position, view.position); view.lookAt(orbit.target);
    write($('yaw-now'), `${this.yawInput.value}%`); write($('tilt-now'), `${Math.round(this.tilt / DEG) ? '−' : ''}${Math.round(this.tilt / DEG)}°`); $('tilt-set').setAttribute('aria-valuetext', `${this.tiltInput.value} degrees down`);
    write(this.door, bay.wantOpen ? 'Close Doors' : 'Open Doors'); this.door.disabled = this.release.disabled = bay.dropping;
  }

  /** Names on the four surfaces, where `camera` shows them. */
  label(camera: THREE.PerspectiveCamera, w: number, h: number) {
    camera.updateMatrixWorld();
    const set: { x: number; y: number }[] = [], menu = $('leave').parentElement!.getBoundingClientRect();
    const fixed = $('tags').offsetTop > 0;
    for (const { id, e, now } of this.tail === 't' ? [...this.tags].reverse() : this.tags) { // a name gives way upward, so the rudder comes before the elevator above it
      const a = Math.round(this.surfaces[id] / DEG), [plus, minus] = TAGS[this.tail][id][2];
      write(now, a ? `${Math.abs(a)}° ${a > 0 ? plus : minus}` : '0°'); e.classList.toggle('moved', a !== 0);
      if (fixed) {
        e.style.visibility = '';
        e.style.translate = '';
        continue;
      }
      const p = this.craft.spot(id, this.spot).project(camera), x = ((p.x + 1) / 2) * w, root = ((1 - p.y) / 2) * h;
      let y = root; for (const s of [...set, ...set]) if (Math.abs(s.x - x) < 170 && Math.abs(s.y - y) < 32) y = s.y - 32; set.push({ x, y }); e.style.zIndex = String(9 - set.length); e.style.setProperty('--stem', `${12 + root - y}px`); // names never lie on each other
      e.style.visibility = p.z < 1 && x > 40 && x < w - 40 && y > 44 && y < h - 20 && (y > menu.bottom + 34 || x > menu.right + 90) ? '' : 'hidden'; e.style.translate = `calc(${x.toFixed(1)}px - 50%) calc(${y.toFixed(1)}px - 100% - 14px)`;
    }
  }
  /** What the gimbal sees, drawn into its frame on the panel. */
  inset(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const e = $('eye'), o = e.getBoundingClientRect(), r = { left: o.left + e.clientLeft, bottom: o.top + e.clientTop + e.clientHeight, width: e.clientWidth, height: e.clientHeight }, { lens } = this, shadows = renderer.shadowMap.autoUpdate; if (Math.abs(lens.aspect - r.width / r.height) > 0.01) { lens.aspect = r.width / r.height; lens.updateProjectionMatrix(); } this.craft.eye(lens.position); this.gaze.x = -this.tilt; lens.quaternion.setFromEuler(this.gaze);
    renderer.shadowMap.autoUpdate = false; renderer.setScissorTest(true); const box = [r.left, renderer.domElement.clientHeight - r.bottom, r.width, r.height] as const; renderer.setViewport(...box); renderer.setScissor(...box);
    renderer.render(scene, lens);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, renderer.domElement.clientWidth, renderer.domElement.clientHeight); renderer.shadowMap.autoUpdate = shadows;
  }
}
