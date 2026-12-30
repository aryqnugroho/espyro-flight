import { Vector3 } from 'three';
import { Fall } from './drop';
import type { Controls, Flight, Ground } from './flight';
import { homeward, signalAt } from './link';
import { reach } from './wind';
import { FIELD, TOUCHDOWN } from '../world/terrain';

export type CommandKind = 'takeoff' | 'waypoint' | 'loiter' | 'drop' | 'land';

export type AutoCommand =
  | { kind: 'takeoff'; alt: number }
  | { kind: 'waypoint'; x: number; z: number; alt: number }
  | { kind: 'loiter'; x: number; z: number; alt: number; turns: number }
  | { kind: 'drop'; x: number; z: number; alt: number }
  | { kind: 'land' };

export interface PlanIssue { index: number; message: string }
export interface SurveyGridOptions { cx: number; cz: number; width: number; length: number; headingDeg: number; spacing: number; alt: number }
export interface AutoStep {
  controls: Controls;
  drop: boolean;
  status: 'active' | 'done-rtl' | 'aborted-rtl';
  notice?: string;
  activeIndex: number;
  target: { x: number; z: number } | null;
  label: string;
  distance: number;
}
export interface FieldRef { x: number; z: number; height: number }

export const CRUISE = 26;
export const ALT_DEFAULT = 100;
export const ALT_MIN = 30;
export const ALT_MAX = 200;
export const WP_REACH = 40;
export const LOITER_RADIUS = 120;
export const MAX_COMMANDS = 60;
export const MAX_GO_AROUNDS = 3;
export const SAFE_CLEARANCE = 20;
export const AUTO_LIMIT = 3500;
export const MIN_SIGNAL = 0.3;

const COMMAND_NAMES: Record<CommandKind, string> = {
  takeoff: 'Takeoff',
  waypoint: 'Waypoint',
  loiter: 'Loiter',
  drop: 'Payload Drop',
  land: 'Land',
};

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export const commandName = (kind: CommandKind) => COMMAND_NAMES[kind];
export const hasPosition = (c: AutoCommand): c is Extract<AutoCommand, { x: number; z: number }> => c.kind === 'waypoint' || c.kind === 'loiter' || c.kind === 'drop';

/** Generates back-and-forth waypoint lines covering a rectangle around (cx, cz). */
export function buildSurveyGrid(opts: SurveyGridOptions): AutoCommand[] {
  const width = Math.max(0, opts.width);
  const length = Math.max(40, opts.length);
  const spacing = Math.max(20, opts.spacing);
  const alt = clamp(Math.round(opts.alt), ALT_MIN, ALT_MAX);
  const rad = (opts.headingDeg * Math.PI) / 180;
  // Heading 0 points along -z (strip north), positive rotates clockwise toward +x.
  const ux = Math.sin(rad), uz = -Math.cos(rad);
  const rx = Math.cos(rad), rz = Math.sin(rad);
  const lanes = width <= 0 ? 1 : Math.floor(width / spacing) + 1 + (width % spacing > 1e-6 ? 1 : 0);
  const stepX = lanes > 1 ? width / (lanes - 1) : 0;
  const halfW = width / 2, halfL = length / 2;
  const out: AutoCommand[] = [];
  for (let i = 0; i < lanes; i++) {
    const across = -halfW + i * stepX;
    const from = i % 2 === 0 ? -halfL : halfL;
    const to = -from;
    for (const along of [from, to]) {
      out.push({
        kind: 'waypoint',
        x: Math.round(opts.cx + rx * across + ux * along),
        z: Math.round(opts.cz + rz * across + uz * along),
        alt,
      });
    }
  }
  return out;
}

/** Validates an AUTO plan before upload. Returns Indonesian messages with how to fix each issue. */
export function validatePlan(commands: AutoCommand[], field: FieldRef, height: (x: number, z: number) => number): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const add = (index: number, message: string) => { issues.push({ index, message }); };
  if (!commands.length) {
    add(-1, 'Rencana masih kosong. Tambahkan Takeoff dan minimal satu perintah di peta atau tabel.');
    return issues;
  }
  if (commands.length > MAX_COMMANDS) {
    add(-1, `Terlalu banyak perintah (${commands.length}/${MAX_COMMANDS}). Kurangi waypoint atau perbesar jarak jalur Survey Grid.`);
  }
  if (commands[0].kind !== 'takeoff') {
    add(0, 'Perintah pertama harus Takeoff. Ubah baris ini atau tambahkan Takeoff di awal.');
  }
  const probe = new Vector3();
  let prevX = field.x, prevZ = field.z - 250, prevY = field.height + Math.min(commands[0].kind === 'takeoff' ? commands[0].alt : ALT_DEFAULT, 60);
  let hasPrevPos = false;

  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];
    if (i > 0 && cmd.kind === 'takeoff') {
      add(i, 'Takeoff hanya boleh di urutan pertama. Hapus baris ini atau ubah menjadi Waypoint.');
    }
    if (cmd.kind === 'land' && i < commands.length - 1) {
      add(i, 'Land harus berada di urutan terakhir. Pindahkan ke bawah atau hapus perintah sesudahnya.');
    }
    if (cmd.kind !== 'land') {
      if (!finite(cmd.alt) || cmd.alt < ALT_MIN || cmd.alt > ALT_MAX) {
        add(i, `Ketinggian harus antara ${ALT_MIN} dan ${ALT_MAX} m di atas runway. Ubah nilai ALT.`);
      }
    }
    if (cmd.kind === 'loiter') {
      if (!finite(cmd.turns) || !Number.isInteger(cmd.turns) || cmd.turns < 1 || cmd.turns > 20) {
        add(i, 'Jumlah putaran Loiter harus bilangan bulat 1 sampai 20. Perbaiki kolom Turns.');
      }
    }
    if (hasPosition(cmd)) {
      if (!finite(cmd.x) || !finite(cmd.z)) {
        add(i, 'Koordinat perintah tidak valid. Geser titik di peta atau perbaiki nilainya.');
        continue;
      }
      const dist = reach(cmd.x - field.x, cmd.z - field.z);
      if (dist > AUTO_LIMIT) {
        add(i, `Titik di luar batas aman (${Math.round(dist)} m > ${AUTO_LIMIT} m). Geser lebih dekat ke runway.`);
      }
      const targetY = field.height + (finite(cmd.alt) ? clamp(cmd.alt, ALT_MIN, ALT_MAX) : ALT_DEFAULT);
      const segLen = Math.hypot(cmd.x - prevX, cmd.z - prevZ);

      // Signal check along segment and at endpoint.
      const sigSteps = Math.max(1, Math.ceil(segLen / 120));
      let lowSig = 1;
      for (let s = 0; s <= sigSteps; s++) {
        const t = s / sigSteps;
        probe.set(prevX + (cmd.x - prevX) * t, prevY + (targetY - prevY) * t, prevZ + (cmd.z - prevZ) * t);
        lowSig = Math.min(lowSig, signalAt(probe, field, height));
      }
      if (lowSig < MIN_SIGNAL) {
        add(i, `Perkiraan sinyal terlalu lemah (${Math.round(lowSig * 100)}%). Dekatkan titik ke runway atau naikkan ketinggian.`);
      }

      // Terrain clearance check along segment.
      const clearSteps = Math.max(1, Math.ceil(segLen / 40));
      let minClear = Infinity;
      for (let s = 0; s <= clearSteps; s++) {
        const t = s / clearSteps;
        const px = prevX + (cmd.x - prevX) * t;
        const pz = prevZ + (cmd.z - prevZ) * t;
        const py = prevY + (targetY - prevY) * t;
        minClear = Math.min(minClear, py - Math.max(0, height(px, pz)));
      }
      if (minClear < SAFE_CLEARANCE) {
        add(i, `Jalur terlalu dekat dengan tanah (sisa ${Math.round(minClear)} m, minimal ${SAFE_CLEARANCE} m). Naikkan ALT atau geser titik.`);
      }
      prevX = cmd.x; prevZ = cmd.z; prevY = targetY;
      hasPrevPos = true;
    } else if (cmd.kind === 'takeoff' && finite(cmd.alt)) {
      prevX = field.x; prevZ = field.z - 250; prevY = field.height + Math.min(clamp(cmd.alt, ALT_MIN, ALT_MAX), 60);
    } else if (cmd.kind === 'land') {
      if (i === 1 && commands[0].kind === 'takeoff') {
        add(i, 'Tambahkan minimal satu Waypoint sebelum Land agar pesawat punya ruang untuk approach.');
      } else if (hasPrevPos && i > 0) {
        const prev = commands[i - 1];
        if (hasPosition(prev) && prev.z > TOUCHDOWN.z && prev.z < TOUCHDOWN.z + 350 && Math.abs(prev.x - field.x) < 250 && prev.alt > 90) {
          add(i, 'Titik sebelum Land terlalu dekat dan terlalu tinggi di selatan runway. Geser lebih jauh ke selatan atau turunkan ALT.');
        }
      }
    }
  }
  return issues;
}

/** Strictly parses a saved plan from localStorage. Returns [] on any corruption or invalid entry. */
export function parseAutoPlan(raw: string | null): AutoCommand[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > MAX_COMMANDS) return [];
    const out: AutoCommand[] = [];
    for (const item of data) {
      if (!item || typeof item !== 'object') return [];
      const row = item as Record<string, unknown>;
      if (row.kind === 'takeoff') {
        if (!finite(row.alt)) return [];
        out.push({ kind: 'takeoff', alt: row.alt });
      } else if (row.kind === 'waypoint' || row.kind === 'drop') {
        if (!finite(row.x) || !finite(row.z) || !finite(row.alt)) return [];
        out.push({ kind: row.kind, x: row.x, z: row.z, alt: row.alt });
      } else if (row.kind === 'loiter') {
        if (!finite(row.x) || !finite(row.z) || !finite(row.alt) || !finite(row.turns) || !Number.isInteger(row.turns) || row.turns < 1 || row.turns > 20) return [];
        out.push({ kind: 'loiter', x: row.x, z: row.z, alt: row.alt, turns: row.turns });
      } else if (row.kind === 'land') {
        out.push({ kind: 'land' });
      } else {
        return [];
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Total horizontal distance (metres) and estimated flight time (seconds) at cruise speed. */
export function planStats(commands: AutoCommand[], field: { x: number; z: number }): { distance: number; time: number } {
  let distance = 0;
  let px = field.x, pz = field.z;
  for (const cmd of commands) {
    if (hasPosition(cmd)) {
      distance += Math.hypot(cmd.x - px, cmd.z - pz);
      px = cmd.x; pz = cmd.z;
    } else if (cmd.kind === 'land') {
      distance += Math.hypot(field.x - px, field.z + 760 - pz) + 760;
      px = field.x; pz = field.z;
    }
    if (cmd.kind === 'loiter') {
      distance += cmd.turns * 2 * Math.PI * LOITER_RADIUS;
    }
  }
  return { distance, time: distance / CRUISE };
}

type LandPhase = 'side' | 'pattern' | 'final' | 'goaround';

/** Pure autopilot that outputs Controls for the same Flight physics model. */
export class Autopilot {
  commands: AutoCommand[] = [];
  index = 0;
  goArounds = 0;
  private ahead: Fall;
  private prevX = 0; private prevZ = 0;
  private loiterActive = false; private loiterAngle = 0; private loiterSwept = 0;
  private landPhase: LandPhase = 'pattern'; private landSide = 1;
  private dropReentry = false; private dropEntryX = 0; private dropEntryZ = 0; private dropPrevErr = Infinity;
  private dropDirX = 0; private dropDirZ = -1;
  private abortNotice: string | null = null;
  private aim = new Vector3();

  constructor(private ground: Ground) {
    this.ahead = new Fall(ground);
  }

  get active(): AutoCommand | null { return this.commands[this.index] ?? null; }

  start(commands: AutoCommand[], flight: Flight, airborne: boolean) {
    this.commands = commands.map((c) => ({ ...c }));
    this.index = airborne && this.commands[0]?.kind === 'takeoff' ? 1 : 0;
    this.goArounds = 0;
    this.abortNotice = null;
    this.prevX = flight.position.x;
    this.prevZ = flight.position.z;
    this.resetStepState(flight);
  }

  private resetStepState(flight: Flight) {
    this.loiterActive = false;
    this.loiterSwept = 0;
    this.dropReentry = false;
    this.dropPrevErr = Infinity;
    this.landPhase = 'pattern';
    this.landSide = flight.position.x >= FIELD.x ? 1 : -1;
    const cmd = this.active;
    if (cmd && cmd.kind === 'drop') {
      const dx = cmd.x - this.prevX, dz = cmd.z - this.prevZ, d = Math.hypot(dx, dz);
      if (d > 20) { this.dropDirX = dx / d; this.dropDirZ = dz / d; }
      else { this.dropDirX = Math.sin(flight.heading); this.dropDirZ = -Math.cos(flight.heading); }
    }
  }

  private advance(flight: Flight) {
    const done = this.commands[this.index];
    if (done && hasPosition(done)) {
      this.prevX = done.x; this.prevZ = done.z;
    } else {
      this.prevX = flight.position.x; this.prevZ = flight.position.z;
    }
    this.index++;
    this.resetStepState(flight);
  }

  private trackOf(f: Flight) {
    const flat = Math.hypot(f.velocity.x, f.velocity.z);
    return flat > 3 ? Math.atan2(f.velocity.x, -f.velocity.z) : f.heading;
  }

  private steerTrack(f: Flight, desiredTrack: number, targetY: number, speed = CRUISE, maxRoll = 0.68): Controls {
    const track = this.trackOf(f);
    const err = wrap(desiredTrack - track);
    const low = targetY - f.position.y;
    return {
      roll: clamp(err * 1.45, -maxRoll, maxRoll),
      pitch: clamp(low * 0.032, -0.35, 0.55),
      yaw: 0,
      throttle: clamp(0.46 + (speed - f.speed) * 0.06 + clamp(low * 0.012, -0.1, 0.35), 0.15, 1),
    };
  }

  /** Line-following guidance from (ax, az) to (bx, bz) with cross-track compensation. */
  private followLine(f: Flight, ax: number, az: number, bx: number, bz: number, targetY: number, speed = CRUISE, lookAhead = 140): Controls {
    const sx = bx - ax, sz = bz - az, len = Math.hypot(sx, sz);
    if (len < 1) return this.steerTrack(f, Math.atan2(bx - f.position.x, -(bz - f.position.z)), targetY, speed);
    const ux = sx / len, uz = sz / len;
    const rx = -uz, rz = ux; // unit right perpendicular to line
    const relX = f.position.x - ax, relZ = f.position.z - az;
    const along = relX * ux + relZ * uz;
    const cross = relX * rx + relZ * rz; // positive when right of line
    const aimAlong = clamp(along + lookAhead, 0, len + 20);
    const tx = ax + ux * aimAlong, tz = az + uz * aimAlong;
    // Blend direct point pursuit with explicit cross-track correction so crosswind is cancelled quickly.
    const baseTrack = Math.atan2(tx - f.position.x, -(tz - f.position.z));
    const lineTrack = Math.atan2(ux, -uz);
    const cTrack = lineTrack - Math.atan(cross / Math.max(80, lookAhead));
    const track = Math.abs(cross) < 220 && along >= -120 && along <= len ? cTrack : baseTrack;
    return this.steerTrack(f, track, targetY, speed);
  }

  private orbit(f: Flight, cx: number, cz: number, radius: number, targetY: number, speed = CRUISE): Controls {
    const dx = f.position.x - cx, dz = f.position.z - cz;
    const r = Math.hypot(dx, dz);
    const radial = Math.atan2(dx, -dz); // angle from center to aircraft, 0 north, positive east
    // Left (counter-clockwise) orbit: tangent is radial - PI/2.
    const tangent = radial - Math.PI / 2;
    const desired = tangent - Math.atan(((r - radius) / radius) * 1.5);
    return this.steerTrack(f, desired, targetY, speed, 0.72);
  }

  step(flight: Flight, bayWait: number, bayReady: boolean): AutoStep {
    if (this.abortNotice) {
      return {
        controls: homeward(flight, FIELD),
        drop: false,
        status: 'aborted-rtl',
        notice: this.abortNotice,
        activeIndex: this.index,
        target: FIELD,
        label: 'RTL',
        distance: Math.hypot(FIELD.x - flight.position.x, FIELD.z - flight.position.z),
      };
    }

    const cmd = this.active;
    if (!cmd) {
      const dist = Math.hypot(FIELD.x - flight.position.x, FIELD.z - flight.position.z);
      return {
        controls: homeward(flight, FIELD),
        drop: false,
        status: 'done-rtl',
        notice: 'Misi AUTO selesai. RTL membawa pesawat pulang.',
        activeIndex: this.commands.length,
        target: FIELD,
        label: 'RTL',
        distance: dist,
      };
    }

    const label = `${this.index + 1}/${this.commands.length} ${COMMAND_NAMES[cmd.kind]}`;
    const safeTargetY = (alt: number) => Math.max(FIELD.height + alt, Math.max(0, this.ground.height(flight.position.x, flight.position.z)) + 25);

    if (cmd.kind === 'takeoff') {
      const targetY = FIELD.height + cmd.alt;
      if (flight.phase === 'rail') {
        return {
          controls: { roll: 0, pitch: 0.4, yaw: 0, throttle: 1 },
          drop: false, status: 'active', activeIndex: this.index, target: { x: FIELD.x, z: FIELD.z - 250 }, label,
          distance: Math.max(0, targetY - flight.position.y),
        };
      }
      if (flight.position.y >= targetY - 5 && flight.above >= 20) {
        this.advance(flight);
        return this.step(flight, bayWait, bayReady);
      }
      const maxRoll = flight.above < 25 ? 0.35 : 0.55;
      const ctrl = this.steerTrack(flight, 0, targetY + 10, CRUISE, maxRoll);
      ctrl.pitch = clamp((targetY - flight.position.y) * 0.04, 0.2, 0.55);
      ctrl.throttle = 1;
      return {
        controls: ctrl, drop: false, status: 'active', activeIndex: this.index,
        target: { x: FIELD.x, z: flight.position.z - 200 }, label, distance: Math.max(0, targetY - flight.position.y),
      };
    }

    if (cmd.kind === 'waypoint') {
      const dx = cmd.x - flight.position.x, dz = cmd.z - flight.position.z;
      const dist = Math.hypot(dx, dz);
      const sx = cmd.x - this.prevX, sz = cmd.z - this.prevZ, slen = Math.hypot(sx, sz);
      let crossed = false;
      if (slen > 1) {
        const ux = sx / slen, uz = sz / slen;
        const along = (flight.position.x - cmd.x) * ux + (flight.position.z - cmd.z) * uz;
        const cross = Math.abs((flight.position.x - cmd.x) * -uz + (flight.position.z - cmd.z) * ux);
        crossed = along >= 0 && cross < 150;
      }
      if (dist <= WP_REACH || crossed) {
        this.advance(flight);
        return this.step(flight, bayWait, bayReady);
      }
      const controls = this.followLine(flight, this.prevX, this.prevZ, cmd.x, cmd.z, safeTargetY(cmd.alt));
      return { controls, drop: false, status: 'active', activeIndex: this.index, target: { x: cmd.x, z: cmd.z }, label, distance: dist };
    }

    if (cmd.kind === 'loiter') {
      const dx = flight.position.x - cmd.x, dz = flight.position.z - cmd.z;
      const r = Math.hypot(dx, dz);
      const angle = Math.atan2(dx, -dz);
      if (!this.loiterActive) {
        if (r <= LOITER_RADIUS * 1.45) {
          this.loiterActive = true;
          this.loiterAngle = angle;
          this.loiterSwept = 0;
        }
      } else {
        const delta = wrap(angle - this.loiterAngle);
        this.loiterSwept += Math.abs(delta);
        this.loiterAngle = angle;
        if (this.loiterSwept >= cmd.turns * 2 * Math.PI) {
          this.advance(flight);
          return this.step(flight, bayWait, bayReady);
        }
      }
      const controls = r > LOITER_RADIUS * 2
        ? this.steerTrack(flight, Math.atan2(cmd.x - flight.position.x, -(cmd.z - flight.position.z)), safeTargetY(cmd.alt))
        : this.orbit(flight, cmd.x, cmd.z, LOITER_RADIUS, safeTargetY(cmd.alt));
      return { controls, drop: false, status: 'active', activeIndex: this.index, target: { x: cmd.x, z: cmd.z }, label, distance: r };
    }

    if (cmd.kind === 'drop') {
      const targetY = safeTargetY(cmd.alt);
      const dist = Math.hypot(cmd.x - flight.position.x, cmd.z - flight.position.z);
      if (!bayReady) {
        // Wait for the previous package reload while orbiting safely near the target.
        const controls = this.orbit(flight, cmd.x, cmd.z, Math.max(LOITER_RADIUS, 160), targetY);
        return { controls, drop: false, status: 'active', activeIndex: this.index, target: { x: cmd.x, z: cmd.z }, label: `${label} (Reload)`, distance: dist };
      }

      if (this.dropReentry) {
        const ed = Math.hypot(this.dropEntryX - flight.position.x, this.dropEntryZ - flight.position.z);
        if (ed <= 65) {
          this.dropReentry = false;
          this.dropPrevErr = Infinity;
        } else {
          const controls = this.steerTrack(flight, Math.atan2(this.dropEntryX - flight.position.x, -(this.dropEntryZ - flight.position.z)), targetY);
          return { controls, drop: false, status: 'active', activeIndex: this.index, target: { x: cmd.x, z: cmd.z }, label, distance: dist };
        }
      }

      // Compute impact point using the same Fall model as sortie.aim() to cancel wind and door delay.
      this.aim.copy(this.ahead.release(flight.position, flight.velocity, flight.time, bayWait).finish().position);
      const errX = cmd.x - this.aim.x, errZ = cmd.z - this.aim.z;
      const err = Math.hypot(errX, errZ);
      const ux = this.dropDirX, uz = this.dropDirZ;
      const rx = -uz, rz = ux;
      const aimAlong = (cmd.x - this.aim.x) * ux + (cmd.z - this.aim.z) * uz;
      const crossDrift = (this.aim.x - flight.position.x) * rx + (this.aim.z - flight.position.z) * rz;
      const shiftX = -crossDrift * rx, shiftZ = -crossDrift * rz;

      // Release when predicted impact is within tight radius or at closest approach inside ON TARGET ring.
      if (err <= 4.5 || (this.dropPrevErr <= 9 && err > this.dropPrevErr)) {
        this.advance(flight);
        return {
          controls: this.steerTrack(flight, Math.atan2(ux, -uz), targetY),
          drop: true,
          status: 'active',
          activeIndex: this.index - 1,
          target: { x: cmd.x, z: cmd.z },
          label,
          distance: err,
        };
      }
      this.dropPrevErr = err;

      // Missed pass: fly back to a re-entry point 380 m behind the target along the approach direction.
      if (aimAlong < -35) {
        this.dropReentry = true;
        this.dropEntryX = cmd.x - ux * 380;
        this.dropEntryZ = cmd.z - uz * 380;
        this.dropPrevErr = Infinity;
        const controls = this.steerTrack(flight, Math.atan2(this.dropEntryX - flight.position.x, -(this.dropEntryZ - flight.position.z)), targetY);
        return { controls, drop: false, status: 'active', activeIndex: this.index, target: { x: cmd.x, z: cmd.z }, label, distance: dist };
      }

      const controls = this.followLine(
        flight,
        this.prevX + shiftX,
        this.prevZ + shiftZ,
        cmd.x + shiftX,
        cmd.z + shiftZ,
        targetY,
        CRUISE,
        120,
      );
      return { controls, drop: false, status: 'active', activeIndex: this.index, target: { x: cmd.x, z: cmd.z }, label, distance: dist };
    }

    // ---- Land ----
    return this.stepLand(flight, label);
  }

  private stepLand(f: Flight, label: string): AutoStep {
    const dist = Math.hypot(FIELD.x - f.position.x, TOUCHDOWN.z - f.position.z);
    if (f.phase === 'slide' || f.phase === 'stopped') {
      return {
        controls: {
          roll: 0,
          pitch: 0,
          yaw: clamp(-f.heading * 1.6 - (f.position.x - FIELD.x) * 0.08, -0.8, 0.8),
          throttle: 0,
        },
        drop: false, status: 'active', activeIndex: this.index, target: { x: FIELD.x, z: FIELD.z }, label, distance: dist,
      };
    }

    if (this.landPhase === 'goaround') {
      const climbY = FIELD.height + 80;
      if (f.position.y >= climbY - 10 && f.position.z < FIELD.z - 280) {
        this.landPhase = 'pattern';
        this.landSide = f.position.x >= FIELD.x ? 1 : -1;
      } else {
        const ctrl = this.steerTrack(f, 0, climbY, CRUISE, 0.45);
        ctrl.pitch = clamp((climbY - f.position.y) * 0.035, 0.2, 0.55);
        ctrl.throttle = 1;
        return { controls: ctrl, drop: false, status: 'active', activeIndex: this.index, target: { x: FIELD.x, z: FIELD.z - 320 }, label: `${label} (Go-Around)`, distance: dist };
      }
    }

    const iafZ = TOUCHDOWN.z + 760;
    const iafY = FIELD.height + Math.min(82, 760 * TOUCHDOWN.slope);

    if (this.landPhase === 'pattern' || this.landPhase === 'side') {
      const needSide = f.position.z < TOUCHDOWN.z + 420 && Math.abs(f.position.x - FIELD.x) < 260;
      if (needSide) this.landPhase = 'side';
      if (this.landPhase === 'side') {
        const sx = FIELD.x + this.landSide * 380, sz = TOUCHDOWN.z + 650;
        if (f.position.z > TOUCHDOWN.z + 460 || Math.abs(f.position.x - FIELD.x) > 290) {
          this.landPhase = 'pattern';
        } else {
          const ctrl = this.steerTrack(f, Math.atan2(sx - f.position.x, -(sz - f.position.z)), iafY, f.model.approach.side);
          return { controls: ctrl, drop: false, status: 'active', activeIndex: this.index, target: { x: sx, z: sz }, label: `${label} (Pattern)`, distance: dist };
        }
      }

      const dAlong = f.position.z - TOUCHDOWN.z;
      const track = this.trackOf(f);
      const glideYAtPos = FIELD.height + Math.max(0, dAlong) * TOUCHDOWN.slope;
      const aligned = dAlong > 260 && dAlong < 850 && Math.abs(f.position.x - FIELD.x) < 120 && Math.abs(wrap(track)) < 0.7 && f.position.y < glideYAtPos + 35;
      if (aligned) {
        this.landPhase = 'final';
      } else {
        const dIaf = Math.hypot(FIELD.x - f.position.x, iafZ - f.position.z);
        const ctrl = this.steerTrack(f, Math.atan2(FIELD.x - f.position.x, -(iafZ - f.position.z)), iafY, f.model.approach.pattern);
        return { controls: ctrl, drop: false, status: 'active', activeIndex: this.index, target: { x: FIELD.x, z: iafZ }, label: `${label} (Approach)`, distance: dIaf };
      }
    }

    // Final approach from the south toward -z.
    const dAlong = f.position.z - TOUCHDOWN.z;
    const glideY = FIELD.height + Math.max(0, dAlong) * TOUCHDOWN.slope;
    const tooHigh = f.position.y - glideY > 18;
    const tooWide = Math.abs(f.position.x - FIELD.x) > 22;
    const badHdg = Math.abs(wrap(f.heading)) > 0.4;
    const past = f.position.z < FIELD.z - 20;
    if ((dAlong > 20 && dAlong < 260 && (tooHigh || tooWide || badHdg)) || (past && f.above > 3)) {
      this.goArounds++;
      if (this.goArounds >= MAX_GO_AROUNDS) {
        this.abortNotice = 'Pendaratan dibatalkan setelah 3 kali gagal. RTL aktif.';
        return {
          controls: homeward(f, FIELD),
          drop: false,
          status: 'aborted-rtl',
          notice: this.abortNotice,
          activeIndex: this.index,
          target: FIELD,
          label: 'RTL',
          distance: dist,
        };
      }
      this.landPhase = 'goaround';
      const ctrl = this.steerTrack(f, 0, FIELD.height + 80, CRUISE, 0.45);
      ctrl.pitch = 0.5;
      ctrl.throttle = 1;
      return {
        controls: ctrl, drop: false, status: 'active', activeIndex: this.index, target: { x: FIELD.x, z: FIELD.z - 320 },
        label: `${label} (Go-Around ${this.goArounds})`, distance: dist, notice: `Pendaratan diulang (${this.goArounds}/${MAX_GO_AROUNDS}).`,
      };
    }

    // Tight ground-track centerline tracking with gentle wing-level near touchdown.
    const xErr = f.position.x - FIELD.x;
    let roll = clamp(-xErr * 0.032 - f.velocity.x * 0.12, -0.5, 0.5);
    if (f.above < 5) roll = clamp(-xErr * 0.015 - f.velocity.x * 0.06 - f.bank * 0.8, -0.22, 0.22);

    let pitch: number;
    let throttle: number;
    if (dAlong > 85 && f.above > 10) {
      const altErr = glideY - f.position.y;
      const targetPath = -TOUCHDOWN.slope + clamp(altErr * 0.016, -0.18, 0.22);
      pitch = clamp(targetPath / 0.38, -0.45, 0.5);
      const targetSpeed = dAlong > 320 ? f.model.approach.final : f.model.approach.short;
      throttle = clamp(0.24 + (targetSpeed - f.speed) * 0.06 + clamp(altErr * 0.012, -0.18, 0.2), 0, 0.8);
    } else {
      throttle = 0;
      if (f.above > 3.5) {
        const altErr = glideY - f.position.y;
        pitch = clamp((-0.07 + altErr * 0.02) / 0.38, -0.22, 0.25);
      } else {
        // Gentle flare to keep sink rate low.
        pitch = clamp(0.05 + (3.5 - f.above) * 0.03, 0, 0.26);
      }
    }
    return {
      controls: { roll, pitch, yaw: 0, throttle },
      drop: false,
      status: 'active',
      activeIndex: this.index,
      target: { x: FIELD.x, z: TOUCHDOWN.z },
      label: `${label} (Final)`,
      distance: Math.max(0, dAlong),
    };
  }
}
