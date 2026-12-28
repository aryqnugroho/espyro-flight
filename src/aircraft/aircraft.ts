import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Surfaces } from '../flight/mixer';
import { buildGimbal } from './gimbal';
import { loadSkins, type Skin } from './livery';

/** Centre of gravity in airframe coordinates (mm): the origin of the aircraft in the game. */
const CG = new THREE.Vector3(458, 20, 0);
const DOOR_OPEN = 1.75; // rad
const PROP_RADIUS = 177.8; // mm, 14 inch

const SKIN: Record<string, Skin> = { body: 'body', doorL: 'body', doorR: 'body', tail: 'tail', rudL: 'tail', rudR: 'tail', wingL: 'wingL', ailL: 'wingL', wingR: 'wingR', ailR: 'wingR' };

/** Turns a part around its hinge line. Its vertices stay in airframe coordinates, which the livery needs. */
class Hinge {
  private axis: THREE.Vector3; private from: THREE.Vector3;
  constructor(private part: THREE.Object3D) {
    const [a, b] = (part.userData.hinge as [number[], number[]]).map((p) => new THREE.Vector3(...(p as [number, number, number])));
    this.from = a; this.axis = b.clone().sub(a).normalize();
  }
  turn(angle: number) {
    this.part.quaternion.setFromAxisAngle(this.axis, angle);
    this.part.position.copy(this.from).applyQuaternion(this.part.quaternion).negate().add(this.from);
  }
}

export function buildPackage() {
  const g = new THREE.Group(), box = (h: number, w: number, color: string) => new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, h, w * 0.69 + 0.6), new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
  const band = box(7, 84.4, '#f2c900'); band.position.y = 6;
  g.add(box(38, 84, '#f4f1ea'), band);
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  return g;
}

export async function loadAircraft(small: boolean) {
  const [gltf, skins] = await Promise.all([new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}prigateir.glb`), loadSkins(small)]);
  // Airframe: mm, nose toward -x. Game: metres, nose toward -z, right wing toward +x.
  const root = new THREE.Group(), frame = new THREE.Group();
  frame.scale.setScalar(0.001); frame.rotation.y = -Math.PI / 2;
  frame.position.copy(CG).multiplyScalar(-0.001).applyEuler(frame.rotation);
  root.add(frame);

  const fittings = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.45 });
  const blades = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, transparent: true });
  const parts = Object.fromEntries([...Object.keys(SKIN), 'bay', 'fittings', 'prop'].map((name) => [name, gltf.scene.getObjectByName(name) as THREE.Mesh]));
  for (const [name, m] of Object.entries(parts)) {
    m.material = SKIN[name] ? skins[SKIN[name]] : name === 'bay' ? new THREE.MeshStandardMaterial({ color: '#39434f', roughness: 0.9 }) : name === 'prop' ? blades : fittings;
    m.castShadow = m.receiveShadow = true;
    frame.add(m);
  }
  const hinges = Object.fromEntries(['ailL', 'ailR', 'rudL', 'rudR', 'doorL', 'doorR'].map((n) => [n, new Hinge(parts[n])]));

  const { prop } = parts;
  const disc = new THREE.Mesh(new THREE.RingGeometry(16, PROP_RADIUS, 64).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#b9cde0', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  disc.position.copy(prop.position); frame.add(disc);

  const gimbal = buildGimbal(); frame.add(gimbal.group);
  const payload = buildPackage(); payload.position.set(455, 0, 0); frame.add(payload);

  return {
    root, payload, frame, parts,
    setSurfaces(s: Surfaces) { hinges.ailL.turn(s.ailL); hinges.ailR.turn(s.ailR); hinges.rudL.turn(s.rudL); hinges.rudR.turn(s.rudR); },
    setDoors(open: number) { hinges.doorL.turn(-open * DOOR_OPEN); hinges.doorR.turn(open * DOOR_OPEN); },
    /** Tilt of the camera ball against the airframe, in radians. */
    setTilt(tilt: number) { gimbal.ball.rotation.z = tilt; },
    /** Blade angle in radians and speed from 0 to 1. Fast blades give way to a disc. */
    setProp(angle: number, speed: number) {
      prop.rotation.x = angle; blades.opacity = 1 - 0.75 * speed; blades.depthWrite = speed < 0.3; disc.material.opacity = 0.2 * speed; disc.visible = speed > 0.02;
    },
    /** Middle of a part in the world. */
    spot(name: keyof Surfaces, out: THREE.Vector3) { const g = parts[name].geometry; if (!g.boundingBox) g.computeBoundingBox(); return parts[name].localToWorld(g.boundingBox!.getCenter(out)); },
    /** Position of the camera eye in the world. */
    eye: (out: THREE.Vector3) => gimbal.eye.getWorldPosition(out),
  };
}
export type Aircraft = Awaited<ReturnType<typeof loadAircraft>>;
