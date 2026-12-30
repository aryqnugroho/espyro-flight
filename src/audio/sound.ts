export type Cue = 'launch' | 'doors' | 'release' | 'impact' | 'tepat' | 'meleset' | 'report' | 'point' | 'beep' | 'missed' | 'done' | 'belly' | 'crash' | 'alarm' | 'click' | 'shutter';
/** What the running sounds follow. `away` is the distance from the ear to the aircraft in metres. */
export interface Hearing { power: number; speed: number; away: number; sliding: boolean }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const BEAT = 0.75, BAR = 4 * BEAT; // 80 beats a minute
const D = [146.83, 220, 293.66, 369.99], B = [123.47, 185, 246.94, 293.66], G = [98, 196, 246.94, 293.66], A = [110, 220, 277.18, 329.63];
const SONG = [D, B, G, A, D, G, B, A], PLUCKS = [0, 2, 1, 3, 2, 3, 1, 2];

/** Every sound is made here while the game runs: no samples and no songs. The recipes are those of the LELA film (sound.py in ESPYRO Base). */
export class Sound {
  effects = true; music = true;
  private ctx: AudioContext | null = null; private fx!: GainNode; private tune!: GainNode; private hum!: GainNode; private noise!: AudioBuffer;
  private blades!: OscillatorNode; private whine: OscillatorNode[] = []; private dull!: BiquadFilterNode; private wash!: ReturnType<Sound['layer']>; private wind!: ReturnType<Sound['layer']>; private scrape!: ReturnType<Sound['layer']>;
  private bar = 0; private next = 0; private quiet = true;

  /** Browsers allow sound only after a press, so this is called on each one. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume(); return; }
    if (!(this.effects || this.music) || !window.AudioContext) return;
    const c = this.ctx = new AudioContext(), gain = (to: AudioNode, value: number) => { const g = c.createGain(); g.gain.value = value; g.connect(to); return g; };
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 12; limit.connect(c.destination);
    this.fx = gain(limit, 0); this.tune = gain(limit, 0); this.hum = gain(this.fx, 0); this.next = c.currentTime + 0.3;
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const data = this.noise.getChannelData(0); for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Blade beat with its overtones, and the whine of the motor.
    const n = 15, real = new Float32Array(n), imag = new Float32Array(n); for (let k = 1; k < n; k++) { imag[k] = Math.cos(0.4 * k * k) / k ** 1.15; real[k] = Math.sin(0.4 * k * k) / k ** 1.15; }
    this.dull = c.createBiquadFilter(); this.dull.type = 'lowpass'; this.dull.connect(gain(this.hum, 0.3));
    this.blades = c.createOscillator(); this.blades.setPeriodicWave(c.createPeriodicWave(real, imag)); this.blades.connect(this.dull); this.blades.start();
    this.whine = [14, 21.02].map((_, i) => { const o = c.createOscillator(); o.connect(gain(this.hum, [0.02, 0.01][i])); o.start(); return o; });
    this.wash = this.layer(0.8, this.hum); this.wind = this.layer(0.5, this.fx); this.scrape = this.layer(0.6, this.fx);
  }
  pause(on: boolean) { if (!this.ctx) return; if (on) void this.ctx.suspend(); else void this.ctx.resume(); }
  get state() { return { running: this.ctx?.state === 'running', effects: this.fx?.gain.value ?? 0, music: this.tune?.gain.value ?? 0 }; }

  /** Noise without end through a band that can move. */
  private layer(q: number, to: AudioNode) {
    const c = this.ctx!, s = c.createBufferSource(), band = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; band.type = 'bandpass'; band.Q.value = q; g.gain.value = 0;
    s.connect(band).connect(g).connect(to); s.start(0, Math.random() * 3); return { band, gain: g };
  }

  /** Once per frame. Without `hear` nothing flies, as in a menu: the effects fall silent and the music stays. */
  update(hear: Hearing | null) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t = c.currentTime, to = (p: AudioParam, v: number, s = 0.06) => p.setTargetAtTime(v, t, s); this.quiet = !hear || !this.effects;
    to(this.fx.gain, this.quiet ? 0 : 0.8, 0.05); to(this.tune.gain, this.music ? 0.34 : 0, 0.3);
    if (hear) {
      const { power, speed, away } = hear, rush = clamp((speed - 9) / 32, 0, 1.2), near = clamp(9 / Math.max(1, away), 0, 1) ** 0.75, rate = 72 * (0.25 + 0.75 * power) * (1 + 0.16 * rush);
      to(this.blades.frequency, rate); this.whine.forEach((o, i) => to(o.frequency, rate * [14, 21.02][i])); to(this.dull.frequency, 1500 * (0.35 + 0.65 * near)); to(this.hum.gain, power ** 1.4 * near);
      to(this.wash.band.frequency, 260 + 900 * rush + 300 * power); to(this.wash.gain.gain, 0.22);
      const close = clamp(30 / Math.max(1, away), 0, 1); to(this.wind.band.frequency, 380 + 1300 * rush * close); to(this.wind.gain.gain, 0.03 + 0.3 * rush * rush * close); // from far away only the breeze is left
      to(this.scrape.band.frequency, 300 + 40 * speed); to(this.scrape.gain.gain, hear.sliding ? clamp(speed / 16, 0, 1) * 0.55 * close : 0, 0.03);
    }
    if (this.music) { if (this.next < t) this.next = t + 0.05; while (this.next < t + 1.2) { this.play(this.bar++, this.next); this.next += BAR; } }
  }

  /** One bar: a soft chord, and over it single notes that rest now and then. */
  private play(bar: number, at: number) {
    const c = this.ctx!, chord = SONG[bar % SONG.length], soft = c.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 700; soft.connect(this.tune);
    for (const [i, f] of chord.entries()) for (const off of [-3, 3]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = off; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.07 - 0.009 * i, at + 1); g.gain.setValueAtTime(0.07 - 0.009 * i, at + BAR - 0.4); g.gain.linearRampToValueAtTime(0, at + BAR + 0.8); o.connect(g).connect(soft); o.start(at); o.stop(at + BAR + 0.9); }
    if (bar % 16 > 1) PLUCKS.forEach((k, i) => { if (i % 4 === 0 || Math.random() < 0.62) this.mallet(chord[k] * 2, at + (i * BEAT) / 2, 0.06 + (i % 4 ? 0 : 0.03), 0.42, this.tune); });
  }

  private mallet(f: number, at: number, loud: number, decay = 0.28, to: AudioNode = this.fx) {
    for (const [k, part, fade] of [[1, 1, decay], [3.98, 0.25, 0.05]]) this.tone('sine', f * k, at, loud * part, fade, to);
  }
  private tone(type: OscillatorType, f: number, at: number, loud: number, decay: number, to: AudioNode = this.fx, end = f) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, at); if (end !== f) o.frequency.exponentialRampToValueAtTime(end, at + decay);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + 0.003); g.gain.setTargetAtTime(0, at + 0.003, decay); o.connect(g).connect(to); o.start(at); o.stop(at + decay * 7 + 0.05);
  }
  /** A burst of noise whose band moves from one pitch to another. */
  private gust(at: number, loud: number, length: number, from: number, end: number, rise = 0.01) {
    const c = this.ctx!, s = c.createBufferSource(), band = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; band.type = 'bandpass'; band.Q.value = 0.8; band.frequency.setValueAtTime(from, at); band.frequency.exponentialRampToValueAtTime(end, at + length);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + rise); g.gain.exponentialRampToValueAtTime(0.001, at + length); s.connect(band).connect(g).connect(this.fx); s.start(at, Math.random()); s.stop(at + length);
  }

  /** `loud` below 1 is for sounds from far away. */
  cue(what: Cue, loud = 1) {
    const c = this.ctx; if (!c || c.state !== 'running' || this.quiet) return;
    const t = c.currentTime + 0.01;
    if (what === 'launch') { this.tone('sine', 95, t, 0.7, 0.12, this.fx, 48); this.gust(t, 0.9, 0.7, 260, 2600, 0.16); }
    if (what === 'doors') { this.tone('sawtooth', 360, t, 0.16, 0.12, this.fx, 410); this.tone('square', 720, t, 0.07, 0.12, this.fx, 820); }
    if (what === 'release') { this.gust(t, 0.35, 0.05, 2600, 1800, 0.001); this.tone('sine', 110, t, 0.35, 0.06); }
    if (what === 'impact') { this.tone('triangle', 130, t, 0.7 * loud, 0.09, this.fx, 60); this.gust(t, 0.9 * loud, 0.22, 900, 300, 0.003); }
    if (what === 'tepat') [587.33, 880, 1174.66].forEach((f, i) => this.mallet(f, t + i * 0.1, 0.3, 0.35));
    if (what === 'report') [880, 1174.66].forEach((f, i) => this.mallet(f, t + i * 0.12, 0.26));
    if (what === 'point') this.mallet(1174.66, t, 0.32, 0.22);
    if (what === 'beep') this.tone('sine', 880, t, 0.16, 0.03);
    if (what === 'done') [587.33, 739.99, 880, 1174.66].forEach((f, i) => this.mallet(f, t + i * 0.12, 0.3, 0.45));
    if (what === 'meleset' || what === 'missed') [369.99, 293.66].forEach((f, i) => this.mallet(f, t + i * 0.18, 0.3));
    if (what === 'belly') { this.tone('sine', 85, t, 0.8, 0.12, this.fx, 50); this.gust(t, 0.6, 0.3, 900, 400, 0.004); }
    if (what === 'crash') { this.tone('sine', 62, t, 1, 0.2, this.fx, 38); this.gust(t, 1, 0.8, 2400, 220, 0.003); for (let i = 0; i < 5; i++) this.gust(t + 0.06 + 0.09 * i + Math.random() * 0.05, 0.4, 0.05, 3200, 1500, 0.001); }
    if (what === 'alarm') for (const d of [0, 0.22]) this.tone('triangle', 990, t + d, 0.36, 0.05);
    if (what === 'shutter') for (const d of [0, 0.07]) this.gust(t + d, 0.32, 0.035, 5200, 2600, 0.001);
    if (what === 'click') this.tone('sine', 1500, t, 0.3, 0.014);
  }
}
