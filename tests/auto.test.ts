import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Bay } from '../src/aircraft/bay';
import { Autopilot, LOITER_RADIUS, MAX_COMMANDS, buildSurveyGrid, parseAutoPlan, validatePlan, type AutoCommand } from '../src/flight/auto';
import { Fall } from '../src/flight/drop';
import { Flight, STEP } from '../src/flight/flight';
import { AIRFRAMES, PRIGATEIR, SADYA } from '../src/flight/airframes';
import { Battery } from '../src/flight/battery';
import { Link } from '../src/flight/link';
import { windAt } from '../src/flight/wind';
import { RING } from '../src/missions/missions';
import { FIELD, TOUCHDOWN, groundHeight, isWater, setGround } from '../src/world/terrain';
import { setRiver } from '../src/world/river';

const CRUISE_POWER = PRIGATEIR.cruisePower;
const file = readFileSync('public/map/ground.bin');
setGround(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
setRiver(JSON.parse(readFileSync('public/map/features.json', 'utf8')).river);

const windy = {
  height: groundHeight,
  water: isWater,
  wind: (p: Vector3, above: number, t: number, out: Vector3) => { windAt(p, above, t, true, out); },
};
const ON_RAIL = new Vector3(11, FIELD.height + 1.07, 15.1);

describe('battery return', () => {
  it('matches the cruise target in level flight and drains faster at high throttle', () => {
    const flight = new Flight({ height: () => 0 });
    flight.toAir(new Vector3(0, 100, 0), 0, 26, CRUISE_POWER);
    const stick = { roll: 0, pitch: 0, yaw: 0, throttle: CRUISE_POWER };
    for (let i = 0; i < 100 / STEP; i++) flight.step(stick);
    expect(Math.abs(flight.speed - 26)).toBeLessThan(0.1);
    expect(flight.battery.remaining).toBeCloseTo(1100);
    const high = new Battery();
    high.drain(100, 1);
    expect(high.remaining).toBeLessThan(flight.battery.remaining);
  });

  it('uses the 20 minute cruise budget and cuts power at zero', () => {
    const battery = new Battery();
    battery.drain(900, CRUISE_POWER);
    expect(battery.low).toBe(true);
    expect(battery.percent).toBe(25);
    battery.drain(120, CRUISE_POWER);
    expect(battery.percent).toBe(15);
    battery.drain(180, CRUISE_POWER);
    expect(battery.empty).toBe(true);
    const f = new Flight(windy);
    f.toAir(new Vector3(0, 100, 800), 0);
    f.battery.remaining = STEP;
    f.step({ throttle: 1, pitch: 0, roll: 0, yaw: 0 });
    expect(f.power).toBe(0);
    expect(f.phase).toBe('air');
    f.toLauncher(ON_RAIL);
    expect(f.battery.percent).toBe(100);
  });

  it('reserves more energy upwind and lands from a distant return', () => {
    const f = new Flight(windy);
    f.toAir(new Vector3(0, 110, -3500), 0, 26);
    f.battery.remaining = 280;
    f.wind.set(0, 0, 3);
    expect(f.battery.needsReturn(f)).toBe(false);
    f.wind.z = -3;
    expect(f.battery.needsReturn(f)).toBe(true);
    const ap = new Autopilot(windy);
    ap.start([{ kind: 'land' }], f, true);
    for (let i = 0; i < 360 / STEP && !f.landing && !f.crash; i++) f.step(ap.step(f, 0, true).controls);
    expect(f.landing).toBeTruthy();
    expect(f.battery.remaining).toBeGreaterThan(0);
  });

  it('gives SADYA NADYANTARA 12 minutes of cruise and still brings it home from far away', () => {
    const f = new Flight(windy, SADYA);
    f.toAir(new Vector3(0, 110, -3500), 0, 26);
    const { battery } = f;
    expect(battery.percent).toBe(100);
    battery.drain(540, SADYA.cruisePower);
    expect(battery.percent).toBe(25);
    battery.remaining = 260;
    while (!battery.needsReturn(f)) battery.remaining--;
    const ap = new Autopilot(windy);
    ap.start([{ kind: 'land' }], f, true);
    for (let i = 0; i < 360 / STEP && !f.landing && !f.crash; i++) f.step(ap.step(f, 0, true).controls);
    expect(f.landing).toBeTruthy();
    expect(battery.remaining).toBeGreaterThan(0);
  });

  it('keeps battery RTL through link recovery and respects manual takeover', () => {
    const link = new Link();
    const stick = { throttle: 0, pitch: 0, yaw: 0, roll: 0 };
    link.setAuto(true);
    for (let i = 0; i < 120; i++) link.update(0.1, 0, stick);
    expect(link.pilot).toBe('failsafe');
    link.returnForBattery();
    link.update(1, 1, stick);
    expect(link.pilot).toBe('rtl');
    link.update(1, 1, { ...stick, roll: 1 });
    expect(link.pilot).toBe('player');
    expect(link.returnForBattery()).toBe(false);
  });
});

describe('autopilot flight', () => {
  it.each(Object.values(AIRFRAMES).flatMap((m) => [[m.name, 'full', m], [m.name, 'after a drop', m]] as const))('completes auto takeoff, waypoint and belly landing of %s, %s, in wind at four start times', (_, load, model) => {
    const plan: AutoCommand[] = [
      { kind: 'takeoff', alt: 80 },
      { kind: 'waypoint', x: -300, z: -500, alt: 90 },
      { kind: 'waypoint', x: -350, z: 650, alt: 90 },
      { kind: 'waypoint', x: 0, z: 900, alt: 85 },
      { kind: 'land' },
    ];
    for (const startTime of [0, 17, 43, 89]) {
      const f = new Flight(windy, model);
      if (load !== 'full') f.mass -= 0.5;
      f.time = startTime;
      f.toLauncher(ON_RAIL);
      f.launch();
      const ap = new Autopilot(windy);
      ap.start(plan, f, false);
      let status = 'active';
      for (let i = 0; i < 240 * 120; i++) {
        const res = ap.step(f, 0, true);
        status = res.status;
        f.step(res.controls);
        if (f.phase === 'stopped' || f.phase === 'crashed' || status !== 'active') break;
      }
      expect(f.crash, `startTime=${startTime} crash=${f.crash} status=${status} pos=${f.position.toArray().map(Math.round)}`).toBeNull();
      expect(f.phase, `startTime=${startTime} status=${status} index=${ap.index}`).toBe('stopped');
      expect(Math.abs(f.landing!.x - FIELD.x), `startTime=${startTime} x=${f.landing!.x}`).toBeLessThan(FIELD.width);
      expect(Math.abs(f.landing!.z - FIELD.z), `startTime=${startTime} z=${f.landing!.z}`).toBeLessThan(FIELD.length / 2 + 30);
    }
  });

  it('follows waypoint lines and completes every waypoint', () => {
    const plan: AutoCommand[] = [
      { kind: 'waypoint', x: 0, z: -600, alt: 100 },
      { kind: 'waypoint', x: 500, z: -600, alt: 100 },
      { kind: 'waypoint', x: 500, z: 0, alt: 100 },
    ];
    const f = new Flight(windy);
    f.toAir(new Vector3(0, FIELD.height + 100, 0), 0, 26, 0.48);
    const ap = new Autopilot(windy);
    ap.start(plan, f, true);
    let maxCrossOnLeg2 = 0;
    let status = 'active';
    for (let i = 0; i < 120 * 120; i++) {
      const res = ap.step(f, 0, true);
      status = res.status;
      f.step(res.controls);
      if (ap.index === 1 && f.position.x > 100 && f.position.x < 420) {
        maxCrossOnLeg2 = Math.max(maxCrossOnLeg2, Math.abs(f.position.z + 600));
      }
      if (status === 'done-rtl') break;
    }
    expect(status).toBe('done-rtl');
    expect(ap.index).toBe(3);
    expect(maxCrossOnLeg2).toBeLessThan(65);
  });

  it('orbits for the requested number of loiter turns then continues', () => {
    const plan: AutoCommand[] = [
      { kind: 'loiter', x: 0, z: -400, alt: 100, turns: 2 },
      { kind: 'waypoint', x: 400, z: -400, alt: 100 },
    ];
    const f = new Flight(windy);
    f.toAir(new Vector3(LOITER_RADIUS, FIELD.height + 100, -400), 0, 26, 0.48);
    const ap = new Autopilot(windy);
    ap.start(plan, f, true);
    let reachedNext = false;
    let sweep = 0;
    let lastAng = Math.atan2(f.position.x, -(f.position.z + 400));
    let orbitMin = Infinity, orbitMax = 0;
    for (let i = 0; i < 120 * 120; i++) {
      const res = ap.step(f, 0, true);
      f.step(res.controls);
      if (ap.index === 0) {
        const ang = Math.atan2(f.position.x, -(f.position.z + 400));
        sweep += Math.abs(Math.atan2(Math.sin(ang - lastAng), Math.cos(ang - lastAng)));
        lastAng = ang;
        const r = Math.hypot(f.position.x, f.position.z + 400);
        orbitMin = Math.min(orbitMin, r);
        orbitMax = Math.max(orbitMax, r);
      } else {
        reachedNext = true;
        break;
      }
    }
    expect(reachedNext).toBe(true);
    expect(sweep).toBeGreaterThanOrEqual(2 * 2 * Math.PI - 0.15);
    expect(orbitMin).toBeGreaterThan(60);
    expect(orbitMax).toBeLessThan(200);
  });

  it('drops payload within ON TARGET ring in wind and waits for bay reload between drops', () => {
    const t1 = { x: -240, z: -500 };
    const t2 = { x: -240, z: -1000 };
    const plan: AutoCommand[] = [
      { kind: 'waypoint', x: -240, z: -120, alt: 90 },
      { kind: 'drop', x: t1.x, z: t1.z, alt: 90 },
      { kind: 'drop', x: t2.x, z: t2.z, alt: 90 },
    ];
    const f = new Flight(windy);
    f.time = 13;
    f.toAir(new Vector3(-240, FIELD.height + 90, 260), 0, 26, 0.48);
    const ap = new Autopilot(windy);
    ap.start(plan, f, true);
    const bay = new Bay();
    const fall = new Fall(windy);
    let falling = false;
    const drops: { x: number; z: number }[] = [];
    for (let i = 0; i < 120 * 120; i++) {
      const ready = bay.loaded && !bay.dropping && !falling;
      const res = ap.step(f, bay.wait, ready);
      if (res.drop && ready) bay.drop();
      f.step(res.controls);
      if (bay.update(STEP)) {
        fall.release(f.position, f.velocity, f.time);
        falling = true;
      }
      if (falling) {
        fall.advance(STEP);
        if (fall.done) {
          drops.push({ x: fall.position.x, z: fall.position.z });
          falling = false;
        }
      }
      if (drops.length === 2) break;
    }
    expect(drops.length).toBe(2);
    expect(Math.hypot(drops[0].x - t1.x, drops[0].z - t1.z)).toBeLessThanOrEqual(RING);
    expect(Math.hypot(drops[1].x - t2.x, drops[1].z - t2.z)).toBeLessThanOrEqual(RING);
  });

  it('goes around and aborts to RTL after 3 failed approaches', () => {
    const f = new Flight(windy);
    const ap2 = new Autopilot(windy);
    ap2.start([{ kind: 'land' }], f, true);
    for (let attempt = 1; attempt <= 3; attempt++) {
      f.toAir(new Vector3(0, FIELD.height + 550 * TOUCHDOWN.slope, TOUCHDOWN.z + 550), 0, 22, 0.25);
      expect(ap2.step(f, 0, true).status).toBe('active'); // enters final
      f.toAir(new Vector3(45, FIELD.height + 95, TOUCHDOWN.z + 180), 0, 22, 0.3);
      const res = ap2.step(f, 0, true);
      if (attempt < 3) {
        expect(res.status).toBe('active');
        expect(ap2.goArounds).toBe(attempt);
        // Finish go-around gate to return to pattern.
        f.toAir(new Vector3(0, FIELD.height + 85, FIELD.z - 340), 0, 25, 0.6);
        expect(ap2.step(f, 0, true).status).toBe('active');
      } else {
        expect(res.status).toBe('aborted-rtl');
        expect(res.notice).toContain('3');
      }
    }
  });
});

describe('survey grid, validation and storage parsing', () => {
  it('builds a back-and-forth survey grid covering the area within command limit', () => {
    const grid = buildSurveyGrid({ cx: -1000, cz: 1000, width: 240, length: 320, headingDeg: 0, spacing: 80, alt: 100 });
    expect(grid.length).toBe(8);
    expect(grid.length).toBeLessThanOrEqual(MAX_COMMANDS);
    const xs = grid.filter((c) => c.kind === 'waypoint').map((c) => c.x);
    const zs = grid.filter((c) => c.kind === 'waypoint').map((c) => c.z);
    expect(Math.min(...xs)).toBe(-1120);
    expect(Math.max(...xs)).toBe(-880);
    expect(Math.min(...zs)).toBe(840);
    expect(Math.max(...zs)).toBe(1160);
  });

  it('rejects invalid plans with Indonesian messages', () => {
    expect(validatePlan([], FIELD, groundHeight).length).toBeGreaterThan(0);
    expect(validatePlan([{ kind: 'waypoint', x: 0, z: -300, alt: 100 }], FIELD, groundHeight)[0].index).toBe(0);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'takeoff', alt: 100 }], FIELD, groundHeight).some((i) => i.index === 1)).toBe(true);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'land' }, { kind: 'waypoint', x: 0, z: -300, alt: 100 }], FIELD, groundHeight).some((i) => i.index === 1)).toBe(true);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'waypoint', x: -4200, z: 0, alt: 100 }], FIELD, groundHeight).some((i) => i.message.includes('batas'))).toBe(true);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'waypoint', x: 0, z: -400, alt: 250 }], FIELD, groundHeight).some((i) => i.message.includes('200'))).toBe(true);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'loiter', x: 0, z: -400, alt: 100, turns: 0 }], FIELD, groundHeight).some((i) => i.message.includes('putaran'))).toBe(true);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'waypoint', x: 0, z: TOUCHDOWN.z + 200, alt: 140 }, { kind: 'land' }], FIELD, groundHeight).some((i) => i.index === 2)).toBe(true);
    expect(validatePlan([{ kind: 'takeoff', alt: 100 }, { kind: 'land' }], FIELD, groundHeight).some((i) => i.index === 1)).toBe(true);
  });

  it('rejects corrupted saved plans safely', () => {
    for (const bad of [null, '', '{', 'null', '{}', '[{"kind":"fly"}]', '[{"kind":"waypoint","x":"a","z":0,"alt":100}]', '[{"kind":"loiter","x":0,"z":0,"alt":100,"turns":1.5}]']) {
      expect(parseAutoPlan(bad)).toEqual([]);
    }
    const good: AutoCommand[] = [{ kind: 'takeoff', alt: 100 }, { kind: 'loiter', x: 100, z: -300, alt: 90, turns: 2 }, { kind: 'land' }];
    expect(parseAutoPlan(JSON.stringify(good))).toEqual(good);
  });

  it('resumes AUTO after signal recovery and ignores stick during AUTO', () => {
    const l = new Link();
    const step = (signal: number, s: number, stick = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 }) => {
      let last: string | null = null;
      for (let i = 0; i < s * 60; i++) last = l.update(1 / 60, signal, stick) ?? last;
      return last;
    };
    l.setAuto(true);
    expect(l.pilot).toBe('auto');
    step(0.9, 1, { roll: 1, pitch: -1, yaw: 0, throttle: 0.5 });
    expect(l.pilot).toBe('auto');
    expect(step(0, 13)).toBe('taken');
    expect(l.pilot).toBe('failsafe');
    expect(step(0.9, 3)).toBe('returned');
    expect(l.pilot).toBe('auto');
  });
});
