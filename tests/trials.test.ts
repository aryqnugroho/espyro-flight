import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRFRAMES, PRIGATEIR, type FlightModel } from '../src/flight/airframes';
import { Flight, type Controls, type Ground } from '../src/flight/flight';
import { signalAt } from '../src/flight/link';
import { windAt } from '../src/flight/wind';
import { PLANS, better, planFor, clock, tell, type GlidePlan, type RacePlan, type SearchPlan, type Seen, type SurveyPlan } from '../src/missions/missions';
import { CLOSE, GATE, Glide, Race, SAMPLE, Search, Survey, start } from '../src/missions/trials';
import { FIELD, TOUCHDOWN, groundHeight, isWater, setGround, wooded } from '../src/world/terrain';
import { setRiver } from '../src/world/river';

const file = readFileSync('public/map/ground.bin'); setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
setRiver(JSON.parse(readFileSync('public/map/features.json', 'utf8')).river);
const table = readFileSync('public/map/buildings.bin'), houses = new Int16Array(table.buffer.slice(table.byteOffset, table.byteOffset + table.byteLength));
const raci: Ground = { height: groundHeight, water: isWater, wind: (p, above, t, out) => { windAt(p, above, t, true, out); } };
const plan = <T>(kind: string) => PLANS.find((p) => p.kind === kind) as T, race = plan<RacePlan>('race'), survey = plan<SurveyPlan>('survey'), search = plan<SearchPlan>('search'), glide = plan<GlidePlan>('glide');
const turn = (x: number) => Math.atan2(Math.sin(x), Math.cos(x)), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const seen = (f: Flight, tilt = 0.6): Seen => ({ ...{ x: f.position.x, y: f.position.y, z: f.position.z }, heading: f.heading, above: f.above, tilt, attitude: f.attitude });
const begin = (s: RacePlan['start'], model: FlightModel = PRIGATEIR) => { const f = new Flight(raci, model); f.time = 20; f.toAir(new Vector3(s.x, s.y, s.z), s.heading, 26, s.power); return f; };
/** Steers like a player who knows the way: to a place, at a height above the sea. */
const toward = (f: Flight, x: number, z: number, y: number, throttle: number): Controls => { const off = turn(Math.atan2(x - f.position.x, f.position.z - z) - Math.atan2(f.velocity.x, -f.velocity.z)); return { roll: clamp(off * 1.6, -1, 1), pitch: clamp((y - f.position.y) * 0.06 - f.climb, -1, 1), yaw: 0, throttle }; };
const clear = (x: number, z: number) => { let near = Infinity; for (let i = 0; i < houses.length; i += 6) near = Math.min(near, Math.hypot(houses[i] / 5 - x, houses[i + 1] / 5 - z) - Math.hypot(houses[i + 2], houses[i + 3]) / 20); return near; };

/** Full power on the straights, less in the turns, and in along the axis of each gate. */
function fly(m: Race, straight: number, fps = 60, model: FlightModel = PRIGATEIR) {
  const f = begin(race.start, model); let missed = 0;
  for (let t = 0; t < 200 && !m.done && f.phase === 'air'; t += 1 / fps) {
    const g = m.gates[m.next], ahead = (f.position.x - g.x) * g.dx + (f.position.z - g.z) * g.dz, lead = clamp(-ahead * 0.45, 0, 90), x = g.x - g.dx * (lead - 8), z = g.z - g.dz * (lead - 8), off = Math.abs(turn(Math.atan2(x - f.position.x, f.position.z - z) - f.heading));
    f.advance(1 / fps, toward(f, x, z, g.y, off > 0.3 || f.speed > 24 + 14 * straight ? 0.3 : straight)); if (m.track(1 / fps, seen(f))?.cue === 'missed') missed++;
  }
  return { f, missed };
}

const BOTH = Object.values(AIRFRAMES).map((model) => [model.name, model] as const);

describe('gates', () => {
  it.each(BOTH)('can be flown in one go by %s, and three stars ask for more than cruise', (_, model) => {
    for (const [power, stars] of [[0.4, 2], [0.8, 3]]) { const m = new Race(planFor(model.id, 'gerbang') as RacePlan), { missed } = fly(m, power, 60, model); expect(missed).toBe(0); expect(m.done, `${m.next}`).toBe(true); expect(m.result(), clock(m.time)).toMatchObject({ stars }); }
  });
  it('times a run the same at any frame rate, and the ghost holds the whole run', () => {
    const [a, b] = [30, 144].map((fps) => { const m = new Race(race); fly(m, 0.45, fps); return m; }); expect(Math.abs(a.time - b.time)).toBeLessThan(2.5);
    for (const m of [a, b]) { expect(m.splits).toHaveLength(12); expect(m.splits[0]).toBe(0); expect(m.splits.at(-1)).toBeCloseTo(m.time, 6); expect(m.path.length % 7).toBe(0); expect(Math.abs(m.path.length / 7 - m.time / SAMPLE)).toBeLessThan(3); }
  });
  it('counts only what goes through the ring, and compares with the record', () => {
    const at = (m: Race, z: number, x = 0) => m.track(0.1, { x, y: m.gates[0].y, z, heading: 0, above: 50, tilt: 0, attitude: { x: 0, y: 0, z: 0, w: 1 } });
    const wide = new Race(race), g = wide.gates[0]; at(wide, g.z + 3, g.x + GATE + 1); expect(at(wide, g.z - 8, g.x + GATE + 1)).toMatchObject({ cue: 'missed' }); expect(wide.next).toBe(0);
    at(wide, g.z + 3, g.x + GATE + 1); expect(at(wide, g.z + 3, g.x)).toBeNull(); expect(at(wide, g.z - 1, g.x)).toMatchObject({ cue: 'point', say: 'Waktu berjalan.' }); expect(wide.time).toBeCloseTo(0.025, 2);
    const m = new Race(race, { splits: [0, 9], path: [] }), second = m.gates[1], step = (s: number, dt: number) => m.track(dt, { x: second.x + second.dx * s, y: second.y, z: second.z + second.dz * s, heading: 0, above: 50, tilt: 0, attitude: { x: 0, y: 0, z: 0, w: 1 } });
    at(m, m.gates[0].z + 2); at(m, m.gates[0].z - 2); step(-60, 7); step(-1, 0.4); expect(step(1, 0.1)!.say).toMatch(/^1,[45] s lebih cepat dari rekor\.$/);
  });
  it('stands clear of houses and trees', () => { for (const g of new Race(race).gates) for (let s = -60; s <= 60; s += 20) { const x = g.x + g.dx * s, z = g.z + g.dz * s, low = g.y - GATE - groundHeight(x, z); expect(low > 12 || (clear(x, z) > 20 && wooded(x, z) < 0.1), `${g.x}, ${g.z}: ${low.toFixed(0)}`).toBe(true); expect(g.y - GATE).toBeGreaterThan(groundHeight(g.x, g.z)); } });
});

describe('survey', () => {
  const at = (m: Survey, more: Partial<Seen>, i = 0) => { const p = m.place(i); return m.track(0.1, { x: p.x, y: 0, z: p.z, heading: 0, above: 80, tilt: Math.PI / 2, attitude: { x: 0, y: 0, z: 0, w: 1 }, ...more }); };
  it('takes a photograph only from the right height with the gimbal down', () => {
    const m = new Survey(survey); expect(at(m, { above: 20 })).toBeNull(); expect(at(m, { above: 200 })).toBeNull(); expect(at(m, { tilt: 0.9 })).toBeNull(); expect(at(m, {})).toEqual({ cue: 'point' }); expect(at(m, {})).toBeNull(); expect(m.latest).toBe(0); expect(m.label).toBe('Photo 1/12');
    expect(at(m, { tilt: 1.2, above: 140, heading: Math.PI / 2 }, 4)).toEqual({ cue: 'point' }); expect(m.taken[5]).toBe(true); // looking ahead to the east, the picture lies one cell further
  });
  it.each(BOTH)('can be done by %s in three passes with three stars', (_, model) => {
    const m = new Survey(survey), f = begin(survey.start, model), rows = [-1080, -1000, -920]; let row = 0;
    for (let t = 0; t < 200 && !m.done; t += 1 / 60) { const north = row % 2 === 0; if (row < 2 && (north ? f.position.z < 800 : f.position.z > 1200)) row++; const x = rows[row]; f.advance(1 / 60, toward(f, x, f.position.z + (row % 2 === 0 ? -90 : 90), groundHeight(f.position.x, f.position.z) + 85, 0.45)); m.track(1 / 60, seen(f, 1.5)); }
    expect(m.count).toBe(12); expect(m.result().stars).toBe(3);
  });
});

describe('search', () => {
  it('hides the aircraft on open ground with a good signal', () => {
    for (const [x, z] of search.places) { const at = `${x}, ${z}`; for (let a = 0; a < 6.2; a += 0.5) for (const r of [0, 10, 20]) { expect(isWater(x + Math.cos(a) * r, z + Math.sin(a) * r), at).toBe(false); expect(wooded(x + Math.cos(a) * r, z + Math.sin(a) * r), at).toBeLessThan(0.1); } expect(clear(x, z), at).toBeGreaterThan(30); expect(signalAt(new Vector3(x, groundHeight(x, z) + 60, z), FIELD, groundHeight), at).toBeGreaterThan(0.8); }
  });
  it.each(BOTH)('can be found by ear alone in %s: turn until the beacon is loudest and fly there', (_, model) => {
    for (let i = 0; i < search.places.length; i++) {
      const m = new Search(search, () => (i + 0.5) / search.places.length), f = begin(search.start, model); let best = 0, to = 0, t = 0, d = Infinity;
      // Once around while listening, then straight to where it was loudest, and again when it gets no louder.
      for (let mark = 0; t < 280 && d > CLOSE - 50; t += 1 / 60) { const listen = t - mark < 16; if (listen) { if (m.strength > best) { best = m.strength; to = f.heading; } } else if (t - mark > 45) { mark = t; best = 0; } const off = turn(to - f.heading); f.advance(1 / 60, { roll: listen ? 0.9 : clamp(off * 1.6, -1, 1), pitch: clamp((95 - f.position.y) * 0.06 - f.climb, -1, 1), yaw: 0, throttle: 0.55 }); m.track(1 / 60, seen(f)); d = Math.hypot(f.position.x - m.place.x, f.position.z - m.place.z); }
      expect(d, `${search.places[i]}`).toBeLessThan(CLOSE); expect(m.report(null)).toContain('belum terlihat'); expect(m.report(CLOSE + 1)).toContain('terlalu jauh'); expect(m.target).toBeNull(); expect(m.report(d)).toMatchObject({ title: 'FOUND' }); expect(m.result().stars, `${search.places[i]} ${clock(m.time)} ${JSON.stringify(m.limits)}`).toBeGreaterThanOrEqual(2); expect(m.target).toBe(m.place);
    }
  });
});

describe('glide', () => {
  it.each(BOTH)('lets %s reach the strip without a motor, with some height to spare', (_, model) => {
    for (const y of [glide.start.y - 40, glide.start.y]) { const f = begin({ ...glide.start, y }, model); let slowest = 99; for (let t = 0; t < 220 && f.phase === 'air'; t += 1 / 60) { const out = f.position.z > 420 || Math.abs(f.position.x) > 120; f.advance(1 / 60, { ...toward(f, 0, out ? 400 : 0, 0, 0), pitch: 0 }); if (f.phase === 'air') slowest = Math.min(slowest, f.speed / f.stallSpeed); } expect(f.position.z, `from ${y} m`).toBeLessThan(140); expect(slowest).toBeGreaterThan(1); }
  });
  it('gives stars for the place of the touch', () => {
    const land = (x: number, z: number) => { const m = new Glide(glide); m.end({ sink: 1, bank: 0, speed: 16, x, z, slide: 30 }); return m; }; expect(land(1, TOUCHDOWN.z - 12).result()).toMatchObject({ stars: 3 }); expect(land(0, TOUCHDOWN.z - 60).result().stars).toBe(2); expect(land(20, TOUCHDOWN.z).result().stars).toBe(1);
    const crash = new Glide(glide); crash.end(null); expect(crash.done).toBe(false);
  });
});

it('starts every sort of mission and words its record', () => {
  for (const p of PLANS) { const m = start(p, null); expect(m.plan).toBe(p); expect(m.done).toBe(false); expect(m.summary()).toBe(''); }
  expect(clock(83.42)).toBe('1:23,4'); expect(clock(59.99)).toBe('0:59,9'); expect(tell(race, 61)).toBe('1:01,0'); expect(tell(glide, 12.4)).toBe('12 m'); expect(tell(PLANS[0], 2)).toBe('2/3 targets'); expect(better(PLANS[0], 3, 2)).toBe(true); expect(better(race, 90, 80)).toBe(false);
});
