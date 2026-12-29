import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GOLD, SUN, air, painted, patch, random } from './shading';
import { CELL, FIELD, HALF, groundHeight, isWater, wooded } from './terrain';

/** Nothing grows on the airfield and on the way in and out; the trees of the pit are placed one by one. */
const open = (x: number, z: number) => Math.abs(x - FIELD.x) < 85 && z > FIELD.z - 210 && z < FIELD.z + 420;

// ---- One picture for every plant, in four quarters: a clump of leaves, a palm leaf, a tuft of grass and bark ----
const CLUMP = [0, 0.5], FROND = [0.5, 0.5], TUFT = [0, 0], BARK = [0.75, 0.25];
const plants = () => painted(512, 512, (g) => {
  const rnd = random(21), leaf = (x: number, y: number, l: number, w: number, turn: number, light: number) => { const v = Math.round(light * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.ellipse(x, y, l, w, turn, 0, 7); g.fill(); };
  for (let i = 0; i < 330; i++) { const t = i / 330, a = rnd() * 6.283, r = 112 * Math.sqrt(rnd()) * (1 - 0.12 * t), y = Math.sin(a) * r; leaf(128 + Math.cos(a) * r, 128 + y, 8 + rnd() * 8, 4 + rnd() * 4, rnd() * 3.14, 0.42 + 0.34 * t + 0.16 * rnd() - 0.0007 * y); } // late leaves lie on top and catch the light
  for (let i = 0; i < 60; i++) for (const s of [-1, 1]) { const t = i / 60, l = 52 * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.86)) ** 0.6; g.strokeStyle = `rgb(${[1, 1, 1].map(() => Math.round(150 + 80 * rnd())).join()})`; g.lineWidth = 3.2; g.beginPath(); g.moveTo(262 + t * 236, 128); g.lineTo(262 + t * 236 + 20, 128 + s * l); g.stroke(); }
  g.fillStyle = '#bbb'; g.fillRect(258, 125, 244, 6);
  for (let i = 0; i < 90; i++) { const x = 128 + (rnd() - 0.5) * 150, lean = (x - 128) * 0.5 + (rnd() - 0.5) * 60, h = 110 + rnd() * 130, v = Math.round(130 + 115 * rnd()); g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 3 + rnd() * 3; g.beginPath(); g.moveTo(x, 512); g.quadraticCurveTo(x, 512 - h * 0.6, x + lean, 512 - h); g.stroke(); }
  g.fillStyle = '#fff'; g.fillRect(256, 256, 256, 256);
}, true);

let shared: { material: THREE.Material; shadow: THREE.Material } | undefined;
/** The material of all plants: leaves cut out of the picture, light as on a round crown, swaying with the wind. */
export function foliage() {
  if (shared) return shared;
  const map = plants();
  const material = patch(new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide }), {
    colour: 'diffuseColor.rgb /= max(sampledDiffuseColor.a, 0.1);', uniforms: { seconds: air.time, windXZ: air.wind }, vertexHead: 'uniform float seconds; uniform vec2 windXZ;', // the clear parts of the picture are black: take that share out again
    vertex: `
      #ifdef USE_INSTANCING
        vec2 stand = instanceMatrix[3].xz; float swing = sin(seconds * 1.6 + stand.x * 0.21 + stand.y * 0.13) + 0.5 * sin(seconds * 3.7 + stand.x * 0.4 + position.x * 0.7);
        vec2 localWind = windXZ * mat2(instanceMatrix[0].xz, instanceMatrix[2].xz);
        transformed.xz += localWind * (0.6 + swing) * 0.00065 * position.y * position.y;
      #endif`,
  });
  const cut = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => { cut(s, r); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', `
    #include <lights_fragment_end>
    #if NUM_DIR_LIGHTS > 0
      float backlight = max(0., -dot(normal, directionalLights[0].direction));
      if (vMapUv.y > .5) reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (.085 * backlight);
    #endif`); };
  // The shadow on the ground: trunk and crown in one picture, stretched away from the sun.
  const blot = painted(128, 256, (g) => {
    const rnd = random(4); g.fillStyle = '#000'; g.globalAlpha = 0.8; g.fillRect(61, 120, 6, 136); g.globalAlpha = 1; g.filter = 'blur(2px)';
    for (let i = 0; i < 110; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()); g.beginPath(); g.ellipse(64 + Math.cos(a) * r * 46, 78 + Math.sin(a) * r * 60, 9, 11, a, 0, 7); g.fill(); }
  });
  return shared = { material, shadow: new THREE.MeshBasicMaterial({ map: blot, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -90 }) };
}

type Shape = { p: number[]; n: number[]; uv: number[]; c: number[] };
const build = ({ p, n, uv, c }: Shape) => { const g = new THREE.BufferGeometry(); for (const [name, a, k] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['color', c, 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k)); return g; };
/** Adds one square of the picture. `mid` its centre, `u` and `v` half its sides, `normal` for the light. */
function card(s: Shape, [u0, v0]: number[], mid: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, normal: THREE.Vector3, colour: THREE.Color) {
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { s.p.push(mid.x + a * u.x + b * v.x, mid.y + a * u.y + b * v.y, mid.z + a * u.z + b * v.z); s.n.push(normal.x, normal.y, normal.z); s.uv.push(u0 + (a + 1) * 0.248 + 0.002, v0 + (b + 1) * 0.248 + 0.002); s.c.push(colour.r, colour.g, colour.b); }
}
function solid(g: THREE.BufferGeometry, colour: string) {
  const o = g.index ? g.toNonIndexed() : g, n = o.getAttribute('position').count, c = new THREE.Color(colour), k = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(k, i * 3);
  o.setAttribute('color', new THREE.BufferAttribute(k, 3)); o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, i) => BARK[i % 2]), 2));
  return o;
}

/** A broad crown of leaf clumps around a dark core. 9.4 m high and 4.4 m from trunk to edge; `clumps` decides how close one can go. */
export function broadleaf(clumps: number) {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, rnd = random(5), out = new THREE.Vector3(), mid = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), colour = new THREE.Color(), near = clumps > 20, size = near ? 1.5 : 2.5, tall = near ? 3 : 1.9;
  for (let i = 0; i < clumps; i++) {
    const y = 1 - ((i + 0.5) / clumps) * 1.5, r = Math.sqrt(1 - y * y), a = i * GOLD; out.set(Math.cos(a) * r, y, Math.sin(a) * r);
    const spread = (4.2 - size * 0.55) * (1 + 0.13 * Math.sin(3 * a) + 0.08 * Math.cos(7 * a));
    mid.set(out.x * spread, 6.3 + out.y * tall + 0.35 * Math.cos(5 * a), out.z * spread);
    u.set(-out.z, rnd() * 0.5 - 0.25, out.x).normalize(); v.crossVectors(out, u).normalize(); const spin = rnd() * 6.283, w = u.clone(); u.multiplyScalar(Math.cos(spin)).addScaledVector(v, Math.sin(spin)); v.multiplyScalar(Math.cos(spin)).addScaledVector(w, -Math.sin(spin));
    card(s, CLUMP, mid, u.multiplyScalar(size), v.multiplyScalar(size * 0.85), out.setY(out.y + 0.5).normalize(), colour.set(['#6d8a47', '#7d9a52', '#62803f'][i % 3]).multiplyScalar(0.67 + 0.42 * Math.max(0, y) + 0.1 * Math.sin(a * 5)));
  }
  const parts = [build(s), solid(new THREE.CylinderGeometry(near ? 0.12 : 0.2, near ? 0.24 : 0.42, 5.4, near ? 7 : 3, 1, true).translate(0, 2.4, 0), '#6b5a45'), solid(new THREE.OctahedronGeometry(2.7, near ? 1 : 0).scale(1, near ? 0.9 : 0.62, 1).translate(0, 6.2, 0), '#34472a')];
  if (near) for (let i = 0; i < 4; i++) parts.push(solid(new THREE.CylinderGeometry(0.05, 0.1, 3.4, 5, 1, true).translate(0, 1.7, 0).rotateZ(0.75).rotateY(i * 1.6).translate(0, 3.6, 0), '#6b5a45'));
  return mergeGeometries(parts);
}
function palm() {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, a = new THREE.Vector3(), b = new THREE.Vector3(), colour = new THREE.Color();
  for (let i = 0; i < 10; i++) {
    const turn = i * GOLD, up = i % 3 ? 0.25 : 0.75, c = Math.cos(turn), d = Math.sin(turn), at = (r: number, y: number, side: number) => new THREE.Vector3(c * r - d * side, y, d * r + c * side), line: [number, number][] = [[0, 8.2], [1.9, 8.2 + up * 1.5], [3.9, 8.2 + up * 1.2 - 1.7]];
    colour.set(i % 2 ? '#7f9c4f' : '#6d8b45');
    for (let k = 0; k < 2; k++) { // bent once: up from the crown, then hanging
      const [r, y] = line[k], [r1, y1] = line[k + 1], w = 0.85, q = [at(r, y, -w), at(r1, y1, -w), at(r1, y1, w), at(r, y, w)], t = [[k / 2, 0], [(k + 1) / 2, 0], [(k + 1) / 2, 1], [k / 2, 1]], n = a.set(c * 0.35, 0.9, d * 0.35).normalize();
      for (const j of [0, 1, 2, 0, 2, 3]) { b.copy(q[j]); s.p.push(b.x, b.y, b.z); s.n.push(n.x, n.y, n.z); s.uv.push(FROND[0] + 0.004 + t[j][0] * 0.49, FROND[1] + 0.13 + t[j][1] * 0.24); s.c.push(colour.r, colour.g, colour.b); }
    }
  }
  return mergeGeometries([build(s), solid(new THREE.CylinderGeometry(0.15, 0.27, 8.6, 4, 1, true).translate(0, 4, 0), '#8f7d66')]);
}

/** Shadows of trees that stand at x, y, z with a crown of radius `r` and a top at `high` above the ground. */
export function treeShadows(trees: { x: number; y: number; z: number; r: number; high: number }[]) {
  const long = Math.hypot(SUN.x, SUN.z) / SUN.y, mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), foliage().shadow, trees.length), o = new THREE.Object3D();
  o.rotation.y = Math.atan2(SUN.x, SUN.z);
  trees.forEach(({ x, y, z, r, high }, i) => { o.position.set(x, y + 0.16, z); o.scale.set(r * 2.6, 1, high * long + r * 0.5); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.frustumCulled = false; mesh.renderOrder = 2;
  return mesh;
}

export function buildTrees(count: number) {
  const group = new THREE.Group(), lotsGroup = new THREE.Group(), rnd = random(7), { material } = foliage(), shadows: Parameters<typeof treeShadows>[0] = [];
  const lots = new Map<string, { palm: boolean; matrix: THREE.Matrix4; shade: THREE.Color }[]>(), solidAt = new Map<string, [number, number, number, number][]>();
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3();
  // The satellite picture says where trees stand. They are dense around the field and thin out toward the edge of what the player sees.
  for (let placed = 0, tries = 0; placed < count && tries < count * 60; tries++) {
    const r = 3400 * (tries / (count * 60)) ** 0.5 * (0.6 + 0.4 * rnd()) + 60, a = tries * GOLD, x = Math.cos(a) * r, z = Math.sin(a) * r, h = groundHeight(x, z);
    if (h < 0.5 || open(x, z) || rnd() > wooded(x, z) ** 1.6 * 0.55 * Math.max(0.12, 1 - r / 3000)) continue;
    const s = 0.6 + rnd() * 0.7, high = s * (0.85 + rnd() * 0.35), spin = rnd() * 6.283, tall = rnd() < 0.16, light = 0.8 + rnd() * 0.35;
    const lot = `${Math.floor(x / 1700)},${Math.floor(z / 1700)},${tall}`, cell = `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
    if (!lots.has(lot)) lots.set(lot, []); if (!solidAt.has(cell)) solidAt.set(cell, []);
    lots.get(lot)!.push({ palm: tall, matrix: new THREE.Matrix4().compose(at.set(x, h - 0.3, z), turn.setFromAxisAngle(up, spin), size.set(s, high, s)), shade: new THREE.Color(light * (0.9 + rnd() * 0.25), light, light * (0.8 + rnd() * 0.2)) });
    solidAt.get(cell)!.push([x, z, (tall ? 2 : 3) * s, h + (tall ? 8.8 : 8.6) * high]); shadows.push({ x, y: h, z, r: (tall ? 2.6 : 3.8) * s, high: 8.6 * high }); placed++;
  }
  const shapes = [broadleaf(11), palm()];
  for (const lot of lots.values()) {
    const mesh = new THREE.InstancedMesh(shapes[Number(lot[0].palm)], material, lot.length);
    lot.forEach((t, i) => { mesh.setMatrixAt(i, t.matrix); mesh.setColorAt(i, t.shade); });
    mesh.computeBoundingSphere(); lotsGroup.add(mesh);
  }
  group.add(lotsGroup, treeShadows(shadows));
  /** True inside the crown or trunk of a tree. */
  const hits = (p: THREE.Vector3) => {
    const i = Math.round(p.x / CELL), j = Math.round(p.z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [x, z, r, top] of solidAt.get(`${i + a},${j + b}`) ?? []) if (p.y < top && (p.x - x) ** 2 + (p.z - z) ** 2 < (top - p.y > 6 ? 0.5 : r) ** 2) return true;
    return false;
  };
  /** A tree far away is a dot, and the picture of the ground shows it. `zoom` is 1 for the normal lens. */
  const show = (eye: THREE.Vector3, zoom: number) => { for (const lot of lotsGroup.children as THREE.InstancedMesh[]) lot.visible = lot.boundingSphere!.distanceToPoint(eye) < 1700 * zoom; };
  return { group, hits, show };
}

/** Tufts of grass that stay around the camera: each one moves to the other side when it falls out of reach. They take the colour of the ground. */
export function buildGrass(ground: THREE.Texture, count: number, reach: number, bare: (x: number, z: number) => boolean) {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, up = new THREE.Vector3(0, 1, 0), white = new THREE.Color(1, 1, 1);
  for (const a of [0, 1.9]) card(s, TUFT, new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42), new THREE.Vector3(0, 0.15, 0), up, white);
  const base = foliage().material as THREE.MeshLambertMaterial, material = patch(new THREE.MeshLambertMaterial({ map: base.map, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide }), {
    colour: 'diffuseColor.rgb = vSoil * (0.3 + 0.8 * diffuseColor.r / max(sampledDiffuseColor.a, 0.1));', head: 'varying vec3 vSoil;',
    uniforms: { soil: { value: ground }, seconds: air.time, windXZ: air.wind }, vertexHead: 'uniform sampler2D soil; uniform float seconds; uniform vec2 windXZ; varying vec3 vSoil;',
    vertex: `vec4 foot = instanceMatrix[3]; vSoil = texture2D(soil, vec2(foot.x, -foot.z) / ${(2 * HALF).toFixed(1)} + 0.5).rgb;
      transformed *= 1.0 - smoothstep(0.55, 1.0, distance(foot.xz, cameraPosition.xz) / ${reach.toFixed(1)});
      vec2 localWind = windXZ * mat2(instanceMatrix[0].xz, instanceMatrix[2].xz);
      transformed.xz += localWind * (sin(seconds * 2.3 + foot.x * 0.6 + foot.z * 0.4) + 0.8) * 0.055 * position.y;`,
  });
  const cut = material.onBeforeCompile; material.onBeforeCompile = (sh, r) => { cut(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
  const mesh = new THREE.InstancedMesh(build(s), material, count), rnd = random(9), spots = Array.from({ length: count }, () => ({ x: rnd() * 2 * reach, z: rnd() * 2 * reach, i: NaN, j: NaN, size: 0.6 + rnd() * 0.9, turn: rnd() * 6.283 })), o = new THREE.Object3D();
  mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return {
    mesh,
    update(eye: THREE.Vector3) {
      mesh.visible = eye.y - groundHeight(eye.x, eye.z) < reach * 0.7; if (!mesh.visible) return;
      let moved = false;
      spots.forEach((t, k) => {
        const i = Math.round((eye.x - t.x) / (2 * reach)), j = Math.round((eye.z - t.z) / (2 * reach)); if (i === t.i && j === t.j) return;
        t.i = i; t.j = j; moved = true; const x = t.x + i * 2 * reach, z = t.z + j * 2 * reach, y = groundHeight(x, z);
        o.position.set(x, y - 0.03, z); o.rotation.y = t.turn; o.scale.setScalar(bare(x, z) || y < 0.3 || isWater(x, z) ? 0 : t.size); o.updateMatrix(); mesh.setMatrixAt(k, o.matrix);
      });
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
