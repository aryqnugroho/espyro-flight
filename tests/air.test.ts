import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Flight, type Controls } from '../src/flight/flight';
import { Link, WEAK, homeward, signalAt } from '../src/flight/link';
import { EDGE, LIMIT, edge, reach, windAt } from '../src/flight/wind';
import { FIELD, TOUCHDOWN, groundHeight, isWater, setGround } from '../src/world/terrain';
import { setRiver } from '../src/world/river';

const file = readFileSync('public/map/ground.bin'); setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
setRiver(JSON.parse(readFileSync('public/map/features.json', 'utf8')).river);
const windy = { height: groundHeight, water: isWater, wind: (p: Vector3, above: number, t: number, out: Vector3) => { windAt(p, above, t, true, out); } };
const steady = (x: number, z: number) => ({ height: () => 0, wind: (_p: Vector3, _a: number, _t: number, out: Vector3) => { out.set(x, 0, z); } });
const free: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.48 };
const run = (f: Flight, seconds: number, c: Partial<Controls> | (() => Controls) = {}, each?: () => void) => { for (let i = 0; i < seconds * 120; i++) { f.step(typeof c === 'function' ? c() : { ...free, ...c }); each?.(); } return f; };

describe('wind', () => {
  it('changes the way over the ground and leaves the speed through the air', () => {
    const fly = (x: number, z: number) => { const f = new Flight(steady(x, z)); f.toAir(new Vector3(0, 300, 0), 0, 28, 0.48); return run(f, 30); }, calm = fly(0, 0), head = fly(0, 6), cross = fly(5, 0);
    expect(head.speed).toBeCloseTo(calm.speed, 0); expect(head.position.z - calm.position.z).toBeGreaterThan(150); expect(cross.position.x).toBeGreaterThan(120); expect(Math.abs(cross.position.y - 300)).toBeLessThan(6);
  });
  it('is light, comes from the north and is weaker near the ground', () => {
    const p = new Vector3(), w = new Vector3(), mean = (above: number) => { const s = new Vector3(); for (let t = 0; t < 600; t += 0.5) { windAt(p, above, t, true, w); expect(w.length()).toBeLessThan(8); s.add(w); } return s.divideScalar(1200); };
    const high = mean(100), low = mean(1); expect(high.z).toBeGreaterThan(2); expect(high.z).toBeLessThan(4); expect(Math.abs(high.x)).toBeLessThan(1.2); expect(low.z).toBeLessThan(high.z * 0.75);
    expect(windAt(p, 50, 3, false, w).length()).toBe(0);
  });
  const outside = (a: number) => { const p = new Vector3(Math.sin(a), 0, Math.cos(a)); while (reach(p.x, p.z) < LIMIT) p.multiplyScalar(1.01); return p; };
  it('pushes back at the edge of the map, also when the breeze is off', () => {
    const w = new Vector3(); for (let a = 0; a < 6.2; a += 0.5) { const p = outside(a); windAt(p, 100, 5, false, w); expect(w.dot(p.normalize())).toBeLessThan(-8); }
    expect(edge(0, EDGE - 1)).toBe(0); expect(edge(-LIMIT, 0)).toBe(1); expect(edge(3600, 1500)).toBe(0); // the river lies inside
  });
  it('keeps the assisted aircraft level and above its stall in gusts, also at the rough edge', () => {
    for (const z of [0, 4300]) { const f = new Flight(windy); f.toAir(new Vector3(0, 200, z), 0, 27, 0.48); let slowest = 99, bank = 0; run(f, 40, {}, () => { slowest = Math.min(slowest, f.speed); bank = Math.max(bank, Math.abs(f.bank)); }); expect(slowest).toBeGreaterThan(f.stallSpeed); expect(bank).toBeLessThan(0.35); expect(Math.abs(f.position.y - 200)).toBeLessThan(15); }
  });
  it('still lets the aircraft land from the glide path', () => {
    for (const start of [0, 11, 37, 80]) { const f = new Flight(windy); f.time = start; f.toAir(new Vector3(0, FIELD.height + 300 * TOUCHDOWN.slope, TOUCHDOWN.z + 300), 0, 20, 0.3); run(f, 60, () => ({ roll: Math.max(-0.5, Math.min(0.5, -f.position.x * 0.03 - f.velocity.x * 0.12)), pitch: 0, yaw: 0, throttle: f.position.z > TOUCHDOWN.z + 60 ? 0.25 : 0 })); expect(f.phase, `wind from second ${start}`).toBe('stopped'); expect(f.landing!.sink).toBeLessThan(2.5); }
  });
});

describe('radio link', () => {
  const at = (x: number, y: number, z: number) => signalAt(new Vector3(x, y, z), FIELD, groundHeight);
  it('is strong over the field, weak near the edge of the map and silent outside', () => { expect(at(0, 60, 0)).toBeGreaterThan(0.95); expect(at(0, 150, 2000)).toBeGreaterThan(0.7); expect(at(0, 150, 3700)).toBeLessThan(WEAK); expect(at(0, 150, 4500)).toBe(0); });
  it('suffers from flying low far away, but not beside the strip', () => { expect(at(-2000, groundHeight(-2000, 0) + 5, 0)).toBeLessThan(at(-2000, 150, 0) - 0.2); expect(at(0, FIELD.height + 1, 40)).toBeGreaterThan(0.95); });
  it('waits ten seconds before it takes over, and gives back when the signal returns', () => {
    const l = new Link(), step = (signal: number, s: number, stick: Partial<Controls> = {}) => { let last: string | null = null; for (let i = 0; i < s * 60; i++) last = l.update(1 / 60, signal, { ...free, ...stick }) ?? last; return last; };
    step(0, 3); expect(l.pilot).toBe('player'); expect(l.countdown).toBeGreaterThan(7); step(0.5, 2); expect(l.countdown).toBe(0); // turned back in time
    expect(step(0, 13)).toBe('taken'); expect(l.pilot).toBe('failsafe'); step(0, 3, { roll: 1 }); expect(l.pilot).toBe('failsafe'); // no link, no stick
    expect(step(0.8, 3)).toBe('returned'); expect(l.pilot).toBe('player');
    l.toggle(); expect(l.pilot).toBe('rtl'); step(0.8, 1); expect(l.pilot).toBe('rtl'); expect(step(0.8, 0.1, { roll: -1 })).toBe('returned');
  });
});

describe('return to launch', () => {
  it('comes home from every side and circles over the field, clear of the ground', () => {
    for (let a = 0; a < 6; a += 1.05) {
      const f = new Flight(windy), x = Math.sin(a) * 4300, z = Math.cos(a) * 4300; f.toAir(new Vector3(x, Math.max(0, groundHeight(x, z)) + 40, z), a + 1, 25, 0.4); let lowest = 999, farthest = 0;
      run(f, 200, () => homeward(f, FIELD), () => { lowest = Math.min(lowest, f.above); }); expect(f.phase, `from ${a}`).toBe('air');
      run(f, 60, () => homeward(f, FIELD), () => { farthest = Math.max(farthest, Math.hypot(f.position.x, f.position.z)); expect(Math.abs(f.position.y - FIELD.height - 100)).toBeLessThan(25); });
      expect(lowest).toBeGreaterThan(25); expect(farthest).toBeLessThan(520);
    }
  });
});
