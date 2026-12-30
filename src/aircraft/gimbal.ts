import * as THREE from 'three';

/** Centre of the camera ball in airframe coordinates (mm): far enough forward that the nose stays out of the picture. */
const BALL = new THREE.Vector3(62, -34, 0);
const LENS = 15.4; // mm from the centre of the ball to the glass
export const TILT_MAX = Math.PI / 2;
/** Three.js layer of the camera housing: the camera itself does not draw it. */
export const HOUSING = 1;

/** The FPV camera under the nose, made for the game. `ball` turns by the tilt: 0 looks forward, 90 degrees straight down. */
export function buildGimbal() {
  const dark = new THREE.MeshStandardMaterial({ color: '#262c34', roughness: 0.45 }), metal = new THREE.MeshStandardMaterial({ color: '#8d98a5', roughness: 0.35, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: '#10263f', roughness: 0.08, metalness: 0.4 });
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };
  const group = new THREE.Group(), ball = new THREE.Group(), skids = new THREE.Group();
  group.add(mesh(new THREE.CylinderGeometry(17, 15, 9, 28), dark, BALL.x, -23, 0));
  for (const s of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(9, 16, 2.4), metal, BALL.x, -31, 14.6 * s), mesh(new THREE.CylinderGeometry(4.6, 4.6, 3.4, 20).rotateX(Math.PI / 2), dark, BALL.x, BALL.y, 15.4 * s));
    // Skids: on the ground the aircraft rests on these and on the lower fin, not on the camera.
    const wire = new THREE.CatmullRomCurve3([[20, -12, 13], [31, -41, 20], [47, -53, 24], [82, -53, 25], [104, -44, 24], [128, -30, 22]].map(([x, y, z]) => new THREE.Vector3(x, y, z * s)));
    skids.add(new THREE.Mesh(new THREE.TubeGeometry(wire, 28, 1.5, 6), dark));
  }
  ball.position.copy(BALL);
  const toFront = (geo: THREE.BufferGeometry) => geo.rotateZ(Math.PI / 2);
  ball.add(mesh(new THREE.SphereGeometry(12.6, 28, 18), dark, 0, 0, 0), mesh(toFront(new THREE.CylinderGeometry(7.4, 7.4, 7, 28)), metal, -11.5, 0, 0),
    mesh(toFront(new THREE.CylinderGeometry(5.6, 5.6, 0.8, 28)), glass, -LENS, 0, 0));
  group.add(ball, skids);
  group.traverse((o) => { o.layers.set(HOUSING); o.castShadow = o.receiveShadow = true; });
  const eye = new THREE.Object3D(); eye.position.set(-LENS, 0, 0); ball.add(eye);
  return { group, ball, eye, skids };
}
