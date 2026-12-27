// Turns the team's airframe in ESPYRO Base into the game's aircraft: public/prigateir.glb and public/livery/*.webp.
// ESPYRO Base is only read. Run once after its model or livery changes: pnpm bake (ESPYRO_BASE=<folder> if it is not next to this one).
// Coordinates stay those of the STL (mm, nose at x = 0, y up, left wing on +z), so the livery still lines up on parts that move.
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = resolve(process.env.ESPYRO_BASE ?? join(HERE, '../ESPYRO-BASE')), MOTION = join(BASE, 'motionGraph');
const load = (path) => import(pathToFileURL(path).href);
// Everything below uses the Three.js of ESPYRO Base, because hull.js and parts.js do.
const THREE_DIR = realpathSync(join(MOTION, 'node_modules/three'));
const THREE = await load(join(THREE_DIR, 'build/three.module.js'));
const { mergeGeometries, mergeVertices } = await load(join(THREE_DIR, 'examples/jsm/utils/BufferGeometryUtils.js'));
const { GLTFExporter } = await load(join(THREE_DIR, 'examples/jsm/exporters/GLTFExporter.js'));
const { readSoup, cut, rounded, TAIL_X, WING_Z } = await load(join(MOTION, 'lela-3d/hull.js'));
const { PARTS } = await load(join(MOTION, 'lela-3d/parts.js'));

const X = 0, Y = 1, Z = 2;
const fail = (text) => { throw new Error(text); };

// ---- Triangle soups: [a, b, c, isCap], a vertex is [x, y, z, nx, ny, nz] ----
const volume = (soup) => soup.reduce((sum, [a, b, c]) => sum + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
const move = (soup, f) => soup.map(([a, b, c, cap]) => [f(a), f(b), f(c), cap]);
const flip = (soup) => soup.map(([a, b, c, cap]) => [a, c, b, cap].map((v) => (Array.isArray(v) ? [v[0], v[1], v[2], -v[3], -v[4], -v[5]] : v)));
const surface = (soup) => soup.filter((t) => !t[3]);
// hull.js gives a cap the right normal but either winding; here the winding has to agree, for one-sided drawing and for volumes.
const orient = (t) => {
  const [a, b, c] = t, u = [0, 1, 2].map((i) => b[i] - a[i]), w = [0, 1, 2].map((i) => c[i] - a[i]);
  return t[3] && (u[1] * w[2] - u[2] * w[1]) * a[3] + (u[2] * w[0] - u[0] * w[2]) * a[4] + (u[0] * w[1] - u[1] * w[0]) * a[5] < 0 ? [a, c, b, true] : t;
};
const box = (soup, planes) => planes.reduce((s, [axis, c, sign]) => cut(s, axis, c, sign), soup).map(orient);
/** The surface of `soup` with the box of `planes` taken out, plus the walls that the hole leaves. */
function carve(soup, planes) {
  const rest = []; let inner = soup;
  for (const [axis, c, sign] of planes) { rest.push(...surface(cut(inner, axis, c, -sign))); inner = surface(cut(inner, axis, c, sign)); }
  return { rest, walls: flip(box(soup, planes).filter((t) => t[3])) };
}

// The outer skin is the largest connected body of the STL. The cavity and everything in it stay out of the game.
function outerSkin(soup) {
  const ids = new Map(), up = [];
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const id = (v) => { const k = v.slice(0, 3).map((q) => q.toFixed(2)).join(); if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k); };
  const tris = soup.map((t) => t.slice(0, 3).map(id));
  for (const [a, b, c] of tris) { up[find(a)] = find(b); up[find(b)] = find(c); }
  const bodies = Map.groupBy(soup, (_, i) => find(tris[i][0]));
  return [...bodies.values()].sort((a, b) => b.length - a.length)[0];
}

const source = outerSkin(readSoup(readFileSync(join(BASE, 'apps/api/seed-assets/lela-2026.stl'))));
let shell = rounded(source, 2);
const whole = volume(shell);

// ---- Control surfaces ----
// Hinge lines are read off the shape of the wing and tail (about 25 % and 30 % of the chord): the STL has none.
const GAP = 1.5, moving = {};
function hingeCut(name, side, there, back, hingeX, from, to) {
  const planes = (g) => [[Z, side * (from - g), side], [Z, side * (to + g), -side], [X, hingeX - g, 1]];
  const flat = move(shell, there), piece = box(flat, planes(0)), hole = carve(flat, planes(GAP));
  const front = piece.filter((t) => t[3]).flatMap((t) => t.slice(0, 3)).filter((v) => Math.abs(v[X] - hingeX) < 0.01);
  const end = (z) => { const y = front.filter((v) => Math.abs(v[Z] - side * z) < 0.5).map((v) => v[Y]); return back([hingeX, (Math.min(...y) + Math.max(...y)) / 2, side * z, 0, 1, 0]).slice(0, 3); };
  const ends = [end(from), end(to)].sort((a, b) => a[2] - b[2]); // axis toward +z: a positive angle lifts the trailing edge
  shell = move([...hole.rest, ...hole.walls.map((t) => [...t.slice(0, 3), false])], back);
  moving[name] = { soup: move(piece, back), hinge: ends };
}
const SWEEP = 0.035; // the wing tapers, so its hinge line runs forward toward the tip
const sweep = (k) => (v) => [v[0] + k * SWEEP * (Math.abs(v[2]) - 500), ...v.slice(1)];
const DIHEDRAL = 0.654, cos = Math.cos(DIHEDRAL), sin = Math.sin(DIHEDRAL); // of the V-tail
const lay = (s) => ([x, y, z, a, b, c]) => [x, y * cos - s * z * sin, z * cos + s * y * sin, a, b * cos - s * c * sin, c * cos + s * b * sin];
for (const [n, s] of [['L', 1], ['R', -1]]) {
  hingeCut(`ail${n}`, s, sweep(1), sweep(-1), 522.037, 500.037, 930.037);
  hingeCut(`rud${n}`, s, lay(s), lay(-s), 1015.037, 112.037, 384.037);
}

// ---- Payload bay under the centre of gravity ----
const BAY = { x: [395.037, 515.037], z: 36.037, top: 22.037 }, DOOR_IN = -35.337;
const bay = carve(shell, [[X, BAY.x[0], 1], [X, BAY.x[1], -1], [Z, -BAY.z, 1], [Z, BAY.z, -1], [Y, BAY.top, -1]]);
for (const [n, s] of [['L', 1], ['R', -1]]) {
  const soup = box(shell, [[X, BAY.x[0] + 0.8, 1], [X, BAY.x[1] - 0.8, -1], [Z, s * 0.4, s], [Z, s * (BAY.z - 0.8), -s], [Y, DOOR_IN, -1]]);
  moving[`door${n}`] = { soup, hinge: [[BAY.x[0], -37.6, s * (BAY.z - 0.8)], [BAY.x[1], -37.6, s * (BAY.z - 0.8)]] };
}
shell = bay.rest;

// ---- Checks ----
const closed = volume([...shell, ...bay.walls]);
const parts = Object.values(moving).reduce((sum, m) => sum + volume(m.soup), 0);
const bayVolume = (BAY.x[1] - BAY.x[0]) * 2 * BAY.z * (BAY.top + 38.4), doors = volume(moving.doorL.soup) + volume(moving.doorR.soup);
const lost = whole - closed - (parts - doors) - bayVolume; // what remains is the hinge gaps
console.log(`volume: whole ${(whole / 1e3).toFixed(0)} cm3, moving ${(parts / 1e3).toFixed(1)}, bay ${(bayVolume / 1e3).toFixed(0)}, gaps ${(lost / 1e3).toFixed(1)}`);
if (lost < 0 || lost / whole > 0.004) fail('the cuts did not close');

const inside = ([x, y, z], soup) => { // parity along +y
  let n = 0;
  for (const [a, b, c] of soup) {
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(d) < 1e-9) continue;
    const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d, w = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
    if (u >= 0 && w >= 0 && u + w <= 1 && a[1] + u * (b[1] - a[1]) + w * (c[1] - a[1]) > y) n++;
  }
  return n % 2 === 1;
};
if (!inside([200.1, 20, 0.2], [...shell, ...bay.walls]) || inside([455.1, 0, 0.2], [...shell, ...bay.walls])) fail('the inside test is wrong');
const TRAVEL = { ail: [-0.35, 0.35], rud: [-0.4, 0.4], doorL: [-1.75], doorR: [1.75] };
for (const [name, m] of Object.entries(moving)) {
  const [a, b] = m.hinge.map((p) => new THREE.Vector3(...p)), axis = b.clone().sub(a).normalize(), v = new THREE.Vector3();
  const solid = [...shell, ...bay.walls].filter((t) => t.slice(0, 3).some((p) => Math.abs(p[2] - (a.z + b.z) / 2) < 260));
  const points = [...new Map(m.soup.flatMap((t) => t.slice(0, 3)).map((p) => [p.slice(0, 3).map((q) => q.toFixed(1)).join(), p])).values()].filter((_, i) => i % 3 === 0);
  for (const angle of TRAVEL[name] ?? TRAVEL[name.slice(0, 3)]) for (const p of points) {
    v.set(p[0], p[1], p[2]).sub(a);
    if (v.clone().addScaledVector(axis, -v.dot(axis)).length() < 12) continue; // at the hinge itself the edge turns inside the gap
    v.applyAxisAngle(axis, angle).add(a);
    if (inside([v.x + 0.013, v.y, v.z + 0.017], solid)) fail(`${name} runs into the airframe at ${angle} rad, ${v.toArray().map(Math.round)}`);
  }
}

// ---- Model file ----
const geometry = (soup) => {
  const t = soup.flatMap(([a, b, c]) => [a, b, c]), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(t.flatMap((v) => v.slice(0, 3)), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(t.flatMap((v) => { const l = Math.hypot(v[3], v[4], v[5]) || 1; return [v[3] / l, v[4] / l, v[5] / l]; }), 3));
  return mergeVertices(g, 1e-3);
};
// Parts seen from outside, merged into one mesh with a colour per vertex. Printed text is a canvas and stays behind.
function fitting(ids, keep = () => true) {
  const list = [];
  for (const p of PARTS.filter((q) => ids.includes(q.id))) {
    const g = p.build(); if (p.id !== 'prop') g.position.set(...p.home); g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh || o.geometry.type === 'PlaneGeometry' || o.geometry.type === 'RingGeometry' || !keep(o, p)) return;
      const q = o.geometry.parameters, seg = q?.radiusTop !== undefined && Math.max(8, Math.min(36, Math.round(Math.max(q.radiusTop, q.radiusBottom) * 1.6)));
      const geo = (seg ? new THREE.CylinderGeometry(q.radiusTop, q.radiusBottom, q.height, seg) : o.geometry.clone()).applyMatrix4(o.matrixWorld);
      const flat = geo.index ? geo.toNonIndexed() : geo, n = flat.attributes.position.count, { r, g: green, b } = o.material.color;
      flat.deleteAttribute('uv'); flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [r, green, b]).flat(), 3)); list.push(flat);
    });
  }
  return mergeVertices(mergeGeometries(list), 1e-3);
}

const root = new THREE.Group(), plain = new THREE.MeshStandardMaterial();
root.name = 'prigateir';
const add = (name, geo, data = {}) => { const m = new THREE.Mesh(geo, plain); m.name = name; Object.assign(m.userData, data); root.add(m); return m; };
const skin = (soup) => surface(soup), mid = skin(cut(shell, X, TAIL_X, -1));
add('body', geometry(skin(cut(skin(cut(mid, Z, WING_Z, -1)), Z, -WING_Z, 1))));
add('wingL', geometry(skin(cut(mid, Z, WING_Z, 1)))); add('wingR', geometry(skin(cut(mid, Z, -WING_Z, -1))));
add('tail', geometry(skin(cut(shell, X, TAIL_X, 1))));
add('bay', geometry(bay.walls));
for (const [name, m] of Object.entries(moving)) add(name, geometry(m.soup), { hinge: m.hinge });
add('fittings', fitting(['motor', 'pitot', 'gps', 'modem'], (o, p) => p.id !== 'modem' || o.userData.through));
add('prop', fitting(['prop'])).position.set(...PARTS.find((p) => p.id === 'prop').home);
const count = root.children.map((m) => [m.name, m.geometry.index.count / 3]);
console.log('triangles:', count.map((c) => c.join(' ')).join(', '), '=', count.reduce((s, c) => s + c[1], 0));

globalThis.FileReader ??= class { // the only browser API the exporter needs
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend(); }); }
};
const glb = await new GLTFExporter().parseAsync(root, { binary: true });
mkdirSync(join(HERE, 'public/livery'), { recursive: true });
writeFileSync(join(HERE, 'public/prigateir.glb'), Buffer.from(glb));

// ---- Livery: drawn by livery.js of ESPYRO Base in a browser, then reduced to the sizes of the game ----
const { build } = createRequire(join(MOTION, 'package.json'))('esbuild');
const js = (await build({ stdin: { contents: `import { livery } from './livery.js'; window.livery = livery;`, resolveDir: join(MOTION, 'lela-3d') }, bundle: true, format: 'iife', write: false })).outputFiles[0].text;
const sora = readFileSync(join(HERE, 'node_modules/@fontsource/sora/files/sora-latin-600-normal.woff2')).toString('base64');
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face{font-family:Sora;font-weight:600;src:url(data:font/woff2;base64,${sora})}</style>`);
  await page.addScriptTag({ content: js });
  const files = await page.evaluate(async (sizes) => {
    if (!(await document.fonts.load('600 20px Sora')).length) throw new Error('Sora did not load');
    const maps = await window.livery(1), out = [];
    for (const [name, [w, h]] of Object.entries(sizes)) for (const [tag, k] of [['', 1], ['-s', 0.5]]) {
      const c = document.createElement('canvas'); c.width = w * k; c.height = h * k;
      const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(maps[name].image, 0, 0, c.width, c.height);
      out.push([name + tag, c.toDataURL('image/webp', 0.9).split(',')[1]]);
    }
    return out;
  }, { wingL: [768, 2048], wingR: [768, 2048], tail: [1024, 1536], front: [2048, 2048], rear: [2048, 2048] });
  let bytes = 0;
  for (const [name, data] of files) { const b = Buffer.from(data, 'base64'); if (!name.endsWith('-s')) bytes += b.length; writeFileSync(join(HERE, 'public/livery', `${name}.webp`), b); }
  console.log(`prigateir.glb ${(glb.byteLength / 1024).toFixed(0)} kB, livery ${(bytes / 1024).toFixed(0)} kB`);
} finally { await browser.close(); }
