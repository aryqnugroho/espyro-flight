import { approach } from '../flight/mixer';
import type { Controls } from '../flight/flight';

const REACH = 58; // px from the centre to full travel
const clamp = (x: number) => Math.min(1, Math.max(-1, x));
/** Fine near the centre, full at the edge. */
const curve = (x: number) => clamp(x) * (0.45 + 0.55 * clamp(x) ** 2);

/** Keyboard and touch in one stick. Back (S, or the thumb pulled down) lifts the nose unless `invert` is set. */
export class Input {
  throttle = 0; invert = false; muted = false;
  /** Set by the launch: full power for the climb, then cruise, until the player moves the throttle. */
  private automatic = 0;
  private keys = new Set<string>(); private held = { roll: 0, pitch: 0, yaw: 0 }; private thumb = { x: 0, y: 0 };

  private resetStick: () => void;

  constructor(zone: HTMLElement, stick: HTMLElement, gas: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (this.muted || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey) this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.release());

    let pointer: number | null = null;
    // The stick starts wherever the thumb lands.
    let from = { x: 0, y: 0 }; const knob = stick.firstElementChild as HTMLElement;
    const show = () => {
      const x = this.thumb.x * REACH, y = this.thumb.y * REACH;
      knob.style.transform = `translate(${x}px, ${y}px)`;
      stick.style.setProperty('--travel', `${Math.hypot(x,y)}px`);
      stick.style.setProperty('--direction', `${Math.atan2(y,x)}rad`);
    };
    zone.addEventListener('pointerdown', (e) => {
      if (pointer !== null) return;
      pointer = e.pointerId;
      zone.classList.add('held');
      zone.setPointerCapture(e.pointerId); const r = zone.getBoundingClientRect(); from = { x: e.clientX, y: e.clientY };
      stick.style.translate = `${e.clientX - r.left - stick.offsetLeft - stick.offsetWidth / 2}px ${e.clientY - r.top - stick.offsetTop - stick.offsetHeight / 2}px`;
    });
    zone.addEventListener('pointermove', (e) => {
      if (pointer !== e.pointerId || !zone.hasPointerCapture(e.pointerId)) return;
      const x = (e.clientX - from.x) / REACH, y = (e.clientY - from.y) / REACH, k = Math.max(1, Math.hypot(x, y)); this.thumb = { x: x / k, y: y / k }; show();
    });
    this.resetStick = () => {
      pointer = null;
      this.thumb = { x: 0, y: 0 };
      stick.style.translate = '';
      zone.classList.remove('held');
      show();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      zone.addEventListener(type, e => { if (e.pointerId === pointer) this.resetStick(); });

    const pull = (e: PointerEvent) => { const r = gas.getBoundingClientRect(); this.setThrottle((r.bottom - 22 - e.clientY) / (r.height - 44)); };
    gas.addEventListener('pointerdown', (e) => { gas.setPointerCapture(e.pointerId); pull(e); });
    gas.addEventListener('pointermove', (e) => { if (gas.hasPointerCapture(e.pointerId)) pull(e); });
    gas.addEventListener('keydown', (e) => {
      const to = { ArrowUp: this.throttle + 0.05, ArrowDown: this.throttle - 0.05, Home: 0, End: 1 }[e.key]; if (to === undefined) return;
      e.preventDefault(); e.stopPropagation(); this.setThrottle(to);
    });
  }

  /** Tilt of the gimbal asked for by the keys: 1 looks further down. */
  get tilt() { return Number(this.keys.has('KeyF')) - Number(this.keys.has('KeyR')); }
  setThrottle(x: number) { this.throttle = Math.min(1, Math.max(0, x)); this.automatic = 0; }
  launch() { this.throttle = 1; this.automatic = 4.5; }
  release() { this.keys.clear(); this.resetStick(); this.held = { roll: 0, pitch: 0, yaw: 0 }; this.automatic = 0; }

  read(dt: number): Controls {
    const down = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0), { held } = this;
    const ease = (now: number, want: number) => approach(now, want, (want ? 4 : 7) * dt); // keys have no travel, so they get some here
    held.roll = ease(held.roll, down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft')); held.pitch = ease(held.pitch, down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp')); held.yaw = ease(held.yaw, down('KeyE') - down('KeyQ'));
    const gas = down('ShiftLeft', 'ShiftRight', 'KeyX') - down('KeyZ');
    if (gas) this.setThrottle(this.throttle + gas * 0.6 * dt);
    if (this.automatic > 0 && (this.automatic -= dt) < 1) { this.throttle = Math.max(0.55, this.throttle - 0.5 * dt); if (this.throttle > 0.55) this.automatic = Math.max(0.01, this.automatic); }
    const pitch = clamp(held.pitch + curve(this.thumb.y));
    return { roll: clamp(held.roll + curve(this.thumb.x)), pitch: this.invert ? -pitch : pitch, yaw: held.yaw, throttle: this.throttle };
  }
}
