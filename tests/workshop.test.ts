import { readFileSync } from 'node:fs';
import { InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { enclosedView, STAND } from '../src/world/hangar';
import { broadleaf } from '../src/world/plants';
import { buildTrain } from '../src/world/traffic';

const { roads }: { roads: number[][] } = JSON.parse(readFileSync('public/map/features.json', 'utf8'));

test('the train passes the field once per nine minutes and follows the rail through Raci', () => {
  const { group, update } = buildTrain(roads), eye = new Vector3(0, 50, 0);
  const engine = group.children[0], coaches = group.children[1] as InstancedMesh;
  update(0, eye);
  expect(group.visible).toBe(false);
  update(80, eye);
  expect(group.visible).toBe(true);
  expect(engine.position.x).toBeCloseTo(0);
  expect(coaches.count).toBe(6);
  const first = engine.position.clone(), transform = new Matrix4();
  let previous = first;
  for (let i = 0; i < coaches.count; i++) {
    coaches.getMatrixAt(i, transform);
    const centre = new Vector3().setFromMatrixPosition(transform);
    expect(centre.distanceTo(previous)).toBeCloseTo(19, 1);
    expect(centre.z).toBeCloseTo(-645.9 + (centre.x + 928.9) * 425.1 / 1395.1, 2);
    previous = centre;
  }
  update(80, eye);
  expect(engine.position.equals(first)).toBe(true);
  update(81, eye);
  expect(engine.position.distanceTo(first)).toBeCloseTo(22, 1);
  update(300, eye);
  expect(group.visible).toBe(false);
  update(620, eye);
  expect(engine.position.distanceTo(first)).toBeLessThan(.001);
  update(620, new Vector3(3000, 70, 0));
  expect(group.visible).toBe(false);
  expect(buildTrain([]).group.visible).toBe(false);
});

test('trunks sample the full bark height and distant broadleaf geometry stays compact', () => {
  for (const count of [10, 84]) {
    const geometry = broadleaf(count), uv = geometry.attributes.uv;
    let min = 1, max = 0;
    for (let i = 0; i < uv.count; i++) {
      if (uv.getX(i) < .5) continue;
      min = Math.min(min, uv.getY(i));
      max = Math.max(max, uv.getY(i));
    }
    expect(max - min).toBeGreaterThan(.48);
    if (count === 10) expect(uv.count / 3).toBeLessThanOrEqual(32);
  }
});

test('the exterior is culled only when the hangar doorway is out of view', () => {
  const camera = new PerspectiveCamera(55, 1.7, .4, 12000);
  camera.position.copy(STAND);
  camera.lookAt(STAND.x + 1, STAND.y, STAND.z);
  expect(enclosedView(camera)).toBe(true);
  camera.lookAt(STAND.x - 1, STAND.y, STAND.z);
  expect(enclosedView(camera)).toBe(false);
  camera.position.x -= 5;
  camera.lookAt(STAND);
  expect(enclosedView(camera)).toBe(false);
});

test('near crowns distribute small leafy shoots in depth within the original triangle budget', () => {
  for (const [clumps, budget] of [[51, 680], [84, 1051]]) {
    const { position, uv } = broadleaf(clumps).attributes;
    expect(position.count / 3).toBeLessThanOrEqual(budget);
    const root = new Vector3(), tip = new Vector3();
    let rising = 0, hanging = 0, longest = 0;
    for (let i = 0; i < uv.count; i += 3) {
      if (uv.getY(i) < .5) continue;
      root.fromBufferAttribute(position, i);
      tip.fromBufferAttribute(position, i + 1);
      longest = Math.max(longest, tip.distanceTo(root));
      tip.lerp(new Vector3().fromBufferAttribute(position, i + 2), .5);
      if (tip.y > root.y + .4) rising++;
      if (tip.y < root.y - .4) hanging++;
    }
    expect(longest).toBeLessThan(2.5);
    expect(rising).toBeGreaterThan(clumps);
    expect(hanging).toBeGreaterThan(clumps);
  }
});
