/** Lowers the picture resolution when frames take too long. It never raises it again, so the picture does not swing. */
export class Quality {
  scale = 1;
  private times: number[] = []; private before = 0; private done = false;
  /** Feed the length of each frame in ms. True means that `scale` has changed. */
  feed(ms: number) {
    if (this.done || ms > 250) return false; // a hidden tab is not a slow frame
    this.times.push(ms);
    if (this.times.length < 90) return false;
    const middle = this.times.sort((a, b) => a - b)[45]; this.times = [];
    if (this.before && middle > this.before * 0.92) { this.done = true; this.scale /= 0.8; return true; } // no gain: the limit is elsewhere, so take the sharper picture back
    if (middle < 21) { this.before = 0; return false; }
    this.before = middle; this.scale *= 0.8; this.done = this.scale < 0.45;
    return true;
  }
}
