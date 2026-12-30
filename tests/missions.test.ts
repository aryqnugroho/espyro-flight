import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Bay } from '../src/aircraft/bay';
import { Fall } from '../src/flight/drop';
import { Flight, type Ground } from '../src/flight/flight';
import { signalAt } from '../src/flight/link';
import { windAt } from '../src/flight/wind';
import { Delivery, FAR, PLANS as ALL, RING, SEEN } from '../src/missions/missions';
import { FIELD, groundHeight, isWater, setGround, wooded } from '../src/world/terrain';
import { setRiver } from '../src/world/river';

const PLANS = ALL.filter((p) => p.kind === 'drop');
const file = readFileSync('public/map/ground.bin'); setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
setRiver(JSON.parse(readFileSync('public/map/features.json', 'utf8')).river);
const raci: Ground = { height: groundHeight, water: isWater, wind: (p, above, t, out) => { windAt(p, above, t, true, out); } };
const level = (x = 0, z = 0): Ground => ({ height: () => 0, wind: (_p, _a, _t, out) => { out.set(x, 0, z); } });
const fall = (g: Ground, v = new Vector3(0, 0, -27), high = 80) => new Fall(g).release(new Vector3(0, high, 0), v, 0).finish().position;

describe('falling package', () => {
  it('goes on with the speed of the aircraft, but not as far as without air', () => {
    const vacuum = 27 * Math.sqrt((2 * 80) / 9.81), { z } = fall(level()); expect(-z).toBeLessThan(vacuum * 0.95); expect(-z).toBeGreaterThan(vacuum * 0.7); expect(-fall(level(), undefined, 40).z).toBeLessThan(-z);
  });
  it('drifts with the wind', () => { const calm = fall(level()); expect(fall(level(5)).x).toBeGreaterThan(1); expect(fall(level(-5)).x).toBeLessThan(-1); expect(fall(level(0, 5)).z).toBeGreaterThan(calm.z + 1); });
  it('ends where the mark in the gimbal picture showed, at any frame rate and with the time of the doors', () => {
    for (const fps of [30, 60, 144]) {
      const f = new Flight(raci), bay = new Bay(), real = new Fall(raci); f.time = 12; f.toAir(new Vector3(-240, 95, 760), 0, 27, 0.45); for (let i = 0; i < 60; i++) f.step({ roll: 0, pitch: 0, yaw: 0, throttle: 0.45 });
      const mark = new Fall(raci).release(f.position, f.velocity, f.time, bay.wait).finish().position.clone(); bay.drop();
      while (!bay.update(1 / fps)) f.advance(1 / fps, { roll: 0, pitch: 0, yaw: 0, throttle: 0.45 });
      real.release(f.position, f.velocity, f.time); while (!real.done) real.advance(1 / fps);
      expect(real.position.distanceTo(mark), `${fps} fps`).toBeLessThan(2.5);
    }
  });
});

describe('missions', () => {
  it('puts every point on open ground with a good signal', () => {
    const b = readFileSync('public/map/buildings.bin'), houses = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), roads = (JSON.parse(readFileSync('public/map/features.json', 'utf8')) as { roads: number[][] }).roads;
    for (const [x, z] of PLANS.flatMap((p) => p.points)) {
      const at = `${x}, ${z}`;
      for (let a = 0; a < 6.2; a += 0.5) for (const r of [0, 6, 14]) { expect(isWater(x + Math.cos(a) * r, z + Math.sin(a) * r), at).toBe(false); expect(wooded(x + Math.cos(a) * r, z + Math.sin(a) * r), at).toBeLessThan(0.1); }
      expect(groundHeight(x, z), at).toBeGreaterThan(0.5); expect(signalAt(new Vector3(x, groundHeight(x, z) + 70, z), FIELD, groundHeight), at).toBeGreaterThan(0.6);
      let nearest = 1e9; for (let i = 0; i < houses.length; i += 6) nearest = Math.min(nearest, Math.hypot(houses[i] / 5 - x, houses[i + 1] / 5 - z) - Math.hypot(houses[i + 2], houses[i + 3]) / 20); expect(nearest, at).toBeGreaterThan(25);
      for (const [, ...q] of roads) for (let i = 0; i + 3 < q.length; i += 2) { const [ax, az, bx, bz] = q.slice(i, i + 4), t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1))); expect(Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z), at).toBeGreaterThan(20); }
    }
  });
  it('always mixes points to drop on and points to report', () => { for (const plan of PLANS) for (let i = 0; i < 200; i++) { const blue = new Delivery(plan).points.filter((p) => p.kind === 'blue').length; expect(blue).toBeGreaterThan(0); expect(blue).toBeLessThan(plan.points.length); } });
  const at = (kind: 'blue' | 'orange') => { for (;;) { const m = new Delivery(PLANS[0]); if ((m.target!.kind === 'blue') === (kind === 'blue')) return m; } };
  it('scores a drop by the white ring and leaves out drops that were not meant for the point', () => {
    const near = at('orange'), t = near.target!; expect(near.landed(t.x + FAR + 5, t.z)!.title).toBe('NOT COUNTED'); expect(near.number).toBe(1);
    expect(near.landed(t.x, t.z + RING - 1)).toMatchObject({ title: 'ON TARGET', text: '9 m dari target', good: true }); expect(near.number).toBe(2);
    const far = at('orange'); expect(far.landed(far.target!.x + RING + 1, far.target!.z)).toMatchObject({ title: 'MISSED', good: false });
    const wrong = at('blue'); expect(wrong.landed(wrong.target!.x, wrong.target!.z)!.title).toBe('WRONG TARGET'); expect(wrong.scores[0].outcome).toBe('salah');
  });
  it('takes a report only for a blue point that the camera sees from near', () => {
    const m = at('blue'); expect(m.report(null)).toContain('belum terlihat'); expect(m.report(SEEN + 1)).toContain('Terlalu jauh'); expect(m.number).toBe(1); expect(m.report(200)).toMatchObject({ title: 'REPORTED' }); expect(m.number).toBe(2);
    expect(at('orange').report(200)).toContain('Drop Payload di sini');
  });
  it('ends after the last point and sums up', () => {
    const m = new Delivery(PLANS[0], () => 0.4); while (m.target) { if (m.target.kind === 'blue') m.report(100); else m.landed(m.target.x, m.target.z + 3); }
    expect(m.done).toBe(true); expect(m.landed(0, 0)).toBeNull(); expect(m.summary()).toBe('3 dari 3 target benar di Short Range Delivery.'); expect(m.facts()).toHaveLength(3); expect(m.facts().map((f) => f[1])).toContain('ON TARGET, 3 m');
  });
});
