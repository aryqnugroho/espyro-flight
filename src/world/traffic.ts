import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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

function vehicleParts() {
  const parts: THREE.BufferGeometry[] = [];
  function box(w: number, h: number, l: number, x: number, y: number, z: number, paint: string) {
    const g = new THREE.BoxGeometry(w, h, l).translate(x, y, z);
    const c = new THREE.Color(paint), colors = [];
    for (let i = 0; i < g.attributes.position.count; i++) colors.push(c.r, c.g, c.b);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    parts.push(g);
  }
  return { box, geometry: () => mergeGeometries(parts) };
}

export function buildTraffic(roads: number[][]) {
  const { box, geometry } = vehicleParts();
  box(1.93, .025, 4.53, -.16, .03, 0, '#151619');
  box(1.82, .72, 4.38, 0, .69, 0, '#ffffff');
  box(1.64, .61, 2.82, 0, 1.28, -.42, '#263441');
  box(1.7, .10, 2.9, 0, 1.62, -.42, '#eeeeea');
  for (const side of [-1, 1]) {
    box(.38, .21, .08, side * .62, .79, -2.18, '#f13216');
    box(.42, .19, .08, side * .62, .79, 2.18, '#fff5d9');
    for (const axle of [-1, 1]) box(.29, .55, .59, side * .82, .28, axle * 1.41, '#181c22');
  }
  const rnd = random(548), colors = ['#dadada', '#e1ded5', '#a84731', '#38485a', '#78818a', '#2d3438'];
  const cars = carriageways(roads).flatMap(path => {
    const length = path.at(-1)!.y, count = Math.floor(length / 153);
    return Array.from({ length: count }, (_, i) => ({
      path, length, offset: (i + rnd() * .64) * length / count, lane: rnd() > .68 ? -1 : 1,
      color: new THREE.Color(colors[Math.floor(rnd() * colors.length)]), scale: .89 + rnd() * .23,
    }));
  });
  const mesh = new THREE.InstancedMesh(geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), cars.length);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const o = new THREE.Object3D();
  function update(time: number, eye: THREE.Vector3) {
    let n = 0;
    for (const car of cars) {
      const { path, lane, scale } = car, d = (car.offset + time * (lane > 0 ? 14 : 19)) % car.length;
      let i = 1;
      while (d > path[i].y) i++;
      const a = path[i - 1], b = path[i], span = b.y - a.y, dx = (b.x - a.x) / span, dz = (b.z - a.z) / span;
      const x = a.x + dx * (d - a.y) + dz * lane * 1.83, z = a.z + dz * (d - a.y) - dx * lane * 1.83;
      if ((eye.x - x) ** 2 + (eye.z - z) ** 2 > 1300 ** 2) continue;
      o.position.set(x, groundHeight(x, z) + .15, z);
      o.rotation.y = Math.atan2(dx, dz);
      o.scale.set(1, scale, scale);
      o.updateMatrix();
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
function railVehicle(engine: boolean) {
  const { box, geometry } = vehicleParts();
  const cream = '#e6e6dc', orange = '#d95817', glass = '#193343', steel = '#60676b', dark = '#232629';
  box(2.9, .07, 18.8, -.14, .06, 0, '#343233');
  box(2.65, .58, 18.5, 0, .91, 0, dark);
  for (const end of [-1, 1]) {
    box(2.8, .75, 3.6, 0, .48, end * 6.5, '#191e23');
    box(1.15, .48, .63, 0, 1.05, end * 9.22, dark);
  }
  if (engine) {
    box(2.87, .82, 18.3, 0, 1.49, 0, orange);
    box(2.32, 1.69, 13.4, 0, 2.73, -1.7, cream);
    box(2.92, 1.48, 4.4, 0, 2.53, 6.65, cream);
    box(2.83, .78, 4.26, 0, 3.54, 6.68, glass);
    box(3.01, .21, 4.65, 0, 4.01, 6.65, steel);
    box(.14, .84, .12, 0, 3.5, 8.82, cream);
    box(1.9, .16, 5.8, 0, 3.62, -4, dark);
    for (let i = 0; i < 8; i++) box(2.4, 1.16, .25, 0, 2.78, -7 + i * .57, steel);
    for (const side of [-1, 1]) box(.38, .28, .14, side * .94, 2.37, 8.87, '#fff2b1');
  } else {
    box(2.86, 2.54, 18.4, 0, 2.4, 0, cream);
    box(2.89, .29, 18.42, 0, 1.78, 0, orange);
    box(2.92, .22, 18.54, 0, 3.74, 0, steel);
    box(2.53, .14, 18.38, 0, 3.91, 0, '#969da0');
    for (let i = -4; i <= 4; i++) box(2.9, .88, 1.43, 0, 2.77, i * 1.64, glass);
    for (const end of [-1, 1]) {
      box(2.94, 2.32, 1.1, 0, 2.36, end * 8.24, orange);
      box(2.98, .8, .72, 0, 2.8, end * 8.24, glass);
      box(1.8, .26, 2.55, 0, 4.06, end * 5.7, '#bdc1bf');
    }
  }
  return geometry();
}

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
  if (!path) return { group, update: () => {} };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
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
  function update(seconds: number, eye: THREE.Vector3) {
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
      if (i === 0) { engine.position.copy(car.position); engine.quaternion.copy(car.quaternion); }
      else coaches.setMatrixAt(count++, car.matrix);
    }
    coaches.count = count;
    coaches.instanceMatrix.needsUpdate = true;
  }
  return { group, update };
}
