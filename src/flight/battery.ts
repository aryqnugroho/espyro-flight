import type { Flight } from './flight';
import { FIELD, TOUCHDOWN } from '../world/terrain';

// Charge is expressed in seconds of level cruise, not measured pack capacity.
const CAPACITY = 20 * 60;
export const CRUISE_POWER = 0.365;

export class Battery {
  remaining = CAPACITY;
  get percent() { return Math.ceil(100 * this.remaining / CAPACITY); }
  get empty() { return this.remaining <= 0; }
  get low() { return this.remaining <= CAPACITY / 4; }

  reset() { this.remaining = CAPACITY; }

  drain(dt: number, power: number) {
    // Avionics draw power even in a glide. Motor load follows the thrust curve.
    const load = 0.08 + 0.92 * (power / CRUISE_POWER) ** 1.3;
    this.remaining = Math.max(0, this.remaining - dt * load);
    if (this.remaining < 1e-7) this.remaining = 0;
  }

  needsReturn(f: Flight) {
    if (this.remaining <= CAPACITY * 0.15) return true;
    const dx = FIELD.x - f.position.x, dz = TOUCHDOWN.z + 760 - f.position.z;
    const distance = Math.hypot(dx, dz);
    const tailwind = (dx * f.wind.x + dz * f.wind.z) / Math.max(1, distance);
    // Land flies the approach at 22 m/s. Reserve time for alignment, final and climb.
    const approach = distance / Math.max(5, 22 + tailwind);
    const final = 760 / Math.max(5, 18 - f.wind.z);
    const climb = Math.max(0, FIELD.height + 82 - f.position.y);
    return this.remaining <= approach + final + 35 + climb * 0.55;
  }
}
