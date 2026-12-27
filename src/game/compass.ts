const SPAN = 120, NAMES = ['N', '30', '60', 'E', '120', '150', 'S', '210', '240', 'W', '300', '330']; // degrees across the tape; a name every 30 degrees
const near = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The heading tape of a head-up display, drawn on the bare picture: what lies ahead is in the middle, and what lies elsewhere waits at the edge it is nearest to. */
export class Compass {
  private width = 0; private names: HTMLElement[]; private tape: HTMLElement; private figure: HTMLElement; private marks: Record<'strip' | 'task', HTMLElement>;
  constructor(root: HTMLElement) {
    this.tape = root.querySelector('.tape')!; this.figure = root.querySelector('#hdg')!;
    this.names = NAMES.map((name) => { const e = document.createElement('b'); e.textContent = name; e.classList.toggle('main', !/\d/.test(name)); this.tape.append(e); return e; });
    this.marks = { strip: root.querySelector('.strip')!, task: root.querySelector('.task')! };
    new ResizeObserver(() => { this.width = root.clientWidth; this.tape.style.setProperty('--ten', `${(10 / SPAN) * this.width}px`); }).observe(root);
  }
  /** All in degrees. `heading` counts from true north, the places from the nose; null hides the star. */
  update(heading: number, strip: number, task: number | null) {
    const { width: w } = this, at = (d: number) => w / 2 + (d / SPAN) * w, text = `${String((Math.round(heading) + 360) % 360).padStart(3, '0')}°`; if (this.figure.textContent !== text) this.figure.textContent = text;
    this.tape.style.setProperty('--shift', `${(at(near(-heading)) % ((10 / SPAN) * w)).toFixed(1)}px`);
    this.names.forEach((e, i) => { const d = near(i * 30 - heading); e.style.visibility = Math.abs(d) < SPAN / 2 + 5 ? '' : 'hidden'; e.style.translate = `${at(d).toFixed(1)}px`; });
    const edge = SPAN / 2 - 6, side = (d: number | null) => (d === null || Math.abs(near(d)) <= edge ? 0 : Math.sign(near(d))), both = side(strip) && side(strip) === side(task) ? 31 : 0;
    for (const [key, d] of [['strip', strip], ['task', task]] as const) {
      const e = this.marks[key]; e.hidden = d === null; if (d === null) continue;
      const turn = near(d), out = Math.abs(turn) > edge, inset = 12 + (key === 'strip' ? both : 0); e.style.translate = `${out ? (turn < 0 ? inset : w - inset) : at(turn).toFixed(1)}px`; e.classList.toggle('left', out && turn < 0); e.classList.toggle('right', out && turn > 0);
    }
  }
}
