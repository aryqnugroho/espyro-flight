import { Vector3 } from 'three';

/** Everything that makes one aircraft fly differently from the other. Metres, kilograms, newtons, seconds, radians. */
export type AirframeId = 'prigateir' | 'sadya';
export type Part = 'belly' | 'tail' | 'wingL' | 'wingR' | 'nose';

interface Numbers {
  id: AirframeId; name: string;
  /** Take-off mass with the 500 g payload, wing area, and the stall in level flight at that mass. */
  mass: number; wing: number; stallSpeed: number;
  /** Lift against the angle of attack: at 0, per radian, where the curve bends (`knee`), where it stalls, and at -0.19 rad. */
  lift0: number; liftSlope: number; knee: number; stall: number; liftLow: number;
  drag0: number; dragLift: number; /** Of the propeller while it idles. */ dragIdle: number; side: number;
  /** Standing still, and the speed at which it would reach zero. */
  thrust: number; thrustZero: number;
  /** Angular accelerations (rad/s2) at 22 m/s for full travel, and dampings (1/s). */
  roll: number; rollDamp: number; dihedral: number; pitch: number; pitchDamp: number; stability: number; trim: number; yaw: number; yawDamp: number; vane: number;
  /** Rolling and yawing to the left that a propeller in front causes at full power (rad/s2). */
  torque: number; swirl: number;
  /** Yaw against the turn from full ailerons (rad/s2 at 22 m/s and lift 1). */
  adverse: number;
  /** Share of the elevator that is lost in the wake of a stalled wing, and of the nose-down moment that ends the stall. */
  wake: number; wakeHold: number;
  /** What full stick asks for in Manual: roll, pitch up, pitch down (rad/s), and in FBWA: gain and limit of the roll. */
  rates: { roll: number; up: number; down: number; bankGain: number; bankRate: number };
  /** How firmly the surfaces chase the wanted rates: roll, pitch, yaw (1/s). */
  grip: [roll: number, pitch: number, yaw: number];
  /** FBWA keeps this speed at full mass. */
  slowest: number;
  /** Speeds of AUTO and Land. */
  approach: { side: number; pattern: number; final: number; short: number };
  /** Elevator and rudder share both surfaces of a V-tail; a T-tail has one for each. */
  tail: 'v' | 't';
  /** Seconds of level cruise in a full battery, and the throttle of that cruise. */
  endurance: number; cruisePower: number;
  /** Parts that touch first, from the centre of gravity (right, up, aft). */
  feet: [part: Part, x: number, y: number, z: number][];
  /** Lying on the ground: nose up by this angle, centre of gravity this high. */
  restPitch: number; restHeight: number;
}

const G = 9.81, RHO = 1.2;

/** The numbers, and what follows from them. */
function airframe(n: Numbers) {
  const liftMax = 2 * n.mass * G / (RHO * n.wing * n.stallSpeed ** 2), kneeLift = n.lift0 + n.liftSlope * n.knee;
  return { ...n, liftMax, kneeLift, highSlope: (liftMax - kneeLift) / (n.stall - n.knee), feet: n.feet.map(([part, x, y, z]) => ({ part, at: new Vector3(x, y, z) })) };
}
export type FlightModel = ReturnType<typeof airframe>;

/** LELA division: V-tail, motor pushing at the tail, light and quick. Handling chosen for feel. */
export const PRIGATEIR = airframe({
  id: 'prigateir', name: 'PRIGATEIR',
  mass: 4.3, wing: 0.39, stallSpeed: 11,
  lift0: 0.2, liftSlope: 4.8, knee: 0.085, stall: 0.167, liftLow: -0.71,
  drag0: 0.035, dragLift: 0.039, dragIdle: 0.016, side: 0.7,
  thrust: 36, thrustZero: 68,
  roll: 31, rollDamp: 9, dihedral: 4, pitch: 11, pitchDamp: 6, stability: 26, trim: 0.02, yaw: 6, yawDamp: 3, vane: 16,
  torque: 0, swirl: 0, adverse: 0, wake: 0, wakeHold: 0,
  rates: { roll: 3.6, up: 2.2, down: 1.6, bankGain: 3.4, bankRate: 2.6 }, grip: [10, 8, 6], slowest: 16.1,
  approach: { side: 23, pattern: 22, final: 21, short: 19 },
  tail: 'v', endurance: 20 * 60, cruisePower: 0.365,
  feet: [['belly', 0.025, -0.073, -0.393], ['belly', -0.025, -0.073, -0.393], ['tail', 0, -0.161, 0.552], ['wingR', 1.0, 0.045, 0.05], ['wingL', -1.0, 0.045, 0.05], ['nose', 0, -0.02, -0.458]],
  restPitch: -0.093, restHeight: 0.11, // on its skids and lower fin
});

/**
 * Fixed Wing division: T-tail, motor pulling in the nose.
 * From the data of the team: mass 5.183 kg, wing 0.48 m2, stall 13 m/s (their later calculation, not the 29.5 km/h of the proposal), static thrust
 * 62.7 N, top speed 127 to 135 km/h, motor torque 1.38 Nm and about 12 minutes on 10,000 mAh (eCalc).
 * Estimated from its shape and mass, because the team never measured them: everything in the lines of roll, pitch and yaw, `torque` to `grip`,
 * the lift curve below the stall and the drag. Tune the feel there. The full 1.38 Nm would roll it half as fast again as `torque`;
 * on a real aircraft a motor mount set slightly to the right takes some of it away.
 */
export const SADYA = airframe({
  id: 'sadya', name: 'SADYA NADYANTARA',
  mass: 5.183, wing: 0.48, stallSpeed: 13,
  lift0: 0.2, liftSlope: 4.6, knee: 0.1, stall: 0.185, liftLow: -0.674,
  drag0: 0.036, dragLift: 0.041, dragIdle: 0.022, side: 0.75,
  thrust: 62.7, thrustZero: 47,
  roll: 21, rollDamp: 8, dihedral: 3, pitch: 9, pitchDamp: 7, stability: 23, trim: 0.02, yaw: 7, yawDamp: 3.4, vane: 15,
  torque: 2, swirl: 0.8, adverse: 2.4, wake: 0.65, wakeHold: 0.55,
  rates: { roll: 2.5, up: 1.7, down: 1.3, bankGain: 2.7, bankRate: 1.8 }, grip: [7, 6, 5], slowest: 17.8,
  approach: { side: 25, pattern: 24, final: 23, short: 21 },
  tail: 't', endurance: 12 * 60, cruisePower: 0.365,
  feet: [['belly', 0.04, -0.112, -0.083], ['belly', -0.04, -0.112, -0.083], ['tail', 0, -0.045, 0.6], ['wingR', 1.035, 0.037, 0.06], ['wingL', -1.035, 0.037, 0.06], ['nose', 0, -0.077, -0.383], ['belly', 0, -0.112, 0.266]],
  restPitch: 0, restHeight: 0.112, // flat on its belly
});

export const AIRFRAMES: Record<AirframeId, FlightModel> = { prigateir: PRIGATEIR, sadya: SADYA };
export const isAirframe = (x: unknown): x is AirframeId => typeof x === 'string' && Object.hasOwn(AIRFRAMES, x);
