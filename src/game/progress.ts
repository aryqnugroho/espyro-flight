import type { AirframeId } from '../flight/airframes';
import { PLANS, better, type Mission } from '../missions/missions';
import { Race, type Ghost } from '../missions/trials';

const STORE = 'espyro-flight-progress', LONGEST = 7 * 5 * 600; // numbers in a ghost: ten minutes
export interface Best { stars: number; value: number }
const real = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x), reals = (x: unknown): x is number[] => Array.isArray(x) && x.length <= LONGEST && x.every(real);

/** Stars and records of this browser, apart for each aircraft: their times do not compare. PRIGATEIR keeps the name from when it was the only one. What is read back is checked, because anyone can change it and older versions may have written it. */
export class Progress {
  best: Record<string, Best> = {}; ghost: Ghost | null = null;
  private store = STORE;
  constructor(public craft: AirframeId = 'prigateir') { this.open(craft); }
  /** Turns to the page of another aircraft. */
  open(craft: AirframeId) {
    this.craft = craft; this.best = {}; this.ghost = null; this.store = craft === 'prigateir' ? STORE : `${STORE}-${craft}`;
    try {
      const saved = JSON.parse(localStorage.getItem(this.store) ?? '{}'); for (const { id } of PLANS) { const b = saved?.best?.[id]; if (b && real(b.value) && b.value >= 0 && [1, 2, 3].includes(b.stars)) this.best[id] = { stars: b.stars, value: b.value }; }
      const g = saved?.ghost, gates = PLANS.find((p) => p.kind === 'race')!.gates.length; if (g && this.best.gerbang && reals(g.splits) && reals(g.path) && g.splits.length === gates && g.path.length % 7 === 0) this.ghost = { splits: g.splits, path: g.path };
    } catch { /* nothing saved, or not readable: start afresh */ }
  }
  get stars() { return Object.values(this.best).reduce((n, b) => n + b.stars, 0); }
  get most() { return PLANS.length * 3; }
  private save() { try { localStorage.setItem(this.store, JSON.stringify({ best: this.best, ghost: this.ghost })); } catch { /* private mode or full: it lasts until the page closes */ } }

  /** Keeps the better stars and the better value. True when the value is a record over an earlier one. */
  add(m: Mission) {
    const { stars, value } = m.result(), { plan } = m, old = this.best[plan.id], beats = !old || better(plan, value, old.value);
    this.best[plan.id] = { stars: Math.max(stars, old?.stars ?? 0), value: beats ? value : old.value }; if (beats && m instanceof Race) this.ghost = m.ghost; this.save();
    return !!old && beats;
  }
  clear() { this.best = {}; this.ghost = null; try { localStorage.removeItem(this.store); } catch { /* as above */ } }
}
