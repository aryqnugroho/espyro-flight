// Turns the airframe of the Fixed Wing division into the second aircraft: public/sadya.glb and public/livery/sadya/*.webp.
// ESPYRO Base is only read. Run once after the model or scripts/livery-sadya.mjs changes: pnpm bake:fw
// The STL has its nose at z = 482 and its middle at x = -15.05. Here it gets the airframe coordinates of the game (mm, nose at x = 0, y up, left wing on +z).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BASE, HERE, PARTS, SORA, THREE, X, Y, Z, box, carve, clears, cut, fail, geometry, inside, model, move, outerSkin, painted, readSoup, surface, uncapped, volume } from './airframe.mjs';
import { MAPS, SIZES, livery } from './livery-sadya.mjs';

const stl = readSoup(readFileSync(join(BASE, 'docs/sumber-internal/FW-2026.stl')));
const turned = move(outerSkin(stl), ([x, y, z, a, b, c]) => [482 - z, y, x + 15.05, -c, b, a]);
// Hull and cavity only meet in the holes of the motor plate. Without its 3 mm they are two bodies; the cavity stays out of the game, and the nose closes with a flat plate.
const NOSE = 3.637; let hull = outerSkin(surface(cut(turned, X, NOSE, 1)));
// The print has slots for carbon strips, 1 mm wide along the wing and 3 mm at the end of the fuselage. They are filled on the real aircraft
// and would only show as thin lines, so both lips of a slot move to its middle and its walls go.
function fill(slot, along, at, normal, height) {
  hull = hull.flatMap((t) => { const v = t.slice(0, 3), hit = v.map(slot); return hit.every(Boolean) ? [] : [[...v.map((p, i) => { if (!hit[i]) return p; const q = [...p]; q[along] = at(p); if (normal && p[4] > 0.5) { q.splice(3, 3, ...normal); q[Y] = height(Math.abs(p[Z])); } return q; }), t[3]]]; });
}
const through = (points) => (z) => { let i = 0; while (i < points.length - 2 && z > points[i + 1][0]) i++; const [[a, p], [b, q]] = [points[i], points[i + 1]]; return p + (q - p) * (z - a) / (b - a); };
// Height of the skin along both slots, half way between the lips, so that no crack stays.
const FRONT = through([[60, 77.26], [541.6, 73.67], [662.7, 72.76], [787.3, 71.81], [912.4, 70.85], [1035, 69.91]]), REAR = through([[60, 74.13], [303.2, 71.88], [547.7, 69.53], [791.3, 67.08], [1035, 64.48]]);
for (const [x, slant, deep, tilt, line] of [[361.3 - 0.1 * 8.375, 0.008375, 62, -9, FRONT], [461, 0.0003, 58, 9.4, REAR]]) {
  const from = (z) => x + slant * Math.abs(z), a = tilt * Math.PI / 180;
  fill((v) => Math.abs(v[Z]) > 59.9 && v[Y] > deep && v[X] > from(v[Z]) - 0.35 && v[X] < from(v[Z]) + 1.35, X, (v) => from(v[Z]) + 0.5, [Math.sin(a), Math.cos(a), 0], line);
}
fill((v) => v[X] > 1002.9 && v[Y] > 20 && v[Y] < 23.4, Y, () => 21.7);
fill((v) => v[X] > 1002.9 && v[X] < 1103.1 && v[Y] > 29 && v[Y] < 47.2 && v[Z] > 1 && v[Z] < 1.6, Z, () => 1.3); // beside the foot of the fin
// hull.js could round the facets, but it also bows the straight panels between two bends of the fuselage. The export is fine enough as it is.
let shell = uncapped(box(hull, [[X, NOSE + 0.2, 1]]));
const whole = volume(shell);
if (Math.abs(whole / 1e6 - 25.7) > 0.2) fail(`the hull has ${(whole / 1e6).toFixed(2)} litres: is the cavity still in it?`);

// ---- Control surfaces: elevator and rudder instead of ruddervators ----
// The STL has no hinge lines. These follow the shape: about 25 % of the chord on wing and tail.
const GAP = 1.5, moving = {}, same = (v) => v;
/** Cuts off what lies inside `planes(0)` as a part that turns around `hinge`, and leaves a gap around it. */
function free(name, planes, hinge, there = same, back = same) {
  const flat = move(shell, there), soup = move(box(flat, planes(0)), back), hole = carve(flat, planes(GAP));
  shell = move([...hole.rest, ...uncapped(hole.walls)], back);
  moving[name] = { soup, hinge };
}
const middle = (hingeX, z, there) => { // height of the hinge: half of the thickness there
  const y = cut(cut(move(shell, there), X, hingeX, 1), Z, z, Math.sign(z)).flatMap((t) => t.slice(0, 3)).filter((v) => Math.abs(v[X] - hingeX) < 0.01 && Math.abs(v[Z] - z) < 0.5).map((v) => v[Y]);
  return (Math.min(...y) + Math.max(...y)) / 2;
};
const SWEEP = 0.0543, sweep = (k) => (v) => [v[0] + k * SWEEP * (Math.abs(v[2]) - 500), ...v.slice(1)]; // the hinge line of a tapered wing runs forward
const AILERON = { x: 504.037, from: 520.037, to: 985.037 };
for (const [n, s] of [['L', 1], ['R', -1]]) {
  const { x, from, to } = AILERON, end = (z) => sweep(-1)([x, middle(x, s * z, sweep(1)), s * z]);
  free(`ail${n}`, (g) => [[Z, s * (from - g), s], [Z, s * (to + g), -s], [X, x - g, 1]], [end(from), end(to)].sort((a, b) => a[2] - b[2]), sweep(1), sweep(-1));
}
// ---- Rudder: everything of the fin behind the end of the fuselage, over its full height ----
// It turns around a round nose of its own thickness, which sits in a hollow of the fin, so nothing opens when it moves.
const ELEVATOR = { x: 1140.037, under: 261.437 }, RUDDER = { x: 1104.437, lip: 1103.637, foot: 48, bend: 1136 };
{
  const under = (x) => (x < RUDDER.bend ? 257.8 + 0.0895 * (x - RUDDER.lip) : 260.7 + 0.1405 * (x - RUDDER.bend)); // just below the stabiliser
  const top = (x) => (x < RUDDER.bend ? under(x) - 1.1 : 259.6 - 0.236 * (x - RUDDER.bend)); // falls away where the elevator comes down
  const lean = (f, k) => (v) => [v[0], v[1] - k * f(v[0]), ...v.slice(2)], split = (soup, x) => [...surface(cut(soup, X, x, 1)), ...surface(cut(soup, X, x, -1))];
  const width = (x, y) => { const z = surface(cut(cut(shell, Y, y, 1), X, x, 1)).flatMap((t) => t.slice(0, 3)).filter((v) => Math.abs(v[X] - x) < 0.01 && Math.abs(v[Y] - y) < 0.01).map((v) => v[Z]); return [Math.min(...z), Math.max(...z)]; };
  /** Half a round column along the edge of the fin: rows of [height, right edge, left edge]. `out` is +1 for the nose, -1 for the hollow. */
  const column = (x, deep, rows, out) => {
    const N = 10, soup = [], point = ([y, a, b], i) => { const t = Math.PI * i / N, m = (a + b) / 2, r = (b - a) / 2; return [x - (r + deep) * Math.sin(t), y, m - r * Math.cos(t), -out * Math.sin(t), 0, -out * Math.cos(t)]; };
    const add = (a, b, c, n) => { const t = [a, b, c].map((v) => [...v.slice(0, 3), ...(n ?? v.slice(3))]), u = [0, 1, 2].map((i) => b[i] - a[i]), w = [0, 1, 2].map((i) => c[i] - a[i]), m = t[0].slice(3).map((_, i) => t[0][3 + i] + t[1][3 + i] + t[2][3 + i]);
      soup.push([...((u[1] * w[2] - u[2] * w[1]) * m[0] + (u[2] * w[0] - u[0] * w[2]) * m[1] + (u[0] * w[1] - u[1] * w[0]) * m[2] < 0 ? [t[0], t[2], t[1]] : t), false]); };
    for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < N; i++) { const [a, b, c, d] = [point(rows[k], i), point(rows[k], i + 1), point(rows[k + 1], i), point(rows[k + 1], i + 1)]; add(a, b, c); add(b, d, c); }
    for (const [row, up] of [[rows[0], -out], [rows.at(-1), out]]) for (let i = 1; i < N; i++) add(point(row, 0), point(row, i), point(row, i + 1), [0, up, 0]);
    return soup;
  };
  const heights = [60, 100, 150, 200, 250], fin = split(shell, RUDDER.bend);
  const rows = (x, low, high) => [[low, 60], ...heights.map((y) => [y, y]), [high, 255]].map(([y, from]) => [y, ...width(x, from + 0.013)]);
  const nose = column(RUDDER.x, 0, rows(RUDDER.x, RUDDER.foot, top(RUDDER.x)), 1), hollow = column(RUDDER.lip, 1, rows(RUDDER.lip, 47, under(RUDDER.lip)), -1);
  const flat = move(box(move(fin, lean(top, 1)), [[X, RUDDER.x, 1], [Z, -12, 1], [Z, 12, -1], [Y, 0, -1]]), lean(top, -1));
  const blade = box(flat, [[Y, RUDDER.foot, 1]]).filter((t) => !(t[3] && t[0][3] < -0.9));
  const hole = carve(move(fin, lean(under, 1)), [[X, RUDDER.lip, 1], [Z, -12, 1], [Z, 12, -1], [Y, 0, -1]]);
  moving.rudder = { soup: [...blade, ...nose], hinge: [[RUDDER.x, 47, 0], [RUDDER.x, 257, 0]] }; // axis upward: a positive angle turns the nose right
  shell = [...move([...hole.rest, ...uncapped(hole.walls.filter((t) => t[0][3] < 0.9))], lean(under, -1)), ...hollow];
}
// ---- Elevator: one piece over the whole span of the stabiliser ----
{
  const y = middle(ELEVATOR.x, 150.037, same);
  free('elevator', (g) => [[X, ELEVATOR.x - g, 1], [Y, ELEVATOR.under - 8, 1]], [[ELEVATOR.x, y, -300], [ELEVATOR.x, y, 300]]);
}

// ---- Payload bay under the centre of gravity (x = 386), with two doors ----
const BAY = { x: [326.037, 446.037], z: 33.037, top: -42.963 }, DOOR_IN = -95.963, FLOOR = -98.9;
const bay = carve(shell, [[X, BAY.x[0], 1], [X, BAY.x[1], -1], [Z, -BAY.z, 1], [Z, BAY.z, -1], [Y, BAY.top, -1]]);
for (const [n, s] of [['L', 1], ['R', -1]]) {
  const soup = box(shell, [[X, BAY.x[0] + 0.8, 1], [X, BAY.x[1] - 0.8, -1], [Z, s * 0.4, s], [Z, s * (BAY.z - 0.8), -s], [Y, DOOR_IN, -1]]);
  moving[`door${n}`] = { soup, hinge: BAY.x.map((x) => [x, FLOOR, s * (BAY.z - 0.8)]) };
}
shell = bay.rest;

// ---- Checks ----
const airframe = [...shell, ...bay.walls], litres = (soup) => volume(soup) / 1e6;
const flaps = ['ailL', 'ailR', 'elevator', 'rudder'].reduce((sum, n) => sum + litres(moving[n].soup), 0), hole = (BAY.x[1] - BAY.x[0]) * 2 * BAY.z * (BAY.top + 102.6) / 1e6;
const lost = whole / 1e6 - litres(airframe) - flaps - hole; // the hinge gaps and the room under the elevator
console.log(`litres: hull ${(whole / 1e6).toFixed(2)}, surfaces ${flaps.toFixed(3)}, bay ${hole.toFixed(3)}, gaps ${lost.toFixed(3)}`);
if (lost < 0 || lost * 1e6 / whole > 0.004) fail('the cuts did not close');
if (!inside([200.1, -20, 0.2], airframe) || inside([386.1, -70, 0.2], airframe)) fail('the inside test is wrong');
const TRAVEL = { ailL: [-0.35, 0.35], ailR: [-0.35, 0.35], elevator: [-0.4, 0.4], rudder: [-0.4, 0.4], doorL: [-1.75], doorR: [1.75] };
for (const [name, m] of Object.entries(moving)) clears(name, m, TRAVEL[name], airframe);
// Elevator and rudder may both go to their ends at the same time.
{
  const at = ({ soup, hinge: [a, b] }, angle) => { const o = new THREE.Vector3(...a), axis = new THREE.Vector3(...b).sub(o).normalize(), v = new THREE.Vector3(); return move(soup, (p) => { v.set(p[0], p[1], p[2]).sub(o).applyAxisAngle(axis, angle).add(o); return [v.x, v.y, v.z, ...p.slice(3)]; }); };
  for (const e of [-0.4, 0, 0.4]) { const elevator = at(moving.elevator, e); for (const r of [-0.4, 0, 0.4]) for (const p of at(moving.rudder, r).flatMap((t) => t.slice(0, 3))) if (inside([p[0] + 0.013, p[1] + 0.8, p[2] + 0.017], elevator)) fail(`the rudder meets the elevator at ${e}, ${r}: ${p.slice(0, 3).map(Math.round)}`); }
}

// ---- Model file ----
const find = (id) => PARTS.find((p) => p.id === id).build(), AXIS = -26.5; // height of the motor plate
const dark = new THREE.MeshStandardMaterial({ color: '#23282f' }), black = new THREE.MeshStandardMaterial({ color: '#15181c' });
/** The outrunner of parts.js, turned so that it pulls, in the black of the T-Motor AT4125. */
const motor = find('motor'); motor.traverse((o) => { if (o.isMesh && o.material.color.getHexString() === '1d6fd1') o.material = dark; }); motor.rotation.y = Math.PI; motor.position.set(NOSE - 21.5, AXIS, 0);
const propeller = find('prop'); propeller.children.at(-1).rotation.y = Math.PI; propeller.children.at(-1).position.x *= -1; // only the nut turns round: with the same blades it spins the other way and blows backward
/** Two antennas behind the wing, as on the owner's photograph. */
const antennas = new THREE.Group();
for (const s of [-1, 1]) { const rod = (r, h, y) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), black); o.position.set(652 + 9 * s, y, 13 * s); antennas.add(o); }; rod(6.5, 8, 50); rod(4.6, 66, 86); }

const { add, file } = model('sadya');
const ROOT = 61.037, TAIL = 985.037, mid = surface(cut(shell, X, TAIL, -1));
add('body', geometry(surface(cut(surface(cut(mid, Z, ROOT, -1)), Z, -ROOT, 1))));
add('wingL', geometry(surface(cut(mid, Z, ROOT, 1)))); add('wingR', geometry(surface(cut(mid, Z, -ROOT, -1))));
add('tail', geometry(surface(cut(shell, X, TAIL, 1))));
add('bay', geometry(bay.walls));
for (const [name, m] of Object.entries(moving)) add(name, geometry(m.soup), { hinge: m.hinge });
add('fittings', painted([motor, antennas]));
add('prop', painted([propeller])).position.set(NOSE - 56.5, AXIS, 0);
const glb = await file();
writeFileSync(join(HERE, 'public/sadya.glb'), glb);

// ---- Livery ----
const png = (name) => `data:image/png;base64,${readFileSync(join(HERE, 'public/brand', name)).toString('base64')}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face{font-family:Sora;font-weight:600;src:url(data:font/woff2;base64,${SORA})}</style>`);
  const files = await page.evaluate(`(${livery})(${JSON.stringify({ MAPS, SIZES, word: png('typograph.png'), mark: png('logo-full.png') })})`);
  const to = join(HERE, 'public/livery/sadya'); mkdirSync(to, { recursive: true }); let bytes = 0;
  for (const [name, data] of files) { const b = Buffer.from(data, 'base64'); if (!name.endsWith('-s')) bytes += b.length; writeFileSync(join(to, `${name}.webp`), b); }
  console.log(`sadya.glb ${(glb.byteLength / 1024).toFixed(0)} kB, livery ${(bytes / 1024).toFixed(0)} kB`);
} finally { await browser.close(); }
