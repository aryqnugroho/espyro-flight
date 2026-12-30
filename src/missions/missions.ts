import type { AirframeId } from '../flight/airframes';
import type { Landing } from '../flight/flight';

/** Orange or red asks for a package, blue for a report. */
export type Kind = 'orange' | 'red' | 'blue';
/** `high` is in metres above the ground. */
export interface Place { x: number; z: number; high?: number }
export interface Point extends Place { kind: Kind }
export interface Score { kind: Kind; outcome: 'tepat' | 'meleset' | 'lapor' | 'salah'; away: number }
export interface Verdict { title: string; text: string; good: boolean }
/** Where "Air Start" puts the aircraft: metres, y above the sea, heading in radians east of the strip. */
export interface Start { x: number; y: number; z: number; heading: number; power: number }
/** Up to `gold` seconds are three stars, up to `silver` two. */
interface Timed { gold: number; silver: number }
interface Base { id: string; name: string; text: string; start: Start; /** Its star in free flight: flying there begins the mission. */ star?: Place }
export type DropPlan = Base & { kind: 'drop'; points: [x: number, z: number][] };
export type RacePlan = Base & Timed & { kind: 'race'; gates: [x: number, z: number, high: number][] };
export type SurveyPlan = Base & Timed & { kind: 'survey'; /** Middle, cells across and along, metres of a cell. */ area: Place; across: number; along: number; cell: number };
/** Part of the river, in metres along its flow, in cells of equal length. */
export type RiverPlan = Base & Timed & { kind: 'river'; from: number; to: number; cells: number };
export type SearchPlan = Base & { kind: 'search'; places: [x: number, z: number][] };
export type GlidePlan = Base & { kind: 'glide' };
export type Plan = DropPlan | RacePlan | SurveyPlan | RiverPlan | SearchPlan | GlidePlan;

/** Metres from the centre: ON TARGET inside the white ring, MISSED up to FAR, and beyond that the drop was not meant for the point. */
export const RING = 10, FAR = 80;
/** The camera must be this close for a report. */
export const SEEN = 450;

/** Over the fields in line with the strip, with a landing within reach. */
const SOUTH: Start = { x: 0, y: 112, z: 880, heading: 0, power: 0.5 };
/** Drop points lie on open ground, away from houses, roads, trees and water (see tests/missions.test.ts). In the order of flight after a launch to the north. */
export const PLANS: Plan[] = [
  { kind: 'drop', id: 'dekat', name: 'Short Range Delivery', text: 'Antar payload ke 3 target, paling jauh 700 m dari runway.', start: SOUTH, star: { x: -639, z: -53 }, points: [[-639, -53], [-240, 640], [560, 420]] },
  { kind: 'drop', id: 'keliling', name: 'Raci Circuit', text: 'Antar payload ke 5 target, sampai 2,3 km dari runway.', start: SOUTH, star: { x: -500, z: -1300 }, points: [[-500, -1300], [302, -2320], [1716, 121], [1520, 1500], [314, 1914]] },
  { kind: 'race', id: 'gerbang', name: 'Gate Race', text: 'Terbang melewati 12 gate secepatnya. Rekor Anda ikut terbang sebagai bayangan.', start: { x: 0, y: 70, z: 120, heading: 0, power: 0.6 }, star: { x: 0, z: -330 }, gold: 95, silver: 125,
    gates: [[0, -330, 50], [-70, -620, 45], [-300, -790, 60], [-560, -700, 40], [-700, -440, 38], [-640, -180, 25], [-700, 70, 30], [-590, 330, 45], [-330, 470, 60], [-90, 420, 35], [0, 210, 16], [0, -30, 14]] },
  { kind: 'survey', id: 'survei', name: 'Photo Survey', text: 'Potret 12 petak lahan dari atas dengan gimbal menghadap ke bawah.', start: { x: -1080, y: 105, z: 1420, heading: 0, power: 0.45 }, star: { x: -1000, z: 1000 }, gold: 75, silver: 120, area: { x: -1000, z: 1000 }, across: 3, along: 4, cell: 80 },
  { kind: 'river', id: 'sungai', name: 'River Mapping', text: 'Petakan 3,8 km Sungai Welang, dari perumahan sampai perahu nelayan. Semua foto disusun menjadi satu orthophoto.', start: { x: 3050, y: 112, z: 2700, heading: 0.1, power: 0.45 }, star: { x: 3262, z: -20 }, gold: 165, silver: 240, from: 3100, to: 6860, cells: 20 },
  { kind: 'search', id: 'suar', name: 'Search and Rescue', text: 'Pesawat hilang. Ikuti beacon radionya, temukan parasut oranye, lalu kirim report. Tempatnya selalu berganti.', start: SOUTH,
    places: [[-50, -999], [298, -1111], [919, -919], [1157, -593], [1076, 407], [1126, 650], [337, 1256], [-919, 919], [-1126, 650], [-1300, 0], [-1185, -534], [-650, -1126]] },
  { kind: 'glide', id: 'luncur', name: 'Engine-Out Landing', text: 'Motor mati di udara. Meluncurlah ke runway, sedekat mungkin dengan lampu PAPI.', start: { x: -750, y: 225, z: 950, heading: 0, power: 0 } },
];
/** The same missions for each aircraft. SADYA NADYANTARA is slower at full throttle, so its race allows 3 s more (tuned with the simulated pilots). */
const PLANS_FOR: Record<AirframeId, Plan[]> = { prigateir: PLANS, sadya: PLANS.map((p) => (p.kind === 'race' ? { ...p, gold: p.gold + 3, silver: p.silver + 3 } : p)) };
export const planFor = (craft: AirframeId, id: string) => PLANS_FOR[craft].find((p) => p.id === id) ?? null;
const NAMES: Record<Kind, string> = { orange: 'orange', red: 'red', blue: 'blue' }, WORDS = { tepat: 'ON TARGET', meleset: 'MISSED', lapor: 'REPORTED', salah: 'WRONG TARGET' };
export const metres = (m: number) => `${Math.round(m)} m`;
/** 83.42 becomes 1:23,4. */
export const clock = (s: number) => { const t = Math.floor(s * 10 + 1e-6); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')},${t % 10}`; };

/** What a mission sees of the flight, once per frame. */
export interface Seen { x: number; y: number; z: number; heading: number; above: number; tilt: number; attitude: { x: number; y: number; z: number; w: number } }
/** Something that has just happened, for the ear and the hint line. */
export interface News { cue?: 'point' | 'beep' | 'missed' | 'shutter'; say?: string; /** The mapping camera took a photograph. */ photo?: boolean }
/** `value` is what the record is measured by: points, seconds or metres. */
export interface Result { stars: number; value: number }

/** Stars and the wording of a value belong to the sort of mission. For points more is better, otherwise less. */
export const better = (plan: Plan, a: number, b: number) => (plan.kind === 'drop' ? a > b : a < b);
export const tell = (plan: Plan, value: number) => (plan.kind === 'drop' ? `${value}/${plan.points.length} targets` : plan.kind === 'glide' ? metres(value) : clock(value));

/** The rules of one mission, without drawing. */
export abstract class Mission {
  done = false; time = 0;
  constructor(readonly plan: Plan) {}
  /** Where the arrow points. */
  abstract get target(): Place | null;
  /** What a report is about; the camera must see it. */
  get subject(): Place | null { return null; }
  /** The two texts beside the arrow. */
  abstract get label(): string;
  aside(_away: string): string { return this.time ? clock(this.time) : ''; }
  track(_dt: number, _seen: Seen): News | null { return null; }
  /** The flight is over: with a landing, or without one after a crash. */
  end(_landing: Landing | null) {}
  report(_seen: number | null): Verdict | string { return ''; }
  /** Only once done. */
  abstract result(): Result;
  facts(): [string, string][] { return []; }
  /** One sentence on how it went. */
  abstract summary(): string;
}

/** Packages and reports. The points come one after another, with one package each. */
export class Delivery extends Mission {
  readonly points: Point[]; readonly scores: Score[] = [];
  constructor(plan: DropPlan, random: () => number = Math.random) {
    super(plan);
    // At least one point of each sort, or there would be nothing to recognise.
    const n = plan.points.length, blue = Math.floor(random() * n), drop = (blue + 1 + Math.floor(random() * (n - 1))) % n;
    this.points = plan.points.map(([x, z], i) => ({ x, z, kind: i === blue || (i !== drop && random() < 0.25) ? 'blue' : random() < 0.5 ? 'orange' : 'red' }));
  }
  get number() { return this.scores.length + 1; }
  get target(): Point | null { return this.points[this.scores.length] ?? null; }
  override get subject() { return this.target; }
  get label() { return this.done ? 'Mission Complete' : `Target ${this.number}/${this.points.length}`; }
  override aside(away: string) { return this.done ? '' : away; }
  private score(s: Score) { this.scores.push(s); this.done = this.scores.length === this.points.length; }

  /** A package has come down at this place. */
  landed(x: number, z: number): Verdict | null {
    const t = this.target; if (!t) return null;
    const away = Math.hypot(x - t.x, z - t.z), text = `${metres(away)} dari target`;
    if (away > FAR) return { title: 'NOT COUNTED', text: `Payload jatuh ${away < 995 ? metres(away) : 'lebih dari 1 km'} dari target ${this.number}. Coba lagi.`, good: false };
    const outcome = t.kind === 'blue' ? 'salah' : away <= RING ? 'tepat' : 'meleset'; this.score({ kind: t.kind, outcome, away });
    return outcome === 'salah' ? { title: WORDS.salah, text: 'Terpal biru untuk Report, bukan Drop Payload.', good: false } : { title: WORDS[outcome], text, good: outcome === 'tepat' };
  }

  /** The player reports the point. `seen` is the distance to it, or null while it is not in the picture. A text means that nothing was counted. */
  override report(seen: number | null): Verdict | string {
    const t = this.target; if (!t) return 'Semua target sudah selesai.';
    if (seen === null) return `Target ${this.number} belum terlihat di kamera pesawat.`;
    if (seen > SEEN) return `Terlalu jauh untuk dilaporkan. Dekati sampai ${SEEN} m.`;
    if (t.kind !== 'blue') return `Terpal ini ${t.kind === 'red' ? 'merah' : 'oranye'}. Drop Payload di sini.`;
    const verdict = { title: WORDS.lapor, text: `Target ${this.number} berwarna biru`, good: true }; this.score({ kind: 'blue', outcome: 'lapor', away: seen });
    return verdict;
  }

  private get right() { return this.scores.filter((s) => s.outcome === 'tepat' || s.outcome === 'lapor').length; }
  result() { const wrong = this.points.length - this.right; return { stars: wrong === 0 ? 3 : wrong === 1 ? 2 : 1, value: this.right }; }
  override facts(): [string, string][] {
    return this.scores.map(({ kind, outcome, away }, i) => [`Target ${i + 1}, ${NAMES[kind]}`, outcome === 'lapor' || outcome === 'salah' ? WORDS[outcome] : `${WORDS[outcome]}, ${metres(away)}`]);
  }
  summary() {
    return this.done ? `${this.right} dari ${this.points.length} target benar di ${this.plan.name}.` : this.scores.length ? `${this.plan.name}: ${this.scores.length} dari ${this.points.length} target selesai.` : '';
  }
}
