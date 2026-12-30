import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRFRAMES, PRIGATEIR, SADYA, type FlightModel } from '../src/flight/airframes';
import { Flight, RAIL, type Controls } from '../src/flight/flight';
import { windAt } from '../src/flight/wind';
import { readFileSync } from 'node:fs';
import { FIELD, MAP, TOUCHDOWN, gridX, gridZ, gridHeight, groundHeight, isWater, setGround, wooded } from '../src/world/terrain';
import { setRiver } from '../src/world/river';

const file = readFileSync('public/map/ground.bin'); setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
setRiver(JSON.parse(readFileSync('public/map/features.json', 'utf8')).river);

const neutral: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.45 };
const sky = { height: () => 0 }, land = { height: () => 5 }, KMH = 3.6, DEG = Math.PI / 180;
function flying(o: { assisted?: boolean; speed?: number; height?: number; model?: FlightModel } = {}) {
  const f = new Flight(sky, o.model); f.assisted = o.assisted ?? true; f.toAir(new Vector3(0, o.height ?? 300, 0), 0, o.speed ?? 25, 0.45); return f;
}
const run = (f: Flight, seconds: number, c: Partial<Controls> = {}, each?: () => void) => { for (let i = 0; i < seconds * 120; i++) { f.step({ ...neutral, ...c }); each?.(); } return f; };

describe('assisted flight', () => {
  it('records the struck wing and impact velocity before stopping, then resets', () => {
    for (const side of [-1, 1]) {
      const f = new Flight(land);
      f.toAir(new Vector3(0, 5.6, 0), 0, 23, 0);
      f.attitude.setFromAxisAngle(new Vector3(0, 0, -1), side * 0.9);
      f.velocity.y = -4;
      f.step(neutral);
      expect(f.impact?.part).toBe(side > 0 ? 'wingR' : 'wingL');
      expect(f.impact!.velocity.length()).toBeGreaterThan(22);
      expect(f.velocity.length()).toBe(0);
      f.toLauncher(new Vector3(0, 6, 0));
      expect(f.impact).toBeNull();
    }
  });
  it('holds height and heading with free controls', () => {
    const f = run(flying(), 30);
    expect(Math.abs(f.position.y - 300)).toBeLessThan(6); expect(Math.abs(f.heading)).toBeLessThan(0.01); expect(Math.abs(f.bank)).toBeLessThan(0.01);
  });
  it('cruises near 108 km/h at about half throttle and tops out near 149 km/h', () => {
    const cruise = run(flying(), 60, { throttle: 0.48 }).speed * KMH, top = run(flying(), 60, { throttle: 1 }).speed * KMH;
    expect(cruise).toBeGreaterThan(98); expect(cruise).toBeLessThan(118); expect(top).toBeGreaterThan(144); expect(top).toBeLessThan(154);
  });
  it('turns to the side of the stick without slipping or sinking, then levels itself', () => {
    const f = run(flying(), 4, { roll: 1 });
    expect(f.bank / DEG).toBeGreaterThan(48); expect(f.heading).toBeGreaterThan(0.8); expect(Math.abs(f.position.y - 300)).toBeLessThan(8);
    run(f, 2); expect(Math.abs(f.bank / DEG)).toBeLessThan(1.5);
    expect(run(flying(), 2, { roll: -1 }).heading).toBeLessThan(-0.2);
  });
  it('climbs and descends with the stick', () => {
    expect(run(flying(), 5, { pitch: 1, throttle: 1 }).position.y).toBeGreaterThan(330); expect(run(flying(), 5, { pitch: -1 }).position.y).toBeLessThan(270);
  });
  it('yaws to the side of the pedals', () => { expect(run(flying(), 3, { yaw: 1 }).heading).toBeGreaterThan(0.05); expect(run(flying(), 3, { yaw: -1 }).heading).toBeLessThan(-0.05); });
  it('does not stall, whatever the pilot does', () => {
    for (const c of [{ pitch: 1, throttle: 0 }, { pitch: 1, roll: 1, throttle: 0 }, { throttle: 0 }]) {
      const f = flying({ height: 900 }); let slowest = 99, steepest = 0;
      run(f, 40, c, () => { slowest = Math.min(slowest, f.speed); steepest = Math.max(steepest, f.alpha); });
      expect(slowest, JSON.stringify(c)).toBeGreaterThan(f.stallSpeed); expect(steepest).toBeLessThan(0.167); expect(f.phase).toBe('air');
    }
  });
});

describe('manual flight', () => {
  it('stalls with the nose held up and recovers when released', () => {
    expect(new Flight(land).stallSpeed).toBeCloseTo(11);
    const f = flying({ assisted: false, height: 900 }); let alpha = 0;
    run(f, 12, { pitch: 0.35, throttle: 0 }, () => { alpha = Math.max(alpha, f.alpha); });
    expect(alpha).toBeGreaterThan(0.17);
    run(f, 1.2, { pitch: -0.7, throttle: 1 }); run(f, 6, { throttle: 0.8 });
    expect(f.alpha).toBeLessThan(0.16); expect(f.speed).toBeGreaterThan(f.stallSpeed);
  });
  it('rolls all the way round', () => { const f = flying({ assisted: false }); let upside = false; run(f, 3, { roll: 1 }, () => { if (Math.abs(f.bank) > 2.9) upside = true; }); expect(upside).toBe(true); });
});

describe('launcher', () => {
  it('waits for the release, then leaves the rail above the stall and climbs away hands off', () => {
    const f = new Flight(sky), at = new Vector3(0, 1.05, 0); f.toLauncher(at);
    run(f, 1, { throttle: 1 }); expect(f.position.distanceTo(at)).toBe(0);
    f.launch(); let slowest = 99, lowest = 99, left = 0, t = 0;
    run(f, 6, { throttle: 1 }, () => { t += 1 / 120; if (f.phase === 'air') { left ||= t; slowest = Math.min(slowest, f.speed); lowest = Math.min(lowest, f.position.y); } });
    expect(left).toBeLessThan(0.6); expect(slowest).toBeGreaterThan(f.stallSpeed); expect(lowest).toBeGreaterThan(at.y + Math.sin(RAIL.angle) * 3); expect(f.position.y).toBeGreaterThan(15); expect(f.position.z).toBeLessThan(-60);
  });
});

describe('landing on the strip', () => {
  const place = { height: groundHeight, water: isWater };
  const approach = (o: Partial<{ away: number; x: number }> = {}) => { const f = new Flight(place), away = o.away ?? 450; f.toAir(new Vector3(o.x ?? 0, FIELD.height + away * TOUCHDOWN.slope, TOUCHDOWN.z + away), 0, 20, 0.2); return f; };
  it('lands on the strip from the glide path with the throttle closed and hands off', () => {
    const f = run(approach(), 60, { throttle: 0 });
    expect(f.phase).toBe('stopped'); expect(f.landing!.sink).toBeLessThan(2); expect(Math.abs(f.position.z - FIELD.z)).toBeLessThan(FIELD.length / 2); expect(f.landing!.slide).toBeLessThan(60);
    expect(f.position.y - FIELD.height).toBeCloseTo(0.11, 1);
  });
  it('ends in the water of a pond', () => { const f = new Flight({ height: () => 5, water: () => true }); f.toAir(new Vector3(0, 9, 0), 0, 20, 0); expect(run(f, 20, { throttle: 0 }).crash).toBe('water'); });
  it('tells water, a wing first and a dive apart', () => {
    const sea = new Flight(place); sea.toAir(new Vector3(4300, 15, -3300), 0.7, 20, 0); expect(run(sea, 30, { throttle: 0 }).crash).toBe('water');
    const wing = new Flight(land); wing.assisted = false; wing.toAir(new Vector3(0, 11, 0), 0, 22, 0.4); expect(run(wing, 6, { roll: 0.35 }).crash).toBe('bank');
    const dive = new Flight(land); dive.assisted = false; dive.toAir(new Vector3(0, 65, 0), 0, 22, 0.4); run(dive, 0.7, { pitch: -1 }); expect(run(dive, 8).crash).toBe('nose');
  });
});

describe('SADYA NADYANTARA', () => {
  const model = SADYA, launched = (assisted: boolean) => { const f = new Flight(sky, model); f.assisted = assisted; f.toLauncher(new Vector3(0, 1.07, 0)); f.launch(); return f; };
  it('has the mass, stall and speeds of the team, and is lighter and slower to stall without its payload', () => {
    const f = flying({ model }); expect(f.mass).toBe(5.183); expect(f.stallSpeed).toBeCloseTo(13); f.mass -= 0.5; expect(f.stallSpeed).toBeCloseTo(12.36, 1);
    const top = run(flying({ model }), 60, { throttle: 1 }).speed * KMH; expect(top).toBeGreaterThan(127); expect(top).toBeLessThan(135);
    expect(run(flying({ model }), 60, { throttle: model.cruisePower }).speed).toBeCloseTo(26, 0);
  });
  it('holds height and heading in FBWA at any throttle, and never stalls there', () => {
    for (const throttle of [0.35, 1]) { const f = run(flying({ model }), 30, { throttle }); expect(Math.abs(f.position.y - 300)).toBeLessThan(6); expect(Math.abs(f.heading)).toBeLessThan(0.02); expect(Math.abs(f.bank)).toBeLessThan(0.02); }
    for (const c of [{ pitch: 1, throttle: 0 }, { pitch: 1, roll: 1, throttle: 0 }]) { const f = flying({ model, height: 900 }); let slowest = 99, steepest = 0; run(f, 40, c, () => { slowest = Math.min(slowest, f.speed); steepest = Math.max(steepest, f.alpha); }); expect(slowest).toBeGreaterThan(f.stallSpeed); expect(steepest).toBeLessThan(model.stall); }
  });
  it('leaves the rail above the stall; the motor in front pulls it left in Manual but not in FBWA', () => {
    for (const assisted of [true, false]) {
      const f = launched(assisted); let slowest = 99, lowest = 99; run(f, 3, { throttle: 1 }, () => { if (f.phase === 'air') { slowest = Math.min(slowest, f.speed); lowest = Math.min(lowest, f.position.y); } });
      expect(slowest).toBeGreaterThan(1.15 * f.stallSpeed); expect(lowest).toBeGreaterThan(1.3); expect(f.phase).toBe('air');
      if (assisted) { expect(Math.abs(f.bank / DEG)).toBeLessThan(1); expect(Math.abs(f.heading / DEG)).toBeLessThan(1); } else { expect(f.bank / DEG).toBeLessThan(-8); expect(f.bank / DEG).toBeGreaterThan(-35); expect(f.heading).toBeLessThan(-0.05); }
    }
    const idle = run(flying({ model, assisted: false }), 3, { throttle: 0 }); expect(Math.abs(idle.bank / DEG)).toBeLessThan(2);
  });
  it('rolls and pitches more heavily than PRIGATEIR', () => {
    const time = (m: FlightModel) => { const f = flying({ assisted: false, model: m }); let t = 0; run(f, 3, { roll: 1 }, () => { if (Math.abs(f.bank) < Math.PI / 2 && !t) return; t ||= f.time; }); return t; }; expect(time(SADYA)).toBeGreaterThan(1.25 * time(PRIGATEIR));
    const nose = (m: FlightModel) => { const f = run(flying({ assisted: false, model: m }), 0.8, { pitch: 1 }); return Math.asin(new Vector3(0, 0, -1).applyQuaternion(f.attitude).y); }; expect(nose(SADYA)).toBeLessThan(0.85 * nose(PRIGATEIR));
  });
  it('has the whole elevator and the whole rudder at once, where a V-tail has to share', () => {
    const gained = (m: FlightModel, yaw: number) => { const f = run(flying({ assisted: false, model: m }), 1, { pitch: 1, yaw }); return Math.asin(new Vector3(0, 0, -1).applyQuaternion(f.attitude).y); };
    expect(gained(SADYA, 1) / gained(SADYA, 0)).toBeGreaterThan(0.95); expect(gained(PRIGATEIR, 1) / gained(PRIGATEIR, 0)).toBeLessThan(0.85);
  });
  it('turns against the ailerons first in Manual, so the rudder has work to do', () => { const f = run(flying({ model, assisted: false }), 0.25, { roll: 1, throttle: 0.3 }); expect(f.bank).toBeGreaterThan(0.1); expect(f.heading).toBeLessThan(0); });
  it('takes longer than PRIGATEIR to come out of a stall, but does come out', () => {
    const out = (m: FlightModel) => { const f = flying({ model: m, assisted: false, speed: 20, height: 900 }); run(f, 9, { pitch: 0.45, throttle: 0 }); expect(f.stalled || f.alpha > 0.1).toBe(true); let t = 0, done = 0; run(f, 12, { pitch: -0.35, throttle: 0.6 }, () => { t += 1 / 120; if (!done && f.alpha < m.stall - 0.03 && f.speed > 1.2 * f.stallSpeed) done = t; }); return done; };
    const [quick, slow] = [out(PRIGATEIR), out(SADYA)]; expect(quick).toBeGreaterThan(0); expect(slow).toBeGreaterThan(1.5 * quick); expect(slow).toBeLessThan(6);
  });
  it('lands on the strip from the glide path and lies flat on its belly', () => {
    const f = new Flight({ height: groundHeight, water: isWater }, model); f.toAir(new Vector3(0, FIELD.height + 450 * TOUCHDOWN.slope, TOUCHDOWN.z + 450), 0, 22, 0.2); run(f, 60, { throttle: 0 });
    expect(f.phase).toBe('stopped'); expect(f.landing!.sink).toBeLessThan(2); expect(Math.abs(f.position.z - FIELD.z)).toBeLessThan(FIELD.length / 2); expect(f.position.y - FIELD.height).toBeCloseTo(0.112, 2); expect(Math.abs(new Vector3(0, 0, -1).applyQuaternion(f.attitude).y)).toBeLessThan(0.02);
  });
  it('changes places with PRIGATEIR on the launcher', () => {
    const f = new Flight(sky); for (const m of [SADYA, PRIGATEIR]) { f.change(m); f.toLauncher(new Vector3(0, 1.07, 0)); expect([f.mass, f.battery.percent, f.battery.remaining]).toEqual([m.mass, 100, m.endurance]); }
    expect(Object.keys(AIRFRAMES)).toEqual(['prigateir', 'sadya']);
  });
});

it('PRIGATEIR flies exactly as it did when it was the only aircraft', () => {
  const windy = { height: groundHeight, water: isWater, wind: (p: Vector3, a: number, t: number, o: Vector3) => { windAt(p, a, t, true, o); } };
  const f = new Flight(windy); f.toAir(new Vector3(0, 900, 0), 0.4, 25, 0.45);
  for (let i = 0; i <= 10740; i++) { const t = i / 120; f.step({ roll: Math.sin(t * 0.9) * Math.cos(t * 0.23), pitch: 0.6 * Math.sin(t * 0.6 + 1), yaw: 0.7 * Math.sin(t * 1.3), throttle: 0.5 + 0.5 * Math.sin(t * 0.31) }); }
  const [x, y, z] = f.position.toArray(); expect(x).toBeCloseTo(2115.39397, 3); expect(y).toBeCloseTo(916.30612, 3); expect(z).toBeCloseTo(820.76628, 3); // recorded before its numbers moved to airframes.ts
});

describe('time', () => {
  it('flies the same path at 30 and at 144 frames per second', () => {
    const fly = (fps: number) => { const f = flying(); for (let i = 0; i < fps * 8; i++) f.advance(1 / fps, { ...neutral, roll: i < fps * 3 ? 0.6 : -0.3 }); return f.position; };
    expect(fly(30).distanceTo(fly(144))).toBeLessThan(2);
  });
});

describe('map of Raci', () => {
  it('has a level airfield, land around it and the strait in the north-east', () => {
    for (let z = -100; z <= 100; z += 25) for (const x of [-50, 0, 50]) expect(groundHeight(x, FIELD.z + z)).toBeCloseTo(FIELD.height, 1);
    expect(groundHeight(MAP.x1 - 100, MAP.z0 + 100)).toBeLessThan(0); expect(isWater(MAP.x1 - 100, MAP.z0 + 100)).toBe(true);
    let top = 0; for (let i = 0; i < 201 * 201; i++) top = Math.max(top, gridHeight(i % 201, Math.floor(i / 201))); expect(top).toBeGreaterThan(40); expect(top).toBeLessThan(80);
  });
  it('reads the same height as the grid it draws, and stays defined outside', () => { expect(groundHeight(gridX(80), gridZ(70))).toBeCloseTo(gridHeight(80, 70), 3); expect(groundHeight(9000, 9000)).toBeGreaterThan(0); expect(wooded(9000, 0)).toBe(0); });
});
