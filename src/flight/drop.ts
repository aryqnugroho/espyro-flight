import { Vector3 } from 'three';
import type { Ground } from './flight';

const STEP = 1 / 60, G = 9.81;
/** Slowing by the air per metre and m/s: a 500 g box of 84 x 58 x 38 mm with a ribbon. Estimated, never measured. */
const DRAG = 0.006;
/** Mass of the package in kg. */
export const PACKAGE = 0.5;

/** A package on its way down. The mark on the gimbal picture runs the same steps ahead of time, so it shows where a drop really ends. */
export class Fall {
  readonly position = new Vector3(); readonly velocity = new Vector3(); done = false; wet = false;
  private time = 0; private debt = 0; private wind = new Vector3();
  constructor(private ground: Ground) {}

  /** `delay` is the time until the doors are open: the aircraft carries the package on until then. */
  release(position: Vector3, velocity: Vector3, time: number, delay = 0) {
    this.position.copy(position).addScaledVector(velocity, delay); this.velocity.copy(velocity); this.time = time + delay; this.debt = 0; this.done = this.wet = false;
    return this;
  }
  advance(dt: number) { this.debt += dt; while (!this.done && this.debt >= STEP) { this.debt -= STEP; this.step(); } }
  finish() { while (!this.done) this.step(); return this; }

  private step() {
    const { position: p, velocity: v, wind, ground } = this, floor = Math.max(0, ground.height(p.x, p.z));
    this.time += STEP; wind.set(0, 0, 0); ground.wind?.(p, p.y - floor, this.time, wind);
    wind.subVectors(v, wind); v.addScaledVector(wind, -DRAG * wind.length() * STEP); v.y -= G * STEP; p.addScaledVector(v, STEP);
    const under = Math.max(0, ground.height(p.x, p.z));
    if (p.y <= under) { p.y = under; this.done = true; this.wet = ground.height(p.x, p.z) < 0.1 || !!ground.water?.(p.x, p.z); }
  }
}
