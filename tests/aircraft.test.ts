import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Bay } from '../src/aircraft/bay';
import { AILERON_MAX, RUDDERVATOR_MAX, mix, read, servos } from '../src/flight/mixer';

const zero = { roll: 0, pitch: 0, yaw: 0 };

describe('mixer', () => {
  it('rolls right with the right aileron up and the left one down', () => {
    expect(mix({ ...zero, roll: 1 })).toEqual({ ailL: -AILERON_MAX, ailR: AILERON_MAX, rudL: 0, rudR: 0 });
  });
  it('moves both tail surfaces together for pitch and against each other for yaw', () => {
    const up = mix({ ...zero, pitch: 1 }), right = mix({ ...zero, yaw: 1 });
    expect([up.rudL, up.rudR]).toEqual([RUDDERVATOR_MAX, RUDDERVATOR_MAX]);
    expect([right.rudL, right.rudR]).toEqual([RUDDERVATOR_MAX, -RUDDERVATOR_MAX]);
  });
  it('gives a T-tail its elevator and rudder apart', () => {
    const both = mix({ ...zero, pitch: 1, yaw: 1 }, 't'); expect([both.rudL, both.rudR]).toEqual([RUDDERVATOR_MAX, RUDDERVATOR_MAX]); expect(mix({ ...zero, yaw: -1 }, 't')).toMatchObject({ rudL: 0, rudR: -RUDDERVATOR_MAX });
    for (const tail of ['v', 't'] as const) { const back = read(mix({ roll: 0.5, pitch: 0.3, yaw: -0.4 }, tail), tail); expect(back.aileron).toBeCloseTo(0.5); expect(back.elevator).toBeCloseTo(0.3); expect(back.rudder).toBeCloseTo(-0.4); }
  });
  it('never asks for more than the travel', () => {
    const s = mix({ roll: 3, pitch: 1, yaw: 1 });
    expect(s.ailR).toBe(AILERON_MAX); expect(s.rudL).toBe(RUDDERVATOR_MAX); expect(s.rudR).toBe(0);
  });
  it('limits the speed of the servos and still arrives', () => {
    let s = mix(zero); const want = mix({ ...zero, roll: 1 });
    s = servos(s, want, 0.01); expect(s.ailR).toBeCloseTo(0.05);
    for (let i = 0; i < 20; i++) s = servos(s, want, 0.01);
    expect(s).toEqual(want);
  });
});

describe('payload bay', () => {
  for (const fps of [30, 144]) it(`drops one package through open doors, then closes and reloads at ${fps} fps`, () => {
    const bay = new Bay(); let released = 0, doorAtRelease = 0;
    expect(bay.drop()).toBe(true); expect(bay.drop()).toBe(false);
    for (let t = 0; t < 3; t += 1 / fps) if (bay.update(1 / fps)) { released++; doorAtRelease = bay.door; }
    expect([released, doorAtRelease, bay.door, bay.loaded, bay.dropping]).toEqual([1, 1, 0, true, false]);
  });
  it('keeps the package when the doors are only opened', () => {
    const bay = new Bay(); bay.toggle();
    for (let i = 0; i < 100; i++) expect(bay.update(0.02)).toBe(false);
    expect([bay.door, bay.loaded]).toEqual([1, true]);
  });
});

/** Names, ranges and hinges of a baked file, read without a loader. */
function model(path: string) {
  const file = readFileSync(path), length = file.readUInt32LE(12), gltf = JSON.parse(file.subarray(20, 20 + length).toString());
  const node = (name: string) => gltf.nodes.find((n: { name: string }) => n.name === name);
  const range = (name: string) => gltf.accessors[gltf.meshes[node(name).mesh].primitives[0].attributes.POSITION] as { min: number[]; max: number[] };
  /** How far a point of a part moves when the part turns by `angle` around its hinge. */
  const moved = (name: string, point: THREE.Vector3, angle: number) => {
    const [a, b] = node(name).extras.hinge.map((p: [number, number, number]) => new THREE.Vector3(...p)) as THREE.Vector3[];
    return point.clone().sub(a).applyAxisAngle(b.clone().sub(a).normalize(), angle).add(a).sub(point);
  };
  return { node, range, moved, names: gltf.nodes.map((n: { name: string }) => n.name) as string[] };
}

describe('baked model', () => {
  const { node, range } = model('public/prigateir.glb');

  it('has the size of the real airframe', () => {
    expect(range('wingL').max[2] - range('wingR').min[2]).toBeCloseTo(2020, -1);
    expect(range('tail').max[0] - range('body').min[0]).toBeCloseTo(1059, -1);
  });
  // A positive angle has to lift the trailing edge on both sides, and the doors have to open downward.
  for (const [name, angle, up] of [['ailL', 0.35, 1], ['ailR', 0.35, 1], ['rudL', 0.4, 1], ['rudR', 0.4, 1], ['doorL', -1.75, -1], ['doorR', 1.75, -1]] as const) it(`turns ${name} the right way`, () => {
    const [a, b] = node(name).extras.hinge.map((p: [number, number, number]) => new THREE.Vector3(...p)) as THREE.Vector3[];
    const { min, max } = range(name), edge = name.startsWith('door') ? new THREE.Vector3((min[0] + max[0]) / 2, a.y, 0) : new THREE.Vector3(max[0], (a.y + b.y) / 2, (a.z + b.z) / 2);
    const turned = edge.clone().sub(a).applyAxisAngle(b.clone().sub(a).normalize(), angle).add(a);
    expect(Math.sign(turned.y - edge.y)).toBe(up); expect(Math.abs(turned.y - edge.y)).toBeGreaterThan(8);
  });
});

describe('baked model of SADYA NADYANTARA', () => {
  const { range, moved, names } = model('public/sadya.glb'), middle = (name: string, axis: number) => (range(name).min[axis] + range(name).max[axis]) / 2;

  it('has the size of the STL of the team and its motor in front', () => {
    expect(range('wingL').max[2] - range('wingR').min[2]).toBeCloseTo(2070, -1);
    expect(range('tail').max[1]).toBeGreaterThan(250); expect(range('elevator').max[2]).toBeCloseTo(300, -1);
    expect(range('body').min[0]).toBeLessThan(10); expect(range('fittings').min[0]).toBeLessThan(0);
    expect(names).toEqual(expect.arrayContaining(['body', 'wingL', 'wingR', 'tail', 'bay', 'ailL', 'ailR', 'elevator', 'rudder', 'doorL', 'doorR', 'fittings', 'prop']));
  });
  // Positive lifts the trailing edge; a positive rudder takes the nose to the right, so its trailing edge goes right (-z).
  for (const [name, angle] of [['ailL', 0.35], ['ailR', 0.35], ['elevator', 0.4]] as const) it(`lifts the trailing edge of ${name}`, () => {
    expect(moved(name, new THREE.Vector3(range(name).max[0], middle(name, 1), middle(name, 2)), angle).y).toBeGreaterThan(8);
  });
  it('makes everything behind the fuselage one rudder over the full height of the fin', () => {
    expect(range('rudder').min[0]).toBeLessThan(1103); expect(range('rudder').max[0]).toBeCloseTo(1176, 0);
    expect(range('rudder').min[1]).toBeLessThan(50); expect(range('rudder').max[1]).toBeGreaterThan(257);
  });
  it('turns the rudder to the right', () => {
    expect(moved('rudder', new THREE.Vector3(range('rudder').max[0], middle('rudder', 1), 0), 0.4).z).toBeLessThan(-8);
  });
  for (const [name, angle] of [['doorL', -1.75], ['doorR', 1.75]] as const) it(`opens ${name} downward`, () => {
    expect(moved(name, new THREE.Vector3(middle(name, 0), middle(name, 1), 0), angle).y).toBeLessThan(-8);
  });
});
