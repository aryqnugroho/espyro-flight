import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, FIELD, NX, NZ, SEA_FLOOR, gridHeight, gridX, gridZ, groundHeight, noise } from './terrain';

/** Direction to the morning sun: east is +x, south is +z. */
export const SUN = new THREE.Vector3(0.66, 0.56, 0.36).normalize();
const HORIZON = '#cfe3ee', CHUNK = 40; // cells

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

/** How wooded a place is, from 0 to 1. Colours the ground and places the trees. */
const wood = (x: number, z: number) => THREE.MathUtils.smoothstep(0.62 * noise(x / 330 + 21, z / 330) + 0.38 * noise(x / 95, z / 95 + 13), 0.42, 0.62);
/** Airfield, approach and climb-out stay free of trees. */
const open = (x: number, z: number) => Math.abs(x - FIELD.x) < 95 && z > FIELD.z - 420;

const palette = Object.fromEntries(Object.entries({ floor: '#3b8f9d', sand: '#ecd9a6', grass: '#9aae6c', wood: '#61804e', dry: '#aba872', rock: '#9d9686' }).map(([k, v]) => [k, new THREE.Color(v)])) as Record<'floor' | 'sand' | 'grass' | 'wood' | 'dry' | 'rock', THREE.Color>;
const step = THREE.MathUtils.smoothstep;
function colourAt(x: number, z: number, h: number, steep: number, out: THREE.Color) {
  out.copy(palette.grass).lerp(palette.wood, open(x, z) ? 0 : wood(x, z)).lerp(palette.dry, step(h, 110, 260) * 0.8);
  out.lerp(palette.rock, Math.max(step(steep, 0.55, 0.95), step(h, 235, 320)));
  out.lerp(palette.sand, 1 - step(h, 1.8, 4.5)); out.lerp(palette.floor, 1 - step(h, -9, -1));
  return out.multiplyScalar(0.93 + 0.14 * noise(x / 31, z / 31));
}

function buildTerrain() {
  const group = new THREE.Group(), colour = new THREE.Color();
  // Contour lines every 10 m carry the motif of ESPYRO Base and show the slope; the fine grain shows speed near the ground.
  const material = patch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), `
    float px = fwidth(vWorld.y / 10.0), land = smoothstep(1.0, 3.0, vWorld.y);
    float line = 1.0 - smoothstep(0.0, 1.3, abs(fract(vWorld.y / 10.0 - 0.5) - 0.5) / max(px, 1e-5));
    diffuseColor.rgb *= 1.0 - 0.2 * line * land * step(1e-5, px) * (1.0 - smoothstep(0.07, 0.24, px));
    float size = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
    float grain = (noise2(vWorld.xz * 0.35) - 0.5) * 0.2 * (1.0 - smoothstep(0.6, 2.4, size)) + (noise2(vWorld.xz * 2.3) - 0.5) * 0.24 * (1.0 - smoothstep(0.08, 0.32, size));
    diffuseColor.rgb *= 1.0 + grain;`);
  for (let cj = 0; cj < NZ; cj += CHUNK) for (let ci = 0; ci < NX; ci += CHUNK) {
    const n = CHUNK + 1, position = new Float32Array(n * n * 3), colours = new Float32Array(n * n * 3), index: number[] = [];
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = ci + i, b = cj + j, h = gridHeight(a, b), x = gridX(a), z = gridZ(b), k = (j * n + i) * 3;
      const steep = Math.hypot(gridHeight(Math.min(NX, a + 1), b) - gridHeight(Math.max(0, a - 1), b), gridHeight(a, Math.min(NZ, b + 1)) - gridHeight(a, Math.max(0, b - 1))) / (2 * CELL);
      position.set([x, h, z], k); colourAt(x, z, h, steep, colour).toArray(colours, k);
      if (i < CHUNK && j < CHUNK && Math.max(h, gridHeight(a + 1, b), gridHeight(a, b + 1), gridHeight(a + 1, b + 1)) > -10) { const p = j * n + i; index.push(p, p + n + 1, p + 1, p, p + n, p + n + 1); } // split as in groundHeight; deeper than this the water is opaque
    }
    if (!index.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3)); geo.setAttribute('color', new THREE.BufferAttribute(colours, 3)); geo.setIndex(index); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material); mesh.receiveShadow = true; group.add(mesh);
  }
  return group;
}

/** The sea knows the depth below it: turquoise and clear at the beach, dark and opaque outside, with foam at the edge. */
function buildSea(time: THREE.IUniform<number>) {
  const w = NX + 1, h = NZ + 1, depth = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) depth[j * w + i] = THREE.MathUtils.clamp((gridHeight(i, j) - SEA_FLOOR) / (4 - SEA_FLOOR), 0, 1) * 255;
  const map = new THREE.DataTexture(depth, w, h, THREE.RedFormat); map.minFilter = map.magFilter = THREE.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true;
  const material = patch(new THREE.MeshLambertMaterial({ transparent: true }), `
    vec2 cell = (vWorld.xz - vec2(${gridX(0).toFixed(1)}, ${gridZ(0).toFixed(1)})) / ${CELL.toFixed(1)};
    float deep = -mix(${SEA_FLOOR.toFixed(1)}, 4.0, texture2D(seaBed, (cell + 0.5) / vec2(${w.toFixed(1)}, ${h.toFixed(1)})).r);
    float size = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
    float swell = noise2(vWorld.xz * vec2(0.022, 0.035) + seaTime * vec2(0.05, 0.09)) - 0.5, chop = noise2(vWorld.xz * vec2(0.16, 0.27) + seaTime * vec2(-0.22, 0.31)) - 0.5;
    float ripple = noise2(vWorld.xz * vec2(0.9, 1.5) + seaTime * vec2(0.5, -0.7)) - 0.5; // close to the water this shows the speed
    float wave = swell * (1.0 - smoothstep(12.0, 40.0, size)) + chop * 0.8 * (1.0 - smoothstep(1.5, 5.0, size)) + ripple * 0.7 * (1.0 - smoothstep(0.2, 0.7, size));
    diffuseColor.rgb = mix(vec3(0.16, 0.62, 0.60), vec3(0.028, 0.19, 0.34), smoothstep(0.5, 10.0, deep)) * (1.0 + 0.28 * wave);
    float edge = 1.0 - smoothstep(0.0, 0.85 + 0.45 * sin(seaTime * 0.7 + 5.0 * noise2(vWorld.xz * 0.03)), deep + chop * 0.5);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), edge * 0.7 * (1.0 - smoothstep(4.0, 14.0, size)));
    diffuseColor.a = mix(0.45, 1.0, max(smoothstep(0.3, 8.0, deep), edge));`, { seaBed: { value: map }, seaTime: time }, '\nuniform sampler2D seaBed; uniform float seaTime;');
  const sea = new THREE.Mesh(new THREE.CircleGeometry(11000, 48).rotateX(-Math.PI / 2), material); sea.renderOrder = 1; sea.receiveShadow = true;
  return sea;
}

function buildSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: SUN }, horizon: { value: new THREE.Color(HORIZON) } },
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

/** Repeatable random numbers, so every player gets the same island. */
function random(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const tint = (geo: THREE.BufferGeometry, color: string) => {
  const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.deleteAttribute('uv'); return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
function broadleaf() {
  const crown = (r: number, x: number, y: number, z: number, c: string) => tint(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.8, 1).rotateY(x * 3 + y).translate(x, y, z), c);
  return mergeGeometries([tint(new THREE.CylinderGeometry(0.22, 0.4, 5, 5, 1, true).translate(0, 2.2, 0), '#6b543c'), crown(3.4, 0, 6.6, 0, '#5b7f47'), crown(2.5, 1.8, 5.4, 0.9, '#4c713e'), crown(2.1, -1.6, 7.8, -0.8, '#729654')]);
}
function palm() {
  const parts = [tint(new THREE.CylinderGeometry(0.16, 0.28, 8.4, 5, 1, true).translate(0, 4, 0), '#8a7355')];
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
  for (let placed = 0, tries = 0; placed < count && tries < count * 60; tries++) {
    const x = (rnd() - 0.5) * NX * CELL, z = (rnd() - 0.5) * NZ * CELL, h = groundHeight(x, z), steep = Math.hypot(groundHeight(x + 6, z) - h, groundHeight(x, z + 6) - h) / 6, beach = h < 7;
    if (h < 2.2 || h > 200 || steep > 0.6 || open(x, z) || rnd() > (beach ? 0.5 : wood(x, z) ** 2)) continue;
    const s = 0.75 + rnd() * 0.65, spin = rnd() * 6.283;
    const lot = `${Math.floor(x / (CELL * CHUNK))},${Math.floor(z / (CELL * CHUNK))},${beach}`, cell = `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
    if (!lots.has(lot)) lots.set(lot, []); if (!solid.has(cell)) solid.set(cell, []);
    lots.get(lot)!.push({ palm: beach, matrix: new THREE.Matrix4().compose(at.set(x, h - 0.3, z), turn.setFromAxisAngle(up, spin), size.set(s, s, s)), shade: 0.84 + rnd() * 0.3 });
    solid.get(cell)!.push([x, z, (beach ? 2 : 3) * s, h + (beach ? 8.8 : 9.4) * s]); placed++;
  }
  const shapes = [broadleaf(), palm()], colour = new THREE.Color();
  for (const lot of lots.values()) {
    const mesh = new THREE.InstancedMesh(shapes[Number(lot[0].palm)], material, lot.length);
    lot.forEach((t, i) => { mesh.setMatrixAt(i, t.matrix); mesh.setColorAt(i, colour.setScalar(t.shade)); });
    group.add(mesh);
  }
  /** True inside the crown or trunk of a tree. */
  const hits = (p: THREE.Vector3) => {
    const i = Math.round(p.x / CELL), j = Math.round(p.z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [x, z, r, top] of solid.get(`${i + a},${j + b}`) ?? []) if (p.y < top && (p.x - x) ** 2 + (p.z - z) ** 2 < (p.y < top * 0.4 ? 0.5 : r) ** 2) return true;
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

export function buildWorld(renderer: THREE.WebGLRenderer, small: boolean) {
  const scene = new THREE.Scene(), time = { value: 0 }, sky = buildSky(), sea = buildSea(time), clouds = buildClouds(), trees = buildTrees(small ? 500 : 1700);
  scene.fog = new THREE.FogExp2(HORIZON, 0.00019);
  const reflected = new THREE.Scene(); reflected.add(sky);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(reflected, 0.03, 1, 10000).texture; scene.environmentIntensity = 0.55;

  // The shadow box follows the aircraft along the light, so its shadow shows on the ground from any height.
  const sun = new THREE.DirectionalLight('#fff2dc', 2.9);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 512 : 1024); sun.shadow.normalBias = 0.01; sun.shadow.bias = -0.0006;
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1 });
  scene.add(sky, buildTerrain(), sea, clouds, trees.group, sun, sun.target, new THREE.HemisphereLight('#d5e8f6', '#8a9468', 1.35));

  return {
    scene, sun, hitsTree: trees.hits,
    update(dt: number, eye: THREE.Vector3, craft: THREE.Vector3) {
      time.value += dt; clouds.rotation.y += dt * 0.0012;
      sky.position.copy(eye); sea.position.set(eye.x, 0, eye.z);
      sun.target.position.copy(craft); sun.position.copy(craft).addScaledVector(SUN, 20);
      const far = Math.min(1600, 50 + (craft.y - Math.max(0, groundHeight(craft.x, craft.z)) + 60) / SUN.y);
      if (Math.abs(sun.shadow.camera.far - far) > 5) { sun.shadow.camera.far = far; sun.shadow.camera.updateProjectionMatrix(); }
    },
  };
}
export type World = ReturnType<typeof buildWorld>;
