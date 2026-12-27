import { MathUtils, Vector3, type PerspectiveCamera, type Quaternion } from 'three';
import { TOWER } from '../world/airfield';
import { Chase } from './chase';

const { clamp } = MathUtils, NORMAL = Math.tan(MathUtils.degToRad(28));
const VIEWS = [
  { id: 'chase', text: 'Kamera Kejar' },
  { id: 'free', text: 'Kamera Bebas. Seret layar untuk memutar.' },
  { id: 'tower', text: 'Kamera Menara, dari atas lapangan.' },
] as const;

/** The three ways to look at the aircraft. None of them changes what the stick does. */
export class Views {
  private now = 0; private turn = 0; private lift = 0.3; private away = 6; private at = new Vector3(); private chase: Chase;
  constructor(private camera: PerspectiveCamera, canvas: HTMLElement, calm: () => boolean) {
    this.chase = new Chase(camera, calm); let from: { x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => { if (this.id === 'free') { from = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
    canvas.addEventListener('pointermove', (e) => { if (!from || !canvas.hasPointerCapture(e.pointerId)) return; this.turn -= (e.clientX - from.x) * 0.006; this.lift = clamp(this.lift + (e.clientY - from.y) * 0.005, -0.5, 1.45); from = { x: e.clientX, y: e.clientY }; });
    for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, () => { from = null; });
    canvas.addEventListener('wheel', (e) => { if (this.id === 'free') { e.preventDefault(); this.away = clamp(this.away * Math.exp(e.deltaY * 0.001), 3, 40); } }, { passive: false });
  }
  get id() { return VIEWS[this.now].id; }
  /** How much closer than normal the lens brings things. */
  get zoom() { return clamp(NORMAL / Math.tan(MathUtils.degToRad(this.camera.fov / 2)), 1, 2.4); }
  snap(attitude: Quaternion) { this.chase.snap(attitude); }
  /** Goes to the next view and returns its name for the screen. */
  next(heading: number) { this.now = (this.now + 1) % VIEWS.length; this.turn = -heading; this.lift = 0.3; return VIEWS[this.now].text; }

  update(dt: number, position: Vector3, attitude: Quaternion, speed: number, floor: (x: number, z: number) => number) {
    this.chase.update(dt, position, attitude, speed, floor); if (this.id === 'chase') return; // it keeps following, so changing back does not swing
    const { camera, at } = this; camera.up.set(0, 1, 0); let fov = 56;
    if (this.id === 'free') {
      camera.position.set(Math.sin(this.turn) * Math.cos(this.lift), Math.sin(this.lift), Math.cos(this.turn) * Math.cos(this.lift)).multiplyScalar(this.away * (camera.aspect < 1 ? 1.4 : 1)).add(position);
      camera.position.y = Math.max(camera.position.y, floor(camera.position.x, camera.position.z) + 0.6); camera.lookAt(at.copy(position));
    } else { camera.position.copy(TOWER); fov = clamp(2 * MathUtils.radToDeg(Math.atan(6 / TOWER.distanceTo(position))), 0.9, 56); camera.lookAt(at.copy(position)); }
    if (Math.abs(fov - camera.fov) > 0.005) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
}
