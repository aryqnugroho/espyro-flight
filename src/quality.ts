/** The strength to start with, from the time in ms that one finished frame takes on this graphics card. A weak card would otherwise stutter until the frames below have been counted. */
export const fitting = (ms: number, most: number) => Math.min(most, ms < 9 ? 3 : ms < 14 ? 2 : ms < 30 ? 1 : 0);

/** Takes back effects first and then resolution when frames take too long. It never raises them again, so the picture does not swing. */
export class Quality {
  scale = 1;
  /** Strength of the effects, see `power` in `world.ts`. */ constructor(public power = 0) {}
  private times: number[] = []; private before = 0; private done = false;
  /** Feed the length of each frame in ms. True means that `scale` or `power` has changed. */
  feed(ms: number) {
    if (this.done || ms > 250) return false; // a hidden tab is not a slow frame
    this.times.push(ms);
    if (this.times.length < 90) return false;
    // The mean without the slowest tenth. The one in the middle calls a mix of 17 and 33 ms smooth.
    const sorted = this.times.sort((a, b) => a - b), usual = sorted.slice(0, 81).reduce((a, b) => a + b) / 81, steady = sorted[80] - sorted[9] < 2.5, slow = usual >= 21 || (usual >= 18.6 && !steady); this.times = []; // steady at 20 ms is a screen of 50 Hz
    if (slow && this.power > 0) { this.power--; return true; }
    if (this.before && usual > this.before * 0.95) { this.done = true; this.scale /= 0.8; return true; } // no gain: the limit is elsewhere, so take the sharper picture back
    if (!slow) { this.before = 0; return false; }
    this.before = usual; this.scale *= 0.8; this.done = this.scale < 0.45;
    return true;
  }
}
