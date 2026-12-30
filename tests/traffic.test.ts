import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { buildTraffic, buildTrain } from '../src/world/traffic';
import { trafficShadows } from '../src/world/traffic-shadows';
import { railVehicle, roadCar } from '../src/world/vehicles';

const { roads } = JSON.parse(readFileSync('public/map/features.json', 'utf8'));

test('vehicle shells have finite bounds and stay within the fleet geometry budget', () => {
  for (const [geometry, limit] of [[roadCar(), 250], [railVehicle(false), 440], [railVehicle(true), 850]] as const) {
    geometry.computeBoundingSphere();
    expect(Number.isFinite(geometry.boundingSphere!.radius)).toBe(true);
    expect(geometry.attributes.position.count / 3).toBeLessThanOrEqual(limit);
    expect(geometry.attributes.uv.count).toBe(geometry.attributes.position.count);
  }
});

test('one shadow per visible vehicle follows the fleet and clears when out of range', () => {
  const road = buildTraffic(roads), train = buildTrain(roads), eye = new Vector3(0, 40, -360);
  const shadows = trafficShadows(road.mesh.count + train.capacity);
  function frame(t: number, reach: number) {
    shadows.begin();
    road.update(t, eye, shadows, reach);
    train.update(t, eye, shadows);
    shadows.end();
  }
  frame(80, 1300);
  const wide = shadows.mesh.count;
  expect(wide).toBe(road.mesh.count + 7);
  const car = new Matrix4(), shade = new Matrix4();
  road.mesh.getMatrixAt(0, car);
  shadows.mesh.getMatrixAt(0, shade);
  expect(shade.elements[12]).toBeLessThan(car.elements[12]);
  expect(shade.elements[14]).toBeLessThan(car.elements[14]);
  frame(80, 850);
  expect(shadows.mesh.count).toBeLessThan(wide);
  frame(80, 1300);
  expect(shadows.mesh.count).toBe(wide);
  eye.set(0, 80, 3500);
  frame(80, 1300);
  expect(shadows.mesh.visible).toBe(false);
  expect(shadows.mesh.count).toBe(0);
});
