import { Euler, MathUtils, Vector3, type PerspectiveCamera, type Quaternion } from 'three';
import { HOUSING, TILT_MAX } from '../aircraft/gimbal';
import { PILOT, behindTrees } from '../world/airfield';
import { Chase } from './chase';

const { clamp, lerp } = MathUtils, NORMAL = Math.tan(MathUtils.degToRad(28)), LIFT = 0.26, AWAY = 4.6, SETTLE = 1.4; // rad, m, s from looking around to following
const VIEWS = [
  { id: 'chase', name: 'Kejar', text: 'Kamera Kejar' },
  { id: 'fpv', name: 'FPV', text: 'Kamera FPV. Gambar ikut miring bersama pesawat.' },
  { id: 'gimbal', name: 'Gimbal', text: 'Kamera Gimbal. Seret layar untuk tilt.' },
  { id: 'free', name: 'Bebas', text: 'Kamera Bebas. Seret layar untuk memutar.' },
  { id: 'pilot', name: 'Pilot', text: 'Kamera Pilot, dari samping launcher.' },
] as const;
export type View = (typeof VIEWS)[number]['id'];
const angle = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

/** The five ways to see the flight. None of them changes what the stick does. On the launcher the first one can look around too. */
export class Views {
  private now = 0; private turn = 0; private lift = LIFT; private away = AWAY; private at = new Vector3(); private chase: Chase;
  private around = 0; private waiting = false; private raised = 0; private eye = new Vector3();
  /** Tilt of the gimbal below the horizon in radians, and where the player wants it. It is stabilised, so banking and climbing do not move it. */
  tilt = 0.6; private wanted = 0.6; private yaw = 0; private gaze = new Euler(0, 0, 0, 'YXZ');
  constructor(private camera: PerspectiveCamera, private canvas: HTMLElement, calm: () => boolean, private lens: (out: Vector3) => Vector3) {
    this.chase = new Chase(camera, calm); let from: { x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => { if (this.turnable) { from = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
    canvas.addEventListener('pointermove', (e) => { if (!from || !this.turnable || !canvas.hasPointerCapture(e.pointerId)) return; if (this.id === 'gimbal') this.tiltBy((from.y - e.clientY) * 0.004); this.turn -= (e.clientX - from.x) * 0.006; this.lift = clamp(this.lift + (e.clientY - from.y) * 0.005, -0.5, 1.45); from = { x: e.clientX, y: e.clientY }; });
    for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, () => { from = null; });
    canvas.addEventListener('wheel', (e) => { if (this.turnable) { e.preventDefault(); if (this.id === 'gimbal') this.tiltBy(e.deltaY * 0.0009); else this.away = clamp(this.away * Math.exp(e.deltaY * 0.001), 3, 40); } }, { passive: false });
  }
  get id(): View { return VIEWS[this.now].id; }
  get name() { return VIEWS[this.now].name; }
  /** The picture comes from the aircraft itself. */
  get onboard() { return this.id === 'gimbal' || this.id === 'fpv'; }
  tiltBy(x: number) { this.wanted = clamp(this.wanted + x, 0, TILT_MAX); }
  private get turnable() { return this.id === 'free' || this.id === 'gimbal' || (this.id === 'chase' && this.waiting); }
  /** How much closer than normal the lens brings things. */
  get zoom() { return clamp(NORMAL / Math.tan(MathUtils.degToRad(this.camera.fov / 2)), 1, 2.4); }
  private behind(heading: number) { this.turn = -heading; this.lift = LIFT; this.away = AWAY; }
  snap(attitude: Quaternion, heading: number) { this.chase.snap(attitude); this.behind(heading); this.around = 0; this.yaw = heading; }
  /** Goes to a view and returns its name for the screen. */
  show(id: View, heading: number) {
    this.now = VIEWS.findIndex((v) => v.id === id); this.behind(heading); this.around = this.raised = 0; this.yaw = heading;
    if (this.onboard) this.camera.layers.disable(HOUSING); else this.camera.layers.enable(HOUSING); // the camera does not see its own housing
    return VIEWS[this.now].text;
  }
  next(heading: number) { return this.show(VIEWS[(this.now + 1) % VIEWS.length].id, heading); }

  /** `waiting` is true until the launch. */
  update(dt: number, position: Vector3, attitude: Quaternion, heading: number, speed: number, waiting: boolean, floor: (x: number, z: number) => number) {
    const { camera, at, eye } = this; this.waiting = waiting; this.chase.update(dt, position, attitude, speed, floor); // it keeps following, so changing back does not swing
    this.canvas.style.cursor = this.turnable ? 'grab' : '';
    let fov = 56; this.tilt += (this.wanted - this.tilt) * (1 - Math.exp(-9 * dt)); this.yaw += angle(heading - this.yaw) * (1 - Math.exp(-12 * dt));
    if (this.id === 'fpv') {
      // Fixed to the airframe: every bank and every climb shows, unlike the gimbal, which holds the horizon.
      this.lens(camera.position); camera.quaternion.copy(attitude); fov = camera.aspect < 1 ? 92 : 78;
    } else if (this.id === 'gimbal') {
      this.lens(camera.position); camera.up.set(0, 1, 0); camera.quaternion.setFromEuler(this.gaze.set(-this.tilt, -this.yaw, 0)); fov = camera.aspect < 1 ? 74 : 62;
    } else if (this.id === 'pilot') {
      // The pilot stands on the ground. When the trees of the pit hide the aircraft, the camera rises above them for that time.
      this.raised += (Number(behindTrees(position)) - this.raised) * (1 - Math.exp(-5 * dt)); camera.position.copy(PILOT); camera.position.y += 13.5 * this.raised;
      const away = camera.position.distanceTo(position), rise = Math.asin(clamp((position.y - camera.position.y) / away, 0, 1));
      fov = clamp(56 * (16 / away) ** 0.95, 0.9, 56); camera.up.set(0, 1, 0); camera.lookAt(at.copy(position)); const half = MathUtils.degToRad(fov / 2); camera.rotateX(-Math.min(rise, half * 0.45) * (1 - MathUtils.smoothstep(rise, half * 1.3, half * 2.2))); // a little above the middle while that brings the horizon in
    } else {
      if (this.id === 'chase') {
        if (waiting) this.around = 1;
        else if (this.around > 0) { // launched: swing behind the aircraft and hand over to the chase
          this.around = Math.max(0, this.around - dt / SETTLE); const k = 1 - Math.exp(-5 * dt);
          this.turn += angle(-heading - this.turn) * k; this.lift += (LIFT - this.lift) * k; this.away += (AWAY - this.away) * k;
        }
        if (!this.around) return;
      }
      const part = this.id === 'free' ? 1 : MathUtils.smoothstep(this.around, 0, 1);
      eye.set(Math.sin(this.turn) * Math.cos(this.lift), Math.sin(this.lift), Math.cos(this.turn) * Math.cos(this.lift)).multiplyScalar(this.away * (camera.aspect < 1 ? 1.4 : 1)).add(position); eye.y = Math.max(eye.y, floor(eye.x, eye.z) + 0.6);
      camera.position.lerp(eye, part); camera.position.y = Math.max(camera.position.y, floor(camera.position.x, camera.position.z) + 0.6);
      camera.up.lerp(at.set(0, 1, 0), part).normalize(); camera.lookAt(at.copy(position).addScaledVector(camera.up, 0.5 * (1 - part))); fov = lerp(camera.fov, 56, part);
    }
    if (this.onboard) camera.position.y = Math.max(camera.position.y, floor(camera.position.x, camera.position.z) + 0.5); // on its belly the lens lies in the grass
    if (Math.abs(fov - camera.fov) > 0.005) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
}
