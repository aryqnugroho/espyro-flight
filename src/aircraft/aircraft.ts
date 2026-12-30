import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AirframeId } from '../flight/airframes';
import type { Surfaces } from '../flight/mixer';
import { HOUSING, buildGimbal } from './gimbal';
import { loadSkins, type Skin } from './livery';

/** What differs from one aircraft to the next, in airframe coordinates (mm). `cg` is the origin of the aircraft in the game, `gimbal` moves the camera away from its place on PRIGATEIR,
 *  `skids` keep it off the ground, and `puller` has the propeller in front, where it turns the other way round. A T-tail keeps its elevator in slot `rudL` and its rudder in `rudR`. */
const AIRCRAFT: Record<AirframeId, { file: string; cg: Vec; payload: Vec; gimbal: Vec; skids: boolean; puller: boolean; named: Record<string, string> }> = {
  prigateir: { file: 'prigateir.glb', cg: [458, 20, 0], payload: [455, 0, 0], gimbal: [0, 0, 0], skids: true, puller: false, named: {} },
  sadya: { file: 'sadya.glb', cg: [386, 9, 0], payload: [386, -65, 0], gimbal: [-22, -52, 0], skids: false, puller: true, named: { rudL: 'elevator', rudR: 'rudder' } },
};
type Vec = [number, number, number];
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

/** Shapes and livery of one aircraft. */
async function fetchModel(id: AirframeId, small: boolean) {
  const { file, named } = AIRCRAFT[id], [gltf, { skins, pictures }] = await Promise.all([new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${file}`), loadSkins(small, id)]);
  const meshes = Object.fromEntries([...Object.keys(SKIN), 'bay', 'fittings', 'prop'].map((name) => [name, gltf.scene.getObjectByName(named[name] ?? name) as THREE.Mesh]));
  for (const m of Object.values(meshes)) m.geometry.computeBoundingBox();
  return { meshes, skins, pictures };
}

/** The aircraft of the player. `use` gives the same meshes another shape and livery, so whoever holds one of them never notices the change. */
export async function loadAircraft(small: boolean) {
  const models: Partial<Record<AirframeId, Awaited<ReturnType<typeof fetchModel>>>> = { prigateir: await fetchModel('prigateir', small) };
  // Airframe: mm, nose toward -x. Game: metres, nose toward -z, right wing toward +x.
  const root = new THREE.Group(), frame = new THREE.Group();
  frame.scale.setScalar(0.001); frame.rotation.y = -Math.PI / 2;
  root.add(frame);

  const fittings = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.45 });
  const blades = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, transparent: true });
  const parts = Object.fromEntries(Object.keys(models.prigateir!.meshes).map((name) => [name, new THREE.Mesh()]));
  for (const [name, m] of Object.entries(parts)) {
    m.name = name; m.material = name === 'bay' ? new THREE.MeshStandardMaterial({ color: '#39434f', roughness: 0.9 }) : name === 'prop' ? blades : fittings;
    m.castShadow = m.receiveShadow = true;
    frame.add(m);
  }
  let hinges: Record<string, Hinge> = {}, turns = 1;

  const { prop } = parts;
  const disc = new THREE.Mesh(new THREE.RingGeometry(16, PROP_RADIUS, 64).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#b9cde0', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  frame.add(disc);

  const gimbal = buildGimbal(); frame.add(gimbal.group);
  const payload = buildPackage(); frame.add(payload);

  /** Fetches the files of an aircraft once. After a failure the next call tries again. */
  const loads: Partial<Record<AirframeId, Promise<void>>> = {};
  const load = (id: AirframeId) => loads[id] ??= models[id] ? Promise.resolve() : fetchModel(id, small).then((m) => { models[id] = m; }).catch((e) => { delete loads[id]; throw e; });
  const ready = (id: AirframeId) => !!models[id];
  /** Sends the pictures and shaders of a fetched aircraft to the graphics card, or the first frame with it would stand still. */
  async function warm(id: AirframeId, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const { skins, pictures } = models[id]!, sample = new THREE.Group();
    for (const t of pictures) renderer.initTexture(t);
    for (const m of Object.values(skins)) { const o = new THREE.Mesh(models[id]!.meshes.body.geometry, m); o.castShadow = o.receiveShadow = true; sample.add(o); }
    await renderer.compileAsync(sample, camera, scene);
  }
  /** Becomes an aircraft that `load` has fetched. Not in flight, and not while a part has broken off. */
  function use(id: AirframeId) {
    const { meshes, skins } = models[id]!, a = AIRCRAFT[id];
    for (const [name, m] of Object.entries(parts)) {
      m.geometry = meshes[name].geometry; m.userData = meshes[name].userData; m.position.copy(meshes[name].position); m.quaternion.identity();
      if (SKIN[name]) m.material = skins[SKIN[name]];
    }
    hinges = Object.fromEntries(['ailL', 'ailR', 'rudL', 'rudR', 'doorL', 'doorR'].map((n) => [n, new Hinge(parts[n])]));
    frame.position.set(...a.cg).multiplyScalar(-0.001).applyEuler(frame.rotation); payload.position.set(...a.payload);
    gimbal.group.position.set(...a.gimbal); gimbal.skids.visible = a.skids;
    disc.position.copy(prop.position); turns = a.puller ? -1 : 1;
    for (const o of [prop, disc]) { o.layers[a.puller ? 'enable' : 'disable'](HOUSING); o.layers[a.puller ? 'disable' : 'enable'](0); } // the cameras on board look past a propeller in front, or it would flicker over every target
  }
  use('prigateir');

  return {
    root, payload, frame, parts, load, warm, ready, use,
    setSurfaces(s: Surfaces) { hinges.ailL.turn(s.ailL); hinges.ailR.turn(s.ailR); hinges.rudL.turn(s.rudL); hinges.rudR.turn(s.rudR); },
    setDoors(open: number) { hinges.doorL.turn(-open * DOOR_OPEN); hinges.doorR.turn(open * DOOR_OPEN); },
    /** Tilt of the camera ball against the airframe, in radians. */
    setTilt(tilt: number) { gimbal.ball.rotation.z = tilt; },
    /** Blade angle in radians, growing with time, and speed from 0 to 1. Fast blades give way to a disc. */
    setProp(angle: number, speed: number) {
      prop.rotation.x = turns * angle; blades.opacity = 1 - 0.75 * speed; blades.depthWrite = speed < 0.3; disc.material.opacity = 0.2 * speed; disc.visible = speed > 0.02;
    },
    /** Middle of a part in the world. */
    spot(name: keyof Surfaces, out: THREE.Vector3) { return parts[name].localToWorld(parts[name].geometry.boundingBox!.getCenter(out)); },
    /** Position of the camera eye in the world. */
    eye: (out: THREE.Vector3) => gimbal.eye.getWorldPosition(out),
  };
}
export type Aircraft = Awaited<ReturnType<typeof loadAircraft>>;
