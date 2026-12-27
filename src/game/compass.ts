const SPAN = 120, STEP = 15, NAMES = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL']; // degrees across the tape, degrees between ticks
const near = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The strip of directions in the flight data: what lies ahead is in the middle, and what lies elsewhere waits at the edge it is nearest to. */
export class Compass {
  private width = 0; private names: HTMLElement[]; private marks: Record<'strip' | 'task', HTMLElement>;
  constructor(private root: HTMLElement) {
    this.names = NAMES.map((name) => { const e = document.createElement('b'); e.textContent = name; root.append(e); return e; });
    this.marks = { strip: root.querySelector('.strip')!, task: root.querySelector('.task')! };
    new ResizeObserver(() => { this.width = root.clientWidth; root.style.backgroundSize = `${(STEP / SPAN) * this.width}px 100%`; }).observe(root);
  }
  /** All in degrees. `heading` counts from true north, the places from the nose; null hides the star. */
  update(heading: number, strip: number, task: number | null) {
    const { width: w, root } = this, at = (d: number) => w / 2 + (d / SPAN) * w;
    root.style.backgroundPositionX = `${(at(near(-heading)) % ((STEP / SPAN) * w)).toFixed(1)}px`;
    this.names.forEach((e, i) => { const d = near(i * 45 - heading); e.style.opacity = Math.abs(d) < SPAN / 2 - 4 ? '1' : '0'; e.style.translate = `${at(d).toFixed(1)}px`; });
    const edge = SPAN / 2 - 6, side = (d: number | null) => (d === null || Math.abs(near(d)) <= edge ? 0 : Math.sign(near(d))), both = side(strip) && side(strip) === side(task) ? 24 : 0;
    for (const [key, d] of [['strip', strip], ['task', task]] as const) {
      const e = this.marks[key]; e.hidden = d === null; if (d === null) continue;
      const turn = near(d), out = Math.abs(turn) > edge, inset = 12 + (key === 'strip' ? both : 0); e.style.translate = `${out ? (turn < 0 ? inset : w - inset) : at(turn).toFixed(1)}px`; e.classList.toggle('left', out && turn < 0); e.classList.toggle('right', out && turn > 0);
    }
  }
}
