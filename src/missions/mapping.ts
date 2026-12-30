import { riverNear, riverPoint } from '../world/river';
import { Mission, clock, type News, type Place, type RiverPlan, type Seen } from './missions';
import { LOW, STEEP, TALL, stars } from './trials';

/** Half the picture of the mapping camera at a distance of one metre: 62 degrees high, 4 to 3. */
export const LENS = { high: Math.tan((31 * Math.PI) / 180), wide: (Math.tan((31 * Math.PI) / 180) * 4) / 3 };
const STEP = 20, EDGE = 0.92, NEED = 0.85, FRESH = 12, WAIT = 2.2; // m between samples, part of a picture that counts, part of a cell to cover, new samples that make a photograph worth it at once, s until fewer do
interface Sample { x: number; y: number; z: number; cell: number; seen: boolean }

/** A map of the river from overlapping photographs. The water is covered with samples, and a cell is done once enough of them lie in a photograph. The shutter works by itself. */
export class Mapping extends Mission {
  readonly samples: Sample[] = []; readonly cells: { all: number; seen: number }[]; photos = 0;
  private at = { x: 0, z: 0 }; private since = WAIT;
  constructor(override readonly plan: RiverPlan) {
    super(plan); const { from, to, cells } = plan, long = (to - from) / cells; this.cells = Array.from({ length: cells }, () => ({ all: 0, seen: 0 }));
    for (let along = from + STEP / 2; along < to; along += STEP) for (const side of [-1, 0, 1]) { const { half } = riverPoint(along), p = riverPoint(along, side * half), cell = Math.floor((along - from) / long); this.samples.push({ x: p.x, y: p.level, z: p.z, cell, seen: false }); this.cells[cell].all++; }
  }
  ready(cell: number) { const { all, seen } = this.cells[cell]; return seen >= all * NEED; }
  get count() { return this.cells.filter((_, i) => this.ready(i)).length; }
  /** Part of the water that is on a photograph, 0 to 1. */
  get covered() { return this.samples.filter((s) => s.seen).length / this.samples.length; }
  /** The middle of what is missing in the nearest cell to do. */
  get target() {
    const sum = this.cells.map(() => ({ x: 0, z: 0, n: 0 })); for (const s of this.samples) if (!s.seen) { const c = sum[s.cell]; c.x += s.x; c.z += s.z; c.n++; }
    let best: Place | null = null, near = Infinity; sum.forEach(({ x, z, n }, i) => { if (!n || this.ready(i)) return; const d = Math.hypot(x / n - this.at.x, z / n - this.at.z); if (d < near) { near = d; best = { x: x / n, z: z / n }; } }); return best;
  }
  get label() { return this.done ? 'Mapping Complete' : `Mapped ${this.count}/${this.cells.length}`; }

  /** The samples that would be new on a photograph taken now. The camera is stabilised, so only its tilt and the heading count. */
  private fresh(s: Seen) {
    const ch = Math.cos(s.heading), sh = Math.sin(s.heading), ct = Math.cos(s.tilt), st = Math.sin(s.tilt), out: Sample[] = [];
    for (const p of this.samples) {
      if (p.seen) continue; const x = p.x - s.x, y = p.y - s.y, z = p.z - s.z, deep = x * sh * ct - y * st - z * ch * ct; if (deep <= 0) continue;
      const right = x * ch + z * sh, up = x * sh * st + y * ct - z * ch * st;
      if (Math.abs(right) < deep * LENS.wide * EDGE && Math.abs(up) < deep * LENS.high * EDGE) out.push(p);
    }
    return out;
  }
  override track(dt: number, s: Seen): News | null {
    this.at = { x: s.x, z: s.z }; if (this.done) return null; if (this.photos) this.time += dt; this.since += dt;
    if (s.tilt < STEEP || s.above < LOW || s.above > TALL) return null;
    const fresh = this.fresh(s); if (!fresh.length || (fresh.length < FRESH && this.since < WAIT)) return null;
    const before = this.count; for (const p of fresh) { p.seen = true; this.cells[p.cell].seen++; }
    this.photos++; this.since = 0; const { count } = this; this.done = count === this.cells.length;
    return { cue: count > before ? 'point' : 'shutter', photo: true, say: this.photos === 1 ? 'Foto pertama diambil. Ikuti alur sungai.' : undefined };
  }
  result() { return { stars: stars(this.time, this.plan), value: this.time }; }
  override facts(): [string, string][] {
    const shot: [string, string][] = this.photos ? [['Coverage', `${Math.round(this.covered * 100)}%`], ['Photos', String(this.photos)]] : [];
    return this.done ? [['Time', clock(this.time)], ['3 Stars', `sampai ${clock(this.plan.gold)}`], ...shot] : shot;
  }
  summary() { const { count, cells } = this; return this.done ? `${cells.length} petak sungai terpetakan dalam ${clock(this.time)}.` : this.photos ? `${count} dari ${cells.length} petak sungai terpetakan. Bagian yang gelap belum terfoto.` : ''; }
}

/** Middle line for an aircraft: the river without its small bends, as few points as stay within 14 m of it. */
export function riverTrack({ from, to }: RiverPlan, calm = 90): Place[] {
  const line: Place[] = []; for (let a = from - 60; a <= to + 60; a += 20) { let x = 0, z = 0, n = 0; for (let d = -calm; d <= calm; d += 15) { const p = riverPoint(a + d); x += p.x; z += p.z; n++; } line.push({ x: x / n, z: z / n }); }
  const thin = (a: number, b: number): Place[] => { const p = line[a], q = line[b], l = Math.hypot(q.x - p.x, q.z - p.z) || 1; let far = 14, at = -1; for (let i = a + 1; i < b; i++) { const d = Math.abs((line[i].x - p.x) * (q.z - p.z) - (line[i].z - p.z) * (q.x - p.x)) / l; if (d > far) { far = d; at = i; } } return at < 0 ? [p] : [...thin(a, at), ...thin(at, b)]; };
  return [...thin(0, line.length - 1), line[line.length - 1]].map(({ x, z }) => ({ x: Math.round(x), z: Math.round(z) }));
}
/** Height of the ground for a photograph at this place: the water, and the banks a little above it. */
export const photoFloor = (x: number, z: number, land: number) => { const r = riverNear(x, z); return r ? r.level + 1.5 : land; };
