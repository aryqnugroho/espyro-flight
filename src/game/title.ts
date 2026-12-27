import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Aircraft } from '../aircraft/aircraft';
import { LETTERED } from '../world/hangar';
import { FIELD } from '../world/terrain';

const Y = FIELD.height, PX = 0.0025; // metres of wall per CSS pixel of the sign: larger than on the screen, so it stays sharp
/** Camera and aircraft for a wide and for a tall window: eye, what it looks at, degrees, and the aircraft with its heading. Metres, y above the field. */
const WIDE = { eye: [33.4, 2.05, 8.9], at: [34.35, 1.3, 2], fov: 35, craft: [34.72, 1.02, 5.6], heading: -2.3 }, TALL = { eye: [33.3, 1.9, 11.2], at: [33.3, 1.1, 2], fov: 56, craft: [33.27, 0.95, 7.3], heading: -2.55 };
const ACROSS = Math.tan((30 * Math.PI) / 180); // half the picture shows at least this much to each side, or a narrow window cuts the logo
const point = ([x, y, z]: number[]) => new THREE.Vector3(x, Y + y, z);

/** The title screen: the aircraft on a trestle beside the hangar, and the menu written on the wall behind it. */
export class Title {
  /** Where the camera of the game should be. */ readonly view = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  private scene = WIDE; private stand: THREE.Mesh; private look = new THREE.Vector2(); private mouse = new THREE.Vector2(); private turn = new THREE.Quaternion(); private toScreen = new THREE.Matrix4();
  /** From pixels of the sign to the wall. */
  private toWall = new THREE.Matrix4().makeBasis(new THREE.Vector3(PX, 0, 0), new THREE.Vector3(0, -PX, 0), new THREE.Vector3(0, 0, PX)).setPosition(LETTERED.x, LETTERED.y, LETTERED.z);

  constructor(scene: THREE.Scene, private craft: Aircraft, private sign: HTMLElement, private still: () => boolean) {
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number, lean = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(lean).translate(x, y, z), parts = [-0.17, 0.2].flatMap((z) => [bar(0.6, 0.045, 0.06, 0, -0.03, z), bar(0.035, 1.1, 0.035, -0.32, -0.58, z, -0.2), bar(0.035, 1.1, 0.035, 0.32, -0.58, z, 0.2)]);
    this.stand = new THREE.Mesh(mergeGeometries([...parts, bar(0.03, 0.03, 0.4, 0.33, -0.6, 0.015), bar(0.03, 0.03, 0.4, -0.33, -0.6, 0.015)]), new THREE.MeshStandardMaterial({ color: '#16497b', roughness: 0.6 })); this.stand.castShadow = true; this.stand.visible = false; scene.add(this.stand);
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.mouse.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5); });
    // Up and down like in any game menu; the pointer chooses too.
    const items = [...sign.querySelectorAll('button')]; for (const b of items) b.addEventListener('pointerenter', () => b.focus({ preventScroll: true })); for (const b of items) b.addEventListener('focus', () => items.forEach((o) => o.classList.toggle('on', o === b)));
    sign.closest('dialog')!.addEventListener('keydown', (e) => { const step = { ArrowDown: 1, KeyS: 1, ArrowUp: -1, KeyW: -1 }[e.code]; if (!step) return; e.preventDefault(); const now = items.findIndex((b) => b.classList.contains('on')); items[(now + step + items.length) % items.length].focus(); });
  }
  shape(aspect: number) { this.scene = aspect < 1 ? TALL : WIDE; this.view.aspect = aspect; }
  show(on: boolean) { this.stand.visible = on; }
  /** Puts the aircraft on the trestle. */
  seat() { const { craft, turn, scene, stand } = this; craft.root.position.copy(point(scene.craft)); craft.root.quaternion.copy(turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -scene.heading)); stand.position.copy(craft.root.position); stand.position.y -= 0.075; stand.quaternion.copy(turn); }

  /** The camera leans a little with the mouse, so the wall and the aircraft move against each other. */
  update(dt: number) {
    const { view, scene, look } = this; if (this.still()) look.set(0, 0); else look.lerp(this.mouse, 1 - Math.exp(-4 * dt));
    view.position.copy(point(scene.eye)); view.position.x += look.x * 0.7; view.position.y -= look.y * 0.3; view.lookAt(point(scene.at)); view.fov = scene === TALL ? scene.fov : Math.max(scene.fov, (Math.atan(ACROSS / view.aspect) * 360) / Math.PI);
  }
  /** Lays the page element on the wall, as `camera` sees it on a screen of `w` by `h` pixels. */
  write(camera: THREE.PerspectiveCamera, w: number, h: number) {
    camera.updateMatrixWorld(); const m = this.toScreen.set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 1, 0, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(this.toWall), e = m.elements;
    e[2] = e[6] = e[14] = 0; e[10] = 1; this.sign.style.transform = `matrix3d(${e.map((v) => v.toFixed(8)).join()})`; // flat, or the browser clips it by its own depth
  }
}
