import * as THREE from 'three';
import { railVehicle, roadCar, vehicleMaterial } from './vehicles';
import type { TrafficShadows } from './traffic-shadows';
import { random } from './shading';
import { groundHeight } from './terrain';

// Follow each carriageway in its surveyed direction, joining contiguous ways
// so cars wrap only beyond the playable area, never at village junctions.
export function carriageways(roads: number[][], routeKind: 1 | 5 = 1) {
  const ways = roads.filter(([kind]) => kind === routeKind).map(line => line.slice(1));
  const paths: THREE.Vector3[][] = [];
  while (ways.length) {
    const line = ways.pop()!;
    for (;;) {
      const next = ways.findIndex(w => w[0] === line.at(-2) && w[1] === line.at(-1));
      if (next >= 0) { line.push(...ways.splice(next, 1)[0].slice(2)); continue; }
      const prev = ways.findIndex(w => w.at(-2) === line[0] && w.at(-1) === line[1]);
      if (prev < 0) break;
      line.unshift(...ways.splice(prev, 1)[0].slice(0, -2));
    }
    if (Math.abs(line[0] - line.at(-2)!) < 6000) continue;
    const path = [new THREE.Vector3(line[0], 0, line[1])];
    for (let i = 2; i < line.length; i += 2) {
      const last = path.at(-1)!, d = Math.hypot(line[i] - last.x, line[i + 1] - last.z);
      if (d > 0) path.push(new THREE.Vector3(line[i], last.y + d, line[i + 1]));
    }
    paths.push(path);
  }
  return paths;
}

export function buildTraffic(roads: number[][]) {
  const rnd = random(548), colors = ['#dadada', '#e1ded5', '#a84731', '#38485a', '#78818a', '#2d3438'];
  const cars = carriageways(roads).flatMap(path => {
    const length = path.at(-1)!.y, count = Math.floor(length / 153);
    return Array.from({ length: count }, (_, i) => ({
      path, length, offset: (i + rnd() * .64) * length / count, lane: rnd() > .68 ? -1 : 1,
      color: new THREE.Color(colors[Math.floor(rnd() * colors.length)]), scale: .89 + rnd() * .23,
    }));
  });
  const mesh = new THREE.InstancedMesh(roadCar(), vehicleMaterial(), cars.length);
  mesh.name = 'Road traffic';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const o = new THREE.Object3D();
  function update(time: number, eye: THREE.Vector3, shadows?: TrafficShadows, reach = 1300) {
    let n = 0;
    for (const car of cars) {
      const { path, lane, scale } = car, d = (car.offset + time * (lane > 0 ? 14 : 19)) % car.length;
      let i = 1;
      while (d > path[i].y) i++;
      const a = path[i - 1], b = path[i], span = b.y - a.y, dx = (b.x - a.x) / span, dz = (b.z - a.z) / span;
      const x = a.x + dx * (d - a.y) + dz * lane * 1.83, z = a.z + dz * (d - a.y) - dx * lane * 1.83;
      if ((eye.x - x) ** 2 + (eye.z - z) ** 2 > reach ** 2) continue;
      o.position.set(x, groundHeight(x, z) + .15, z);
      o.rotation.y = Math.atan2(dx, dz);
      o.scale.set(1, scale, scale);
      o.updateMatrix();
      shadows?.add(o, false);
      mesh.setColorAt(n, car.color);
      mesh.setMatrixAt(n++, o.matrix);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  return { mesh, update };
}

const COACHES = 6, PITCH = 19, SPEED = 22, INTERVAL = 540;
/** Distances along the railway are stored in path.y. Sample both bogies
 * independently to orient each carriage on bends and changes of grade. */
export function buildTrain(roads: number[][]) {
  const path = carriageways(roads, 5).find(points => points[0].x * points.at(-1)!.x < 0);
  if (path && path[0].x > 0) {
    const length = path.at(-1)!.y;
    path.reverse();
    for (const point of path) point.y = length - point.y;
  }
  const group = new THREE.Group();
  group.name = 'Passenger train';
  group.visible = false;
  if (!path) return { group, capacity: 0, update: () => {} };
  const material = vehicleMaterial();
  const engine = new THREE.Mesh(railVehicle(true), material);
  const coaches = new THREE.InstancedMesh(railVehicle(false), material, COACHES);
  coaches.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  coaches.frustumCulled = false;
  group.add(engine, coaches);
  const total = path.at(-1)!.y, crossing = path.findIndex(p => p.x >= 0);
  const left = path[crossing - 1], right = path[crossing];
  const origin = left.y - left.x * (right.y - left.y) / (right.x - left.x);
  const front = new THREE.Vector3(), back = new THREE.Vector3(), car = new THREE.Object3D();
  const sample = (d: number, out: THREE.Vector3) => {
    let i = 1;
    while (i < path.length - 1 && d > path[i].y) i++;
    const a = path[i - 1], b = path[i];
    out.lerpVectors(a, b, (d - a.y) / (b.y - a.y));
    out.y = groundHeight(out.x, out.z) + .15;
  };
  function update(seconds: number, eye: THREE.Vector3, shadows?: TrafficShadows) {
    const head = THREE.MathUtils.euclideanModulo(origin + (seconds - 80) * SPEED, INTERVAL * SPEED);
    group.visible = false;
    if (head > total + COACHES * PITCH + 10) return;
    sample(head, front);
    if (front.distanceToSquared(eye) > 1650 ** 2) return;
    group.visible = true;
    engine.visible = head < total;
    let count = 0;
    for (let i = 0; i <= COACHES; i++) {
      const d = head - i * PITCH;
      if (d < 0 || d > total) continue;
      sample(d + 6.5, front); sample(d - 6.5, back);
      car.position.lerpVectors(front, back, .5);
      car.lookAt(front);
      car.updateMatrix();
      shadows?.add(car, true);
      if (i === 0) { engine.position.copy(car.position); engine.quaternion.copy(car.quaternion); }
      else coaches.setMatrixAt(count++, car.matrix);
    }
    coaches.count = count;
    coaches.instanceMatrix.needsUpdate = true;
  }
  return { group, capacity: COACHES + 1, update };
}
