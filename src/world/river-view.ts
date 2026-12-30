import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKY, SUNLIGHT } from './atmosphere';
import { deckHeight, type Bridge } from './bridges';
import { CLOUDS } from './clouds';
import { BANK, STRIP, bankHeight, riverLength, riverNear, riverPoint } from './river';
import { SUN, air, painted, patch, random } from './shading';
import { MAP, landHeight } from './terrain';

const ROW = 6, PART = 40; // m between two rows across the river, rows in a part that is shown or hidden as one

/**
 * A long strip along the flow with one draw. Its rows are thinned out with distance and left out behind the camera; only the list of triangles changes,
 * and neighbouring parts always share a full row, so no gap opens between them.
 */
class Strip {
  private parts: { ball: THREE.Sphere; lists: Uint32Array[]; level: number }[] = []; private index: THREE.BufferAttribute; private frustum = new THREE.Frustum(); private matrix = new THREE.Matrix4();
  readonly mesh: THREE.Mesh;
  constructor(geo: THREE.BufferGeometry, rows: number, columns: number, material: THREE.Material, private reach: number) {
    let most = 0; const p = geo.getAttribute('position'), at = new THREE.Vector3();
    for (let from = 0; from < rows - 1; from += PART) {
      const to = Math.min(rows - 1, from + PART), box = new THREE.Box3();
      for (let i = from * columns; i < (to + 1) * columns; i++) box.expandByPoint(at.fromBufferAttribute(p, i));
      const lists = [1, 2, 5].map((step) => { const list: number[] = []; for (let r = from; r < to; r += step) { const n = Math.min(to, r + step); for (let c = 0; c + 1 < columns; c++) { const a = r * columns + c, b = n * columns + c; if (Number.isNaN(p.getX(a)) || (geo.userData.gap as number) === c) continue; list.push(a, a + 1, b, a + 1, b + 1, b); } } return Uint32Array.from(list); });
      most += lists[0].length; this.parts.push({ ball: box.getBoundingSphere(new THREE.Sphere()), lists, level: -1 });
    }
    this.index = new THREE.BufferAttribute(new Uint32Array(most), 1).setUsage(THREE.DynamicDrawUsage); geo.setIndex(this.index); geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geo, material); this.mesh.frustumCulled = false;
  }
  update(camera: THREE.Camera) {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); let changed = false;
    const eye = camera.position;
    for (const p of this.parts) { const d = p.ball.distanceToPoint(eye), level = !this.frustum.intersectsSphere(p.ball) ? -1 : d < this.reach ? 0 : d < this.reach * 3 ? 1 : 2; if (level !== p.level) { p.level = level; changed = true; } }
    if (!changed) return;
    let n = 0; for (const p of this.parts) if (p.level >= 0) { this.index.array.set(p.lists[p.level], n); n += p.lists[p.level].length; }
    this.mesh.visible = n > 0; this.mesh.geometry.setDrawRange(0, n); this.index.clearUpdateRanges(); if (n) { this.index.addUpdateRange(0, n); this.index.needsUpdate = true; }
  }
}

/** Both banks, from a metre below the water line to the land beside them. They carry the material of the ground. */
function banks(material: THREE.Material) {
  const ACROSS = [-3.2, -1.2, 0, 0.7, 1.6, 2.8, 4.4, 6, BANK, 10.5, STRIP + 3], n = ACROSS.length, columns = n * 2, rows = Math.floor(riverLength() / ROW) + 1, position = new Float32Array(rows * columns * 3), uv = new Float32Array(rows * columns * 2);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const side = c < n ? -1 : 1, out = c < n ? ACROSS[n - 1 - c] : ACROSS[c - n], mid = riverPoint(r * ROW), p = riverPoint(r * ROW, side * (mid.half + out)), i = r * columns + c;
    const land = landHeight(p.x, p.z), near = riverNear(p.x, p.z)!; // on the inside of a bend another part of the river may be nearer
    position.set([p.x, bankHeight(near, land) + (near.out > BANK ? 0.05 : 0), p.z], i * 3); uv.set([(p.x - MAP.x0) / (MAP.x1 - MAP.x0), 1 - (p.z - MAP.z0) / (MAP.z1 - MAP.z0)], i * 2);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(position, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Normals from the surface itself, not from the triangles: they stay the same in all three densities.
  const normal = new Float32Array(position.length), v = new THREE.Vector3(), high = (x: number, z: number) => { const near = riverNear(x, z), land = landHeight(x, z); return near ? bankHeight(near, land) : land; };
  for (let i = 0; i < rows * columns; i++) { const x = position[i * 3], z = position[i * 3 + 2], e = 0.8; v.set(high(x - e, z) - high(x + e, z), 2 * e, high(x, z - e) - high(x, z + e)).normalize().toArray(normal, i * 3); }
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); geo.userData.gap = n - 1; // the bed in the middle is never seen through brown water
  const strip = new Strip(geo, rows, columns, material, 420); strip.mesh.receiveShadow = true; strip.mesh.name = 'River banks';
  return strip;
}

/** Slopes of small waves that repeat, in red and green, their height in blue: many sines at once, sharper at the crests, as wind and current press them. */
function waves(small: boolean) {
  const n = small ? 128 : 256, rnd = random(83), set = Array.from({ length: 34 }, () => { const k = 1 + Math.floor(rnd() ** 1.6 * 15), a = rnd() * 6.283; return { u: Math.round(k * Math.cos(a)), v: Math.round(k * Math.sin(a) * 1.4), phase: rnd() * 6.283, high: 1 / (2 + k) }; }).filter((w) => w.u || w.v), high = new Float32Array(n * n);
  let top = 0; for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { let h = 0; for (const w of set) h += w.high * (1 - 2 * Math.abs(Math.sin(((w.u * x + w.v * y) / n) * Math.PI + w.phase))); high[i] = h; top = Math.max(top, Math.abs(h)); }
  const at = (x: number, y: number) => high[((y + n) % n) * n + ((x + n) % n)] / top;
  const map = painted(n, n, (g) => { const image = g.createImageData(n, n); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) { image.data[i] = 128 + (at(x + 1, y) - at(x - 1, y)) * 520; image.data[i + 1] = 128 + (at(x, y + 1) - at(x, y - 1)) * 520; image.data[i + 2] = 128 + at(x, y) * 127; image.data[i + 3] = 255; } g.putImageData(image, 0, 0); }, true);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.flipY = false; map.anisotropy = 8; return map;
}

/** The water. `canopy` gives the height over the water of what grows or stands on both banks, every 6 m, for the mirror image. */
function water(small: boolean, bridges: Bridge[], canopy: { data: Uint8Array; n: number }) {
  const ACROSS = small ? 8 : 12, columns = ACROSS + 1, rows = Math.floor(riverLength() / ROW) + 1, position = new Float32Array(rows * columns * 3), flow = new Float32Array(rows * columns * 4), way = new Float32Array(rows * columns * 3), normal = new Float32Array(rows * columns * 3);
  // Where the piers stand in the flow, in metres along and across the river.
  const piers = bridges.flatMap((b) => b.piers.map((d) => { const r = riverNear(b.x + b.dx * d, b.z + b.dz * d); return r && r.out < 0 ? { along: r.along, off: r.off } : null; })).filter((p) => !!p);
  for (let r = 0; r < rows; r++) {
    const s = r * ROW, a = riverPoint(Math.max(0, s - 18)), b = riverPoint(s + 18), bend = Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz); // positive turns to the left bank
    for (let c = 0; c < columns; c++) {
      const t = (c / ACROSS) * 2 - 1, mid = riverPoint(s), p = riverPoint(s, t * (mid.half + 0.6)), i = r * columns + c; let foam = 0;
      for (const { along, off } of piers) { const down = s - along, side = Math.abs(t * mid.half - off); if (down > -7 && down < 60) foam = Math.max(foam, (1 - Math.max(0, down) / 60) * Math.max(0, 1 - side / (2.6 + Math.max(0, down) * 0.07))); }
      position.set([p.x, mid.level, p.z], i * 3); normal.set([0, 1, 0], i * 3); flow.set([s, t, mid.half, foam], i * 4); way.set([p.dx, p.dz, Math.max(-1, Math.min(1, bend * 1.6))], i * 3);
    }
  }
  const geo = new THREE.BufferGeometry(); for (const [name, data, n] of [['position', position, 3], ['normal', normal, 3], ['flow', flow, 4], ['way', way, 3]] as const) geo.setAttribute(name, new THREE.BufferAttribute(data, n));
  const mirror = new THREE.DataTexture(canopy.data, canopy.n, 2, THREE.RedFormat); mirror.minFilter = mirror.magFilter = THREE.LinearFilter; mirror.unpackAlignment = 1; mirror.needsUpdate = true;
  const material = patch(new THREE.MeshLambertMaterial({ transparent: true }), { shaded: true,
    uniforms: { waveMap: { value: waves(small) }, mirror: { value: mirror }, clock: air.time, sunlight: { value: SUNLIGHT }, ...SKY.uniforms, ...CLOUDS.uniforms },
    vertexHead: 'attribute vec4 flow; attribute vec3 way; varying vec4 vFlow; varying vec3 vWay;', vertex: 'vFlow = flow; vWay = way;',
    head: `varying vec4 vFlow; varying vec3 vWay; uniform sampler2D waveMap, mirror; uniform float clock; uniform vec3 sunlight; ${SKY.glsl} ${CLOUDS.glsl}
      vec3 mirrored = vec3(0.0); float bodyLeft = 1.0;`,
    colour: `
    {
      vec2 down = normalize(vWay.xy), left = vec2(-down.y, down.x); float across = vFlow.y, half_ = vFlow.z, edge = (1.0 - abs(across)) * half_, bend = vWay.z;
      // The current: fastest in the middle and along the outer bank of a bend, almost still at the edge.
      float quick = (0.22 + 1.25 * (1.0 - pow(abs(across), 2.6))) * (1.0 - 0.45 * bend * across);
      vec2 at = vec2(vFlow.x, across * half_);
      // Slow whirls bend the pattern, most of all behind piers and on the inside of bends.
      float whirl = 1.0 + 1.6 * max(0.0, bend * across) + 2.4 * vFlow.w; vec2 warp = vec2(noise2(at / 9.0 - vec2(clock * 0.07, 0.0)), noise2(at / 7.0 + vec2(7.3 - clock * 0.06, clock * 0.03))) - 0.5; at += warp * 3.4 * whirl;
      // Two copies of the pattern drift with the local speed and take turns, so shear never tears it.
      const float SPAN = 7.0; float a = fract(clock / SPAN), b = fract(clock / SPAN + 0.5), blend = abs(1.0 - 2.0 * a); vec2 pa = at - vec2(quick * SPAN * (a - 0.5), 0.0), pb = at - vec2(quick * SPAN * (b - 0.5), 0.0) + 13.7;
      vec3 wide = mix(texture2D(waveMap, pa / vec2(26.0, 15.0)).rgb, texture2D(waveMap, pb / vec2(26.0, 15.0)).rgb, blend) - 0.5, mid = mix(texture2D(waveMap, pa / vec2(7.0, 4.2)).rgb, texture2D(waveMap, pb / vec2(7.0, 4.2)).rgb, blend) - 0.5;
      vec3 fine = texture2D(waveMap, (vWorld.xz - mistDrift * 0.35) / 2.3).rgb - 0.5, streak = mix(texture2D(waveMap, pa / vec2(58.0, 6.5) + 0.3).rgb, texture2D(waveMap, pb / vec2(58.0, 6.5) + 0.3).rgb, blend);
      float calm = smoothstep(0.0, 3.0, edge), rough = (0.55 + 0.45 * quick) * calm + 1.5 * vFlow.w;
      vec2 slope = (wide.xy * 0.13 + mid.xy * 0.20) * rough; slope = down * slope.x + left * slope.y + fine.xy * 0.16 * (0.35 + 0.65 * calm);
      vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y)), look = normalize(vWorld - cameraPosition), ray = reflect(look, up); ray.y = abs(ray.y); float facing = max(0.0, -dot(look, up)), fresnel = 0.025 + 0.975 * pow(1.0 - facing, 5.0);
      // Silt in the current: brighter clouds of it come up in the whirls and are drawn out into streaks.
      float silt = 0.5 + 0.9 * (streak.b - 0.5) + 0.7 * wide.z * whirl * 0.6, shallow = 1.0 - smoothstep(0.2, 3.4, edge);
      vec3 body = mix(vec3(0.150, 0.118, 0.060), vec3(0.275, 0.212, 0.118), clamp(silt, 0.0, 1.0)); body = mix(body, vec3(0.150, 0.112, 0.066), shallow * 0.8); body *= 1.0 + 0.5 * mid.z * calm;
      // Scum and foam: thin lines in the shear, torn patches behind the piers.
      float torn = mid.z * 1.1 + fine.z * 0.55 + 0.5, line = smoothstep(0.70, 0.78, streak.b) * smoothstep(0.42, 0.62, torn) * 0.42, wake = smoothstep(1.02 - vFlow.w, 1.16 - vFlow.w * 0.72, torn + 0.42 * vFlow.w) * min(1.0, vFlow.w * 3.0), rim = (1.0 - smoothstep(0.75, 1.0, edge + 0.9 * (torn - 0.5))) * smoothstep(0.50, 0.62, torn) * 0.30;
      float foam = clamp(line + wake + rim, 0.0, 0.92); body = mix(body, vec3(0.60, 0.56, 0.46), foam);
      diffuseColor = vec4(body, smoothstep(0.30, 1.35, edge + 0.55 * (torn - 0.5) + 0.25)); bodyLeft = (1.0 - fresnel) * 1.0;
      // Mirror: sky and clouds, or the bank where the ray meets it before it clears the trees.
      vec3 seen = skyAt(ray); vec4 cloud = cloudsAt(ray); seen = min(seen * cloud.a + cloud.rgb, vec3(1.7));
      float over = dot(ray.xz, left), reach = (half_ - sign(over) * across * half_) / max(0.03, abs(over)), rise = ray.y / max(0.05, length(ray.xz)) * reach, where = vFlow.x + dot(ray.xz, down) / max(0.03, abs(over)) * (half_ - sign(over) * across * half_);
      float tall = texture2D(mirror, vec2(where / ${(canopy.n * ROW).toFixed(1)}, over > 0.0 ? 0.75 : 0.25)).r * 25.5; tall *= 0.80 + 0.4 * noise2(vec2(where * 0.34, 3.0));
      float covered = (1.0 - smoothstep(tall - 0.7, tall + 0.5, rise)) * smoothstep(0.02, 0.10, abs(over)); float sunny = 0.5 + 0.5 * dot(normalize(vec2(over * left.x, over * left.y)), -normalize(vec2(${SUN.x.toFixed(4)}, ${SUN.z.toFixed(4)})));
      vec3 bankTone = mix(vec3(0.12, 0.093, 0.055), mix(vec3(0.018, 0.031, 0.011), vec3(0.135, 0.170, 0.052), sunny * (0.55 + 0.6 * noise2(vec2(where * 0.9, rise * 1.3)))), smoothstep(1.4, 3.4, rise)); seen = mix(seen, bankTone, covered);
      float kept = textureLod(topMap, mapUv(vWorld.xz), 0.0).g * 25.5, sunAt = (1.0 - smoothstep(1.5, 4.0, kept)) * sunThrough(vWorld.xz) * (1.0 - covered);
      float glint = pow(max(0.0, dot(ray, vec3(${SUN.toArray().map((v) => v.toFixed(5)).join()}))), 260.0) * 9.0 + pow(max(0.0, dot(ray, vec3(${SUN.toArray().map((v) => v.toFixed(5)).join()}))), 32.0) * 0.30;
      mirrored = (seen * fresnel + sunlight * glint * sunAt * (0.25 + 0.75 * fresnel)) * (1.0 - foam * 0.8);
    }`,
    finish: 'outgoingLight = outgoingLight * bodyLeft + mirrored;',
  });
  const strip = new Strip(geo, rows, columns, material, small ? 260 : 420); strip.mesh.receiveShadow = true; strip.mesh.renderOrder = 0.7; strip.mesh.name = 'River water';
  return strip;
}

type Face = { p: number[]; c: number[] };
/** A box between two points: `w` across, `h` upward. */
function beam(f: Face, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, colour: THREE.Color) {
  const along = b.clone().sub(a).normalize(), side = Math.abs(along.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(along.z, 0, -along.x).normalize(), up = new THREE.Vector3().crossVectors(along, side).normalize(); side.multiplyScalar(w / 2); up.multiplyScalar(h / 2);
  const q = [a, b].flatMap((o) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => o.clone().addScaledVector(side, s).addScaledVector(up, t)));
  for (const [i, j, k, l] of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) for (const n of [i, j, k, i, k, l]) { f.p.push(q[n].x, q[n].y, q[n].z); f.c.push(colour.r, colour.g, colour.b); }
}
const build = ({ p, c }: Face) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g; };

/** Concrete girders for roads, a steel truss for the railway, a narrow slab with a railing for the lanes. */
function bridgeShape(b: Bridge) {
  const f: Face = { p: [], c: [] }, concrete = new THREE.Color('#a8a69c'), dark = new THREE.Color('#77766e'), steel = new THREE.Color('#5f6b62'), white = new THREE.Color('#d8d6cc'), rail = b.kind === 5, lane = b.kind === 3 || b.kind === 4;
  const at = (d: number, side: number, up = 0) => { const x = b.x + b.dx * d - b.dz * side, z = b.z + b.dz * d + b.dx * side; return new THREE.Vector3(x, deckHeight(b.x + b.dx * d, b.z + b.dz * d) + up, z); };
  const level = riverNear(b.x + b.dx * b.long / 2, b.z + b.dz * b.long / 2)!.level, half = b.wide / 2, thick = rail ? 0.5 : lane ? 0.34 : 0.55, n = Math.max(4, Math.round(b.long / 5));
  for (let i = 0; i < n; i++) {
    const d0 = (i / n) * b.long, d1 = ((i + 1) / n) * b.long;
    beam(f, at(d0, 0, 0.04 - thick / 2), at(d1, 0, 0.04 - thick / 2), b.wide + (lane ? 0.3 : 1.3), thick, concrete);
    if (!rail && !lane) for (const s of [-1, 0, 1]) beam(f, at(d0, s * (half - 0.7), -1.05), at(d1, s * (half - 0.7), -1.05), 0.55, 1.15, dark);
    for (const s of [-1, 1]) if (rail) {
      // Pratt truss: chords, posts and diagonals that change direction in the middle.
      const o = s * (half + 0.55), first = i === 0, last = i === n - 1; beam(f, at(d0, o, 0.1), at(d1, o, 0.1), 0.34, 0.5, steel);
      if (!first && !last) beam(f, at(d0, o, 5.4), at(d1, o, 5.4), 0.34, 0.38, steel);
      beam(f, first ? at(d0, o, 0.2) : i < n / 2 ? at(d0, o, 5.4) : at(d0, o, 0.2), first ? at(d1, o, 5.4) : last ? at(d1, o, 0.2) : i < n / 2 ? at(d1, o, 0.2) : at(d1, o, 5.4), 0.24, 0.24, steel);
      if (last) beam(f, at(d0, o, 5.4), at(d1, o, 0.2), 0.3, 0.3, steel); if (!first) beam(f, at(d0, o, 0.1), at(d0, o, 5.4), 0.22, 0.22, steel);
      if (s > 0 && !first) beam(f, at(d0, -o, 5.45), at(d0, o, 5.45), 0.2, 0.2, steel);
    } else {
      const o = s * (half + (lane ? 0.05 : 0.5)); if (!lane) beam(f, at(d0, o, 0.3), at(d1, o, 0.3), 0.26, 0.55, i % 2 ? white : concrete);
      beam(f, at(d0, o, 1.02), at(d1, o, 1.02), 0.09, 0.09, lane ? steel : white); if (lane) beam(f, at(d0, o, 0.55), at(d1, o, 0.55), 0.06, 0.06, steel);
      for (const d of [d0, (d0 + d1) / 2]) beam(f, at(d, o, 0), at(d, o, 1.05), 0.14, 0.14, lane ? steel : white);
    }
  }
  for (const d of b.piers) { const top = at(d, 0, -thick - (lane || rail ? 0 : 1)), foot = top.clone().setY(level - 1.5), across = b.wide + (lane ? 0 : 0.8); beam(f, at(d, -across / 2, -thick - (lane || rail ? 0.3 : 1.7)), at(d, across / 2, -thick - (lane || rail ? 0.3 : 1.7)), 1.3, 0.7, concrete); for (const s of lane ? [-0.6, 0.6] : [-0.75, 0, 0.75]) { const o = (across / 2) * s; beam(f, new THREE.Vector3(top.x - b.dz * o, foot.y, top.z + b.dx * o), new THREE.Vector3(top.x - b.dz * o, top.y, top.z + b.dx * o), 0.8, 0.8, dark); } }
  for (const [d, s] of [[-0.6, 1], [b.long + 0.6, -1]]) beam(f, at(d + s, -half - 0.6, -1.7), at(d + s, half + 0.6, -1.7), 1.6, 3.4, dark); // abutments
  return build(f);
}

export function buildBridges(bridges: Bridge[]) {
  const material = patch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { shade: 0.3, colour: `
    float rain = noise2(vec2((vWorld.x + vWorld.z) * 1.7, vWorld.y * 0.35)), speck = noise2(vWorld.xz * 7.0 + vWorld.y * 5.0); diffuseColor.rgb *= 0.74 + 0.36 * speck; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.057, 0.045), 0.5 * smoothstep(0.45, 0.85, rain));` });
  const mesh = new THREE.Mesh(bridges.length ? mergeGeometries(bridges.map(bridgeShape)) : new THREE.BufferGeometry(), material); mesh.name = 'Bridges';
  const p = new THREE.Vector3();
  return { mesh, /** True inside a deck or a truss. */ hits: (q: THREE.Vector3) => bridges.some((b) => { const ex = q.x - b.x, ez = q.z - b.z, d = ex * b.dx + ez * b.dz, side = Math.abs(ez * b.dx - ex * b.dz); if (d < 0 || d > b.long || side > b.wide / 2 + 0.8) return false; const high = q.y - deckHeight(p.x = b.x + b.dx * d, p.z = b.z + b.dz * d); return high > -1.7 && high < (b.kind === 5 ? 5.7 : 1.1); }) };
}

/** Heights of trees and houses along both banks as the water mirrors them. */
export function canopyOf(bodies: { x: number; z: number; high: number }[]) {
  const n = Math.max(1, Math.floor(riverLength() / ROW) + 1), data = new Uint8Array(n * 2); data.fill(26); // the bank itself and its grass
  for (const { x, z, high } of bodies) { const r = riverNear(x, z); if (!r || r.out > 26) continue; const row = r.off > 0 ? n : 0, k = Math.round(r.along / ROW); for (let i = -1; i <= 1; i++) if (k + i >= 0 && k + i < n) data[row + k + i] = Math.max(data[row + k + i], Math.min(255, (high * (i ? 0.72 : 1) + 2.4) * 10)); }
  return { data, n };
}

export function buildRiver(small: boolean, ground: THREE.Material, bridges: Bridge[], canopy: { data: Uint8Array; n: number }) {
  const sides = banks(ground), flow = water(small, bridges, canopy), group = new THREE.Group(); group.add(sides.mesh, flow.mesh); group.name = 'River';
  return { group, cull(camera: THREE.Camera) { sides.update(camera); flow.update(camera); } };
}
