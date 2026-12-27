/** Orange or red asks for a package, blue for a report. */
export type Kind = 'orange' | 'red' | 'blue';
export interface Plan { id: string; name: string; text: string; points: [x: number, z: number][] }
export interface Point { x: number; z: number; kind: Kind }
export interface Score { kind: Kind; outcome: 'tepat' | 'meleset' | 'lapor' | 'salah'; away: number }
export interface Verdict { title: string; text: string; good: boolean }

/** Metres from the centre: TEPAT inside the white ring, MELESET up to FAR, and beyond that the drop was not meant for the point. */
export const RING = 10, FAR = 80;
/** The camera must be this close for a report. */
export const SEEN = 450;

/** All points lie on open ground, away from houses, roads, trees and water (see tests/missions.test.ts). In the order of flight after a launch to the north. */
export const PLANS: Plan[] = [
  { id: 'dekat', name: 'Latihan dekat', text: '3 titik, paling jauh 700 m dari landasan.', points: [[-639, -53], [-240, 640], [560, 420]] },
  { id: 'keliling', name: 'Keliling Raci', text: '5 titik, sampai 2,3 km dari landasan.', points: [[-500, -1300], [302, -2320], [1716, 121], [1520, 1500], [314, 1914]] },
];
const NAMES: Record<Kind, string> = { orange: 'oranye', red: 'merah', blue: 'biru' };
const metres = (m: number) => `${Math.round(m)} m`;

/** The rules of one mission, without drawing. The points come one after another, with one package each. */
export class Mission {
  readonly points: Point[]; readonly scores: Score[] = [];
  constructor(readonly plan: Plan, random: () => number = Math.random) {
    // At least one point of each sort, or there would be nothing to recognise.
    const blue = Math.floor(random() * plan.points.length), drop = (blue + 1 + Math.floor(random() * (plan.points.length - 1))) % plan.points.length;
    this.points = plan.points.map(([x, z], i) => ({ x, z, kind: i === blue || (i !== drop && random() < 0.25) ? 'blue' : random() < 0.5 ? 'orange' : 'red' }));
  }
  get number() { return this.scores.length + 1; }
  get done() { return this.scores.length === this.points.length; }
  get target(): Point | null { return this.points[this.scores.length] ?? null; }

  /** A package has come down at this place. */
  landed(x: number, z: number): Verdict | null {
    const t = this.target; if (!t) return null;
    const away = Math.hypot(x - t.x, z - t.z), text = `${metres(away)} dari titik`;
    if (away > FAR) return { title: 'Tidak dihitung', text: `Paket jatuh ${away < 995 ? metres(away) : 'lebih dari 1 km'} dari titik ${this.number}. Coba lagi.`, good: false };
    const outcome = t.kind === 'blue' ? 'salah' : away <= RING ? 'tepat' : 'meleset'; this.scores.push({ kind: t.kind, outcome, away });
    return outcome === 'salah' ? { title: 'SALAH', text: 'Terpal biru dilaporkan, bukan diberi paket.', good: false } : { title: outcome.toUpperCase(), text, good: outcome === 'tepat' };
  }

  /** The player reports the point. `seen` is the distance to it, or null while it is not in the picture. A text means that nothing was counted. */
  report(seen: number | null): Verdict | string {
    const t = this.target; if (!t) return 'Semua titik sudah selesai.';
    if (seen === null) return `Titik ${this.number} belum terlihat di Kamera Gimbal.`;
    if (seen > SEEN) return `Terlalu jauh untuk dilaporkan. Dekati sampai ${SEEN} m.`;
    if (t.kind !== 'blue') return `Terpal ini ${NAMES[t.kind]}. Lepaskan paket di sini.`;
    const verdict = { title: 'DILAPORKAN', text: `Titik ${this.number} berwarna biru`, good: true }; this.scores.push({ kind: 'blue', outcome: 'lapor', away: seen });
    return verdict;
  }

  /** One line per finished point, for the report after the landing. */
  facts(): [string, string][] {
    return this.scores.map(({ kind, outcome, away }, i) => [`Titik ${i + 1}, ${NAMES[kind]}`, outcome === 'lapor' ? 'Dilaporkan' : outcome === 'salah' ? 'Salah, diberi paket' : `${outcome.toUpperCase()}, ${metres(away)}`]);
  }
  /** One sentence on how it went. */
  summary() {
    const good = this.scores.filter((s) => s.outcome === 'tepat' || s.outcome === 'lapor').length;
    return this.done ? `Misi ${this.plan.name} selesai: ${good} dari ${this.points.length} titik benar.` : `Misi ${this.plan.name}: ${this.scores.length} dari ${this.points.length} titik selesai.`;
  }
}
