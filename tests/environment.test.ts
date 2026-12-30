import { readFileSync } from 'node:fs';
import { BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, Line3, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { visibleBlocks } from '../src/world/built';
import { Chase } from '../src/game/chase';
import { roadNetwork, roadPoints, WIDTH } from '../src/world/roads';
import { buildTraffic, carriageways } from '../src/world/traffic';

const { roads }: { roads: number[][] } = JSON.parse(readFileSync('public/map/features.json', 'utf8'));

test('short segments preserve pole spacing and a side road vetoes the junction pole', () => {
  const main = [1, 0, 0, 10, 0, 20, 0, 21, 0, 200, 0];
  expect(roadNetwork([main]).poles.map(p => p[0])).toEqual([34, 102, 170]);
  const cross = [3, 102, -60, 102, 40];
  expect(roadNetwork([main, cross]).poles.map(p => p[0])).toEqual([34, 170]);
});

test('every Raci pole clears all carriageways, tracks and railway by at least two metres', () => {
  const { poles } = roadNetwork(roads);
  expect(poles.length).toBeGreaterThan(50);
  // Brute force against the source geometry, independent of the grid lookup.
  const segment = new Line3(), foot = new Vector3(), nearest = new Vector3();
  let clearance = Infinity;
  for (const [kind, ...line] of roads) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      segment.start.set(line[i], 0, line[i + 1]);
      segment.end.set(line[i + 2], 0, line[i + 3]);
      if (!segment.distanceSq()) continue;
      for (const [x, z] of poles) {
        foot.set(x, 0, z);
        segment.closestPointToPoint(foot, true, nearest);
        clearance = Math.min(clearance, nearest.distanceTo(foot) - WIDTH[kind] / 2);
      }
    }
  }
  expect(clearance).toBeGreaterThanOrEqual(2);
});

test('traffic crosses the map in both directions and freezes when simulation time stops', () => {
  const routes = carriageways(roads);
  expect(routes.map(path => Math.sign(path.at(-1)!.x - path[0].x)).sort()).toEqual([-1, 1]);
  const traffic = buildTraffic(roads), eye = new Vector3(0, 50, -350);
  traffic.update(10, eye);
  expect(traffic.mesh.count).toBeGreaterThan(0);
  const before = traffic.mesh.instanceMatrix.array.slice();
  traffic.update(10, eye);
  expect(traffic.mesh.instanceMatrix.array).toEqual(before);
  traffic.update(11, eye);
  expect(traffic.mesh.instanceMatrix.array).not.toEqual(before);
});

test('chase zoom damps a speed step independently of frame rate and honours calm mode', () => {
  const lens = (hz: number, calm = false) => {
    const camera = new PerspectiveCamera(54, 16 / 9), chase = new Chase(camera, () => calm);
    const position = new Vector3(0, 25, 0), attitude = new Quaternion();
    chase.snap(attitude);
    for (let i = 0; i < hz / 10; i++) chase.update(1 / hz, position, attitude, 41, () => 0);
    return camera.fov;
  };
  expect(lens(60)).toBeGreaterThan(54);
  expect(lens(60)).toBeLessThan(60);
  expect(lens(60)).toBeCloseTo(lens(30));
  expect(lens(60, true)).toBeCloseTo(58.8);
});


test('T junctions open just the connecting side, regardless of branch direction or input order', () => {
  const main = [1, -48, 0, 48, 0];
  for (const spur of [[2, 0, 0, 0, 20], [2, 0, 20, 0, 0]]) {
    for (const input of [[main, spur], [spur, main]]) {
      const { cuts } = roadNetwork(input);
      const points = roadPoints(main, cuts.get(main));
      expect(points.find(p => p[0] === 0)?.slice(3)).toEqual([0, 1]);
      expect(points[0].slice(3)).toEqual([1, 1]);
      expect(roadPoints(spur, cuts.get(spur)).find(p => p[1] === 0)?.slice(3)).toEqual([0, 0]);
    }
  }
});

test('crossings clear both edges while parallel lanes and rails retain their markings', () => {
  const main = [1, -48, 0, 48, 0], cross = [2, 0, -24, 0, 24];
  const { cuts } = roadNetwork([main, cross]);
  expect(roadPoints(main, cuts.get(main)).find(p => p[0] === 0)?.slice(3)).toEqual([0, 0]);
  expect(roadNetwork([main, [1, -48, 8, 48, 8], [5, 0, -10, 0, 10]]).cuts.size).toBe(0);
});


test('changing view restores the complete building block including triangles crossing cell borders', () => {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
    300, 0, 0, 301, 0, 0, 300, 1, 0,
    -150, 0, 0, 0, 1, 0, 0, 0, 0,
  ], 3));
  const cull = visibleBlocks(geo);
  const frame = (x: number) => {
    cull(new Frustum().setFromProjectionMatrix(new Matrix4().makeTranslation(-x, 0, 0)));
    return Array.from(geo.index!.array.slice(0, geo.drawRange.count));
  };
  expect(frame(0)).toEqual([0, 1, 2, 6, 7, 8]);
  const version = geo.index!.version;
  frame(0);
  expect(geo.index!.version).toBe(version);
  expect(frame(300)).toEqual([3, 4, 5]);
  expect(frame(450)).toEqual([]);
  expect(frame(0)).toEqual([0, 1, 2, 6, 7, 8]);
});
