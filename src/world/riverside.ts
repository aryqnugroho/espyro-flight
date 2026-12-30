import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bankPlants, foliage } from './plants';
import { BANK, bankHeight, riverNear, riverPoint } from './river';
import { air, patch, random } from './shading';
import { landHeight } from './terrain';

/** The fishing boats lie north of the Pantura road: metres along the flow. */
export const HARBOUR = { from: 6045, to: 6880 };

interface Prop { x: number; y: number; z: number; matrix: THREE.Matrix4; tint: THREE.Color }
/** Many copies of one shape along the river. Only those near the eye are handed to the graphics card, so one draw is enough for the whole river. */
class Window_ {
  readonly mesh: THREE.InstancedMesh; private last = new THREE.Vector3(Infinity, 0, 0);
  constructor(geo: THREE.BufferGeometry, material: THREE.Material, private props: Prop[], private most: number, private reach: number) { this.mesh = new THREE.InstancedMesh(geo, material, most); this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false; }
  update(eye: THREE.Vector3) {
    if (this.last.distanceToSquared(eye) < 25 ** 2) return; this.last.copy(eye);
    let near = this.props.map((p) => ({ p, d: (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2 })).filter(({ d }) => d < this.reach ** 2); if (near.length > this.most) near = near.sort((a, b) => a.d - b.d).slice(0, this.most);
    near.forEach(({ p }, i) => { this.mesh.setMatrixAt(i, p.matrix); this.mesh.setColorAt(i, p.tint); }); this.mesh.count = near.length; this.mesh.visible = near.length > 0;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}

// ---- Boats. x runs along the keel to the bow, y up from the water line, z to the side; metres ----
const HULL = 0, WOOD = 1, IRON = 2, NET = 3, CLOTH = 4, RED = 5; // what the shader paints on a face
/** A wooden boat of the north coast: high curved bow, flat run, open inside, with engine, nets and an awning on poles. `plain` leaves out what nobody sees from afar. */
function boat(awning: boolean, plain = false) {
  const p: number[] = [], skin: number[] = [], tri = (kind: number, ...q: number[][]) => { for (const [x, y, z, u = 0, v = 0] of q) { p.push(x, y, z); skin.push(u, v, kind); } }, quad = (kind: number, a: number[], b: number[], c: number[], d: number[]) => tri(kind, a, b, c, a, c, d);
  const LONG = 8.6, N = plain ? 6 : 14, half = (t: number) => 0.98 * (1 - Math.abs(2 * t - 0.94) ** 3.1) ** 0.75 || 0, sheer = (t: number) => 0.58 + 0.42 * Math.max(0, 0.32 - t) * 2 + 1.55 * Math.max(0, (t - 0.55) / 0.45) ** 2.4, keel = (t: number) => -0.36 + 0.95 * Math.max(0, (t - 0.72) / 0.28) ** 2 + 0.3 * Math.max(0, (0.12 - t) / 0.12) ** 2;
  /** Points of a rib from the gunwale to the keel. `f` below 1 is the inner side. */
  const rib = (i: number, f: number) => { const t = i / N, b = Math.max(0.03, half(Math.min(1, Math.max(0, t)))) * f, top = sheer(t), low = keel(t) + (f < 1 ? 0.12 : 0), x = (t - 0.5) * LONG + 0.35 * Math.max(0, t - 0.8) * 5; return [[1, 1], [0.95, 0.62], [0.72, 0.24], [0, 0]].map(([w, h]) => [x, low + (top - low) * h, b * w, t, h]); };
  const flip = (q: number[]) => [q[0], q[1], -q[2], q[3], q[4]];
  for (let i = 0; i < N; i++) { const a = rib(i, 1), b = rib(i + 1, 1), c = rib(i, 0.9), d = rib(i + 1, 0.9);
    for (let k = 0; k < 3; k++) { quad(HULL, a[k], a[k + 1], b[k + 1], b[k]); quad(HULL, flip(b[k]), flip(b[k + 1]), flip(a[k + 1]), flip(a[k])); if (k < 2 && !plain) { quad(WOOD, d[k], d[k + 1], c[k + 1], c[k]); quad(WOOD, flip(c[k]), flip(c[k + 1]), flip(d[k + 1]), flip(d[k])); } }
    quad(RED, a[0], b[0], d[0], c[0]); quad(RED, flip(c[0]), flip(d[0]), flip(b[0]), flip(a[0])); quad(WOOD, c[2], d[2], flip(d[2]), flip(c[2])); }
  const finish = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 3)); g.computeVertexNormals(); return g; };
  const roof = (parts: number) => { for (let i = 0; i < parts; i++) { const at = (k: number, x: number) => { const s = k / parts; return [x, 2.05 + 0.34 * Math.sin(s * Math.PI), -0.95 + 1.9 * s, x * 0.4, s]; }; quad(CLOTH, at(i, -2.7), at(i + 1, -2.7), at(i + 1, 0.5), at(i, 0.5)); if (!plain) quad(CLOTH, at(i, 0.5), at(i + 1, 0.5), at(i + 1, -2.7), at(i, -2.7)); } };
  if (plain) { if (awning) roof(2); return finish(); }
  const block = (kind: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].map((q) => [...q, q[0], q[2]]); for (const [a, b, c, d] of [[0, 1, 5, 4], [2, 3, 7, 6], [3, 0, 4, 7], [1, 2, 6, 5], [4, 5, 6, 7]]) quad(kind, v[d], v[c], v[b], v[a]); };
  block(HULL, -4.35, -4.2, 0.1, 1.05, -0.42, 0.42); for (const x of [-2.6, -0.4, 1.7]) block(WOOD, x, x + 0.24, 0.42, 0.5, -0.88, 0.88); // transom and thwarts
  block(IRON, -3.5, -2.85, 0.35, 0.92, -0.24, 0.24); block(IRON, -3.3, -3.18, 0.9, 1.35, -0.05, 0.05); block(IRON, -5.7, -3.5, 0.52, 0.58, 0.3, 0.36); // long-tail engine, exhaust and shaft
  for (const [x, z, r, h] of [[0.5, 0.15, 0.62, 0.42], [1.05, -0.2, 0.5, 0.34], [-1.5, 0.1, 0.44, 0.3]]) for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283, b = ((i + 1) / 7) * 6.283, at = (q: number, f: number, y: number) => [x + Math.cos(q) * r * f, 0.3 + y, z + Math.sin(q) * r * f * 0.8, Math.cos(q) * f, Math.sin(q) * f]; quad(NET, at(b, 1, 0), at(a, 1, 0), at(a, 0.62, h), at(b, 0.62, h)); tri(NET, at(b, 0.62, h), at(a, 0.62, h), [x, 0.3 + h * 1.18, z, 0, 0]); }
  for (const z of [-0.3, 0.42]) block(WOOD, -2.2, 3.4, 1.0 + z * 0.1, 1.05 + z * 0.1, z, z + 0.05); // poles laid along the boat
  block(WOOD, 3.02, 3.08, 0.9, 3.1, -0.03, 0.03); tri(CLOTH, [3.02, 3.08, 0, 0, 1], [2.2, 2.86, 0.06, 1, 0.5], [3.02, 2.62, 0, 0, 0]); tri(CLOTH, [3.02, 2.62, 0, 0, 0], [2.2, 2.86, 0.06, 1, 0.5], [3.02, 3.08, 0, 0, 1]);
  if (awning) { for (const x of [-2.4, 0.2]) for (const z of [-0.78, 0.74]) block(WOOD, x, x + 0.05, 0.5, 2.05, z, z + 0.05); roof(4); }
  return finish();
}
/** Every boat is painted by the shader: planks, a white band under the gunwale, stripes and lozenges in the two colours of its owner. */
const boatPaint = () => patch(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
  shade: 0.25, uniforms: { clock: air.time }, vertexHead: 'attribute vec3 skin; attribute vec3 second; varying vec3 vSkin; varying vec3 vFirst; varying vec3 vSecond; varying float vOwn; varying float vWaterY; uniform float clock;',
  vertex: `vSkin = skin; vSecond = second; vFirst = vec3(1.0); vOwn = 0.0; vWaterY = position.y;
    #ifdef USE_INSTANCING_COLOR
      vFirst = instanceColor;
    #endif
    #ifdef USE_INSTANCING
      vOwn = fract(dot(instanceMatrix[3].xz, vec2(0.137, 0.291))); float t_ = clock * (0.9 + 0.3 * vOwn) + vOwn * 40.0, roll_ = 0.030 * sin(t_ * 1.25), pitch_ = 0.011 * sin(t_ * 0.8 + 1.0);
      transformed.y += roll_ * position.z + pitch_ * position.x + 0.035 * sin(t_); transformed.z -= roll_ * position.y;
    #endif`,
  head: 'varying vec3 vSkin; varying vec3 vFirst; varying vec3 vSecond; varying float vOwn; varying float vWaterY;',
  colour: `
    float kind = floor(vSkin.z + 0.5), px = max(length(dFdx(vSkin.xy)), length(dFdy(vSkin.xy))), near = 1.0 - smoothstep(0.02, 0.09, px); vec3 tone = vec3(0.30, 0.20, 0.115);
    float grain = noise2(vec2(vSkin.x * 70.0 + vOwn * 90.0, vSkin.y * 16.0));
    if (kind < 0.5) {
      float u = vSkin.x, v = vSkin.y, plank = smoothstep(0.86, 0.98, fract(v * 6.0)) * near; tone = v > 0.80 ? vec3(0.76, 0.74, 0.68) : v > 0.52 ? vFirst : v > 0.44 ? vec3(0.76, 0.74, 0.68) : vSecond;
      if (v > 0.55 && v < 0.78 && u > 0.58) { // lozenges and rays toward the bow
        vec2 q = abs(vec2(fract(u * 15.0) - 0.5, (v - 0.665) * 5.6)); float gem = q.x + q.y; tone = mix(tone, vec3(0.80, 0.77, 0.66), step(gem, 0.46)); tone = mix(tone, vSecond, step(gem, 0.27)); }
      if (v > 0.80 && fract(u * 24.0 + vOwn * 3.0) < 0.42 && vOwn > 0.4) tone = vSecond; if (u > 0.93) tone = mix(vec3(0.55, 0.06, 0.04), tone, step(0.75, v));
      tone *= (0.72 + 0.40 * grain) * (1.0 - 0.45 * plank); tone = mix(tone, vec3(0.13, 0.12, 0.075), smoothstep(0.16, -0.10, vWaterY + 0.10 * (grain - 0.5)) * 0.85); // weed at the water line
      tone = mix(tone, vec3(0.33, 0.23, 0.14), smoothstep(0.66, 0.86, noise2(vec2(u * 19.0 + vOwn * 50.0, v * 5.0))) * 0.6);
    } else if (kind < 1.5) tone = mix(vec3(0.24, 0.16, 0.092), vec3(0.42, 0.31, 0.19), grain) * (0.8 + 0.4 * vOwn);
    else if (kind < 2.5) tone = mix(vec3(0.05, 0.052, 0.055), vec3(0.22, 0.10, 0.045), step(0.62, grain));
    else if (kind < 3.5) { vec2 mesh_ = abs(fract(vSkin.xy * 13.0) - 0.5); tone = mix(vOwn < 0.4 ? vec3(0.05, 0.22, 0.17) : vOwn < 0.7 ? vec3(0.06, 0.14, 0.33) : vec3(0.36, 0.31, 0.20), vec3(0.03), near * step(0.36, max(mesh_.x, mesh_.y)) * 0.7); }
    else if (kind < 4.5) { float fold = noise2(vSkin.xy * vec2(5.0, 9.0) + vOwn * 30.0); tone = (vOwn < 0.33 ? vec3(0.09, 0.26, 0.48) : vOwn < 0.6 ? vec3(0.62, 0.31, 0.08) : vec3(0.58, 0.56, 0.48)) * (0.74 + 0.5 * fold); }
    else tone = mix(vSecond, vec3(0.60, 0.55, 0.42), 0.35) * (0.8 + 0.3 * grain);
    diffuseColor.rgb = tone;`,
});

interface Solid { x: number; z: number; r: number; top: number }
/** Everything that belongs to the river: boats and landing stages, reeds, bananas and bamboo, plants that drift with the current, and egrets. */
export function buildRiverside(small: boolean, free: (x: number, z: number) => boolean) {
  const group = new THREE.Group(), rnd = random(419), solids: Solid[] = [], o = new THREE.Object3D(); group.name = 'Riverside';

  // ---- Boats, close together with the bow upstream, some in a second row, and landing stages between them ----
  const FIRST = ['#1c5fa8', '#1f8a5b', '#c4361f', '#e0a019', '#2b8fae', '#d8d3c4', '#6a3a8e', '#0f4f7a'], SECOND = ['#e2b01c', '#b92b1d', '#f0ead8', '#12406f', '#1f7a4c', '#e5772a'], places: { matrix: THREE.Matrix4; first: THREE.Color; second: THREE.Color; awning: boolean }[] = [], stages: number[][] = [];
  for (const side of [-1, 1]) for (let s = HARBOUR.from + 26; s < HARBOUR.to; s += 10.4 + rnd() * 6.5) {
    const p = riverPoint(s); if (!free(p.x, p.z) || rnd() < 0.08) continue; const row = rnd() < 0.24 ? 2 : 1;
    if (rnd() < 0.2) { stages.push([s + 6.5, side]); s += 4; }
    for (let k = 0; k < row; k++) {
      const q = riverPoint(s + rnd() * 1.5, side * (p.half - 1.15 - k * 2.25 - rnd() * 0.35)), along = Math.atan2(p.dz, -p.dx), size = 0.86 + rnd() * 0.34;
      // Bow against the current, which runs north; now and then the other way.
      o.position.set(q.x, p.level + 0.02, q.z); o.rotation.set(0, along + (rnd() < 0.14 ? Math.PI : 0) + side * (rnd() - 0.35) * 0.16, 0); o.scale.setScalar(size); o.updateMatrix();
      places.push({ matrix: o.matrix.clone(), first: new THREE.Color(FIRST[Math.floor(rnd() * FIRST.length)]), second: new THREE.Color(SECOND[Math.floor(rnd() * SECOND.length)]), awning: rnd() < 0.42 }); solids.push({ x: q.x, z: q.z, r: 2.6 * size, top: p.level + 2 });
    }
  }
  // Each kind of boat twice: whole near the eye, plain beyond.
  const paint = boatPaint(), harbour = new THREE.Sphere().setFromPoints(places.map((b) => new THREE.Vector3().setFromMatrixPosition(b.matrix))), CLOSE = small ? 60 : 120, fleets = [[true, false], [false, false], [true, true], [false, true]].map(([awning, plain]) => {
    const own = places.filter((b) => b.awning === awning), geo = boat(awning, plain), mesh = new THREE.InstancedMesh(geo, paint, Math.max(1, own.length)), second = new Float32Array(Math.max(1, own.length) * 3);
    if (own.length) mesh.setColorAt(0, own[0].first); geo.setAttribute('second', new THREE.InstancedBufferAttribute(second, 3)); mesh.boundingSphere = new THREE.Sphere(harbour.center.clone(), harbour.radius + 8); mesh.receiveShadow = true; mesh.name = `Boats${awning ? ' with awnings' : ''}${plain ? ', far' : ''}`; group.add(mesh);
    return { mesh, sort(eye: THREE.Vector3, close: number) {
      let n = 0; for (const b of own) if ((Math.hypot(b.matrix.elements[12] - eye.x, b.matrix.elements[13] - eye.y, b.matrix.elements[14] - eye.z) > close) === plain) { mesh.setMatrixAt(n, b.matrix); mesh.setColorAt(n, b.first); b.second.toArray(second, n * 3); n++; }
      mesh.count = n; mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = geo.getAttribute('second').needsUpdate = true;
    } };
  }), sorted = new THREE.Vector4(Infinity);

  // ---- Landing stages of bamboo, mooring posts, racks with drying nets and open sheds, all in one mesh ----
  const parts: THREE.BufferGeometry[] = [], colour = new THREE.Color(), put = (g: THREE.BufferGeometry, tone: string, x: number, y: number, z: number, turn = 0, tilt = 0) => { const flat = g.index ? g.toNonIndexed() : g; flat.deleteAttribute('uv'); const c = new Float32Array(flat.getAttribute('position').count * 3); colour.set(tone).multiplyScalar(0.82 + rnd() * 0.36); for (let i = 0; i < c.length; i += 3) colour.toArray(c, i); flat.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(flat.rotateZ(tilt).rotateY(turn).translate(x, y, z)); };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  for (const [s, side] of stages) {
    const mid = riverPoint(s), from = mid.half + 4.6, to = mid.half - 3.4, high = mid.level + 0.75;
    const at = (off: number, shift = 0) => riverPoint(s + shift, side * off), yaw = Math.atan2(mid.dx, mid.dz);
    for (let d = to; d < from; d += 0.42) { const q = at(d + rnd() * 0.05); put(box(0.34, 0.06, 1.5 + rnd() * 0.25), rnd() < 0.3 ? '#8d7a58' : '#a48e66', q.x, high + rnd() * 0.03 + Math.max(0, d - mid.half) * 0.24, q.z, yaw); }
    for (let d = to + 0.2; d < mid.half + 2; d += 2.1) for (const shift of [-0.65, 0.65]) { const q = at(d, shift); put(new THREE.CylinderGeometry(0.05, 0.06, 2.6, 5), '#77684b', q.x, high - 0.6, q.z); }
    solids.push({ x: at(mid.half).x, z: at(mid.half).z, r: 2, top: high + 0.6 });
  }
  for (const side of [-1, 1]) for (let s = HARBOUR.from + 30; s < HARBOUR.to; s += 9 + rnd() * 12) {
    const mid = riverPoint(s), post = riverPoint(s, side * (mid.half + 0.3 + rnd() * 0.6)); if (!free(post.x, post.z)) continue; put(new THREE.CylinderGeometry(0.05, 0.08, 2.4, 5), '#6d5c42', post.x, mid.level + 0.7, post.z, rnd() * 6, (rnd() - 0.5) * 0.24);
    const back = riverPoint(s, side * (mid.half + BANK + 2.5 + rnd() * 3)), land = landHeight(back.x, back.z), yaw = Math.atan2(mid.dx, mid.dz); if (!free(back.x, back.z)) continue;
    if (rnd() < 0.24) { // shed: four posts, a sheet roof, fish boxes below it
      for (const a of [-2, 2]) for (const b of [-1.4, 1.4]) { const q = riverPoint(s + a, side * (mid.half + BANK + 4 + b)); put(box(0.12, 2.6, 0.12), '#7b6a4e', q.x, land + 1.2, q.z, yaw); }
      const q = riverPoint(s, side * (mid.half + BANK + 4)); put(box(3.8, 0.07, 5.2), rnd() < 0.5 ? '#8a9296' : '#8f5a40', q.x, land + 2.65, q.z, yaw, 0.12); solids.push({ x: q.x, z: q.z, r: 2.8, top: land + 2.9 });
      for (let i = 0; i < 5; i++) { const c = riverPoint(s + (rnd() - 0.5) * 3, side * (mid.half + BANK + 4 + (rnd() - 0.5) * 2)); put(box(0.75, 0.32, 0.5), ['#2f6fa8', '#c9c5b8', '#b5452e'][i % 3], c.x, land + 0.18 + (i > 2 ? 0.33 : 0), c.z, yaw + rnd() * 0.4); }
    } else if (rnd() < 0.42) { // rack with a net hung up to dry
      for (const a of [-2.2, 0, 2.2]) { const q = riverPoint(s + a, side * (mid.half + BANK + 3)); put(box(0.07, 1.9, 0.07), '#80704f', q.x, land + 0.9, q.z, yaw); }
      const q = riverPoint(s, side * (mid.half + BANK + 3)); put(box(0.05, 0.05, 4.8), '#8d7c58', q.x, land + 1.82, q.z, yaw); put(box(0.10, 1.15, 4.3), ['#23685a', '#2a4c7d', '#8a7a52'][Math.floor(rnd() * 3)], q.x, land + 1.2, q.z, yaw, 0.1);
    }
  }
  const yard = new THREE.Mesh(parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry(), patch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { shade: 0.4, colour: 'diffuseColor.rgb *= 0.70 + 0.55 * noise2(vWorld.xz * 9.0 + vWorld.y * 13.0);' })); yard.name = 'Landing stages'; yard.receiveShadow = true; if (parts.length) group.add(yard);

  // ---- Plants on the banks ----
  const { reeds, banana, bamboo } = bankPlants(), kinds: [THREE.BufferGeometry, Prop[], number, number][] = [[reeds, [], small ? 260 : 900, small ? 240 : 420], [banana, [], small ? 40 : 130, small ? 420 : 750], [bamboo, [], small ? 26 : 90, small ? 520 : 950]];
  for (let s = 2300; s < 9300; s += 1) for (const side of [-1, 1]) {
    const pick = rnd(), harbour = s > HARBOUR.from && s < HARBOUR.to, kind = pick < (harbour ? 0.10 : 0.42) ? 0 : pick < (harbour ? 0.11 : 0.475) ? 1 : pick < (harbour ? 0.11 : 0.505) ? 2 : -1; if (kind < 0) continue;
    const out = kind === 0 ? 0.5 + rnd() ** 1.6 * 7 : kind === 1 ? 5.5 + rnd() * 9 : 7 + rnd() * 6, mid = riverPoint(s), p = riverPoint(s, side * (mid.half + out)), near = riverNear(p.x, p.z); if (!near || near.out < out * 0.7 || !free(p.x, p.z)) continue;
    const y = bankHeight(near, landHeight(p.x, p.z)), k = kind === 0 ? 0.65 + rnd() * 0.8 : 0.75 + rnd() * 0.55; o.position.set(p.x, y - 0.12, p.z); o.rotation.set(0, rnd() * 6.283, 0); o.scale.set(k, k * (0.85 + rnd() * 0.35), k); o.updateMatrix();
    const t = 0.78 + rnd() * 0.34; kinds[kind][1].push({ x: p.x, y, z: p.z, matrix: o.matrix.clone(), tint: new THREE.Color(t * (0.92 + rnd() * 0.2), t, t * (0.8 + rnd() * 0.2)) });
  }
  const plants = kinds.map(([geo, props, most, reach], i) => { const w = new Window_(geo, foliage().material, props, most, reach); w.mesh.name = ['Reeds', 'Bananas', 'Bamboo'][i]; group.add(w.mesh); return w; });

  // ---- Clumps of water hyacinth that drift past: nothing shows the current better ----
  const drifts = Array.from({ length: small ? 26 : 70 }, () => ({ at: rnd(), off: (rnd() - 0.5) * 1.5, size: 0.35 + rnd() ** 3 * 1.25, turn: rnd() * 6 })), leafy: number[] = [], tone: number[] = [];
  for (let i = 0; i < 64; i++) { const a = i * 2.4, r = Math.sqrt(i / 64) * (0.82 + rnd() * 0.3), x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8, y = 0.05 + rnd() * 0.22 * (1.2 - r), w = 0.075 + rnd() * 0.06, c = Math.cos(a + rnd()), s = Math.sin(a + rnd()), g = 0.45 + rnd() * 0.75; for (const [u, v] of [[-1, -1], [1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]) { leafy.push(x + (c * u - s * v) * w, y + u * 0.055 + v * 0.03, z + (s * u + c * v) * w); tone.push(0.13 * g, 0.24 * g, 0.065 * g); } }
  const pad = new THREE.BufferGeometry(); pad.setAttribute('position', new THREE.Float32BufferAttribute(leafy, 3)); pad.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3)); pad.computeVertexNormals();
  const raft = new THREE.InstancedMesh(pad, patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { shade: 0.2, colour: '' }), drifts.length); raft.frustumCulled = false; raft.name = 'Water hyacinth'; raft.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(raft);

  // ---- Egrets that cross the river in a loose flock ----
  const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([-0.12, 0, 0, 0.16, 0, 0, -0.02, 0, 0.62, -0.12, 0, 0, 0.16, 0, 0, -0.02, 0, -0.62, -0.42, -0.03, 0, 0.42, 0.02, 0.05, 0.42, 0.02, -0.05, -0.42, -0.03, 0, 0.3, -0.08, 0, 0.42, 0.04, 0], 3)); wing.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 12 }, () => [0, 1, 0]).flat(), 3));
  const birds = new THREE.InstancedMesh(wing, patch(new THREE.MeshLambertMaterial({ color: '#f4f2ea', side: THREE.DoubleSide }), { uniforms: { clock: air.time }, vertexHead: 'uniform float clock;', vertex: `
    #ifdef USE_INSTANCING
      transformed.y += abs(position.z) * 0.95 * sin(clock * 8.5 + instanceMatrix[3].x * 0.7 + float(gl_InstanceID)); 
    #endif`, colour: '' }), 14); birds.frustumCulled = false; birds.name = 'Egrets'; group.add(birds);

  return {
    group, solids,
    /** True inside a boat, a shed or a landing stage. */ hits: (p: THREE.Vector3) => solids.some((s) => p.y < s.top && (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < s.r ** 2),
    update(eye: THREE.Vector3, where: { along: number; away: number }, zoom: number) {
      group.visible = where.away < (small ? 1100 : 2000) * zoom; if (!group.visible) return;
      for (const w of plants) w.update(eye); const far = harbour.distanceToPoint(eye), seen = far < (small ? 700 : 1500) * zoom; yard.visible = far < (small ? 450 : 1500) * zoom; if (seen && Math.hypot(sorted.x - eye.x, sorted.y - eye.y, sorted.z - eye.z) + Math.abs(sorted.w - zoom) * 50 > 8) { sorted.set(eye.x, eye.y, eye.z, zoom); for (const f of fleets) f.sort(eye, CLOSE * zoom); } for (const f of fleets) f.mesh.visible = seen && f.mesh.count > 0;
      raft.visible = where.away < 420; birds.visible = where.away < 700;
      if (raft.visible) { const span = 700; drifts.forEach((d, i) => { const s = where.along - span / 2 + ((((d.at * span + air.time.value * (0.55 + 0.75 * (1 - d.off * d.off)) - where.along) % span) + span) % span), mid = riverPoint(s), p = riverPoint(s, d.off * (mid.half - 1)); o.position.set(p.x, mid.level, p.z); o.rotation.set(0, d.turn + air.time.value * 0.05 * Math.sign(d.off), 0); o.scale.set(d.size, Math.min(1, d.size), d.size); o.updateMatrix(); raft.setMatrixAt(i, o.matrix); }); raft.instanceMatrix.needsUpdate = true; }
      if (birds.visible) { const t = air.time.value * 0.05, mid = riverPoint(3300 + ((air.time.value * 7) % 5200)); for (let i = 0; i < 14; i++) { const a = i * 2.4, r = 2 + i * 0.9, x = mid.x + 70 * Math.sin(t) + Math.cos(a) * r, z = mid.z + Math.sin(a) * r * 1.4; o.position.set(x, mid.level + 17 + 4 * Math.sin(t * 3 + i) + (i % 3), z); o.rotation.set(0, Math.atan2(-mid.dz, mid.dx), 0); o.scale.setScalar(1.15); o.updateMatrix(); birds.setMatrixAt(i, o.matrix); } birds.instanceMatrix.needsUpdate = true; }
    },
  };
}
