import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAIL } from '../flight/flight';
import { FIELD, TOUCHDOWN } from './terrain';
import { SUN } from './world';

const Y = FIELD.height, SOUTH = FIELD.z + FIELD.length / 2, NORTH = FIELD.z - FIELD.length / 2;
/** Low end of the launcher, beside the strip. It points north. */
const LAUNCHER = new THREE.Vector3(-17, Y, 1105);
const LOW = 0.95, HIGH = 1.5713, RUN = 4.3817, WIDE = 0.23, TUBE = 0.039; // metres, from the team's drawing
/** Centre of gravity on the launcher: 0.9 m up the rail, wing underside (28 mm above it) on the tubes. */
export const ON_RAIL = new THREE.Vector3(LAUNCHER.x, Y + LOW + 0.9 * Math.tan(RAIL.angle) - 0.028, LAUNCHER.z - 0.9);
export const HANGAR = { x: -62, z: 1046, wide: 16, long: 20, high: 5.2 };
const TENT = { x: -34, z: 1099, wide: 6, long: 4, high: 3 };
/** Solid parts: centre, half sizes and top. */
const SOLID = [HANGAR, TENT].map((b) => ({ x: b.x, z: b.z, a: b.wide / 2, b: b.long / 2, top: Y + b.high + (b === HANGAR ? 1.6 : 0) }));
export const hitsBuilding = (p: THREE.Vector3) => SOLID.some((s) => p.y < s.top && Math.abs(p.x - s.x) < s.a + 0.3 && Math.abs(p.z - s.z) < s.b + 0.3);

const paint = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide });
function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; }
/** Square tube between two points. */
function tube(m: THREE.Material, a: number[], b: number[], size = TUBE) {
  const from = new THREE.Vector3(...(a as [number, number, number])), to = new THREE.Vector3(...(b as [number, number, number])), o = new THREE.Mesh(new THREE.BoxGeometry(size, size, from.distanceTo(to)), m);
  o.position.copy(from).add(to).multiplyScalar(0.5); o.lookAt(to); return o;
}

/** Mown grass with the centre line, thresholds and headings, painted once on a canvas. */
function buildStrip(anisotropy: number) {
  const W = 256, H = 2048, c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = W; c.height = H;
  const px = W / FIELD.width, py = H / FIELD.length;
  for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? '#b0c283' : '#a1b574'; g.fillRect(0, (i * H) / 24, W, H / 24 + 1); }
  g.fillStyle = '#ffffff';
  for (let z = 34; z < FIELD.length - 38; z += 12) g.fillRect((W - 0.45 * px) / 2, z * py, 0.45 * px, 6 * py);
  for (const s of [0.35, FIELD.width - 0.75]) g.fillRect(s * px, 0, 0.4 * px, H);
  // The canvas has north at the top. Each end is drawn as its pilot sees it: the threshold below, the heading above it.
  g.font = '600 13px Sora'; g.textAlign = 'center';
  for (const heading of ['36', '18']) {
    g.save(); if (heading === '18') { g.translate(W, H); g.rotate(Math.PI); }
    for (let i = 0; i < 8; i++) g.fillRect((1.95 + i * 2.1) * px, H - 11 * py, 1.4 * px, 9 * py);
    g.translate(W / 2, H - 15 * py); g.scale(px, py); g.fillText(heading, 0, 0);
    g.restore();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = anisotropy;
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.width, FIELD.length).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60 }));
  strip.position.set(FIELD.x, Y + 0.02, FIELD.z); strip.receiveShadow = true;
  return strip;
}

function buildLauncher() {
  const g = new THREE.Group(), steel = paint('#aeb8c2'), t = TUBE / 2, foot = paint('#5d6976');
  const put = (a: number[], b: number[]) => { g.add(tube(steel, a, b)); };
  for (const s of [-1, 1]) {
    const x = s * WIDE;
    for (const drop of [0, 0.26]) put([x, LOW - t - drop, 0], [x, HIGH - t - drop, -RUN]);
    put([x, LOW, 0], [x, LOW - 0.33, 0]); put([x, HIGH, -RUN], [x, HIGH - 0.33, -RUN]); put([x, (LOW + HIGH) / 2 - t, -RUN / 2], [x, (LOW + HIGH) / 2 - 0.26, -RUN / 2]);
    put([x, LOW - 0.31, 0], [s * 0.725, 0, 0.476]); put([x, HIGH - 0.31, -RUN], [s * 1.163, 0, -RUN - 0.914]); put([x, LOW - 0.31, 0], [0, LOW - 0.31, 0.26]);
    g.add(box(0.12, 0.012, 0.12, foot, s * 0.725, 0.006, 0.476), box(0.12, 0.012, 0.12, foot, s * 1.163, 0.006, -RUN - 0.914));
  }
  for (const [y, z] of [[LOW - 0.31, 0], [LOW - 0.21, -0.45], [HIGH - 0.31, -RUN]]) put([-WIDE, y, z], [WIDE, y, z]);
  g.position.copy(LAUNCHER);
  return g;
}

async function buildHangar() {
  const { wide: w, long: l, high: h } = HANGAR, g = new THREE.Group(), wall = paint('#f3f6f9'), navy = paint('#16497b'), dark = paint('#0a1e33');
  const roof = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.5, h - 0.15), new THREE.Vector2(0, h + 1.6), new THREE.Vector2(w / 2 + 0.5, h - 0.15), new THREE.Vector2(w / 2 + 0.5, h + 0.12), new THREE.Vector2(0, h + 1.9), new THREE.Vector2(-w / 2 - 0.5, h + 0.12)]);
  const top = new THREE.Mesh(new THREE.ExtrudeGeometry(roof, { depth: l + 0.8, bevelEnabled: false }), navy); top.position.z = -l / 2 - 0.4;
  const end = new THREE.Shape([new THREE.Vector2(-w / 2, h - 0.05), new THREE.Vector2(w / 2, h - 0.05), new THREE.Vector2(0, h + 1.65)]);
  const body = box(w, h, l, wall, 0, h / 2, 0), gable = (z: number) => { const o = new THREE.Mesh(new THREE.ShapeGeometry(end), wall); o.position.z = z; return o; };
  // The long side faces the strip: open door, wordmark and a yellow sill.
  g.add(body, top, gable(l / 2), gable(-l / 2), box(0.1, 3.6, 9, dark, w / 2 + 0.02, 1.8, 3.6), box(0.14, 0.16, 9.4, paint('#f2c900'), w / 2 + 0.04, 3.7, 3.6), box(0.1, 1.1, 4, navy, w / 2 + 0.02, 2.4, -6.2));
  const word = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}brand/nav-word-navy.png`); word.colorSpace = THREE.SRGBColorSpace; word.anisotropy = 8;
  const image = word.image as HTMLImageElement, sign = new THREE.Mesh(new THREE.PlaneGeometry(6, (6 * image.height) / image.width), new THREE.MeshLambertMaterial({ map: word, transparent: true }));
  sign.rotation.y = Math.PI / 2; sign.position.set(w / 2 + 0.06, 4.5, 3.6); g.add(sign);
  g.position.set(HANGAR.x, Y, HANGAR.z);
  return g;
}

/** Open tent of the ground crew with a table, the laptop and the antenna mast. */
function buildTent() {
  const g = new THREE.Group(), { wide: w, long: l } = TENT, steel = paint('#aeb8c2'), cloth = paint('#ffffff'), navy = paint('#16497b');
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(box(0.06, 2.3, 0.06, steel, (x * w) / 2, 1.15, (z * l) / 2));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 0.9, 4, 1, true).rotateY(Math.PI / 4).scale(w, 1, l), cloth); roof.position.y = 2.75; g.add(roof);
  for (const s of [-1, 1]) g.add(box(w, 0.3, 0.03, navy, 0, 2.2, (s * l) / 2), box(0.03, 0.3, l, navy, (s * w) / 2, 2.2, 0));
  g.add(box(2.2, 0.05, 0.8, steel, 0.6, 0.75, 0), box(2, 0.72, 0.6, navy, 0.6, 0.36, 0), box(0.36, 0.02, 0.26, paint('#20262d'), 0.6, 0.79, 0), box(0.36, 0.24, 0.02, paint('#20262d'), 0.6, 0.91, -0.14));
  const mast = new THREE.Group(); mast.add(box(0.05, 4.2, 0.05, steel, 0, 2.1, 0), box(0.24, 0.24, 0.05, cloth, 0, 4.2, -0.05));
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; mast.add(tube(steel, [0, 1.1, 0], [Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8], 0.03)); }
  mast.position.set(w / 2 + 1.6, 0, -0.5); g.add(mast);
  g.position.set(TENT.x, Y, TENT.z);
  return g;
}

/** Joins the plain parts into one mesh with vertex colours, and makes their still shadow: the same mesh pressed flat along the light. */
function join(parts: THREE.Object3D) {
  const shapes: THREE.BufferGeometry[] = [], out = new THREE.Group();
  parts.updateMatrixWorld(true);
  parts.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const material = m.material as THREE.MeshStandardMaterial;
    if (material.map) { const sign = m.clone(); m.matrixWorld.decompose(sign.position, sign.quaternion, sign.scale); out.add(sign); return; }
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld) as THREE.BufferGeometry, n = g.getAttribute('position').count, colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) material.color.toArray(colours, i * 3);
    g.deleteAttribute('uv'); shapes.push(g.setAttribute('color', new THREE.BufferAttribute(colours, 3)));
  });
  const whole = mergeGeometries(shapes), solid = new THREE.Mesh(whole, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, side: THREE.DoubleSide })); solid.receiveShadow = true;
  const s = SUN, y = Y + 0.025, flat = new THREE.Mesh(whole, new THREE.MeshBasicMaterial({ color: '#628663', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -90 }));
  flat.matrixAutoUpdate = false; flat.frustumCulled = false; flat.matrix.set(1, -s.x / s.y, 0, (y * s.x) / s.y, 0, 0, 0, y, 0, -s.z / s.y, 1, (y * s.z) / s.y, 0, 0, 0, 1);
  return out.add(solid, flat);
}

/** Four lamps beside the touchdown point. Each turns from red to white when the aircraft is above its own angle. */
function buildPapi() {
  const lights = new THREE.Group(), boxes = new THREE.Group(), body = paint('#f2c900'), c = document.createElement('canvas'), k = c.getContext('2d')!; c.width = c.height = 64;
  k.fillStyle = '#fff'; k.beginPath(); k.arc(32, 32, 26, 0, 7); k.fill();
  const map = new THREE.CanvasTexture(c), lamps = PAPI_ANGLES.map((_, i) => {
    const x = FIELD.x + FIELD.width / 2 + 5 + i * 3, lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map, fog: false, toneMapped: false })); // the lowest angle stands farthest from the strip
    lamp.position.set(x, Y + 0.75, TOUCHDOWN.z + 0.4); lights.add(lamp); boxes.add(box(0.9, 0.45, 0.7, body, x, Y + 0.4, TOUCHDOWN.z), box(0.5, 0.2, 0.3, body, x, Y + 0.1, TOUCHDOWN.z));
    return lamp;
  });
  const white = new THREE.Color('#ffffff'), red = new THREE.Color('#e02a1f');
  return {
    lights, boxes,
    update(craft: THREE.Vector3, eye: THREE.Vector3) {
      const angle = glideAngle(craft);
      lamps.forEach((lamp, i) => {
        lamp.visible = craft.z > TOUCHDOWN.z + 5; lamp.material.color.copy(angle > PAPI_ANGLES[PAPI_ANGLES.length - 1 - i] ? white : red);
        lamp.scale.setScalar(THREE.MathUtils.clamp(lamp.position.distanceTo(eye) * 0.011, 0.5, 9));
      });
    },
  };
}
const PAPI_ANGLES = [-0.02, -0.007, 0.007, 0.02].map((d) => TOUCHDOWN.slope + d);
/** Angle of the aircraft above the touchdown point, in radians. */
export const glideAngle = (p: THREE.Vector3) => Math.atan2(p.y - Y, Math.max(1, p.z - TOUCHDOWN.z));
/** Number of white lamps: 2 is on the path, more is too high. */
export const whiteLamps = (p: THREE.Vector3) => PAPI_ANGLES.filter((a) => glideAngle(p) > a).length;

/** Yellow frames along the way down; they get smaller toward the strip. */
function buildGuide() {
  const count = 9, bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#f2c900', toneMapped: false }), count * 4), o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const away = 90 + i * 95, w = 9 + i * 1.5, h = 5.5 + i * 0.9, t = 0.12 + i * 0.05, y = Y + away * TOUCHDOWN.slope;
    [[0, h / 2, w + t, t], [0, -h / 2, w + t, t], [w / 2, 0, t, h], [-w / 2, 0, t, h]].forEach(([x, dy, sx, sy], n) => { o.position.set(FIELD.x + x, y + dy, TOUCHDOWN.z + away); o.scale.set(sx, sy, t); o.updateMatrix(); bars.setMatrixAt(i * 4 + n, o.matrix); });
  }
  return bars;
}

export async function buildAirfield(renderer: THREE.WebGLRenderer) {
  await document.fonts.load('600 40px Sora', '1368');
  const group = new THREE.Group(), papi = buildPapi(), guide = buildGuide(), still = new THREE.Group();
  const boards = new THREE.InstancedMesh(new THREE.ConeGeometry(0.62, 0.55, 4).rotateY(Math.PI / 4).scale(1, 1, 0.45), paint('#f2c900'), 18), o = new THREE.Object3D();
  for (let i = 0; i < 18; i++) { o.position.set(FIELD.x + (i % 2 ? 1 : -1) * (FIELD.width / 2 + 0.9), Y + 0.27, NORTH + ((SOUTH - NORTH) * Math.floor(i / 2)) / 8); o.updateMatrix(); boards.setMatrixAt(i, o.matrix); }
  still.add(await buildHangar(), buildTent(), buildLauncher(), papi.boxes);
  group.add(buildStrip(Math.min(8, renderer.capabilities.getMaxAnisotropy())), boards, join(still), papi.lights, guide);
  return { group, guide, updatePapi: papi.update };
}
export type Airfield = Awaited<ReturnType<typeof buildAirfield>>;
