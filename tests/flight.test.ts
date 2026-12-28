import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Flight, RAIL, type Controls } from '../src/flight/flight';
import { readFileSync } from 'node:fs';
import { FIELD, HALF, TOUCHDOWN, gridAt, gridHeight, groundHeight, isWater, setGround, wooded } from '../src/world/terrain';

const file = readFileSync('public/map/ground.bin'); setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

const neutral: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.45 };
const sky = { height: () => 0 }, land = { height: () => 5 }, KMH = 3.6, DEG = Math.PI / 180;
function flying(o: { assisted?: boolean; speed?: number; height?: number } = {}) {
  const f = new Flight(sky); f.assisted = o.assisted ?? true; f.toAir(new Vector3(0, o.height ?? 300, 0), 0, o.speed ?? 25, 0.45); return f;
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

describe('time', () => {
  it('flies the same path at 30 and at 144 frames per second', () => {
    const fly = (fps: number) => { const f = flying(); for (let i = 0; i < fps * 8; i++) f.advance(1 / fps, { ...neutral, roll: i < fps * 3 ? 0.6 : -0.3 }); return f.position; };
    expect(fly(30).distanceTo(fly(144))).toBeLessThan(2);
  });
});

describe('map of Raci', () => {
  it('has a level airfield, land around it and the strait in the north-east', () => {
    for (let z = -100; z <= 100; z += 25) for (const x of [-50, 0, 50]) expect(groundHeight(x, FIELD.z + z)).toBeCloseTo(FIELD.height, 1);
    expect(groundHeight(HALF - 100, -HALF + 100)).toBeLessThan(0); expect(isWater(HALF - 100, -HALF + 100)).toBe(true);
    let top = 0; for (let i = 0; i < 201 * 201; i++) top = Math.max(top, gridHeight(i % 201, Math.floor(i / 201))); expect(top).toBeGreaterThan(40); expect(top).toBeLessThan(80);
  });
  it('reads the same height as the grid it draws, and stays defined outside', () => { expect(groundHeight(gridAt(80), gridAt(70))).toBeCloseTo(gridHeight(80, 70), 3); expect(groundHeight(9000, 9000)).toBeGreaterThan(0); expect(wooded(9000, 0)).toBe(0); });
});
