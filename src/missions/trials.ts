import type { Landing } from '../flight/flight';
import { Mapping } from './mapping';
import { FIELD, TOUCHDOWN, groundHeight } from '../world/terrain';
import { Delivery, Mission, clock, metres, type GlidePlan, type News, type Place, type Plan, type RacePlan, type SearchPlan, type Seen, type SurveyPlan, type Verdict } from './missions';

export const stars = (time: number, plan: { gold: number; silver: number }) => (time <= plan.gold ? 3 : time <= plan.silver ? 2 : 1);
const tenth = new Intl.NumberFormat('id', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The best race so far: the time at each gate, and x, y, z and the attitude of the aircraft every SAMPLE seconds. */
export interface Ghost { splits: number[]; path: number[] }
export const GATE = 12, SAMPLE = 0.2; // m radius of a gate, s
export interface Gate { x: number; y: number; z: number; /** Unit vector along the course. */ dx: number; dz: number }

/** Through all gates in order against the clock, which starts at the first one. */
export class Race extends Mission {
  readonly gates: Gate[]; next = 0; readonly splits: number[] = []; readonly path: number[] = [];
  private last: Seen | null = null;
  constructor(override readonly plan: RacePlan, private rival: Ghost | null = null) {
    super(plan); const g = plan.gates;
    this.gates = g.map(([x, z, high], i) => { const a = g[Math.max(0, i - 1)], b = g[Math.min(g.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz); return { x, y: groundHeight(x, z) + high, z, dx: dx / d, dz: dz / d }; });
  }
  get target() { const g = this.gates[this.next]; return g ? { x: g.x, z: g.z, high: g.y - groundHeight(g.x, g.z) + GATE + 6 } : null; }
  get label() { return this.done ? 'Course Complete' : `Gate ${this.next + 1}/${this.gates.length}`; }

  override track(dt: number, s: Seen): News | null {
    const g = this.gates[this.next], a = this.last; this.last = { ...s, attitude: { ...s.attitude } }; if (!g) return null;
    if (this.next) { this.time += dt; if (this.path.length / 7 <= this.time / SAMPLE) this.keep(s); }
    if (!a) return null;
    const side = (p: Seen) => (p.x - g.x) * g.dx + (p.z - g.z) * g.dz, from = side(a), to = side(s); if (from * to > 0 || from === to) return null;
    const t = from / (from - to), off = Math.hypot(a.x + (s.x - a.x) * t - g.x, a.y + (s.y - a.y) * t - g.y, a.z + (s.z - a.z) * t - g.z); // where it went through the plane of the gate
    if (off > GATE) return off < 5 * GATE ? { cue: 'missed', say: `Gate ${this.next + 1} terlewat. Berputar dan ulangi.` } : null;
    if (this.next) this.time -= dt * (1 - t); else { this.time = dt * (1 - t); this.keep(s); }
    this.splits.push(this.next ? this.time : 0); this.next++; this.done = this.next === this.gates.length; if (!this.done && this.next > 1) this.time += dt * (1 - t);
    const before = this.rival?.splits[this.next - 1], ahead = before === undefined ? 0 : before - this.splits[this.next - 1];
    return { cue: 'point', say: this.next === 1 ? 'Waktu berjalan.' : Math.abs(ahead) >= 0.05 ? `${tenth.format(Math.abs(ahead))} s ${ahead > 0 ? 'lebih cepat' : 'lebih lambat'} dari rekor.` : undefined };
  }
  private keep({ x, y, z, attitude: q }: Seen) { this.path.push(...[x, y, z].map((v) => Math.round(v * 10) / 10), ...[q.x, q.y, q.z, q.w].map((v) => Math.round(v * 1000) / 1000)); }
  get ghost(): Ghost { return { splits: this.splits.map((v) => Math.round(v * 100) / 100), path: this.path }; }
  result() { return { stars: stars(this.time, this.plan), value: this.time }; }
  override facts(): [string, string][] { return this.done ? [['Time', clock(this.time)], ['3 Stars', `sampai ${clock(this.plan.gold)}`]] : []; }
  summary() { return this.done ? `Semua ${this.gates.length} gate dilewati dalam ${clock(this.time)}.` : this.next ? `${this.next} dari ${this.gates.length} gate dilewati.` : ''; }
}

export const STEEP = 1.13, LOW = 40, TALL = 140; // rad of tilt, m above the ground: in between, a photograph is sharp and covers its cell
/** Photographs of a field in cells. The shutter works by itself when the middle of the picture lies on a new cell. */
export class Survey extends Mission {
  readonly taken: boolean[]; /** The newest photograph, or -1. */ latest = -1; private at = { x: 0, z: 0 };
  constructor(override readonly plan: SurveyPlan) { super(plan); this.taken = Array<boolean>(plan.across * plan.along).fill(false); }
  get count() { return this.taken.filter(Boolean).length; }
  /** Middle of a cell; the first is in the north-west. */
  place(i: number): Place { const { area, across, along, cell } = this.plan; return { x: area.x + ((i % across) - (across - 1) / 2) * cell, z: area.z + (Math.floor(i / across) - (along - 1) / 2) * cell }; }
  get target() { let best: Place | null = null, near = Infinity; for (let i = 0; i < this.taken.length; i++) if (!this.taken[i]) { const p = this.place(i), d = Math.hypot(p.x - this.at.x, p.z - this.at.z); if (d < near) { near = d; best = p; } } return best; }
  get label() { return this.done ? 'Survey Complete' : `Photo ${this.count}/${this.taken.length}`; }

  override track(dt: number, s: Seen): News | null {
    this.at = { x: s.x, z: s.z }; if (this.done) return null; if (this.count) this.time += dt;
    if (s.tilt < STEEP || s.above < LOW || s.above > TALL) return null;
    const { area, across, along, cell } = this.plan, ahead = s.above / Math.tan(s.tilt), i = Math.floor((s.x + Math.sin(s.heading) * ahead - area.x) / cell + across / 2), j = Math.floor((s.z - Math.cos(s.heading) * ahead - area.z) / cell + along / 2);
    if (i < 0 || j < 0 || i >= across || j >= along || this.taken[j * across + i]) return null;
    this.latest = j * across + i; this.taken[this.latest] = true; this.done = this.count === this.taken.length;
    return { cue: 'point' };
  }
  result() { return { stars: stars(this.time, this.plan), value: this.time }; }
  override facts(): [string, string][] { return this.done ? [['Time', clock(this.time)], ['3 Stars', `sampai ${clock(this.plan.gold)}`]] : []; }
  summary() { return this.done ? `${this.taken.length} petak terpotret dalam ${clock(this.time)}.` : this.count ? `${this.count} dari ${this.taken.length} petak terpotret.` : ''; }
}

/** Metres from which the lost aircraft can be reported. */
export const CLOSE = 250;
const REACH = 2600, STRAIGHT = 25; // m to the end of the beacon, m/s for the time that a direct flight would take
/** A radio beacon without a map: louder when near, and louder when the nose points at it. */
export class Search extends Mission {
  readonly place: Place; strength = 0; private par = 0; private beep = 0;
  constructor(override readonly plan: SearchPlan, random: () => number = Math.random) { super(plan); const [x, z] = plan.places[Math.floor(random() * plan.places.length)]; this.place = { x, z, high: 14 }; }
  get target() { return this.done ? this.place : null; }
  override get subject() { return this.done ? null : this.place; }
  get label() { return this.done ? 'Aircraft Found' : `Beacon ${Math.round(this.strength * 100)}%`; }
  override track(dt: number, s: Seen): News | null {
    if (this.done) return null;
    const dx = this.place.x - s.x, dz = this.place.z - s.z, d = Math.hypot(dx, dz), facing = 0.5 + 0.5 * Math.cos(Math.atan2(dx, -dz) - s.heading); if (!this.time) this.par = d / STRAIGHT; this.time += dt;
    this.strength = Math.max(0, 1 - d / REACH) ** 1.4 * (0.3 + 0.7 * facing * facing);
    if ((this.beep -= dt) > 0) return null; this.beep = 0.16 + 1.5 * (1 - this.strength) ** 2;
    return { cue: 'beep' };
  }
  override report(seen: number | null): Verdict | string {
    if (this.done) return 'Pesawat sudah ditemukan.'; if (seen === null) return 'Pesawat hilang belum terlihat di kamera pesawat.'; if (seen > CLOSE) return `Masih terlalu jauh. Dekati sampai ${CLOSE} m.`;
    this.done = true; return { title: 'FOUND', text: `dalam ${clock(this.time)}`, good: true };
  }
  /** Longest times for three and two stars, from the straight way to the place. */
  get limits() { return { gold: 45 + 1.2 * this.par, silver: 90 + 2.4 * this.par }; }
  result() { return { stars: stars(this.time, this.limits), value: this.time }; }
  override facts(): [string, string][] { return this.done ? [['Time', clock(this.time)], ['3 Stars', `sampai ${clock(this.limits.gold)}`]] : []; }
  summary() { return this.done ? `Pesawat hilang ditemukan dalam ${clock(this.time)}.` : ''; }
}

const SPOT = 25; // m from the lamps for three stars
/** Home without a motor. Done when the aircraft has come to rest. */
export class Glide extends Mission {
  private away = Infinity; private on = false;
  constructor(override readonly plan: GlidePlan) { super(plan); }
  get target() { return this.done ? null : { x: FIELD.x, z: TOUCHDOWN.z }; }
  get label() { return 'Engine Out'; }
  override aside(away: string) { return away; }
  override end(l: Landing | null) { if (!l || this.done) return; this.done = true; this.away = Math.hypot(l.x - FIELD.x, l.z - TOUCHDOWN.z); this.on = Math.abs(l.x - FIELD.x) < FIELD.width / 2 && Math.abs(l.z - FIELD.z) < FIELD.length / 2; }
  result() { return { stars: !this.on ? 1 : this.away <= SPOT ? 3 : 2, value: this.away }; }
  override facts(): [string, string][] { return this.done ? [['PAPI Distance', metres(this.away)], ['3 Stars', `di runway, sampai ${SPOT} m`]] : []; }
  summary() { return this.done ? `Pulang tanpa motor, menyentuh tanah ${metres(this.away)} dari lampu PAPI.` : ''; }
}

/** What three and two stars ask for, in words. */
export function goals(plan: Plan | null): [stars: number, text: string][] {
  if (!plan) return []; if (plan.kind === 'drop') return [[3, 'Semua target benar'], [2, 'Satu target salah']];
  if (plan.kind === 'glide') return [[3, `Di runway, sampai ${SPOT} m dari lampu PAPI`], [2, 'Di runway']];
  return plan.kind === 'search' ? [[3, 'Ditemukan dengan cepat. Batasnya menurut jarak tempatnya']] : [[3, `Selesai dalam ${clock(plan.gold)}`], [2, `Selesai dalam ${clock(plan.silver)}`]];
}

/** A new run of a plan. */
export function start(plan: Plan, ghost: Ghost | null): Mission {
  return plan.kind === 'drop' ? new Delivery(plan) : plan.kind === 'race' ? new Race(plan, ghost) : plan.kind === 'survey' ? new Survey(plan) : plan.kind === 'river' ? new Mapping(plan) : plan.kind === 'search' ? new Search(plan) : new Glide(plan);
}
