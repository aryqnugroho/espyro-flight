// Turns the team's airframe in ESPYRO Base into the game's aircraft: public/prigateir.glb and public/livery/*.webp.
// ESPYRO Base is only read. Run once after its model or livery changes: pnpm bake (ESPYRO_BASE=<folder> if it is not next to this one).
// Coordinates stay those of the STL (mm, nose at x = 0, y up, left wing on +z), so the livery still lines up on parts that move.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BASE, HERE, MOTION, PARTS, SORA, TAIL_X, WING_Z, X, Y, Z, box, build, carve, clears, cut, fail, geometry, inside, model, move, outerSkin, painted, readSoup, rounded, surface, uncapped, volume } from './airframe.mjs';

// The outer skin is the largest connected body of the STL. The cavity and everything in it stay out of the game.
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
  shell = move([...hole.rest, ...uncapped(hole.walls)], back);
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

if (!inside([200.1, 20, 0.2], [...shell, ...bay.walls]) || inside([455.1, 0, 0.2], [...shell, ...bay.walls])) fail('the inside test is wrong');
const TRAVEL = { ail: [-0.35, 0.35], rud: [-0.4, 0.4], doorL: [-1.75], doorR: [1.75] };
for (const [name, m] of Object.entries(moving)) clears(name, m, TRAVEL[name] ?? TRAVEL[name.slice(0, 3)], [...shell, ...bay.walls]);

// ---- Model file ----
// Parts seen from outside, where parts.js puts them.
const fitting = (ids, keep) => painted(PARTS.filter((q) => ids.includes(q.id)).map((p) => { const g = p.build(); if (p.id !== 'prop') g.position.set(...p.home); g.userData.id = p.id; return g; }), keep);

const { add, file } = model('prigateir');
const skin = (soup) => surface(soup), mid = skin(cut(shell, X, TAIL_X, -1));
add('body', geometry(skin(cut(skin(cut(mid, Z, WING_Z, -1)), Z, -WING_Z, 1))));
add('wingL', geometry(skin(cut(mid, Z, WING_Z, 1)))); add('wingR', geometry(skin(cut(mid, Z, -WING_Z, -1))));
add('tail', geometry(skin(cut(shell, X, TAIL_X, 1))));
add('bay', geometry(bay.walls));
for (const [name, m] of Object.entries(moving)) add(name, geometry(m.soup), { hinge: m.hinge });
add('fittings', fitting(['motor', 'pitot', 'gps', 'modem'], (o, p) => p.userData.id !== 'modem' || o.userData.through));
add('prop', fitting(['prop'])).position.set(...PARTS.find((p) => p.id === 'prop').home);
const glb = await file();
mkdirSync(join(HERE, 'public/livery'), { recursive: true });
writeFileSync(join(HERE, 'public/prigateir.glb'), glb);

// ---- Livery: drawn by livery.js of ESPYRO Base in a browser, then reduced to the sizes of the game ----
const js = (await build({ stdin: { contents: `import { livery } from './livery.js'; window.livery = livery;`, resolveDir: join(MOTION, 'lela-3d') }, bundle: true, format: 'iife', write: false })).outputFiles[0].text;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face{font-family:Sora;font-weight:600;src:url(data:font/woff2;base64,${SORA})}</style>`);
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
