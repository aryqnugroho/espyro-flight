import { Matrix4, Quaternion, Vector3 } from 'three';
import { Battery } from './battery';
import { AILERON_MAX, RUDDERVATOR_MAX, approach, mix, servos, type Stick, type Surfaces } from './mixer';

export const STEP = 1 / 120;
const G = 9.81, RHO = 1.2;

// Full mass includes the 500 g payload. Calibrate maximum lift at 11 m/s in level flight.
export const MASS = 4.3;
const WING = 0.39, LIFT_0 = 0.2, LIFT_SLOPE = 4.8, STALL = 0.167;
const LIFT_MAX = 2 * MASS * G / (RHO * WING * 11 ** 2);
const KNEE = 0.085, KNEE_LIFT = LIFT_0 + LIFT_SLOPE * KNEE;
const HIGH_SLOPE = (LIFT_MAX - KNEE_LIFT) / (STALL - KNEE);
const DRAG_0 = 0.035, DRAG_LIFT = 0.039, DRAG_IDLE = 0.016, SIDE = 0.7;
const THRUST = 36, THRUST_ZERO = 68; // N standing still, and the speed (m/s) at which it would reach zero
/** Angular accelerations (rad/s2) at 22 m/s for full travel, and dampings (1/s). Chosen for feel. */
const ROLL = 31, ROLL_DAMP = 9, DIHEDRAL = 4, PITCH = 11, PITCH_DAMP = 6, STABILITY = 26, TRIM = 0.02, YAW = 6, YAW_DAMP = 3, VANE = 16, V_REF = 22;

/** Launcher rail: 4.38 m long, 950 to 1571 mm high (team drawing). Its release speed was never measured: 16 m/s is above the stall. */
export const RAIL = { angle: Math.atan(0.6213 / 4.3817), travel: 3.3, speed: 16 };
/** Parts that touch first, in metres from the centre of gravity (right, up, aft). */
const FEET = [[0.025, -0.073, -0.393], [-0.025, -0.073, -0.393], [0, -0.161, 0.552], [1.0, 0.045, 0.05], [-1.0, 0.045, 0.05], [0, -0.02, -0.458]].map((p) => new Vector3(...(p as [number, number, number])));
const CONTACT = ['belly', 'belly', 'tail', 'wingR', 'wingL', 'nose'] as const;
export interface Impact {
  part: typeof CONTACT[number];
  point: Vector3;
  velocity: Vector3;
  normalSpeed: number;
}
/** At rest the aircraft lies on its skids and lower fin: nose down by this angle, centre of gravity this high. */
const REST_PITCH = -0.093, REST_HEIGHT = 0.11, FRICTION = 0.36;

export interface Controls extends Stick { throttle: number }
export type Phase = 'rail' | 'air' | 'slide' | 'stopped' | 'crashed';
export type Crash = 'water' | 'hard' | 'bank' | 'nose' | 'fast' | 'obstacle';
export interface Ground { height(x: number, z: number): number; water?(x: number, z: number): boolean; blocked?(p: Vector3): boolean; /** Movement of the air at a place, `above` metres over the ground. */ wind?(p: Vector3, above: number, time: number, out: Vector3): void }
export interface Landing { sink: number; bank: number; speed: number; x: number; z: number; slide: number }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const unit = (x: number) => clamp(x, -1, 1);

function liftAt(alpha: number) {
  if (alpha > STALL) return (0.55 + (LIFT_MAX - 0.55) * Math.exp(-7 * (alpha - STALL))) * Math.cos(Math.min(1.5, alpha - STALL));
  if (alpha > KNEE) return KNEE_LIFT + HIGH_SLOPE * (alpha - KNEE);
  if (alpha < -0.19) return Math.min(-0.45, -0.71 - 1.8 * (alpha + 0.19)) * Math.cos(Math.max(-1.5, alpha));
  return LIFT_0 + LIFT_SLOPE * alpha;
}

/**
 * The flight itself, without any drawing. World: metres, y up, -z north. Aircraft: nose -z, right wing +x.
 * Assisted, the stick asks for a bank and a climb angle and the aircraft keeps itself out of the stall, as in FBWB of ArduPilot. The game calls this mode FBWA, the name the team uses.
 * Manual, it asks for turn rates.
 */
export class Flight {
  phase: Phase = 'rail';
  readonly battery = new Battery();
  readonly position = new Vector3(); readonly velocity = new Vector3(); readonly attitude = new Quaternion();
  readonly lastPosition = new Vector3(); readonly lastAttitude = new Quaternion();
  surfaces: Surfaces = mix({ roll: 0, pitch: 0, yaw: 0 });
  power = 0; mass = MASS; assisted = true; time = 0;
  /** Movement of the air around the aircraft, m/s. */
  readonly wind = new Vector3();
  crash: Crash | null = null; landing: Landing | null = null;
  impact: Impact | null = null;
  get stalled() { return this.phase === 'air' && (this.alpha > STALL || this.alpha < -0.19); }
  /** Through the air while flying, over the ground otherwise. */
  speed = 0; bank = 0; climb = 0; alpha = 0;
  private rates = new Vector3(); // body axes, rad/s
  private railStart = new Vector3(); private railDistance = 0; private launched = false; private climbOut = 0;
  private room = 0; // spare thrust as a climb angle
  private debt = 0;
  private v = new Vector3(); private right = new Vector3(); private up = new Vector3(); private nose = new Vector3(); private force = new Vector3(); private spin = new Quaternion();

  constructor(private ground: Ground) {}

  get heading() { this.nose.set(0, 0, -1).applyQuaternion(this.attitude); return Math.atan2(this.nose.x, -this.nose.z); }
  get above() { return this.position.y - Math.max(0, this.ground.height(this.position.x, this.position.z)); }
  get stallSpeed() { return Math.sqrt((2 * this.mass * G) / (RHO * WING * LIFT_MAX)); }

  private reset(phase: Phase) {
    this.battery.reset();
    this.impact = null;
    this.phase = phase; this.crash = this.landing = null; this.rates.set(0, 0, 0); this.surfaces = mix({ roll: 0, pitch: 0, yaw: 0 });
    this.launched = false; this.climbOut = this.debt = this.room = this.bank = this.climb = this.alpha = 0;
    this.lastPosition.copy(this.position); this.lastAttitude.copy(this.attitude); this.speed = this.velocity.length();
  }

  /** Puts the aircraft on the launcher; `at` is its centre of gravity there. The rail points north. */
  toLauncher(at: Vector3) {
    this.railStart.copy(at); this.railDistance = 0; this.position.copy(at); this.velocity.set(0, 0, 0); this.power = 0;
    this.attitude.setFromAxisAngle(new Vector3(1, 0, 0), RAIL.angle); this.reset('rail');
  }
  launch() { if (this.phase === 'rail') this.launched = true; }

  /** Starts in level flight. Heading 0 is north, positive to the east. */
  toAir(at: Vector3, heading: number, speed = 25, power = 0.4) {
    this.position.copy(at); this.attitude.setFromAxisAngle(new Vector3(0, 1, 0), -heading);
    this.velocity.set(0, 0, -speed).applyQuaternion(this.attitude); this.ground.wind?.(at, this.above, this.time, this.wind); this.velocity.add(this.wind); this.power = power; this.reset('air');
  }

  /** Runs whole steps for `dt` seconds. Returns how far the picture is between the last two steps. */
  advance(dt: number, controls: Controls) {
    this.debt = Math.min(0.1, this.debt + dt);
    while (this.debt >= STEP) { this.debt -= STEP; this.step(controls); }
    return this.debt / STEP;
  }

  step(controls: Controls) {
    this.lastPosition.copy(this.position); this.lastAttitude.copy(this.attitude); this.time += STEP;
    this.ground.wind?.(this.position, this.above, this.time, this.wind);
    const running = this.phase === 'air' || (this.phase === 'rail' && this.launched);
    this.power = approach(this.power, running ? controls.throttle : 0, (running ? 1.6 : 4) * STEP);
    if (running) this.battery.drain(STEP, this.power);
    if (this.battery.empty) this.power = 0;
    if (this.phase === 'rail') this.slideOnRail(controls);
    else if (this.phase === 'air') this.fly(controls);
    else {
      this.surfaces = servos(this.surfaces, mix({ roll: 0, pitch: 0, yaw: 0 }), STEP);
      if (this.phase === 'slide') this.slide(controls);
    }
    this.speed = this.phase === 'air' ? this.v.copy(this.velocity).sub(this.wind).length() : this.velocity.length();
  }

  private slideOnRail(c: Controls) {
    this.surfaces = servos(this.surfaces, mix(this.launched ? { roll: 0, pitch: 0, yaw: 0 } : c), STEP); // before the launch the stick shows on the surfaces
    if (!this.launched) return;
    this.nose.set(0, 0, -1).applyQuaternion(this.attitude);
    const v = this.velocity.length() + (RAIL.speed ** 2 / (2 * RAIL.travel)) * STEP;
    this.railDistance += v * STEP; this.velocity.copy(this.nose).multiplyScalar(v);
    this.position.copy(this.railStart).addScaledVector(this.nose, this.railDistance);
    if (this.railDistance >= RAIL.travel) { this.phase = 'air'; this.climbOut = 4; }
  }

  private fly(c: Controls) {
    const { v, right, up, nose, rates } = this, V = Math.max(1, v.copy(this.velocity).sub(this.wind).length());
    right.set(1, 0, 0).applyQuaternion(this.attitude); up.set(0, 1, 0).applyQuaternion(this.attitude); nose.set(0, 0, -1).applyQuaternion(this.attitude);
    v.applyQuaternion(this.spin.copy(this.attitude).invert());
    const alpha = Math.atan2(-v.y, -v.z), beta = Math.asin(unit(v.x / V)), pressure = 0.5 * RHO * V * V, k = pressure / (0.5 * RHO * V_REF * V_REF), kv = V / V_REF;
    const p = -rates.z, q = rates.x, r = -rates.y, bank = Math.atan2(-right.y, up.y), climb = Math.asin(unit(this.velocity.y / V));
    const lift = pressure * WING * liftAt(alpha);
    Object.assign(this, { alpha, bank, climb });

    // ---- What the pilot or the assistant asks of the surfaces ----
    let wantP: number, wantQ: number, wantR = (G * Math.sin(bank) * Math.cos(climb)) / V + 3 * beta;
    if (this.assisted) {
      // Keep the established glide path and enough energy for the flare.
      const slowest = (16.1 * this.stallSpeed / 11) / Math.sqrt(Math.max(0.4, Math.cos(bank)));
      if (this.climbOut > 0) this.climbOut = Math.abs(c.pitch) > 0.25 ? 0 : this.climbOut - STEP;
      let path = c.pitch * (c.pitch > 0 ? 0.42 : 0.38);
      if (this.climbOut > 0) path = Math.max(path, 0.2);
      path = Math.min(path, this.room + (V - slowest) * 0.06); // never climbs its speed away
      path = Math.max(path, -Math.asin(Math.min(1, (0.8 + Math.max(0, this.above - 0.4) * 0.5) / V))); // rounds out over the ground
      const pull = clamp(G * Math.cos(climb) + 1.7 * V * (path - climb), -0.3 * G, 3.2 * G) / Math.max(0.45, Math.cos(bank));
      const desiredLift = this.mass * pull / (pressure * WING);
      const targetAlpha = desiredLift > KNEE_LIFT ? KNEE + (desiredLift - KNEE_LIFT) / HIGH_SLOPE : (desiredLift - LIFT_0) / LIFT_SLOPE;
      const wantAlpha = clamp(targetAlpha, -0.13, STALL - 0.02);
      wantP = clamp(3.4 * (unit(c.roll) * 0.96 - bank), -2.6, 2.6);
      wantQ = 5 * (wantAlpha - alpha) + (lift / this.mass - G * Math.cos(climb) * Math.cos(bank)) / V;
      wantR += 0.42 * c.yaw;
    } else {
      wantP = 3.6 * c.roll; wantQ = c.pitch * (c.pitch > 0 ? 2.2 : 1.6); wantR += 0.6 * c.yaw;
    }
    this.surfaces = servos(this.surfaces, mix({
      roll: unit(((10 * (wantP - p) + ROLL_DAMP * kv * p) / k + DIHEDRAL * beta) / ROLL),
      pitch: unit(((8 * (wantQ - q) + PITCH_DAMP * kv * q) / k + STABILITY * (alpha - TRIM)) / PITCH),
      yaw: unit(((6 * (wantR - r) + YAW_DAMP * kv * r) / k - VANE * beta) / YAW),
    }), STEP);

    // ---- What the surfaces and the air do ----
    const { ailL, ailR, rudL, rudR } = this.surfaces, aileron = (ailR - ailL) / (2 * AILERON_MAX), elevator = (rudL + rudR) / (2 * RUDDERVATOR_MAX), rudder = (rudL - rudR) / (2 * RUDDERVATOR_MAX);
    rates.x += (k * (PITCH * elevator - STABILITY * (alpha - TRIM)) - PITCH_DAMP * kv * q) * STEP;
    rates.y -= (k * (YAW * rudder + VANE * beta) - YAW_DAMP * kv * r) * STEP;
    const separation = clamp((alpha - STALL) / 0.16, 0, 1);
    rates.z -= (k * (ROLL * aileron * (1 - 0.65 * separation) - DIHEDRAL * beta) - ROLL_DAMP * kv * p) * STEP;
    rates.x -= k * separation * 0.7 * STEP;
    const cl = lift / (pressure * WING), drag = pressure * WING * (DRAG_0 + DRAG_LIFT * cl * cl + DRAG_IDLE * Math.max(0, 1 - 5 * this.power) + 1.1 * Math.max(0, Math.abs(Math.sin(alpha)) - STALL) ** 1.5 + 0.6 * beta * beta);
    const thrust = this.power ** 1.3 * THRUST * Math.max(0, 1 - V / THRUST_ZERO);
    this.room = (thrust - drag) / (this.mass * G);
    const { force } = this;
    v.copy(this.velocity).sub(this.wind).divideScalar(V);
    force.copy(nose).multiplyScalar(thrust).addScaledVector(v, -drag).addScaledVector(right, -pressure * WING * SIDE * beta);
    force.addScaledVector(v.crossVectors(right, v).normalize(), lift);
    this.velocity.addScaledVector(force, STEP / this.mass); this.velocity.y -= G * STEP;
    this.position.addScaledVector(this.velocity, STEP);
    this.attitude.multiply(this.spin.set((rates.x * STEP) / 2, (rates.y * STEP) / 2, (rates.z * STEP) / 2, 1)).normalize();
    this.touch();
  }

  private touch() {
    if (this.ground.blocked?.(this.position)) { this.fail('obstacle'); return; }
    if (this.above > 1.2) return;
    const foot = this.v;
    let depth = 0, contact = -1;
    for (const [i, offset] of FEET.entries()) {
      foot.copy(offset).applyQuaternion(this.attitude).add(this.position);
      const penetration = Math.max(0, this.ground.height(foot.x, foot.z)) - foot.y;
      if (penetration > depth) { depth = penetration; contact = i; }
    }
    if (contact < 0) return;
    const { x, z } = this.position, sink = -this.velocity.dot(this.normal(x, z)), flat = Math.hypot(this.velocity.x, this.velocity.z), pitch = Math.asin(unit(this.nose.set(0, 0, -1).applyQuaternion(this.attitude).y));
    if (this.wet(x, z)) this.fail('water', contact);
    else if (Math.abs(this.bank) > 0.6) this.fail('bank', contact);
    else if (pitch < -0.35) this.fail('nose', contact);
    else if (sink > 3.2) this.fail('hard', contact);
    else if (flat > 32) this.fail('fast', contact);
    else { this.landing = { sink: Math.max(0, sink), bank: this.bank, speed: flat, x, z, slide: 0 }; this.phase = 'slide'; }
  }
  private wet(x: number, z: number) { return this.ground.height(x, z) < 0.1 || !!this.ground.water?.(x, z); }
  private fail(why: Crash, contact = why === 'obstacle' ? 5 : 0) {
    const point = FEET[contact].clone().applyQuaternion(this.attitude).add(this.position);
    const normalSpeed = Math.max(0, -this.velocity.dot(this.normal(point.x, point.z)));
    this.impact = { part: why === 'nose' ? 'nose' : CONTACT[contact], point, velocity: this.velocity.clone(), normalSpeed };
    this.crash = why;
    this.phase = 'crashed';
    this.velocity.set(0, 0, 0);
    this.position.y = Math.max(this.position.y, Math.max(0, this.ground.height(this.position.x, this.position.z)) + REST_HEIGHT);
  }

  private normal(x: number, z: number) {
    const h = (a: number, b: number) => this.ground.height(a, b), e = 0.5;
    return this.up.set(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize();
  }

  /** On its belly: the ground slows it down, the rudder still turns it a little. */
  private slide(c: Controls) {
    const speed = Math.max(0, Math.hypot(this.velocity.x, this.velocity.z) - FRICTION * G * STEP), heading = this.heading + c.yaw * 0.5 * Math.min(1, speed / 12) * STEP;
    const { x, z } = this.position, ground = this.ground.height(x, z);
    if (this.wet(x, z)) { this.fail('water'); return; }
    if (this.ground.blocked?.(this.position)) { this.fail('obstacle'); return; }
    this.velocity.set(Math.sin(heading) * speed, 0, -Math.cos(heading) * speed); this.position.addScaledVector(this.velocity, STEP); this.landing!.slide += speed * STEP;
    this.position.y += (ground + REST_HEIGHT - this.position.y) * 0.12;
    const up = this.normal(x, z), back = this.v.set(-Math.sin(heading), 0, Math.cos(heading)); back.addScaledVector(up, -back.dot(up)).normalize();
    this.right.crossVectors(up, back);
    const rest = this.spin.setFromRotationMatrix(new Matrix4().makeBasis(this.right, up, back)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), REST_PITCH));
    this.attitude.slerp(rest, 0.05); this.bank *= 0.95;
    if (speed === 0 && this.attitude.angleTo(rest) < 0.01) this.phase = 'stopped';
  }
}
