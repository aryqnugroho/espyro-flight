import { AIRFRAMES } from '../flight/airframes';
import { PLANS, planFor, tell } from '../missions/missions';
import { goals } from '../missions/trials';
import type { Progress } from './progress';

export const STAR = 'M10 0C10.8 6.4 13.6 9.2 20 10 13.6 10.8 10.8 13.6 10 20 9.2 13.6 6.4 10.8 0 10 6.4 9.2 9.2 6.4 10 0Z'; // the four-pointed star of ESPYRO
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => { const e = document.createElement(tag); e.className = className; e.textContent = text; return e; };
/** Three stars, of which `count` are earned. */
export function stars(count: number) {
  const box = make('span', 'stars'); box.setAttribute('role', 'img'); box.setAttribute('aria-label', `${count}/3 stars`);
  for (let i = 0; i < 3; i++) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '-1.5 -1.5 23 23'); s.classList.toggle('won', i < count); p.setAttribute('d', STAR); s.append(p); box.append(s); }
  return box;
}

/** The list of missions in the start menu with the stars earned, and the flight plan of the chosen one. */
export class Board {
  private rows = new Map<string, { input: HTMLInputElement; won: HTMLElement }>(); private id = '';
  constructor(private progress: Progress, choose: (id: string) => void) {
    const list = document.querySelector<HTMLElement>('#missions .list')!;
    for (const [i, { id, name }] of [...PLANS, { id: 'bebas', name: 'Free Flight' }].entries()) {
      const row = make('label'), input = make('input'), idx = make('span', 'm-idx', String(i + 1).padStart(2, '0')), won = make('span', 'won-so-far'); input.type = 'radio'; input.name = 'mission'; input.value = id; input.onchange = () => { this.show(id); choose(id); };
      row.append(input, idx, make('span', 'm-name', name), won); list.append(row); this.rows.set(id, { input, won });
    }
    const inputs = [...this.rows.values()].map(row => row.input);
    const step = (delta: number) => {
      const current = inputs.findIndex(input => input.checked);
      inputs[(current + delta + inputs.length) % inputs.length].click();
    };
    document.getElementById('mission-prev')!.onclick = () => step(-1);
    document.getElementById('mission-next')!.onclick = () => step(1);
    const selectVisible = () => {
      if (!list.clientWidth || list.scrollWidth <= list.clientWidth) return;
      const next = inputs[Math.round(list.scrollLeft / list.clientWidth)];
      if (next && !next.checked) next.click();
    };
    if ('onscrollend' in HTMLElement.prototype) list.addEventListener('scrollend', selectVisible);
    else {
      let timer = 0;
      list.addEventListener('scroll', () => {
        clearTimeout(timer);
        timer = window.setTimeout(selectVisible, 140);
      });
    }
    new ResizeObserver(() => {
      if (list.clientWidth && list.scrollWidth > list.clientWidth)
        list.scrollLeft = inputs.findIndex(input => input.checked) * list.clientWidth;
    }).observe(list);
    // Wiping asks a second time, in the same place.
    const wipe = document.getElementById('wipe') as HTMLButtonElement, calm = () => { wipe.textContent = 'Reset Progress'; wipe.classList.remove('sure'); };
    wipe.onclick = () => { if (!wipe.classList.contains('sure')) { wipe.classList.add('sure'); wipe.textContent = `Ya, hapus bintang dan rekor ${AIRFRAMES[progress.craft].name}`; return; } progress.clear(); calm(); this.refresh(); document.querySelector<HTMLElement>('#settings [data-close]')!.focus(); }; wipe.onblur = calm;
  }
  /** Marks the chosen mission and tells what it is about, what it asks for, and how it went so far. */
  show(id: string) {
    const plan = planFor(this.progress.craft, id), set = (name: string, text: string) => { document.getElementById(name)!.textContent = text; }, best = plan && this.progress.best[plan.id];
    const name = plan?.name ?? 'Free Flight', text = plan?.text ?? 'Terbang sesuka hati. Dekati bintang kuning untuk memulai misi.', bestText = best ? `Best ${tell(plan, best.value)}` : '';
    this.id = plan ? id : 'bebas'; const { input } = this.rows.get(this.id)!, list = input.closest('.list')!;
    input.checked = true;
    if (list.scrollWidth > list.clientWidth) list.scrollLeft = [...this.rows.keys()].indexOf(this.id) * list.clientWidth;
    document.getElementById('brief-content')!.scrollTop = 0;
    set('plan-name', name); set('plan-text', text); set('plan-best', bestText);
    set('home-mission-name', name); set('home-mission-text', text); set('home-mission-best', bestText);
    document.getElementById('home-mission-stars')!.replaceChildren(...(plan ? [stars(best?.stars ?? 0)] : []));
    document.getElementById('goals')!.replaceChildren(...goals(plan).map(([count, text]) => { const li = make('li'); li.append(stars(count), make('span', '', text)); return li; }));
  }
  refresh() {
    const { best, stars: sum, most } = this.progress, tally = `${sum}/${most} stars`; document.getElementById('sum')!.textContent = tally; document.getElementById('home-sum')!.textContent = tally; document.getElementById('wipe')!.hidden = !sum;
    for (const p of PLANS) this.rows.get(p.id)!.won.replaceChildren(stars(best[p.id]?.stars ?? 0)); this.show(this.id);
  }
}
