import { AIRFRAMES, type AirframeId } from '../flight/airframes';

/** What a player feels first, in a few words. */
const ABOUT: Record<AirframeId, string> = { prigateir: 'V-tail, ringan dan lincah', sadya: 'T-tail, tenaga lebih besar' };

/** The choice of aircraft: cards below the aircraft on the home screen, tabs on the panel of the hangar. Both always show the same. */
export class Crafts {
  private buttons: [AirframeId, HTMLButtonElement][] = [];
  constructor(choose: (id: AirframeId) => void) {
    for (const host of document.querySelectorAll<HTMLElement>('.crafts')) for (const { id, name } of Object.values(AIRFRAMES)) {
      const b = document.createElement('button'), title = document.createElement('span'), about = document.createElement('small');
      b.type = 'button'; title.textContent = name; about.textContent = ABOUT[id]; b.append(title, about); b.onclick = () => choose(id);
      host.append(b); this.buttons.push([id, b]);
    }
  }
  show(id: AirframeId) { for (const [i, b] of this.buttons) b.setAttribute('aria-pressed', String(i === id)); this.note(''); }
  /** Tells how the download of another aircraft goes. */
  note(text: string) { for (const e of document.querySelectorAll<HTMLElement>('.craft-note')) { e.textContent = text; e.hidden = !text; } }
}
