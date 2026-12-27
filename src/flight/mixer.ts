/** Stick positions from -1 to 1. Positive: right wing down, nose up, nose right. */
export interface Stick { roll: number; pitch: number; yaw: number }
/** Angles in radians. Positive lifts the trailing edge. */
export interface Surfaces { ailL: number; ailR: number; rudL: number; rudR: number }

export const AILERON_MAX = 0.35, RUDDERVATOR_MAX = 0.4, SERVO_RATE = 5; // rad, rad, rad/s

const unit = (x: number) => Math.min(1, Math.max(-1, x));
export const approach = (from: number, to: number, step: number) => from + Math.min(step, Math.max(-step, to - from));

/** The V-tail does the work of elevator and rudder: together for pitch, against each other for yaw. */
export function mix({ roll, pitch, yaw }: Stick): Surfaces {
  return {
    ailL: -unit(roll) * AILERON_MAX, ailR: unit(roll) * AILERON_MAX,
    rudL: unit(pitch + yaw) * RUDDERVATOR_MAX, rudR: unit(pitch - yaw) * RUDDERVATOR_MAX,
  };
}

/** Moves every surface toward its command no faster than a servo can. */
export function servos(now: Surfaces, want: Surfaces, dt: number): Surfaces {
  const step = SERVO_RATE * dt;
  return { ailL: approach(now.ailL, want.ailL, step), ailR: approach(now.ailR, want.ailR, step), rudL: approach(now.rudL, want.rudL, step), rudR: approach(now.rudR, want.rudR, step) };
}
