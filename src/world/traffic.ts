import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { random } from './shading';
import { groundHeight } from './terrain';

// Follow each carriageway in its surveyed direction, joining contiguous ways
// so cars wrap only beyond the playable area, never at village junctions.
export function carriageways(roads: number[][]) {
  const ways = roads.filter(([kind]) => kind === 1).map(line => line.slice(1));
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
  const parts: THREE.BufferGeometry[] = [];
  function box(w: number, h: number, l: number, x: number, y: number, z: number, paint: string) {
    const g = new THREE.BoxGeometry(w, h, l).translate(x, y, z);
    const c = new THREE.Color(paint), colors = [];
    for (let i = 0; i < g.attributes.position.count; i++) colors.push(c.r, c.g, c.b);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    parts.push(g);
  }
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
  const mesh = new THREE.InstancedMesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }), cars.length);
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
