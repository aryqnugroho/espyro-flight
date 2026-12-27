import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, CELLS, FIELD, HALF, coverMap, gridAt, gridHeight, groundHeight, wooded } from './terrain';

/** Direction to the morning sun. The strip points 11 degrees east of north, so east is a little toward +z. */
export const SUN = new THREE.Vector3(0.7, 0.6, 0.3).normalize();
const HAZE = '#cbdce4', CHUNK = 40, GOLD = 2.399963; // cells, golden angle

export interface MapFiles { ground: THREE.Texture; buildings: Int16Array; features: { roads: number[][]; skyline: number[][] } }

const GLSL_NOISE = `
  float hash2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.0), f.x), f.y); }`;

/** Adds the world position and own GLSL to a standard material, so light and fog keep working. */
function patch(m: THREE.Material, colour: string, uniforms: Record<string, THREE.IUniform> = {}, head = '') {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld;${GLSL_NOISE}${head}`).replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`);
  };
  return m;
}

/** Nothing grows on the airfield and on the way in and out; the trees of the pit are placed one by one. */
const open = (x: number, z: number) => Math.abs(x - FIELD.x) < 85 && z > FIELD.z - 210 && z < FIELD.z + 420;

function buildTerrain(ground: THREE.Texture) {
  const group = new THREE.Group(), { data, size } = coverMap(), cover = new THREE.DataTexture(data, size, size, THREE.RGFormat);
  cover.minFilter = cover.magFilter = THREE.LinearFilter; cover.needsUpdate = true;
  // One pixel of the satellite picture is 10 m. The grain adds what it cannot show: tufts and soil, which also show the speed near the ground.
  const material = patch(new THREE.MeshLambertMaterial({ map: ground, flatShading: true }), `
    float size = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
    vec2 cover = texture2D(coverMap, vWorld.xz / ${(2 * HALF).toFixed(1)} + 0.5).rg; float wet = smoothstep(0.35, 0.65, cover.r);
    float grain = (noise2(vWorld.xz * 0.11) - 0.5) * 0.22 * (1.0 - smoothstep(2.0, 8.0, size)) + (noise2(vWorld.xz * 0.6) - 0.5) * 0.34 * (1.0 - smoothstep(0.35, 1.4, size)) + (noise2(vWorld.xz * 3.1) - 0.5) * 0.4 * (1.0 - smoothstep(0.06, 0.24, size));
    // Plots of about 30 by 60 m with banks between them and rows of crops, as around Raci; none on the airfield.
    vec2 field = abs(vWorld.xz - vec2(0.0, 480.0)); float farm = (1.0 - wet) * (1.0 - smoothstep(0.3, 0.7, cover.g)) * smoothstep(0.0, 12.0, max(field.x - 75.0, field.y - 640.0));
    vec2 plot = (vWorld.xz + 9.0 * vec2(noise2(vWorld.zx * 0.012), noise2(vWorld.xz * 0.012 + 7.0))) / vec2(31.0, 58.0); plot.y += 0.5 * mod(floor(plot.x), 2.0);
    vec2 id = floor(plot), rim = min(fract(plot), 1.0 - fract(plot)) * vec2(31.0, 58.0); float kind = hash2(id), rows = kind > 0.5 ? vWorld.x : vWorld.z;
    diffuseColor.rgb *= 1.0 + farm * (kind - 0.5) * 0.22 * (1.0 - smoothstep(6.0, 16.0, size));
    diffuseColor.rgb *= 1.0 + farm * 0.16 * sin(rows * 4.2) * step(0.3, fract(kind * 7.0)) * smoothstep(0.8, 1.6, min(rim.x, rim.y)) * (1.0 - smoothstep(0.15, 0.6, size));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.74, 0.62), farm * (1.0 - smoothstep(0.5, 1.1 + size, min(rim.x, rim.y))) * (1.0 - smoothstep(1.5, 5.0, size)));
    diffuseColor.rgb *= 1.0 + grain * (1.0 - wet);
    vec3 way = normalize(vWorld - cameraPosition);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.62, 0.68), wet * (0.12 + 0.6 * pow(1.0 - abs(way.y), 4.0)));`, { coverMap: { value: cover } }, '\nuniform sampler2D coverMap;');
  for (let cj = 0; cj < CELLS; cj += CHUNK) for (let ci = 0; ci < CELLS; ci += CHUNK) {
    const n = CHUNK + 1, position = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), index: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = ci + i, b = cj + j, p = j * n + i;
      position.set([gridAt(a), gridHeight(a, b), gridAt(b)], p * 3); uv.set([a / CELLS, 1 - b / CELLS], p * 2);
      if (i < CHUNK && j < CHUNK && Math.max(gridHeight(a, b), gridHeight(a + 1, b), gridHeight(a, b + 1), gridHeight(a + 1, b + 1)) > -3.5) index.push(p, p + n + 1, p + 1, p, p + n, p + n + 1); // split as in groundHeight
    }
    if (!index.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(index); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material); mesh.receiveShadow = true; group.add(mesh);
  }
  // Land goes on outside the map, except over the Madura Strait in the north-east.
  const beyond = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[-11000, -11000], [-11000, 7000], [1500, 7000], [2600, 4700], [4600, -1600], [11000, -4500], [11000, -11000]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#7b8762' }));
  beyond.position.y = 0.5; group.add(beyond);
  return group;
}

/** The volcanoes south of Pasuruan (Penanggungan, Arjuno, Bromo, Semeru) as they stand on the horizon. */
function buildSkyline(layers: number[][]) {
  const group = new THREE.Group(), horizon = new THREE.Color(HAZE), tints = ['#7b97a2', '#829fb0', '#97b2c4'].map((c) => new THREE.Color(c)), mixed = new THREE.Color();
  layers.forEach((angles, layer) => {
    const n = angles.length, r = 7600 + layer * 350, position: number[] = [], colour: number[] = [], index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, top = angles[i % n];
      for (const [y, blend] of [[-900, 0], [0, 0.1], [top * r, Math.min(1, 0.4 + top * 12)]]) { position.push(Math.sin(a) * r, y, -Math.cos(a) * r); mixed.copy(horizon).lerp(tints[layer], blend).toArray(colour, colour.length); }
      if (i < n) for (const k of [0, 1]) { const p = i * 3 + k; index.push(p, p + 1, p + 3, p + 1, p + 4, p + 3); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3)); geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })); mesh.frustumCulled = false; group.add(mesh);
  });
  return group;
}

/** Roads and the railway from OpenStreetMap, as ribbons on the ground. */
function buildRoads(roads: number[][]) {
  const WIDTH = [11, 8.5, 7, 4.2, 3, 3], COLOUR = ['#a7a59c', '#6f7172', '#7b7b78', '#8d8981', '#a08c6b', '#6c655c'].map((c) => new THREE.Color(c)), position: number[] = [], colour: number[] = [], index: number[] = [];
  for (const [kind, ...line] of roads) {
    const points: [number, number][] = [];
    for (let i = 0; i + 3 < line.length; i += 2) { const [x, z, u, v] = line.slice(i, i + 4), parts = Math.ceil(Math.hypot(u - x, v - z) / 24); for (let k = 0; k < parts; k++) points.push([x + ((u - x) * k) / parts, z + ((v - z) * k) / parts]); }
    points.push([line.at(-2)!, line.at(-1)!]);
    points.forEach(([x, z], i) => {
      const [a, b] = points[Math.max(0, i - 1)], [c, d] = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(c - a, d - b) || 1, w = WIDTH[kind] / 2, nx = (-(d - b) / l) * w, nz = ((c - a) / l) * w, k = position.length / 3;
      for (const s of [1, -1]) { position.push(x + nx * s, Math.max(groundHeight(x, z), groundHeight(x + nx * s, z + nz * s)) + 0.12, z + nz * s); COLOUR[kind].toArray(colour, colour.length); }
      if (i) index.push(k - 2, k, k - 1, k - 1, k, k + 1);
    });
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3)); geo.setIndex(index); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -30 })); mesh.receiveShadow = true;
  return mesh;
}

/** Real footprints with a guessed height: the open data has no heights here. Rows of x, z (0.2 m), width, length (0.1 m), angle (0.001 rad) and roof. */
function buildHouses(table: Int16Array, limit: number) {
  const group = new THREE.Group(), ROOF = ['#a9614a', '#d9dcdc', '#5d7fa8', '#8f8f8b'].map((c) => new THREE.Color(c)), WALL = new THREE.Color('#d8d2c4'), rnd = random(11), colour = new THREE.Color();
  const lots = new Map<string, { p: number[]; c: number[] }>(), solid = new Map<string, number[][]>(), key = (x: number, z: number) => `${Math.floor(x / 60)},${Math.floor(z / 60)}`;
  for (let k = 0; k < Math.min(table.length / 6, limit); k++) {
    const x = table[k * 6] / 5, z = table[k * 6 + 1] / 5, a = table[k * 6 + 2] / 20, b = table[k * 6 + 3] / 20, turn = table[k * 6 + 4] / 1000, area = a * b * 4, y = groundHeight(x, z);
    const wall = area > 600 ? 7 : area > 200 ? 4.2 : 2.9, top = wall + (area > 600 ? 1.6 : Math.min(2.4, b * 0.5)), cos = Math.cos(turn), sin = Math.sin(turn);
    const lot = `${Math.floor(x / 1920)},${Math.floor(z / 1920)}`; if (!lots.has(lot)) lots.set(lot, { p: [], c: [] });
    const { p, c } = lots.get(lot)!, at = (u: number, h: number, v: number) => [x + u * cos - v * sin, y + h, z + u * sin + v * cos];
    const face = (shade: THREE.Color, ...q: number[][]) => { for (const i of q.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) { p.push(...q[i]); c.push(shade.r, shade.g, shade.b); } };
    colour.copy(WALL).multiplyScalar(0.85 + rnd() * 0.2);
    for (const [u, v, s, t] of [[-a, -b, a, -b], [a, -b, a, b], [a, b, -a, b], [-a, b, -a, -b]]) face(colour, at(u, -1, v), at(s, -1, t), at(s, wall, t), at(u, wall, v));
    for (const s of [-1, 1]) face(colour, at(s * a, wall, -b), at(s * a, wall, b), at(s * a, top, 0));
    colour.copy(ROOF[table[k * 6 + 5]]).multiplyScalar(0.82 + rnd() * 0.3); const e = 0.4;
    for (const s of [-1, 1]) face(colour, at(-a - e, wall - 0.15, s * (b + e)), at(a + e, wall - 0.15, s * (b + e)), at(a + e, top + 0.1, 0), at(-a - e, top + 0.1, 0));
    const r = Math.hypot(a, b); // enter the house in every square it can touch
    for (let i = Math.floor((x - r) / 60); i <= Math.floor((x + r) / 60); i++) for (let j = Math.floor((z - r) / 60); j <= Math.floor((z + r) / 60); j++) { const id = `${i},${j}`; if (!solid.has(id)) solid.set(id, []); solid.get(id)!.push([x, z, a, b, cos, sin, y + top]); }
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  for (const { p, c } of lots.values()) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); group.add(new THREE.Mesh(geo, material)); }
  const hits = (q: THREE.Vector3) => (solid.get(key(q.x, q.z)) ?? []).some(([x, z, a, b, cos, sin, top]) => { const dx = q.x - x, dz = q.z - z; return q.y < top && Math.abs(dx * cos + dz * sin) < a && Math.abs(dz * cos - dx * sin) < b; });
  return { group, hits };
}

/** The strait: brown and shallow along the mangroves, darker outside. */
function buildSea(time: THREE.IUniform<number>) {
  const n = CELLS + 1, depth = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) depth[j * n + i] = THREE.MathUtils.clamp((gridHeight(i, j) + 4) / 8, 0, 1) * 255;
  const map = new THREE.DataTexture(depth, n, n, THREE.RedFormat); map.minFilter = map.magFilter = THREE.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true;
  const material = patch(new THREE.MeshLambertMaterial({ transparent: true }), `
    vec2 cell = (vWorld.xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)};
    float deep = -mix(-4.0, 4.0, texture2D(seaBed, (cell + 0.5) / ${n.toFixed(1)}).r);
    float size = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
    float swell = noise2(vWorld.xz * vec2(0.022, 0.035) + seaTime * vec2(0.05, 0.09)) - 0.5, chop = noise2(vWorld.xz * vec2(0.16, 0.27) + seaTime * vec2(-0.22, 0.31)) - 0.5;
    float ripple = noise2(vWorld.xz * vec2(0.9, 1.5) + seaTime * vec2(0.5, -0.7)) - 0.5; // close to the water this shows the speed
    float wave = swell * (1.0 - smoothstep(12.0, 40.0, size)) + chop * 0.8 * (1.0 - smoothstep(1.5, 5.0, size)) + ripple * 0.7 * (1.0 - smoothstep(0.2, 0.7, size));
    diffuseColor.rgb = mix(vec3(0.30, 0.33, 0.25), vec3(0.09, 0.25, 0.31), smoothstep(1.5, 4.0, deep)) * (1.0 + 0.28 * wave);
    diffuseColor.a = smoothstep(-0.5, 1.5, deep);`, { seaBed: { value: map }, seaTime: time }, '\nuniform sampler2D seaBed; uniform float seaTime;');
  const sea = new THREE.Mesh(new THREE.CircleGeometry(11000, 48).rotateX(-Math.PI / 2), material); sea.renderOrder = 1; sea.receiveShadow = true;
  return sea;
}

function buildSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: SUN }, horizon: { value: new THREE.Color(HAZE) } },
    vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vWay; uniform vec3 sun, horizon;
      void main() {
        vec3 way = normalize(vWay); float up = max(way.y, 0.0), near = max(dot(way, sun), 0.0);
        vec3 c = mix(horizon, vec3(0.13, 0.37, 0.70), pow(smoothstep(0.0, 0.75, up), 0.62));
        c += vec3(1.0, 0.86, 0.6) * (0.22 * pow(near, 24.0) + smoothstep(0.99955, 0.9998, near));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 20), material); sky.renderOrder = -1; sky.frustumCulled = false;
  return sky;
}

/** Repeatable random numbers, so every player gets the same map. */
function random(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const tint = (geo: THREE.BufferGeometry, color: string) => {
  const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.deleteAttribute('uv'); return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
const crown = (r: number, x: number, y: number, z: number, colour: string, detail = 0) => tint(new THREE.IcosahedronGeometry(r, detail).scale(1, 0.78, 1).rotateY(x * 3 + y).translate(x, y, z), colour);
const trunk = (colour: string, sides = 3) => tint(new THREE.CylinderGeometry(0.22, 0.4, 5, sides, 1, true).translate(0, 2.2, 0), colour);
function broadleaf() { return mergeGeometries([trunk('#6b543c'), crown(3.5, -0.3, 6.6, 0, '#64854a'), crown(2.6, 1.7, 6.2, 0.8, '#76965a')]); }
/** The old shade trees of the pit, seen from close by. */
export function shadeTree() {
  const rnd = random(5), shades = ['#5d7d45', '#6f9050', '#53733f', '#7d9c58'], parts = [trunk('#6b543c', 7), crown(2.6, 0, 6.6, 0, '#4f6d3c', 1)];
  for (let i = 0; i < 10; i++) { const a = i * GOLD, d = 2.9 * Math.sqrt((i + 0.5) / 10); parts.push(crown(1.4 + rnd() * 0.55, Math.cos(a) * d, 7.9 - d * d * 0.24 + rnd() * 0.5, Math.sin(a) * d, shades[i % 4], 1)); }
  return mergeGeometries(parts);
}
function palm() {
  const parts = [tint(new THREE.CylinderGeometry(0.16, 0.28, 8.4, 3, 1, true).translate(0, 4, 0), '#8a7355')];
  for (let i = 0; i < 8; i++) {
    const leaf = new THREE.BufferGeometry(), drop = i % 2 ? 1.5 : 0.7; // two bent quads: up from the crown, then hanging
    leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.12, 1.7, 0.6, -0.55, 1.7, 0.6, 0.55, 0, 0, -0.12, 1.7, 0.6, 0.55, 0, 0, 0.12, 1.7, 0.6, -0.55, 3.7, -drop, 0, 1.7, 0.6, 0.55], 3)); leaf.computeVertexNormals();
    parts.push(tint(leaf.rotateY((i * Math.PI) / 4).translate(0, 8.1, 0), i % 2 ? '#6c9350' : '#86a85f'));
  }
  return mergeGeometries(parts);
}

function buildTrees(count: number) {
  const group = new THREE.Group(), rnd = random(7), material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const lots = new Map<string, { palm: boolean; matrix: THREE.Matrix4; shade: number }[]>(), solid = new Map<string, [number, number, number, number][]>();
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3();
  // The satellite picture says where trees stand. They are dense around the field and thin out toward the edge of what the player sees.
  for (let placed = 0, tries = 0; placed < count && tries < count * 60; tries++) {
    const r = 3400 * (tries / (count * 60)) ** 0.5 * (0.6 + 0.4 * rnd()) + 60, a = tries * GOLD, x = Math.cos(a) * r, z = Math.sin(a) * r, h = groundHeight(x, z);
    if (h < 0.5 || open(x, z) || rnd() > wooded(x, z) ** 1.6 * 0.55 * Math.max(0.12, 1 - r / 3000)) continue;
    const s = 0.65 + rnd() * 0.6, spin = rnd() * 6.283, tall = rnd() < 0.14;
    const lot = `${Math.floor(x / 1200)},${Math.floor(z / 1200)},${tall}`, cell = `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
    if (!lots.has(lot)) lots.set(lot, []); if (!solid.has(cell)) solid.set(cell, []);
    lots.get(lot)!.push({ palm: tall, matrix: new THREE.Matrix4().compose(at.set(x, h - 0.3, z), turn.setFromAxisAngle(up, spin), size.set(s, s, s)), shade: 0.84 + rnd() * 0.3 });
    solid.get(cell)!.push([x, z, (tall ? 2 : 3) * s, h + (tall ? 8.8 : 9.4) * s]); placed++;
  }
  const shapes = [broadleaf(), palm()], colour = new THREE.Color();
  for (const lot of lots.values()) {
    const mesh = new THREE.InstancedMesh(shapes[Number(lot[0].palm)], material, lot.length);
    lot.forEach((t, i) => { mesh.setMatrixAt(i, t.matrix); mesh.setColorAt(i, colour.setScalar(t.shade)); });
    mesh.computeBoundingSphere(); group.add(mesh);
  }
  /** True inside the crown or trunk of a tree. */
  const hits = (p: THREE.Vector3) => {
    const i = Math.round(p.x / CELL), j = Math.round(p.z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [x, z, r, top] of solid.get(`${i + a},${j + b}`) ?? []) if (p.y < top && (p.x - x) ** 2 + (p.z - z) ** 2 < (top - p.y > 6 ? 0.5 : r) ** 2) return true;
    return false;
  };
  return { group, hits };
}

function buildClouds() {
  const rnd = random(3), blobs = [[60, 0, 0, 0], [44, 62, -8, 12], [40, -58, -10, -14], [30, 100, -16, -4], [27, -96, -16, 10]].map(([r, x, y, z]) => tint(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.5, 0.8).translate(x, y, z), '#ffffff'));
  const count = 16, mesh = new THREE.InstancedMesh(mergeGeometries(blobs), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#8fa9bd', emissiveIntensity: 0.55, flatShading: true }), count), o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * 6.283 + rnd() * 0.3, r = 1500 + rnd() * 3200;
    o.position.set(Math.cos(a) * r, 560 + rnd() * 320, Math.sin(a) * r); o.rotation.y = rnd() * 6.283; o.scale.setScalar(0.8 + rnd() * 1.3); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
  }
  mesh.frustumCulled = false;
  return mesh;
}

export function buildWorld(renderer: THREE.WebGLRenderer, small: boolean, files: MapFiles) {
  const scene = new THREE.Scene(), time = { value: 0 }, sky = buildSky(), sea = buildSea(time), clouds = buildClouds(), trees = buildTrees(small ? 1000 : 3600), houses = buildHouses(files.buildings, small ? 2500 : 9000), skyline = buildSkyline(files.features.skyline);
  scene.fog = new THREE.FogExp2(HAZE, 0.00021);
  const reflected = new THREE.Scene(); reflected.add(sky);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(reflected, 0.03, 1, 10000).texture; scene.environmentIntensity = 0.55;

  // The shadow box follows the aircraft along the light, so its shadow shows on the ground from any height.
  const sun = new THREE.DirectionalLight('#fff2dc', 2.9);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 512 : 1024); sun.shadow.normalBias = 0.01; sun.shadow.bias = -0.0006;
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1 });
  scene.add(sky, skyline, buildTerrain(files.ground), buildRoads(files.features.roads), houses.group, sea, clouds, trees.group, sun, sun.target, new THREE.HemisphereLight('#d5e8f6', '#8a9468', 1.35));

  return {
    scene, sun, blocked: (p: THREE.Vector3) => trees.hits(p) || houses.hits(p),
    update(dt: number, eye: THREE.Vector3, craft: THREE.Vector3) {
      time.value += dt; clouds.rotation.y += dt * 0.0012;
      for (const lot of trees.group.children as THREE.InstancedMesh[]) lot.visible = lot.boundingSphere!.distanceToPoint(eye) < 1700; // a tree farther away is a dot, and the picture of the ground shows it
      sky.position.copy(eye); skyline.position.set(eye.x, eye.y * 0.7, eye.z); sea.position.set(eye.x, 0, eye.z);
      sun.target.position.copy(craft); sun.position.copy(craft).addScaledVector(SUN, 20);
      const far = Math.min(1600, 50 + (craft.y - Math.max(0, groundHeight(craft.x, craft.z)) + 60) / SUN.y);
      if (Math.abs(sun.shadow.camera.far - far) > 5) { sun.shadow.camera.far = far; sun.shadow.camera.updateProjectionMatrix(); }
    },
  };
}
export type World = ReturnType<typeof buildWorld>;
