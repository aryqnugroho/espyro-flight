import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Aircraft } from '../aircraft/aircraft';
import { painted } from '../world/shading';
import { groundHeight } from '../world/terrain';
import { riverPoint } from '../world/river';
import { Mapping } from './mapping';
import type { Mission } from './missions';
import { GATE, Race, SAMPLE, Search, Survey, type Ghost } from './trials';

const YELLOW = new THREE.Color('#f2c900'), PALE = new THREE.Color('#ffffff'), CELLS = 40, PIXELS = 128; // of the draped field, per cell of the survey

/** The outer shape of the aircraft as one mesh, for its double in the air and the lost one on the ground. */
function shapeOf(craft: Aircraft) {
  const parts: THREE.BufferGeometry[] = [], back = new THREE.Matrix4(); craft.root.updateMatrixWorld(true); back.copy(craft.root.matrixWorld).invert();
  craft.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).transparent) return; for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === craft.payload) return;
    const from = o.geometry as THREE.BufferGeometry, g = new THREE.BufferGeometry(), plain = from.index ? from.toNonIndexed() : from; for (const name of ['position', 'normal']) g.setAttribute(name, plain.getAttribute(name).clone()); parts.push(g.applyMatrix4(back.clone().multiply(o.matrixWorld)));
  });
  return mergeGeometries(parts);
}
function dyed(g: THREE.BufferGeometry, colour: (x: number, y: number, z: number) => THREE.Color) { const p = g.getAttribute('position'), c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) colour(p.getX(i), p.getY(i), p.getZ(i)).toArray(c, i * 3); return g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }

/** What the gate course, the survey and the search put into the landscape. */
export function buildScenery(craft: Aircraft) {
  const group = new THREE.Group(), shape = shapeOf(craft), o = new THREE.Object3D();
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(GATE + 0.4, 0.4, 6, 48), new THREE.MeshBasicMaterial({ toneMapped: false }), 12); rings.frustumCulled = false;
  // The record as a pale double. It is seen through, so it never hides a gate.
  const double = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.42, depthWrite: false })); double.renderOrder = 3; double.frustumCulled = false;
  // The lost aircraft with its parachute spread beside it: the part that shows from the air.
  const cloth = new THREE.SphereGeometry(3.4, 24, 6, 0, Math.PI * 2, 0, 1.1).toNonIndexed().translate(0, -3.4 * Math.cos(1.1), 0).scale(1, 0.32, 1).translate(4.6, 0, 1.5), orange = new THREE.Color('#ee5a12'), white = new THREE.Color('#f4f4f0'), shell = new THREE.Color('#dfe5ea'); cloth.deleteAttribute('uv'); cloth.computeVertexNormals();
  const wreck = new THREE.Mesh(mergeGeometries([dyed(shape.clone(), () => shell), dyed(cloth, () => orange)]), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), dye = wreck.geometry.getAttribute('color'), first = shape.getAttribute('position').count;
  for (let i = first; i < dye.count; i += 3) { const p = wreck.geometry.getAttribute('position'), a = Math.atan2((p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3 - 1.5, (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3 - 4.6), c = Math.floor((a / Math.PI + 1) * 6) % 3 ? orange : white; for (let k = 0; k < 3; k++) c.toArray(dye.array, (i + k) * 3); } // gores
  const board = painted(4, 4, () => {}), field = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: board, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60 })); field.renderOrder = 1; field.frustumCulled = false;
  // Thin lines along both banks and between the cells, so that the river itself stays free.
  const banks = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60, toneMapped: false })); banks.renderOrder = 1; banks.frustumCulled = false; let owner: number[] = [];
  group.add(rings, double, wreck, field, banks);
  let ghost: Ghost | null = null, drawn = -1; const at = new THREE.Vector3(), to = new THREE.Vector3(), q = new THREE.Quaternion(), r = new THREE.Quaternion();

  /** White frames for the cells to do; a cell that is done turns yellow. */
  function paint(m: Survey) {
    const { across, along } = m.plan, c = board.image as HTMLCanvasElement; if (c.width !== across * PIXELS || c.height !== along * PIXELS) { c.width = across * PIXELS; c.height = along * PIXELS; board.dispose(); }
    const g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); g.lineWidth = 3;
    m.taken.forEach((done, i) => { const x = (i % across) * PIXELS + 2, y = Math.floor(i / across) * PIXELS + 2, s = PIXELS - 4; g.fillStyle = done ? 'rgba(242,201,0,0.42)' : 'rgba(255,255,255,0.1)'; g.strokeStyle = done ? '#f2c900' : '#ffffff'; g.fillRect(x, y, s, s); g.strokeRect(x + 1, y + 1, s - 2, s - 2); });
    board.needsUpdate = true; drawn = m.count;
  }
  /** `owner` keeps the cell of every corner, for its colour. */
  function outline({ plan: { from, to, cells } }: Mapping) {
    const spots: number[] = [], index: number[] = [], long = (to - from) / cells, WIDE = 0.8, SIDE = 26; owner = [];
    const line = (cell: number, points: { x: number; z: number }[]) => points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (-(b.z - a.z) / l) * WIDE, nz = ((b.x - a.x) / l) * WIDE, y = groundHeight(p.x, p.z) + 0.5, n = spots.length / 3;
      spots.push(p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz); owner.push(cell, cell); if (i) index.push(n - 2, n - 1, n, n - 1, n + 1, n);
    });
    for (let c = 0; c < cells; c++) {
      const a = from + c * long + 4, b = from + (c + 1) * long - 4, steps = 16, edge = (off: number) => Array.from({ length: steps + 1 }, (_, i) => { const at = a + ((b - a) * i) / steps; return riverPoint(at, off * (riverPoint(at).half + SIDE)); });
      line(c, edge(-1)); line(c, edge(1)); for (const at of [a, b]) line(c, Array.from({ length: 9 }, (_, i) => riverPoint(at, (i / 4 - 1) * (riverPoint(at).half + SIDE))));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(spots.length), 3)); g.setIndex(index); banks.geometry.dispose(); banks.geometry = g;
  }
  return {
    group,
    lay(m: Mission | null, record: Ghost | null) {
      rings.visible = m instanceof Race; field.visible = m instanceof Survey; banks.visible = m instanceof Mapping; wreck.visible = m instanceof Search; double.visible = false; ghost = m instanceof Race ? record : null; drawn = -1;
      if (m instanceof Race) rings.count = m.gates.length;
      if (m instanceof Search) { const { x, z } = m.place; wreck.position.set(x, groundHeight(x, z) + 0.16, z); wreck.rotation.set(-0.09, x, 0.12); }
      if (m instanceof Mapping) outline(m);
      if (m instanceof Survey) {
        const { area, across, along, cell } = m.plan, g = new THREE.PlaneGeometry(across * cell, along * cell, CELLS, CELLS).rotateX(-Math.PI / 2).translate(area.x, 0, area.z), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)) + 0.3); // over the ground, below the crowns
        field.geometry.dispose(); field.geometry = g;
      }
    },
    update(m: Mission | null) {
      if (m instanceof Race && drawn !== m.next) { drawn = m.next; m.gates.forEach((g, i) => { o.position.set(g.x, g.y, g.z); o.rotation.set(0, Math.atan2(g.dx, g.dz), 0); o.scale.setScalar(i >= m.next && i < m.next + 3 ? 1 : 0); o.updateMatrix(); rings.setMatrixAt(i, o.matrix); rings.setColorAt(i, i === m.next ? YELLOW : PALE); }); rings.instanceMatrix.needsUpdate = rings.instanceColor!.needsUpdate = true; } // the next one and two more, so the course never crosses the picture
      if (m instanceof Survey && drawn !== m.count) paint(m);
      if (m instanceof Mapping && drawn !== m.count) { drawn = m.count; const c = banks.geometry.getAttribute('color'); owner.forEach((cell, i) => (m.ready(cell) ? YELLOW : PALE).toArray(c.array, i * 3)); c.needsUpdate = true; }
      if (!ghost || !(m instanceof Race)) return;
      const { path } = ghost, t = m.time / SAMPLE, i = Math.floor(t), a = i * 7, b = a + 7; double.visible = m.next > 0 && !m.done && b + 7 <= path.length; if (!double.visible) return;
      double.position.copy(at.fromArray(path, a)).lerp(to.fromArray(path, b), t - i); double.quaternion.copy(q.fromArray(path, a + 3)).slerp(r.fromArray(path, b + 3), t - i).normalize();
      double.visible = double.position.distanceTo(craft.root.position) > 6; // at the start both are in one place
    },
  };
}
