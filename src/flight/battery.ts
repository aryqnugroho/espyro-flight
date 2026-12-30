import { PRIGATEIR, type FlightModel } from './airframes';
import type { Flight } from './flight';
import { FIELD, TOUCHDOWN } from '../world/terrain';

// Charge is expressed in seconds of level cruise, not measured pack capacity.
export class Battery {
  /** Set by the flight when the aircraft changes. */ model: FlightModel = PRIGATEIR;
  remaining = PRIGATEIR.endurance;
  get percent() { return Math.ceil(100 * this.remaining / this.model.endurance); }
  get empty() { return this.remaining <= 0; }
  get low() { return this.remaining <= this.model.endurance / 4; }

  reset() { this.remaining = this.model.endurance; }

  drain(dt: number, power: number) {
    // Avionics draw power even in a glide. Motor load follows the thrust curve.
    const load = 0.08 + 0.92 * (power / this.model.cruisePower) ** 1.3;
    this.remaining = Math.max(0, this.remaining - dt * load);
    if (this.remaining < 1e-7) this.remaining = 0;
  }

  needsReturn(f: Flight) {
    if (this.remaining <= this.model.endurance * 0.15) return true;
    const dx = FIELD.x - f.position.x, dz = TOUCHDOWN.z + 760 - f.position.z;
    const distance = Math.hypot(dx, dz);
    const tailwind = (dx * f.wind.x + dz * f.wind.z) / Math.max(1, distance);
    // Land flies the way there at the speed of the pattern. Reserve time for alignment, final and climb.
    const { pattern, short } = this.model.approach;
    const approach = distance / Math.max(5, pattern + tailwind);
    const final = 760 / Math.max(5, short - 1 - f.wind.z);
    const climb = Math.max(0, FIELD.height + 82 - f.position.y);
    return this.remaining <= approach + final + 35 + climb * 0.55;
  }
}
