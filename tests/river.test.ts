import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRFRAMES, type FlightModel } from '../src/flight/airframes';
import { Autopilot, ALT_DEFAULT, MAX_COMMANDS, validatePlan, type AutoCommand } from '../src/flight/auto';
import { Flight, type Controls, type Ground } from '../src/flight/flight';
import { WEAK, signalAt } from '../src/flight/link';
import { edge, windAt } from '../src/flight/wind';
import { Mapping, riverTrack } from '../src/missions/mapping';
import { PLANS, planFor, type RiverPlan, type Seen } from '../src/missions/missions';
import { start } from '../src/missions/trials';
import { Quality, fitting } from '../src/quality';
import { deckHeight } from '../src/world/bridges';
import { BANK, riverLength, riverNear, riverPoint, setRiver } from '../src/world/river';
import { ON_RAIL } from '../src/world/airfield';
import { FIELD, bedHeight, groundHeight, isWater, setGround } from '../src/world/terrain';

const file = readFileSync('public/map/ground.bin'); setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const features = JSON.parse(readFileSync('public/map/features.json', 'utf8')); setRiver(features.river);
const table = readFileSync('public/map/buildings.bin'), houses = new Int16Array(table.buffer.slice(table.byteOffset, table.byteOffset + table.byteLength));
const raci: Ground = { height: groundHeight, water: isWater, wind: (p, above, t, out) => { windAt(p, above, t, true, out); } };
const plan = PLANS.find((p) => p.kind === 'river') as RiverPlan, BOTH = Object.values(AIRFRAMES).map((model) => [model.name, model] as const);
const turn = (x: number) => Math.atan2(Math.sin(x), Math.cos(x)), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const seen = (f: Flight, tilt = Math.PI / 2): Seen => ({ x: f.position.x, y: f.position.y, z: f.position.z, heading: f.heading, above: f.above, tilt, attitude: f.attitude });
const toward = (f: Flight, x: number, z: number, y: number, throttle: number): Controls => { const off = turn(Math.atan2(x - f.position.x, f.position.z - z) - Math.atan2(f.velocity.x, -f.velocity.z)); return { roll: clamp(off * 1.6, -1, 1), pitch: clamp((y - f.position.y) * 0.06 - f.climb, -1, 1), yaw: 0, throttle }; };

describe('Sungai Welang', () => {
  it('flows north to the sea and never uphill', () => {
    const { river } = features; expect(riverLength()).toBeGreaterThan(12000); expect(river.at(-1)[1]).toBeLessThan(river[0][1]);
    for (let i = 1; i < river.length; i++) expect(river[i][3]).toBeLessThanOrEqual(river[i - 1][3] + 1e-6);
  });
  it('is water between its banks and land beside them', () => {
    for (let a = plan.from; a < plan.to; a += 50) {
      const m = riverPoint(a), side = riverPoint(a, m.half + BANK + 6), r = riverNear(m.x, m.z)!;
      expect(isWater(m.x, m.z)).toBe(true); expect(groundHeight(m.x, m.z)).toBeCloseTo(r.level, 1); expect(bedHeight(m.x, m.z)).toBeLessThan(r.level - 0.5);
      expect(isWater(side.x, side.z)).toBe(false); expect(groundHeight(side.x, side.z)).toBeGreaterThan(m.level);
    }
    expect(riverNear(0, 0)).toBeNull();
  });
  it('has no house in its bed', () => { for (let i = 0; i < houses.length; i += 6) expect(riverNear(houses[i] / 5, houses[i + 1] / 5)?.out ?? 9).toBeGreaterThan(0); });
  it('lies below its bridges', () => { for (const a of [6000, 6525]) { const p = riverPoint(a); expect(deckHeight(p.x, p.z)).toBeGreaterThan(p.level + 2); } });
  it('is within reach of the radio, and the air there is calm', () => {
    for (let a = plan.from; a < plan.to; a += 100) { const p = riverPoint(a); expect(edge(p.x, p.z)).toBe(0); expect(signalAt(new Vector3(p.x, p.level + 90, p.z), FIELD, groundHeight), `at ${a} m`).toBeGreaterThan(WEAK); }
  });
});

/** Follows the smoothed line like a player who knows the way, and then goes to what is left. */
function map(model: FlightModel, high: number, throttle: number, fps = 60) {
  const m = new Mapping(plan), track = riverTrack(plan), f = new Flight(raci, model), s = plan.start; f.time = 20; f.toAir(new Vector3(s.x, s.y, s.z), s.heading, 26, s.power); let next = 0;
  for (let t = 0; t < 900 && !m.done && f.phase === 'air'; t += 1 / fps) {
    while (next < track.length && Math.hypot(track[next].x - f.position.x, track[next].z - f.position.z) < 55) next++;
    const to = track[next] ?? m.target!; f.advance(1 / fps, toward(f, to.x, to.z, groundHeight(f.position.x, f.position.z) + high, throttle)); m.track(1 / fps, seen(f));
  }
  return { m, f };
}
describe('river mapping', () => {
  it('needs the right height and the gimbal down', () => {
    const p = riverPoint(3190), at = (more: Partial<Seen>) => ({ x: p.x, y: p.level + 90, z: p.z, heading: 0, above: 90, tilt: Math.PI / 2, attitude: { x: 0, y: 0, z: 0, w: 1 }, ...more }), m = new Mapping(plan);
    expect(m.track(0.1, at({ above: 20 }))).toBeNull(); expect(m.track(0.1, at({ above: 200 }))).toBeNull(); expect(m.track(0.1, at({ tilt: 0.9 }))).toBeNull(); expect(m.photos).toBe(0);
    expect(m.track(0.1, at({}))).toMatchObject({ photo: true }); expect(m.track(5, at({}))).toBeNull(); expect(m.photos).toBe(1); expect(m.covered).toBeGreaterThan(0.01); expect(m.done).toBe(false);
  });
  it('counts only what the picture shows', () => {
    const p = riverPoint(6400), m = new Mapping(plan); m.track(0.1, { x: p.x, y: p.level + 100, z: p.z, heading: 0, above: 100, tilt: Math.PI / 2, attitude: { x: 0, y: 0, z: 0, w: 1 } });
    for (const s of m.samples) if (s.seen) { expect(Math.abs(s.x - p.x)).toBeLessThan(80); expect(Math.abs(s.z - p.z)).toBeLessThan(60); }
    const wide = new Mapping(plan); wide.track(0.1, { x: p.x + 74, y: p.level + 100, z: p.z, heading: 0, above: 100, tilt: Math.PI / 2, attitude: { x: 0, y: 0, z: 0, w: 1 } }); expect(wide.covered).toBeLessThan(m.covered);
  });
  it.each(BOTH)('can be done by %s with three stars', (_, model) => {
    const { m, f } = map(model, 120, 0.5), { gold } = planFor(model.id, 'sungai') as RiverPlan; if (process.env.TIMES) for (const [h, p] of [[80, 0.45], [100, 0.5], [120, 0.5], [130, 0.6], [135, 0.8]]) { const r = map(model, h, p); process.stderr.write(`${model.name} ${h} m ${p}: ${r.m.time.toFixed(0)} s, ${r.m.photos} photos, ${r.m.count}, ${r.f.phase}\n`); }
    expect(f.phase).toBe('air'); expect(m.done).toBe(true); expect(start(planFor(model.id, 'sungai')!, null)).toBeInstanceOf(Mapping); expect(m.time).toBeLessThan(gold); expect(m.photos).toBeLessThan(90);
  });
  it.each(BOTH)('can be flown from the launcher and back by the autopilot of %s', (_, model) => {
    const commands: AutoCommand[] = [{ kind: 'takeoff', alt: ALT_DEFAULT }, ...riverTrack(plan).map(({ x, z }): AutoCommand => ({ kind: 'waypoint', x, z, alt: ALT_DEFAULT })), { kind: 'land' }]; expect(commands.length).toBeLessThan(MAX_COMMANDS); expect(validatePlan(commands, FIELD, groundHeight)).toEqual([]);
    const f = new Flight(raci, model), ap = new Autopilot(raci), m = new Mapping(plan); f.time = 20; f.toLauncher(ON_RAIL); f.launch(); ap.start(commands, f, false); let home = false;
    for (let i = 0; i < 900 * 120 && f.phase !== 'stopped' && f.phase !== 'crashed'; i++) { f.step(ap.step(f, 0, true).controls); if (i % 4 === 0 && f.phase === 'air') m.track(4 / 120, seen(f)); if (!home && f.battery.needsReturn(f)) { home = true; if (process.env.TIMES) process.stderr.write(`battery home at ${(i / 120).toFixed(0)} s\n`); } }
    if (process.env.TIMES) process.stderr.write(`AUTO ${model.name}: ${f.time.toFixed(0)} s, ${m.count} cells, ${m.photos} photos, ${f.battery.percent}%, ${f.phase} ${f.crash}\n`);
    expect(f.phase).toBe('stopped'); expect(m.count).toBeGreaterThanOrEqual(16); expect(f.battery.remaining).toBeGreaterThan(0);
  });
});
it('starts a weak graphics card with fewer effects', () => { expect([5, 11, 20, 60].map((ms) => fitting(ms, 3))).toEqual([3, 2, 1, 0]); expect(fitting(5, 2)).toBe(2); });
it('takes back the effects before the sharpness', () => {
  const q = new Quality(2), slow = (n: number) => { let changed = 0; for (let i = 0; i < n; i++) if (q.feed(30)) changed++; return changed; };
  const mixed = new Quality(1); for (let i = 0; i < 90; i++) mixed.feed(i % 3 ? 16.7 : 33.3); expect(mixed.power).toBe(0); const pal = new Quality(1); for (let i = 0; i < 90; i++) pal.feed(20); expect(pal.power).toBe(1); // 44 pictures a second are too few, but a screen of 50 Hz is fine
  expect(slow(90)).toBe(1); expect([q.power, q.scale]).toEqual([1, 1]); slow(90); expect([q.power, q.scale]).toEqual([0, 1]); slow(90); expect(q.power).toBe(0); expect(q.scale).toBeLessThan(1);
});
