import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WIDTH, roadNetwork, roadPoints } from './roads';
import { SKY } from './atmosphere';
import { SUN, mineralTile, painted, patch, random, stillShadow } from './shading';
import { FIELD, groundHeight } from './terrain';

/** Outline of a set of points, for the shadow of a house: its footprint and its top moved away from the sun. */
export function hull(points: [number, number][]) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (q: [number, number][]) => { const h: [number, number][] = []; for (const a of q) { while (h.length > 1 && turn(h.at(-2)!, h.at(-1)!, a) <= 0) h.pop(); h.push(a); } h.pop(); return h; };
  return [...half(p), ...half(p.reverse())];
}

/** What stands in the rooms, seen from the window: eight pictures on clear ground, four for homes and four for halls. */
const furniture = () => painted(1024, 512, (g) => {
  const box = (cell: number, x: number, y: number, w: number, h: number, colour: string) => { g.fillStyle = colour; g.fillRect((cell % 4) * 256 + x, (cell < 4 ? 256 : 512) - y - h, w, h); };
  box(0, 20, 0, 96, 196, '#7a4f2e'); box(0, 26, 8, 40, 180, '#94643c'); box(0, 70, 8, 40, 180, '#8b5c36'); box(0, 150, 0, 84, 70, '#5d7f8c'); box(0, 146, 66, 92, 26, '#7fa2ad'); // cupboard, armchair
  box(1, 30, 0, 170, 44, '#8c3b34'); box(1, 24, 40, 182, 46, '#a84a41'); box(1, 70, 130, 90, 60, '#d9c48a'); box(1, 78, 138, 74, 44, '#5c8a6b'); box(1, 216, 0, 6, 150, '#3a3a3a'); box(1, 200, 150, 38, 34, '#f4e2ad'); // sofa, picture, lamp
  box(2, 40, 62, 176, 12, '#b98a55'); for (const x of [48, 200]) box(2, x, 0, 9, 62, '#8a6238'); box(2, 14, 0, 40, 56, '#6b4a2c'); box(2, 14, 56, 8, 60, '#6b4a2c'); box(2, 206, 0, 40, 56, '#6b4a2c'); box(2, 238, 56, 8, 60, '#6b4a2c'); box(2, 104, 74, 30, 34, '#5b8f59'); // table, chairs, plant
  box(3, 30, 0, 190, 50, '#6e5138'); box(3, 66, 56, 120, 74, '#15181c'); box(3, 72, 62, 108, 62, '#2f5873'); box(3, 30, 160, 190, 8, '#8d6a47'); ['#b8463c', '#d9b24a', '#3f6d92', '#e8e4d8', '#4d7d56'].forEach((c, i) => box(3, 40 + i * 33, 168, 22, 30, c)); // television, shelf of books
  for (const [cell, tones] of [[4, ['#b08a55', '#c29a62', '#9c7845']], [5, ['#3f6d92', '#c9a227', '#7d8790']]] as const) for (let i = 0; i < 9; i++) if (i < 7 || cell === 4) box(cell, 8 + (i % 4) * 60 + (i > 3 ? 14 : 0), Math.floor(i / 4) * 54, 54, 50, tones[i % 3]); // crates
  box(6, 34, 34, 176, 60, '#c4a321'); box(6, 120, 94, 78, 66, '#d6b52c'); box(6, 128, 102, 62, 48, '#2a3946'); for (const x of [48, 156]) box(6, x, 0, 40, 40, '#1d1f22'); // a small truck
  for (const y of [0, 74, 148]) { box(7, 10, y + 58, 236, 7, '#6f7a84'); for (let i = 0; i < 6; i++) box(7, 18 + i * 38, y, 30, 30 + ((i * 17 + y) % 26), ['#a86f42', '#5a7d94', '#b9b2a0'][(i + y) % 3]); } for (const x of [6, 124, 244]) box(7, x, 0, 6, 222, '#59636c');
});

const WALL = 0, TILES = 1, METAL = 2, HALL = 3, TRIM = 4; // what the shader draws on a face
/** Real footprints with a guessed height: the open data has no heights here. Rows of x, z (0.2 m), width, length (0.1 m), angle (0.001 rad) and roof. */
export function buildHouses(table: Int16Array, limit: number) {
  const group = new THREE.Group(), ROOF = ['#a8654c', '#cfd3d3', '#5d7fa8', '#8f8f8b'].map((c) => new THREE.Color(c)), PAINT = ['#dcd6c8', '#d8d2c4', '#e3ddcf', '#c9d2cd', '#d9c9a8', '#bfcdd0'].map((c) => new THREE.Color(c)), rnd = random(11), colour = new THREE.Color();
  const gardens: [number, number][] = [];
  const lots = new Map<string, { p: number[]; c: number[]; skin: number[] }>(), shade: number[] = [], solid = new Map<string, number[][]>(), key = (x: number, z: number) => `${Math.floor(x / 60)},${Math.floor(z / 60)}`;
  for (let k = 0; k < Math.min(table.length / 6, limit); k++) {
    const x = table[k * 6] / 5, z = table[k * 6 + 1] / 5, a = table[k * 6 + 2] / 20, b = table[k * 6 + 3] / 20, turn = table[k * 6 + 4] / 1000, kind = table[k * 6 + 5], area = a * b * 4, y = groundHeight(x, z), hall = area > 600;
    const wall = hall ? 7 : area > 200 ? 4.2 : 2.9, top = wall + (hall ? 1.6 : Math.min(2.6, b * 0.55)), cos = Math.cos(turn), sin = Math.sin(turn), hip = !hall && rnd() < 0.5 ? Math.min(a * 0.85, b * 0.8) : 0; // half of the houses get the hipped roof of Java
    const lot = `${Math.floor(x / 1920)},${Math.floor(z / 1920)}`; if (!lots.has(lot)) lots.set(lot, { p: [], c: [], skin: [] });
    const { p, c, skin } = lots.get(lot)!, at = (u: number, h: number, v: number) => [x + u * cos - v * sin, y + h, z + u * sin + v * cos], seed = Math.floor(rnd() * 90) * 30;
    /** Corners go from the lower left to the right, then up; `l` and `h` are the size of the face in metres. */
    const face = (what: number, l: number, h: number, ...q: number[][]) => {
      const turned = Math.atan2(q[1][2] - q[0][2], q[1][0] - q[0][0]);
      // Project onto the eave axis: tile columns stay parallel on a hipped roof.
      const inset = q.length === 4 ? (l - Math.hypot(q[2][0] - q[3][0], q[2][2] - q[3][2])) / 2 : l / 2;
      const t = [[0, 0], [l, 0], [l - inset, h], [inset, h]];
      for (const i of q.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) {
        p.push(...q[i]); c.push(colour.r, colour.g, colour.b);
        skin.push(t[i][0] + seed, t[i][1], what, turned);
      }
    };
    const close = x * x + z * z < 1450 ** 2;
    if (close && !hall) {
      const garden = at((seed % 60 ? 1 : -1) * (a + 5.8), 0, b + 2);
      gardens.push([garden[0], garden[2]]);
    }
    colour.copy(PAINT[Math.floor(rnd() * PAINT.length)]).multiplyScalar(0.84 + rnd() * 0.18); if (hall) colour.copy(PAINT[1]);
    for (const [u, v, s, t] of [[-a, -b, a, -b], [a, -b, a, b], [a, b, -a, b], [-a, b, -a, -b]]) face(hall ? HALL : WALL, Math.hypot(s - u, t - v), wall + 0.3, at(u, -0.3, v), at(s, -0.3, t), at(s, wall, t), at(u, wall, v));
    if (!hip) for (const s of [-1, 1]) face(TRIM, 2 * b, top - wall, at(s * a, wall, -b), at(s * a, wall, b), at(s * a, top, 0));
    colour.copy(ROOF[kind]).multiplyScalar(0.74 + rnd() * 0.36); const e = hall ? 0.4 : 0.7, low = wall - 0.2, r = a + (hip ? -hip : e), slope = Math.hypot(b + e, top - low), what = kind === 0 ? TILES : METAL;
    for (const s of [-1, 1]) { face(what, 2 * (a + e), slope, at(-a - e, low, s * (b + e)), at(a + e, low, s * (b + e)), at(r, top + 0.1, 0), at(-r, top + 0.1, 0)); if (hip) face(what, 2 * (b + e), slope, at(s * (a + e), low, -b - e), at(s * (a + e), low, b + e), at(s * r, top + 0.1, 0)); }
    // Darker roof ridge cap beam along the crest.
    colour.multiplyScalar(0.68);
    const rW = Math.max(0.18, hall ? 0.34 : 0.22);
    face(what, 2 * r, rW, at(-r, top + 0.14, rW), at(r, top + 0.14, rW), at(r, top + 0.14, -rW), at(-r, top + 0.14, -rW));
    if (close) {
      colour.set(hall ? '#4f565a' : '#583e31');
      for (const side of [-1, 1]) {
        const edge = side * (b + e);
        face(TRIM, 2 * (a + e), .19, at(-a - e, low - .19, edge), at(a + e, low - .19, edge), at(a + e, low, edge), at(-a - e, low, edge));
      }
      // A shallow sheet-metal porch above the village entrance.
      if (!hall && a > 2.3 && seed % 90) {
        const span = Math.min(a - .2, 2.8), side = seed % 60 ? 1 : -1;
        colour.set(seed % 120 ? '#677e79' : '#955544');
        face(METAL, span * 2, 1.85, at(-span, 2.15, side * (b + 1.8)), at(span, 2.15, side * (b + 1.8)), at(span, 2.53, side * b), at(-span, 2.53, side * b));
      }
    }
    // Industrial hall rooftop ventilation monitor to break up large flat roofs.
    if (hall) {
      colour.set('#6d767f');
      const mv = Math.min(a * 0.45, 5.5), mw = 1.6, mh = 1.25;
      for (const [u, v, s, t] of [[-mv, -mw, mv, -mw], [mv, -mw, mv, mw], [mv, mw, -mv, mw], [-mv, mw, -mv, -mw]]) face(HALL, Math.hypot(s - u, t - v), mh, at(u, top, v), at(s, top, t), at(s, top + mh, t), at(u, top + mh, v));
      colour.set('#55606a');
      face(METAL, mv * 2, mw * 2, at(-mv, top + mh, mw), at(mv, top + mh, mw), at(mv, top + mh, -mw), at(-mv, top + mh, -mw));
    }
    const dx = -SUN.x / SUN.y, dz = -SUN.z / SUN.y, feet = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([u, v]) => { const q = at(u, 0, v); return [q[0], q[2]] as [number, number]; }), tip = [at(-r, 0, 0), at(r, 0, 0)].map((q) => [q[0] + dx * top, q[2] + dz * top] as [number, number]);
    const ring = hull([...feet, ...feet.map(([u, v]) => [u + dx * wall, v + dz * wall] as [number, number]), ...tip]).map(([u, v]) => [u, Math.max(groundHeight(u, v), y - 0.5) + 0.09, v]);
    for (let i = 1; i + 1 < ring.length; i++) shade.push(...ring[0], ...ring[i], ...ring[i + 1]);
    const far = Math.hypot(a, b) + 7; // enter the house in every square it can touch
    for (let i = Math.floor((x - far) / 60); i <= Math.floor((x + far) / 60); i++) for (let j = Math.floor((z - far) / 60); j <= Math.floor((z + far) / 60); j++) { const id = `${i},${j}`; if (!solid.has(id)) solid.set(id, []); solid.get(id)!.push([x, z, a, b, cos, sin, y + top]); }
  }
  // Windows, doors, rows of tiles and corrugated metal: each fades out before it gets finer than a pixel.
  const material = patch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), {
    vertexHead: 'attribute vec4 skin; varying vec4 vSkin;', vertex: 'vSkin = skin;', uniforms: { furniture: { value: furniture() }, ...SKY.uniforms }, head: `varying vec4 vSkin; uniform sampler2D furniture; ${SKY.glsl}
    // Interior mapping: behind a window lies no geometry. The view ray is followed into a box as deep as the room, to its walls, floor, ceiling and one upright picture of furniture.
    vec3 roomAt(vec2 q, vec3 size, vec3 d, float pick, float row) {
      vec3 p = vec3(q, 0.0), reach = (step(0.0, d) * size - p) / (d + vec3(1e-4) * sign(d + 1e-6)); float t = min(reach.x, min(reach.y, reach.z)); vec3 e = p + d * t;
      vec3 paint = mix(vec3(0.72, 0.68, 0.58), mix(vec3(0.50, 0.64, 0.62), vec3(0.74, 0.56, 0.44), step(0.6, fract(pick * 7.0))), step(0.35, fract(pick * 13.0))), c = paint;
      if (t == reach.y) c = d.y > 0.0 ? vec3(0.78) : vec3(0.46, 0.40, 0.33) * (0.8 + 0.2 * step(0.5, fract((floor(e.x / 0.4) + floor(e.z / 0.4)) * 0.5))); else if (t == reach.x) c *= 0.82;
      float mid = size.z * (0.5 + 0.35 * fract(pick * 29.0)) / max(d.z, 1e-3);
      if (mid < t) { vec3 f = p + d * mid; vec4 thing = textureLod(furniture, vec2((clamp(f.x / size.x, 0.01, 0.99) + floor(fract(pick * 5.0) * 4.0)) * 0.25, clamp(f.y / size.y * 1.15, 0.0, 0.99) * 0.5 + row), 0.0); if (thing.a > 0.5) { c = thing.rgb; e = f; } }
      return c * (0.16 + 0.62 * exp(-e.z * 2.2 / size.z) + 0.55 * step(0.78, fract(pick * 17.0)) * vec3(1.0, 0.82, 0.55)); // daylight from the window, and in some rooms a lamp
    }`, colour: `
    float px = max(length(dFdx(vSkin.xy)), length(dFdy(vSkin.xy))), near = 1.0 - smoothstep(0.25, 0.9, px), fine = 1.0 - smoothstep(0.06, 0.22, px); vec2 at = vSkin.xy;
    vec3 way = normalize(vWorld - cameraPosition); vec2 along = vec2(cos(vSkin.w), sin(vSkin.w)), inward = vec2(-along.y, along.x); vec3 into = vec3(dot(way.xz, along), way.y, abs(dot(way.xz, inward))); float open_ = 1.0 - smoothstep(0.05, 0.16, px);
    diffuseColor.rgb *= 0.88 + 0.24 * noise2(at * vec2(0.55, 0.9) + 3.0) + 0.06 * (noise2(at * 3.2) - 0.5) * near;
    vec2 sunXZ = normalize(vec2(${SUN.x.toFixed(4)}, ${SUN.z.toFixed(4)}));
    float sunFacing = max(0.0, dot(-inward, sunXZ));
    if (vSkin.z < 0.5) {
      float room = floor(at.x / 3.1), pick = hash2(vec2(room, floor(at.y / 9.0) + 2.0)); vec2 q = vec2(fract(at.x / 3.1) * 3.1 - 1.55, at.y);
      float door = step(0.72, pick) * step(abs(q.x), 0.48) * step(q.y, 2.35), window = step(pick, 0.6) * step(abs(q.x), 0.62) * step(abs(q.y - 1.85), 0.55);
      // Recessed door jamb, porch step & lintel shadow.
      float doorAO = step(0.72, pick) * step(abs(q.x), 0.62) * step(q.y, 2.52) * (1.0 - door);
      diffuseColor.rgb *= 1.0 - 0.36 * doorAO * near;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.09, 0.05), door * near);
      if (window * near > 0.0) {
        vec3 glass = vec3(0.04, 0.07, 0.09); if (open_ > 0.0) glass = mix(glass, roomAt(vec2(q.x + 1.55, at.y - 0.4), vec3(3.1, 2.6, 3.6), into, hash2(vec2(room, 7.0)), 0.5), open_);
        glass = mix(glass, min(skyAt(normalize(vec3(way.x, abs(way.y) + 0.02, way.z) - 2.0 * dot(way.xz, inward) * vec3(inward.x, 0.0, inward.y))), 1.2), 0.07 + 0.85 * pow(1.0 - into.z, 4.0));
        float frame_ = max(step(abs(q.x), 0.035), max(step(0.54, abs(q.x)), step(0.47, abs(at.y - 1.85))));
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(glass, vec3(0.52, 0.48, 0.42), frame_ * open_), near);
      } else {
        // Wooden shutters / dark recessed sill & rainwater streak below windows.
        float winAO = step(pick, 0.6) * step(abs(q.x), 0.74) * step(abs(q.y - 1.85), 0.67);
        float streak = step(pick, 0.6) * step(abs(q.x), 0.58) * (1.0 - smoothstep(0.55, 1.3, q.y)) * smoothstep(0.15, 0.55, noise2(vec2(at.x * 6.0, at.y * 0.5)));
        diffuseColor.rgb *= 1.0 - (0.34 * winAO + 0.14 * streak) * near;
      }
      // Concrete foundation plinth band + strong ground-contact AO.
      float plinth = 1.0 - smoothstep(0.38, 0.45, at.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.43, 0.39) * (0.85 + 0.25 * noise2(at * 3.0)), plinth * near * 0.75);
      diffuseColor.rgb *= 1.0 - 0.42 * (1.0 - smoothstep(0.12, 0.85, at.y));
      // Directional eave overhang cast shadow (deeper on sun-facing walls under the eave).
      float eaveDrop = 2.42 - 0.36 * sunFacing;
      diffuseColor.rgb *= 1.0 - (0.28 + 0.24 * sunFacing) * smoothstep(eaveDrop, 2.92, at.y);
    } else if (vSkin.z < 1.5) {
      float row = fract(at.y / 0.34), tile = fract(at.x / 0.26 + 0.5 * floor(at.y / 0.34));
      float fired = hash2(vec2(floor(at.x / 0.26 + 0.5 * floor(at.y / 0.34)), floor(at.y / 0.34)));
      float wave = sin(tile * 6.283) * 0.19 + (fired - 0.5) * 0.29;
      diffuseColor.rgb *= 0.8 + 0.21 * smoothstep(0.0, 0.64, at.y);
      diffuseColor.rgb *= 1.0 + fine * (wave - 0.40 * (1.0 - smoothstep(0.0, 0.32, row)) - 0.16 * step(0.86, tile) + 0.10 * smoothstep(0.62, 1.0, row));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.09, 0.06), 0.56 * smoothstep(0.52, 0.84, noise2(at * 0.55)));
    } else if (vSkin.z < 2.5) {
      float rib = sin(at.x * 25.133);
      float sheet = fract(at.x / 1.2);
      diffuseColor.rgb *= 0.92 + 0.16 * hash2(vec2(floor(at.x / 1.2), 12.0)) * near;
      diffuseColor.rgb *= 1.0 - 0.32 * fine * step(0.955, sheet);
      diffuseColor.rgb *= 1.0 + 0.14 * fine * rib - 0.14 * near * step(0.965, fract(at.x / 6.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.18, 0.09), 0.44 * smoothstep(0.60, 0.88, noise2(at * vec2(0.5, 0.12))));
      float sheen = pow(max(0.0, dot(reflect(way, vec3(0.0, 1.0, 0.0)), vec3(${SUN.toArray().map((v) => v.toFixed(4)).join()}))), 22.0);
      diffuseColor.rgb += vec3(1.0, 0.92, 0.76) * 0.32 * sheen * (0.45 + 0.55 * rib * fine);
    } else if (vSkin.z < 3.5) {
      float bay = fract(at.x / 12.0) * 12.0; float number_ = hash2(vec2(floor(at.x / 12.0), 1.0)), gate = near * step(4.0, bay) * step(bay, 8.0) * step(at.y, 4.4) * step(0.45, number_);
      if (gate > 0.0) { vec3 inside = vec3(0.14, 0.21, 0.28); if (number_ > 0.62) inside = mix(vec3(0.08), roomAt(vec2(bay, at.y - 0.3), vec3(12.0, 6.0, 16.0), into, number_, 0.0) * 0.8, open_); diffuseColor.rgb = mix(diffuseColor.rgb, inside, gate); }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.09, 0.11), near * step(5.4, at.y) * step(at.y, 6.2));
      diffuseColor.rgb *= 1.0 + 0.08 * fine * sin(at.x * 10.47);
      diffuseColor.rgb *= 1.0 - 0.38 * (1.0 - smoothstep(0.15, 1.1, at.y));
      diffuseColor.rgb *= 1.0 - (0.24 + 0.18 * sunFacing) * smoothstep(6.0, 7.05, at.y);
    } else diffuseColor.rgb *= 0.64 + 0.19 * noise2(at * 2.0);`,
  });
  for (const { p, c, skin } of lots.values()) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); geo.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 4)); group.add(new THREE.Mesh(geo, material));
  }
  const flat = new THREE.BufferGeometry(); flat.setAttribute('position', new THREE.Float32BufferAttribute(shade, 3)); const shadow = new THREE.Mesh(flat, stillShadow(0.50)); shadow.material.forceSinglePass = true; shadow.renderOrder = 2; group.add(shadow);
  const hits = (q: THREE.Vector3, margin = 0) => (solid.get(key(q.x, q.z)) ?? []).some(([x, z, a, b, cos, sin, top]) => { const dx = q.x - x, dz = q.z - z; return q.y < top && Math.abs(dx * cos + dz * sin) < a + margin && Math.abs(dz * cos - dx * sin) < b + margin; });
  return { group, hits, gardens };
}

/** Roadside concrete/steel utility poles with horizontal crossarms along major roads (1 InstancedMesh, clear of airfield). */
export function buildPoles(candidates: [number, number, number][], occupied: (p: THREE.Vector3) => boolean) {
  const stem = new THREE.CylinderGeometry(0.11, 0.17, 8.2, 5).translate(0, 4.0, 0);
  const arm = new THREE.BoxGeometry(2.1, 0.12, 0.12).translate(0, 7.6, 0);
  const geo = mergeGeometries([stem.index ? stem.toNonIndexed() : stem, arm.index ? arm.toNonIndexed() : arm]);
  const mat = new THREE.MeshLambertMaterial({ color: '#8f9396' });
  const spots = candidates.filter(([x, z]) => {
    if (Math.abs(x - FIELD.x) < 110 && z > -260 && z < 460) return false;
    const h = groundHeight(x, z);
    return h > 0.6 && !occupied(new THREE.Vector3(x, h, z));
  });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length)), o = new THREE.Object3D();
  spots.forEach(([x, z, yaw], i) => { o.position.set(x, groundHeight(x, z) - 0.15, z); o.rotation.y = yaw; o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.count = spots.length;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Roads and the railway from OpenStreetMap, as ribbons on the ground with their markings, rails and worn edges. */
export function buildRoads(roads: number[][]) {
  const COLOUR = ['#646567', '#57595b', '#676867', '#8d8981', '#a08c6b', '#7d7468'].map((c) => new THREE.Color(c)), position: number[] = [], colour: number[] = [], lane: number[] = [], index: number[] = [];
  const network = roadNetwork(roads);
  // Paint minor roads first, then the through lanes and finally the rails.
  const priority = (r: number[]) => r[0] === 5 ? -1 : r[0];
  for (const road of [...roads].sort((a, b) => priority(b) - priority(a))) {
    const kind = road[0], points = roadPoints(road, network.cuts.get(road));
    points.forEach(([x, z, along, left, right], i) => {
      const [a, b] = points[Math.max(0, i - 1)], [c, d] = points[Math.min(points.length - 1, i + 1)];
      // Bisect unit tangents so a short segment cannot skew a long neighbour.
      const l = Math.hypot(x - a, z - b) || 1, r = Math.hypot(c - x, d - z) || 1;
      const tx = (x - a) / l + (c - x) / r, tz = (z - b) / l + (d - z) / r;
      const w = WIDTH[kind] / 2, k = position.length / 3;
      const span = w / Math.max(.65, i ? (tx * (x - a) + tz * (z - b)) / l : 1);
      const nx = -tz * span, nz = tx * span;
      for (const s of [1, -1]) { position.push(x + nx * s, Math.max(groundHeight(x, z), groundHeight(x + nx * s, z + nz * s)) + 0.12, z + nz * s); COLOUR[kind].toArray(colour, colour.length); lane.push(s * w, along, kind, s === 1 ? left : right); }
      if (i) index.push(k - 2, k, k - 1, k - 1, k, k + 1);
    });
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3)); geo.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 4)); geo.setIndex(index); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -30 }), {
    uniforms: { aggregate: { value: mineralTile() } },
    vertexHead: 'attribute vec4 lane; varying vec4 vLane;', vertex: 'vLane = lane;', head: 'uniform sampler2D aggregate; varying vec4 vLane;', colour: `
    float px = max(length(dFdx(vLane.xy)), length(dFdy(vLane.xy))), near = 1.0 - smoothstep(0.12, 0.5, px), side = abs(vLane.x), kind = floor(vLane.z + 0.5);
    float half_ = kind < 0.5 ? 5.5 : kind < 1.5 ? 4.25 : kind < 2.5 ? 3.5 : kind < 3.5 ? 2.1 : kind < 4.5 ? 1.5 : 1.7, rough_ = noise2(vWorld.xz * 0.9);
    diffuseColor.rgb *= 0.88 + 0.24 * noise2(vWorld.xz * vec2(0.23, 0.19)) + (rough_ - 0.5) * 0.12 * near;
    vec2 grain = texture2D(aggregate, vWorld.xz / 2.4).rg - vec2(.50,.46);
    if (kind < 2.5) {
      float stripe = smoothstep(.15, .85, vLane.w);
      float aa = clamp(px * 0.52, 0.015, 0.35);
      float edge = 1.0 - smoothstep(0.08 - aa, 0.08 + aa, abs(side - half_ + 0.56));
      float dash = (1.0 - smoothstep(0.08 - aa, 0.08 + aa, side)) * step(fract(vLane.y / 8.0), 0.45);
      float shoulder = smoothstep(half_ - 0.47, half_ - 0.16, side + 0.19 * (rough_ - 0.5));
      float seam = 1.0 - smoothstep(.01, .055 + aa, abs(side - half_ * .68 + .04 * rough_));
      diffuseColor.rgb *= 1.0 + .94 * grain.r + .32 * (rough_ - .5) - .17 * seam * near * stripe;
      float rubber = abs(abs(side - half_ * 0.46) - 0.79);
      diffuseColor.rgb *= 1.0 - 0.24 * (1.0 - smoothstep(0.08, 0.46, rubber)) * near * stripe;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24,0.205,0.15) * (.6 + .8 * rough_ + grain.g), shoulder * stripe);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78,0.76,0.66), near * (0.62 + 0.28 * rough_ + 0.24 * grain.r) * max(edge * stripe, dash * smoothstep(.08,.38,vLane.w)));
    } else if (kind > 4.5) {
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.21, 0.18), near * step(side, 1.0) * step(fract(vLane.y / 0.65), 0.4)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.35, 0.30), (1.0 - smoothstep(0.2, 0.8, px)) * step(abs(side - 0.55), 0.06));
    } else if (kind > 3.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.27, 0.12), 0.6 * near * (1.0 - smoothstep(0.1, 0.45, side + 0.3 * rough_)));
    if (kind > 2.5) diffuseColor.rgb *= .96 + grain.g + .35 * grain.r;
    diffuseColor.a *= 1.0 - smoothstep(half_ - 0.35 - (kind < 1.5 ? 0.0 : 0.9 * rough_), half_, side);`,
  })); mesh.receiveShadow = true; mesh.renderOrder = 1;
  mesh.material.forceSinglePass = true;
  return { mesh, paved: network.paved, poles: network.poles };
}
