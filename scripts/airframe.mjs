// What both aircraft bakes share: cutting a solid of triangles into parts that move, checking that they clear the airframe,
// and writing the model file. ESPYRO Base is only read; its folder comes from ESPYRO_BASE or lies next to this one.
// Coordinates: mm, nose at x = 0, y up, left wing on +z.
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BASE = resolve(process.env.ESPYRO_BASE ?? join(HERE, '../ESPYRO-BASE')), MOTION = join(BASE, 'motionGraph');
const load = (path) => import(pathToFileURL(path).href);
// Everything here uses the Three.js of ESPYRO Base, because hull.js and parts.js do.
const THREE_DIR = realpathSync(join(MOTION, 'node_modules/three'));
export const THREE = await load(join(THREE_DIR, 'build/three.module.js'));
const { mergeGeometries, mergeVertices } = await load(join(THREE_DIR, 'examples/jsm/utils/BufferGeometryUtils.js'));
const { GLTFExporter } = await load(join(THREE_DIR, 'examples/jsm/exporters/GLTFExporter.js'));
export const { readSoup, cut, rounded, TAIL_X, WING_Z } = await load(join(MOTION, 'lela-3d/hull.js'));
export const { PARTS } = await load(join(MOTION, 'lela-3d/parts.js'));
export const { build } = createRequire(join(MOTION, 'package.json'))('esbuild');
export const SORA = readFileSync(join(HERE, 'node_modules/@fontsource/sora/files/sora-latin-600-normal.woff2')).toString('base64');

export const X = 0, Y = 1, Z = 2;
export const fail = (text) => { throw new Error(text); };

// ---- Triangle soups: [a, b, c, isCap], a vertex is [x, y, z, nx, ny, nz] ----
export const volume = (soup) => soup.reduce((sum, [a, b, c]) => sum + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
export const move = (soup, f) => soup.map(([a, b, c, cap]) => [f(a), f(b), f(c), cap]);
const flip = (soup) => soup.map(([a, b, c, cap]) => [a, c, b, cap].map((v) => (Array.isArray(v) ? [v[0], v[1], v[2], -v[3], -v[4], -v[5]] : v)));
export const surface = (soup) => soup.filter((t) => !t[3]);
export const uncapped = (soup) => soup.map((t) => [...t.slice(0, 3), false]);
// hull.js gives a cap the right normal but either winding; here the winding has to agree, for one-sided drawing and for volumes.
const orient = (t) => {
  const [a, b, c] = t, u = [0, 1, 2].map((i) => b[i] - a[i]), w = [0, 1, 2].map((i) => c[i] - a[i]);
  return t[3] && (u[1] * w[2] - u[2] * w[1]) * a[3] + (u[2] * w[0] - u[0] * w[2]) * a[4] + (u[0] * w[1] - u[1] * w[0]) * a[5] < 0 ? [a, c, b, true] : t;
};
export const box = (soup, planes) => planes.reduce((s, [axis, c, sign]) => cut(s, axis, c, sign), soup).map(orient);
/** The surface of `soup` with the box of `planes` taken out, plus the walls that the hole leaves. */
export function carve(soup, planes) {
  const rest = []; let inner = soup;
  for (const [axis, c, sign] of planes) { rest.push(...surface(cut(inner, axis, c, -sign))); inner = surface(cut(inner, axis, c, sign)); }
  return { rest, walls: flip(box(soup, planes).filter((t) => t[3])) };
}

/** The largest connected body of an STL. */
export function outerSkin(soup) {
  const ids = new Map(), up = [];
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const id = (v) => { const k = v.slice(0, 3).map((q) => q.toFixed(2)).join(); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); };
  const tris = soup.map((t) => t.slice(0, 3).map(id));
  for (const [a, b, c] of tris) { up[find(a)] = find(b); up[find(b)] = find(c); }
  const bodies = Map.groupBy(soup, (_, i) => find(tris[i][0]));
  return [...bodies.values()].sort((a, b) => b.length - a.length)[0];
}

// ---- Checks ----
export const inside = ([x, y, z], soup) => { // parity along +y
  let n = 0;
  for (const [a, b, c] of soup) {
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(d) < 1e-9) continue;
    const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d, w = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
    if (u >= 0 && w >= 0 && u + w <= 1 && a[1] + u * (b[1] - a[1]) + w * (c[1] - a[1]) > y) n++;
  }
  return n % 2 === 1;
};
/** Fails when a part at one of its extreme `angles` runs into `airframe`. */
export function clears(name, { soup, hinge }, angles, airframe) {
  const [a, b] = hinge.map((p) => new THREE.Vector3(...p)), axis = b.clone().sub(a).normalize(), v = new THREE.Vector3();
  const solid = airframe.filter((t) => t.slice(0, 3).some((p) => Math.abs(p[2] - (a.z + b.z) / 2) < 260));
  const points = [...new Map(soup.flatMap((t) => t.slice(0, 3)).map((p) => [p.slice(0, 3).map((q) => q.toFixed(1)).join(), p])).values()].filter((_, i) => i % 3 === 0);
  for (const angle of angles) for (const p of points) {
    v.set(p[0], p[1], p[2]).sub(a);
    if (v.clone().addScaledVector(axis, -v.dot(axis)).length() < 12) continue; // at the hinge itself the edge turns inside the gap
    v.applyAxisAngle(axis, angle).add(a);
    if (inside([v.x + 0.013, v.y, v.z + 0.017], solid)) fail(`${name} runs into the airframe at ${angle} rad, ${v.toArray().map(Math.round)}`);
  }
}

// ---- Model file ----
export const geometry = (soup) => {
  const t = soup.flatMap(([a, b, c]) => [a, b, c]), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(t.flatMap((v) => v.slice(0, 3)), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(t.flatMap((v) => { const l = Math.hypot(v[3], v[4], v[5]) || 1; return [v[3] / l, v[4] / l, v[5] / l]; }), 3));
  return mergeVertices(g, 1e-3);
};
/** Objects merged into one mesh with a colour per vertex. Printed text is a canvas and stays behind. */
export function painted(objects, keep = () => true) {
  const list = [];
  for (const g of objects) {
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh || o.geometry.type === 'PlaneGeometry' || o.geometry.type === 'RingGeometry' || !keep(o, g)) return;
      const q = o.geometry.parameters, seg = q?.radiusTop !== undefined && Math.max(8, Math.min(36, Math.round(Math.max(q.radiusTop, q.radiusBottom) * 1.6)));
      const geo = (seg ? new THREE.CylinderGeometry(q.radiusTop, q.radiusBottom, q.height, seg) : o.geometry.clone()).applyMatrix4(o.matrixWorld);
      const flat = geo.index ? geo.toNonIndexed() : geo, n = flat.attributes.position.count, { r, g: green, b } = o.material.color;
      flat.deleteAttribute('uv'); flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [r, green, b]).flat(), 3)); list.push(flat);
    });
  }
  return mergeVertices(mergeGeometries(list), 1e-3);
}

globalThis.FileReader ??= class { // the only browser API the exporter needs
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend(); }); }
};
/** A named group to add parts to, and its file. */
export function model(name) {
  const root = new THREE.Group(), plain = new THREE.MeshStandardMaterial(); root.name = name;
  return {
    add(part, geo, data = {}) { const m = new THREE.Mesh(geo, plain); m.name = part; Object.assign(m.userData, data); root.add(m); return m; },
    async file() {
      const count = root.children.map((m) => [m.name, m.geometry.index.count / 3]);
      console.log('triangles:', count.map((c) => c.join(' ')).join(', '), '=', count.reduce((s, c) => s + c[1], 0));
      return Buffer.from(await new GLTFExporter().parseAsync(root, { binary: true }));
    },
  };
}
