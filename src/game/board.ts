import { PLANS, tell, type Plan } from '../missions/missions';
import type { Progress } from './progress';

const STAR = 'M10 0C10.8 6.4 13.6 9.2 20 10 13.6 10.8 10.8 13.6 10 20 9.2 13.6 6.4 10.8 0 10 6.4 9.2 9.2 6.4 10 0Z'; // the four-pointed star of ESPYRO
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => { const e = document.createElement(tag); e.className = className; e.textContent = text; return e; };
/** Three stars, of which `count` are earned. */
export function stars(count: number) {
  const box = make('span', 'stars'); box.setAttribute('role', 'img'); box.setAttribute('aria-label', `${count} dari 3 bintang`);
  for (let i = 0; i < 3; i++) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '-1.5 -1.5 23 23'); s.classList.toggle('won', i < count); p.setAttribute('d', STAR); s.append(p); box.append(s); }
  return box;
}

/** The list of missions in the start menu, with the best result of each. */
export class Board {
  private rows = new Map<string, { input: HTMLInputElement; best: HTMLElement }>();
  constructor(private root: HTMLElement, private progress: Progress, choose: (id: string) => void) {
    const list = root.querySelector('.list')!;
    for (const { id, name } of [{ id: 'bebas', name: 'Terbang bebas' }, ...PLANS]) {
      const row = make('label'), input = make('input'), best = make('span', 'best'); input.type = 'radio'; input.name = 'mission'; input.value = id; input.onchange = () => { this.show(id); choose(id); };
      row.append(input, make('span', '', name), best); list.append(row); this.rows.set(id, { input, best });
    }
    // Wiping asks a second time, in the same place.
    const wipe = document.getElementById('wipe') as HTMLButtonElement, calm = () => { wipe.textContent = 'Hapus kemajuan'; wipe.classList.remove('sure'); };
    wipe.onclick = () => { if (!wipe.classList.contains('sure')) { wipe.classList.add('sure'); wipe.textContent = 'Ya, hapus semua bintang dan rekor'; return; } progress.clear(); calm(); this.refresh(); (root.querySelector('input:checked') as HTMLElement).focus(); }; wipe.onblur = calm;
    this.refresh();
  }
  /** Marks the chosen mission and tells what it is about. */
  show(id: string) { const plan = PLANS.find((p) => p.id === id); this.rows.get(plan ? id : 'bebas')!.input.checked = true; this.root.querySelector('#plan-text')!.textContent = plan?.text ?? 'Terbang sesuka hati. Dekati bintang kuning untuk memulai misi.'; }
  refresh() {
    const { best, stars: sum, most } = this.progress; this.root.querySelector('#sum')!.textContent = `${sum} dari ${most} bintang`; document.getElementById('wipe')!.hidden = !sum;
    for (const p of PLANS as Plan[]) { const b = best[p.id]; this.rows.get(p.id)!.best.replaceChildren(...(b ? [make('small', '', tell(p, b.value))] : []), stars(b?.stars ?? 0)); }
  }
}
