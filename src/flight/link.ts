import type { Vector3 } from 'three';
import type { Controls, Flight } from './flight';
import { reach } from './wind';

/** Antenna of the ground crew: mast at the pit, metres above the strip. */
const MAST = { x: 32, z: -15, high: 4.2 }, RANGE = 4300, WAIT = 10; // m to silence, s until the return starts (fail-safe rule of KRTI)
export const WEAK = 0.4, LOST = 0.03, BACK = 0.45;
const CIRCLE = 260, HEIGHT = 100, SPEED = 26; // m, m above the strip, m/s
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Strength of the radio link from 0 to 1. The antenna is turned toward the river and reaches farther there. The link falls with distance, and faster when the ground comes near the line of sight. */
export function signalAt(p: Vector3, field: { x: number; z: number; height: number }, height: (x: number, z: number) => number) {
  const x = field.x + MAST.x, z = field.z + MAST.z, y = field.height + MAST.high, d = Math.hypot(reach(p.x - x, p.z - z), p.y - y), need = 1 + d * 0.006;
  let clear = 1;
  for (let i = 3; i <= 10; i++) { const t = i / 10, px = x + (p.x - x) * t, pz = z + (p.z - z) * t; clear = Math.min(clear, (y + (p.y - y) * t - Math.max(0, height(px, pz))) / need); }
  return clamp(1 - (d / RANGE) ** 2, 0, 1) * (1 - 0.6 * (1 - clamp(clear, 0, 1)) * clamp(d / 1200, 0, 1));
}

export type Pilot = 'player' | 'auto' | 'rtl' | 'failsafe';
/** Watches the link and decides who flies. The return after a lost link ends by itself; the one the player asked for ends at a touch of the stick. */
export class Link {
  strength = 1; pilot: Pilot = 'player';
  /** Seconds left until the return takes over, or 0. */
  countdown = 0;
  private resume: 'player' | 'auto' = 'player';
  batteryTriggered = false;
  private centered = false;
  landing = false;
  reset() {
    this.strength = 1; this.pilot = 'player'; this.countdown = 0; this.resume = 'player';
    this.batteryTriggered = this.landing = this.centered = false;
  }
  returnForBattery() {
    if (this.batteryTriggered) return false;
    this.batteryTriggered = this.landing = true;
    this.countdown = 0;
    this.pilot = 'rtl';
    this.resume = 'player';
    return true;
  }
  releaseLanding() {
    this.landing = false;
    this.pilot = 'player';
  }
  toggle() {
    if (this.pilot === 'failsafe') return;
    this.landing = false;
    this.pilot = this.pilot === 'rtl' ? 'player' : 'rtl';
    this.countdown = 0;
  }
  setAuto(on: boolean) { if (this.pilot === 'failsafe') return; if (on) { this.pilot = 'auto'; this.countdown = 0; } else if (this.pilot === 'auto') this.pilot = 'player'; }

  /** Returns what has just changed, for the message on the screen. */
  update(dt: number, signal: number, stick: Controls): 'taken' | 'returned' | null {
    this.strength += (signal - this.strength) * (1 - Math.exp(-2.5 * dt));
    if (this.landing) {
      const movement = Math.max(Math.abs(stick.roll), Math.abs(stick.pitch), Math.abs(stick.yaw));
      if (movement < 0.1) this.centered = true;
      if (this.strength > LOST && this.centered && movement > 0.3) {
        this.releaseLanding();
        return 'returned';
      }
      return null;
    }
    if (this.pilot === 'rtl' && Math.max(Math.abs(stick.roll), Math.abs(stick.pitch), Math.abs(stick.yaw)) > 0.3) { this.pilot = 'player'; return 'returned'; }
    if (this.pilot === 'failsafe') { if (this.strength > BACK) { this.pilot = this.resume; return 'returned'; } return null; }
    if (this.pilot === 'rtl') return null;
    if (this.strength > LOST + 0.03) this.countdown = 0;
    else if (this.strength < LOST && !this.countdown) this.countdown = WAIT;
    else if (this.countdown && (this.countdown -= dt) <= 0) { this.countdown = 0; this.resume = this.pilot === 'auto' ? 'auto' : 'player'; this.pilot = 'failsafe'; return 'taken'; }
    return null;
  }
}

/** Return to launch: climb to a safe height, fly home, then circle over the field. Needs the assisted mode. */
export function homeward(f: Flight, field: { x: number; z: number; height: number }): Controls {
  const dx = field.x - f.position.x, dz = field.z - f.position.z, d = Math.hypot(dx, dz), track = Math.atan2(f.velocity.x, -f.velocity.z);
  const aim = Math.atan2(dx, -dz) + (Math.PI / 2) * clamp((2 * CIRCLE - d) / CIRCLE, 0, 1.5), off = Math.atan2(Math.sin(aim - track), Math.cos(aim - track)); // straight home, bending into a left circle
  const low = field.height + HEIGHT - f.position.y;
  return { roll: clamp(off * 1.3, -0.62, 0.62), pitch: clamp(low * 0.03, -0.35, 0.55), yaw: 0, throttle: clamp(0.46 + (SPEED - f.speed) * 0.06 + clamp(low * 0.012, -0.1, 0.35), 0.15, 1) };
}
