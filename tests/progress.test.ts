import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Progress } from '../src/game/progress';
import { PLANS, type RacePlan } from '../src/missions/missions';
import { Glide, Race } from '../src/missions/trials';
import { SUNLIGHT, sky } from '../src/world/atmosphere';
import { SUN } from '../src/world/shading';

const store = new Map<string, string>(), KEY = 'espyro-flight-progress';
beforeEach(() => { store.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }); });
const race = (time: number) => { const m = new Race(PLANS.find((p) => p.kind === 'race') as RacePlan); m.time = time; m.done = true; m.splits.push(...m.gates.map((_, i) => (i * time) / 11)); m.path.push(1, 2, 3, 0, 0, 0, 1, time, 2, 3, 0, 0, 0, 1); return m; };

describe('progress', () => {
  it('keeps the better result and its ghost, and tells a record only over an earlier one', () => {
    const p = new Progress(); expect(p.add(race(120))).toBe(false); expect(p.add(race(90))).toBe(true); expect(p.add(race(100))).toBe(false); expect(p.best.gerbang).toEqual({ stars: 3, value: 90 }); expect(p.stars).toBe(3); expect(p.ghost!.path[7]).toBe(90);
    const again = new Progress(); expect(again.best).toEqual(p.best); expect(again.ghost).toEqual(p.ghost);
  });
  it('keeps stars and distance apart: a landing beside the strip may be nearer and still give one star', () => {
    const plan = PLANS.find((q) => q.kind === 'glide')!, land = (x: number, z: number) => { const m = new Glide(plan as never); m.end({ sink: 1, bank: 0, speed: 16, x, z, slide: 9 }); return m; }, p = new Progress(); p.add(land(0, 9)); expect(p.add(land(7, 49))).toBe(true); expect(p.best.luncur).toEqual({ stars: 2, value: 7 });
  });
  it('starts afresh from anything it cannot read', () => {
    for (const bad of ['', '{', 'null', '[]', '{"best":{"gerbang":{"stars":9,"value":1}}}', '{"best":{"gerbang":{"stars":2,"value":"x"}}}']) { store.set(KEY, bad); const p = new Progress(); expect(p.stars, bad).toBe(0); expect(p.ghost).toBeNull(); }
    store.set(KEY, '{"best":{"gerbang":{"stars":2,"value":99},"lama":{"stars":3,"value":1}},"ghost":{"splits":[1],"path":[1,2]}}'); const p = new Progress(); expect(p.stars).toBe(2); expect(p.ghost).toBeNull();
  });
  it('keeps the aircraft apart, and leaves the old records to PRIGATEIR', () => {
    const p = new Progress(); p.add(race(90)); const s = new Progress('sadya'); expect(s.stars).toBe(0); expect(s.ghost).toBeNull(); expect(s.add(race(110))).toBe(false);
    expect(new Progress().best.gerbang.value).toBe(90); expect(new Progress('sadya').best.gerbang.value).toBe(110); s.clear(); expect(new Progress('sadya').stars).toBe(0); expect(new Progress().stars).toBe(3);
  });
  it('can be wiped', () => { const p = new Progress(); p.add(race(90)); p.clear(); expect(store.has(KEY)).toBe(false); expect(new Progress().stars).toBe(0); });
});

describe('scattered light', () => {
  const ratio = ([r, , b]: number[]) => b / r;
  it('is blue overhead, pale at the horizon and warm from the sun', () => { expect(ratio(sky(1, 0))).toBeGreaterThan(2); expect(ratio(sky(0.02, 0))).toBeLessThan(ratio(sky(1, 0)) * 0.6); expect(SUNLIGHT.r).toBe(1); expect(SUNLIGHT.b).toBeLessThan(SUNLIGHT.g); });
  it('is brightest toward the sun and never negative', () => { expect(sky(SUN.y, 1)[1]).toBeGreaterThan(2 * sky(SUN.y, -1)[1]); for (let up = 0; up <= 1; up += 0.1) for (let side = -1; side <= 1; side += 0.25) for (const v of sky(up, side)) { expect(v).toBeGreaterThan(0); expect(Number.isFinite(v)).toBe(true); } });
});
