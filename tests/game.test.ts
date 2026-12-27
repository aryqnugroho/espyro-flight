import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Flight } from '../src/flight/flight';
import { Link } from '../src/flight/link';
import { distance, hint, landed } from '../src/game/hints';
import { Quality } from '../src/quality';
import { FIELD, TOUCHDOWN, groundHeight } from '../src/world/terrain';

describe('landing report', () => {
  const touch = { sink: 0.6, bank: 0.02, speed: 17, x: 0.5, z: FIELD.z, slide: 30 }, stop = new Vector3(0.5, 12, FIELD.z - 30);
  it('names the one thing to improve', () => {
    expect(landed(touch, stop).title).toBe('Mendarat mulus');
    expect(landed({ ...touch, sink: 2.4 }, stop).text).toContain('keras'); expect(landed({ ...touch, bank: -0.3 }, stop).text).toContain('miring'); expect(landed({ ...touch, x: 6 }, stop).text).toContain('garis tengah');
    expect(landed(touch, new Vector3(14, 12, FIELD.z)).text).toContain('keluar landasan');
    expect(landed({ ...touch, x: 40 }, new Vector3(40, 12, FIELD.z)).title).toBe('Mendarat di luar landasan');
  });
  it('writes numbers the Indonesian way', () => { expect(distance(640)).toBe('640 m'); expect(distance(1240)).toBe('1,2 km'); expect(landed(touch, stop).facts[0][1]).toBe('0,6 m/dtk'); });
});

describe('hints', () => {
  it('guides the approach by the lamps', () => {
    const f = new Flight({ height: groundHeight }); f.toAir(new Vector3(0, 60, TOUCHDOWN.z + 450), 0, 20);
    const say = (white: number) => hint(f, 60, true, false, white, new Link());
    expect(say(4)).toContain('Terlalu tinggi'); expect(say(0)).toContain('Terlalu rendah'); expect(say(2)).toContain('Jalur pas');
    f.toAir(new Vector3(900, 160, -200), 2, 25); expect(say(4)).toBe('');
  });
  it('puts the lost signal before everything else', () => {
    const f = new Flight({ height: groundHeight }); f.toAir(new Vector3(0, 60, TOUCHDOWN.z + 450), 0, 20); const say = (link: Partial<Link>) => hint(f, 60, true, false, 4, { pilot: 'player', countdown: 0, strength: 1, ...link });
    expect(say({ strength: 0.3 })).toContain('melemah'); expect(say({ strength: 0, countdown: 6.2 })).toContain('dalam 7 detik'); expect(say({ pilot: 'failsafe' })).toContain('RTL membawa'); expect(say({ pilot: 'rtl' })).toContain('mengambil alih');
  });
});

describe('picture quality', () => {
  const feed = (q: Quality, ms: number, frames = 90) => { for (let i = 0; i < frames; i++) q.feed(ms); return q.scale; };
  it('stays sharp on a fast machine and steps down on a slow one', () => { expect(feed(new Quality(), 16.7, 900)).toBe(1); const q = new Quality(); expect(feed(q, 40)).toBeCloseTo(0.8); expect(feed(q, 28)).toBeCloseTo(0.64); expect(feed(q, 19)).toBeCloseTo(0.64); });
  it('takes the sharp picture back when fewer pixels do not help', () => { const q = new Quality(); feed(q, 33.3); expect(feed(q, 33.3)).toBeCloseTo(1); expect(feed(q, 33.3, 900)).toBeCloseTo(1); });
});
