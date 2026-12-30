import * as THREE from 'three';
import { painted } from './shading';
import { FIELD } from './terrain';

const Y = FIELD.height, FLOOR = 0.08;
/** The hangar stands beside the tent of the pit and opens toward the strip. Metres; `deep` runs along x. */
export const HANGAR = { x: 34.5, z: -1.5, deep: 7, wide: 7, eaves: 2.7, high: 3.7 };
// Conservative doorway bounds include the entire gable. Test the actual
// off-centre frustum so orbiting towards the opening restores scenery in time.
const doorX = HANGAR.x - HANGAR.deep / 2;
const opening = new THREE.Box3(
  new THREE.Vector3(doorX - .1, Y, HANGAR.z - HANGAR.wide / 2),
  new THREE.Vector3(doorX + .1, Y + HANGAR.high, HANGAR.z + HANGAR.wide / 2),
);
const frustum = new THREE.Frustum(), projection = new THREE.Matrix4();
export function enclosedView(camera: THREE.PerspectiveCamera) {
  if (camera.position.x < doorX + camera.near || !inHangar(camera.position)) return false;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return !frustum.intersectsBox(opening);
}

/** Centre of gravity of the aircraft on its stand, nose to the opening. */
export const STAND = new THREE.Vector3(HANGAR.x, Y + FLOOR + 1.25, HANGAR.z);
export const HANGAR_FLOOR = Y + FLOOR;
/** Where a visitor can look from: between the walls, in front of the bench, and a few steps outside. */
export const INSIDE = new THREE.Box3(new THREE.Vector3(HANGAR.x - 7.5, Y + 0.3, HANGAR.z - 3.2), new THREE.Vector3(HANGAR.x + 2.45, Y + 2.65, HANGAR.z + 3.2));
export const inHangar = (p: THREE.Vector3, room = 0) => p.y < Y + HANGAR.high + room && Math.abs(p.x - HANGAR.x) < HANGAR.deep / 2 + room && Math.abs(p.z - HANGAR.z) < HANGAR.wide / 2 + room;

const paint = (color: string, roughness = 0.75, metalness = 0, kind = 0) => {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  m.userData.kind = kind;
  return m;
};
// Material kinds match join() shader in airfield.ts: 1 corrugated metal, 2 steel, 3 canvas, 4 concrete, 5 wood, 6 pegboard.
const CLOTH = paint('#f4f6f8', 0.44, 0.42, 1), NAVY_PANEL = paint('#16497b', 0.46, 0.38, 1), NAVY = paint('#16497b', 0.62, 0.12, 0);
const STEEL = paint('#aeb8c2', 0.36, 0.72, 2), CHROME = paint('#cfd6de', 0.22, 0.88, 2), STEEL_DARK = paint('#3d4854', 0.44, 0.62, 2), DARK = paint('#20262d', 0.58, 0.18, 0), RUBBER = paint('#171a1e', 0.90, 0.0, 0);
const YELLOW = paint('#f2c900', 0.46, 0.08, 0), RED = paint('#b8322a', 0.40, 0.15, 0), BRASS = paint('#c7a043', 0.30, 0.82, 2), WOOD = paint('#b89368', 0.72, 0.0, 5);
const CONCRETE = paint('#8a949e', 0.86, 0.0, 4), CONCRETE_EDGE = paint('#75808a', 0.90, 0.0, 4), PEGBOARD = paint('#bcc7d4', 0.55, 0.25, 6);
const LINER = paint('#7f97bd', 0.88, 0.0, 3), LAMP = paint('#ffffff', 0.25, 0.0, 0); LAMP.color.setScalar(2.4);
const SCREEN_GLOW = paint('#38b8cc', 0.2, 0, 0); SCREEN_GLOW.color.setRGB(0.45, 1.55, 1.75);

/** Steel frame, corrugated panels, concrete slab, roof trusses and authored workshop props. `sign` is the original typograph of the team; the caller merges the rest into one mesh. */
export function buildHangar(sign: THREE.Mesh) {
  const g = new THREE.Group(), { deep: d, wide: w, eaves, high } = HANGAR, x0 = -d / 2, x1 = d / 2, rise = high - eaves;
  const slopeAngle = Math.atan2(rise, w / 2), slopeLen = Math.hypot(w / 2, rise);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  const box = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number) => add(new THREE.BoxGeometry(sx, sy, sz), m, x, y, z);
  const cyl = (rt: number, rb: number, h: number, seg: number, m: THREE.Material, x: number, y: number, z: number) => add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
  const tubeCurve = (pts: [number, number, number][], rad: number, m: THREE.Material, seg = 14) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))), seg, rad, 6, false), m);
  const gable = () => new THREE.ShapeGeometry(new THREE.Shape([[-w / 2, 0], [w / 2, 0], [0, rise]].map(([a, b]) => new THREE.Vector2(a, b)))).rotateY(Math.PI / 2);

  // Concrete foundation slab with slightly stepped perimeter curb extending into the ground so nothing floats.
  box(d + 0.44, FLOOR + 0.125, w + 0.44, CONCRETE_EDGE, 0, (FLOOR - 0.155) / 2, 0);
  box(d, FLOOR, w, CONCRETE, 0, FLOOR / 2, 0);
  box(3, 0.008, 3, NAVY, 0, FLOOR + 0.004, 0);
  box(0.28, 0.045, w + 0.44, CONCRETE_EDGE, x0 - 0.34, 0.02, 0);

  // Shell: navy corrugated base band below, light ribbed sheet above, with recessed clerestory vent frames.
  for (const s of [-1, 1]) {
    box(d, 0.7, 0.04, NAVY_PANEL, 0, 0.35, (s * w) / 2);
    box(d, eaves - 0.7, 0.03, CLOTH, 0, (eaves + 0.7) / 2, (s * w) / 2);
    box(d + 0.08, 0.04, 0.07, STEEL_DARK, 0, 0.7, (s * w) / 2);
    for (const bx of [-1.15, 1.15]) {
      const zW = s * (w / 2), zOut = s * (w / 2 + 0.035);
      box(1.56, 0.34, 0.05, STEEL_DARK, bx, 2.26, zW);
      box(1.66, 0.04, 0.09, STEEL, bx, 2.45, zOut);
      box(1.66, 0.04, 0.09, STEEL, bx, 2.07, zOut);
      for (const jx of [-0.81, -0.27, 0.27, 0.81]) box(0.04, 0.42, 0.08, STEEL, bx + jx, 2.26, zOut);
    }
    const roof = box(d + 0.56, 0.045, Math.hypot(w / 2 + 0.28, rise * (1 + 0.56 / w)), CLOTH, 0, eaves + rise / 2 - 0.035, (s * (w / 2 + 0.28)) / 2);
    roof.rotation.x = s * slopeAngle;
    const liner = box(d - 0.06, 0.02, slopeLen - 0.05, LINER, 0, eaves + rise / 2 - 0.1, (s * w) / 4);
    liner.rotation.x = roof.rotation.x;
    box(d + 0.62, 0.12, 0.05, STEEL_DARK, 0, eaves - 0.06, s * (w / 2 + 0.28));
    for (const f of [0.34, 0.68]) {
      const pur = box(d - 0.04, 0.045, 0.045, STEEL, 0, eaves + rise * (1 - f) - 0.09, s * (w / 2) * f);
      pur.rotation.x = s * slopeAngle;
    }
  }
  box(d + 0.58, 0.065, 0.12, STEEL_DARK, 0, high + 0.01, 0);
  box(d - 0.04, 0.08, 0.06, STEEL, 0, high - 0.11, 0);

  box(0.04, 0.7, w, NAVY_PANEL, x1, 0.35, 0);
  box(0.03, eaves - 0.7, w, CLOTH, x1, (eaves + 0.7) / 2, 0);
  box(0.07, 0.04, w + 0.08, STEEL_DARK, x1, 0.7, 0);
  for (const bz of [-1.75, 0, 1.75]) box(0.06, eaves, 0.04, STEEL_DARK, x1 + 0.025, eaves / 2, bz);
  add(gable(), CLOTH, x1, eaves, 0);
  add(gable(), CLOTH, x0, eaves, 0);

  for (const x of [x0, x0 + d / 3, x1 - d / 3, x1]) {
    for (const s of [-1, 1]) {
      box(0.075, eaves, 0.075, STEEL, x, eaves / 2, s * (w / 2 - 0.05));
      box(0.18, 0.025, 0.18, STEEL_DARK, x, FLOOR + 0.012, s * (w / 2 - 0.05));
      const beam = box(0.06, 0.06, slopeLen, STEEL, x, eaves + rise / 2 - 0.07, (s * w) / 4);
      beam.rotation.x = s * slopeAngle;
      const web = box(0.035, 0.035, Math.hypot(w / 4, rise * 0.45), STEEL, x, eaves + rise * 0.24 - 0.03, s * (w / 8));
      web.rotation.x = -s * Math.atan2(rise * 0.45, w / 4);
    }
    box(0.05, 0.05, w, STEEL, x, eaves - 0.03, 0);
    box(0.035, rise - 0.08, 0.035, STEEL, x, eaves + (rise - 0.08) / 2 - 0.02, 0);
  }
  box(0.06, 0.46, w + 0.12, CLOTH, x0 - 0.05, eaves - 0.05, 0);
  box(0.07, 0.07, w + 0.14, NAVY_PANEL, x0 - 0.05, eaves - 0.31, 0);
  box(0.06, 0.04, w + 0.16, STEEL_DARK, x0 - 0.06, eaves + 0.18, 0);
  box(0.05, 0.94, 2.8, CLOTH, x0 - 0.1, eaves + 0.17, 0);
  box(0.065, 0.035, 2.84, STEEL_DARK, x0 - 0.105, eaves + 0.64, 0);
  box(0.065, 0.035, 2.84, STEEL_DARK, x0 - 0.105, eaves - 0.3, 0);
  sign.rotation.y = -Math.PI / 2; sign.position.set(x0 - 0.14, eaves + 0.17, 0); g.add(sign);
  // Industrial LED shop light fixtures on conduit drops.
  for (const z of [-1.5, 1.5]) {
    for (const lx of [-0.65, 1.05]) box(0.025, 0.14, 0.025, STEEL_DARK, lx, eaves - 0.02, z);
    box(2.5, 0.045, 0.24, STEEL_DARK, 0.2, eaves - 0.09, z);
    box(2.4, 0.04, 0.15, LAMP, 0.2, eaves - 0.12, z);
  }

  const paper = paint('#ded9c8', .88), enamel = paint('#143964', .44, .23, 7);
  // Louver blades and the deep return at the bottom of each vent.
  for (const side of [-1, 1]) for (const cx of [-1.15, 1.15]) {
    for (let i = 0; i < 4; i++) {
      box(1.52, .018, .085, STEEL, cx, 2.14 + i * .08, side * (w / 2 - .05)).rotation.x = side * .42;
    }
    for (const x of [-.78, .78]) box(.035, .38, .085, STEEL_DARK, cx + x, 2.26, side * (w / 2 - .04));
  }

  // ---- Workbench & cabinetry along back wall ----
  const bx = x1 - 0.45;
  box(0.76, 0.07, 5.1, WOOD, bx, 0.985, 0); // butcher-block slab
  box(0.03, 0.075, 5.12, STEEL_DARK, bx - 0.38, 0.985, 0); // front edge lip
  box(0.56, 0.08, 4.94, RUBBER, bx + 0.04, FLOOR + 0.04, 0); // toe kickplate
  for (const z of [-1.75, 0, 1.75]) {
    box(0.62, 0.80, 1.44, NAVY, bx + 0.02, 0.56, z);
    // Recessed drawer fronts with chrome bar U-handles.
    for (const y of [0.33, 0.57, 0.80]) {
      box(0.025, 0.18, 1.28, enamel, bx - 0.295, y, z);
      box(.014, .06, .17, STEEL_DARK, bx - .313, y, z - .47);
      box(.006, .037, .145, paper, bx - .323, y, z - .47);
      box(.008, .024, .026, YELLOW, bx - .324, y, z - .52);
      box(0.02, 0.02, 0.46, CHROME, bx - 0.335, y, z);
      for (const hz of [-0.21, 0.21]) box(0.035, 0.018, 0.018, CHROME, bx - 0.315, y, z + hz);
    }
  }

  // ---- Framed perforated pegboard & authored aviation tools ----
  const px = x1 - 0.07, tx = x1 - 0.115;
  box(0.04, 1.12, 3.64, PEGBOARD, px, 1.76, 0);
  box(0.055, 0.045, 3.72, STEEL_DARK, px - 0.005, 2.33, 0); // top frame
  box(0.055, 0.045, 3.72, STEEL_DARK, px - 0.005, 1.19, 0); // bottom frame
  for (const fz of [-1.84, 1.84]) box(0.055, 1.18, 0.045, STEEL_DARK, px - 0.005, 1.76, fz);

  // 3 graduated combination wrenches (open C-jaw top, box-end ring bottom).
  for (const [wz, len] of [[-1.56, 0.42], [-1.34, 0.34], [-1.14, 0.27]]) {
    const wy = 2.04 - len / 2;
    box(0.012, len, 0.026, CHROME, tx, wy, wz);
    const ring = add(new THREE.TorusGeometry(0.024 + len * 0.03, 0.008, 6, 12).rotateY(Math.PI / 2), CHROME, tx, wy - len / 2, wz);
    void ring;
    box(0.016, 0.022, 0.056, CHROME, tx, wy + len / 2 - 0.01, wz);
    for (const s of [-1, 1]) {
      const jaw = box(0.016, 0.044, 0.018, CHROME, tx, wy + len / 2 + 0.02, wz + s * 0.024);
      jaw.rotation.x = s * 0.28;
    }
    cyl(0.005, 0.005, 0.04, 6, STEEL_DARK, tx + 0.015, wy + len / 2 - 0.02, wz).rotation.z = Math.PI / 2;
  }

  // 3 screwdrivers / hex drivers (ribbed handle, ferrule collar, steel shaft).
  for (const [sz, len, mat] of [[-0.84, 0.26, YELLOW], [-0.65, 0.22, NAVY], [-0.47, 0.19, RED]] as const) {
    cyl(0.022, 0.020, 0.12, 8, mat, tx, 2.06, sz);
    for (const y of [2.025, 2.085]) cyl(.023, .023, .009, 8, RUBBER, tx, y, sz);
    cyl(0.014, 0.018, 0.022, 8, STEEL_DARK, tx, 1.99, sz); // ferrule
    cyl(0.006, 0.006, len, 6, CHROME, tx, 1.98 - len / 2, sz); // shaft
    box(0.014, 0.018, 0.006, STEEL_DARK, tx, 1.98 - len, sz); // tip
  }

  // L-shaped steel framing square (darkened for crisp contrast against light pegboard).
  box(0.012, 0.38, 0.036, STEEL_DARK, tx, 1.92, -0.22);
  box(0.012, 0.036, 0.26, STEEL_DARK, tx, 2.09, -0.09);

  // Two rolls of tape (yellow kapton & black electrical) on wall pegs.
  add(new THREE.TorusGeometry(0.068, 0.022, 8, 18).rotateY(Math.PI / 2), YELLOW, tx, 1.88, 0.22);
  add(new THREE.TorusGeometry(0.058, 0.018, 8, 18).rotateY(Math.PI / 2), RUBBER, tx, 1.60, 0.22);

  // Needle-nose pliers (pivot, tapered jaws, curved handles).
  cyl(0.016, 0.016, 0.02, 10, STEEL_DARK, tx, 1.92, 0.56).rotation.z = Math.PI / 2;
  for (const s of [-1, 1]) {
    const jaw = box(0.014, 0.14, 0.016, CHROME, tx, 2.00, 0.56 + s * 0.015); jaw.rotation.x = -s * 0.12;
    const hnd = cyl(0.011, 0.014, 0.18, 6, s > 0 ? RED : RUBBER, tx, 1.82, 0.56 + s * 0.036); hnd.rotation.x = s * 0.24;
  }

  // Two sculpted spare UAV propellers (hub boss + continuous tapered twisted blade pairs + yellow safety tips).
  for (const [pz, tilt] of [[1.06, 0.42], [1.46, -0.35]]) {
    cyl(0.026, 0.026, 0.035, 10, RUBBER, tx, 1.86, pz).rotation.z = Math.PI / 2;
    cyl(0.008, 0.008, 0.05, 6, CHROME, tx + 0.01, 1.86, pz).rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) {
      const inner = box(0.012, 0.18, 0.044, RUBBER, tx, 1.86 + s * Math.cos(tilt) * 0.095, pz + s * Math.sin(tilt) * 0.095);
      inner.rotation.x = tilt; inner.rotation.y = s * 0.16;
      const outer = box(0.009, 0.14, 0.032, RUBBER, tx, 1.86 + s * Math.cos(tilt) * 0.23, pz + s * Math.sin(tilt) * 0.23);
      outer.rotation.x = tilt; outer.rotation.y = s * 0.24;
      const tip = box(0.008, 0.038, 0.026, YELLOW, tx, 1.86 + s * Math.cos(tilt) * 0.305, pz + s * Math.sin(tilt) * 0.305);
      tip.rotation.x = tilt; tip.rotation.y = s * 0.24;
    }
  }

  // ---- Workbench hero equipment ----
  // Rugged yellow Pelican flight case with structural ribs, latches and handle.
  box(0.38, 0.24, 0.64, YELLOW, bx, 1.14, -1.92);
  box(0.40, 0.022, 0.66, STEEL_DARK, bx, 1.19, -1.92); // lid gasket seam
  for (const rz of [-2.12, -1.92, -1.72]) box(0.39, 0.22, 0.026, paint('#d9b400', 0.48, 0.08, 0), bx, 1.14, rz);
  for (const lz of [-2.08, -1.76]) box(0.03, 0.075, 0.045, DARK, bx - 0.195, 1.17, lz);
  box(0.04, 0.04, 0.24, DARK, bx, 1.28, -1.92);

  for (const z of [-2.02, -1.82]) box(.04, .05, .028, RUBBER, bx, 1.265, z);
  box(.008, .062, .175, paper, bx - .194, 1.09, -1.92);
  for (let i = 0; i < 7; i++) box(.006, .038, .005 + i % 2 * .008, DARK, bx - .2, 1.09, -1.98 + i * .02);

  // Smart LiPo battery charger with backlit display, heatsink fins, leads & battery pack.
  box(0.24, 0.095, 0.28, DARK, bx + 0.04, 1.068, -0.92);
  const disp = box(0.015, 0.055, 0.14, SCREEN_GLOW, bx - 0.08, 1.08, -0.92); disp.rotation.z = -0.35;
  for (let i = 0; i < 6; i++) box(0.22, 0.035, 0.012, STEEL_DARK, bx + 0.06, 1.09, -1.03 + i * 0.042);
  box(0.16, 0.065, 0.09, YELLOW, bx - 0.14, 1.055, -0.62); // LiPo pack
  tubeCurve([[bx - 0.06, 1.06, -0.84], [bx - 0.16, 1.04, -0.76], [bx - 0.14, 1.06, -0.66]], 0.008, RED);
  tubeCurve([[bx - 0.06, 1.05, -0.82], [bx - 0.19, 1.03, -0.74], [bx - 0.16, 1.05, -0.66]], 0.008, RUBBER);

  // Workshop laptop with dark keyboard recess and illuminated telemetry screen panel.
  box(0.28, 0.02, 0.38, STEEL_DARK, bx - 0.06, 1.03, 0.10);
  box(0.18, 0.008, 0.30, RUBBER, bx - 0.05, 1.042, 0.10);
  const screen = box(0.022, 0.25, 0.38, DARK, bx + 0.11, 1.15, 0.10); screen.rotation.z = -0.2;
  const scrFace = box(0.006, 0.20, 0.34, paint('#0f3154', 0.22, 0.1, 0), bx + 0.098, 1.15, 0.10); scrFace.rotation.z = -0.2;
  const scrBar = box(0.008, 0.018, 0.26, SCREEN_GLOW, bx + 0.092, 1.21, 0.10); scrBar.rotation.z = -0.2;

  for (let i = 0; i < 4; i++) {
    box(.028, .004, .28, STEEL_DARK, bx - .11 + .036 * i, 1.047, .1);
    box(.005, .007, .07 + i * .022, i === 2 ? YELLOW : STEEL, bx + .07 + i * .006, 1.09 + i * .028, .025).rotation.z = -.2;
  }
  // RC Radio Transmitter with twin gimbals, sticks, carry handle & antenna.
  box(0.20, 0.055, 0.24, DARK, bx - 0.06, 1.048, 0.92);
  for (const gz of [0.85, 0.99]) {
    add(new THREE.TorusGeometry(0.036, 0.007, 6, 14).rotateX(Math.PI / 2), CHROME, bx - 0.06, 1.08, gz);
    cyl(0.004, 0.004, 0.048, 6, CHROME, bx - 0.06, 1.10, gz);
  }
  cyl(0.007, 0.010, 0.16, 6, RUBBER, bx + 0.05, 1.12, 0.92).rotation.z = -0.45;
  tubeCurve([[bx + 0.04, 1.07, 0.84], [bx + 0.09, 1.11, 0.92], [bx + 0.04, 1.07, 1.00]], 0.007, STEEL);

  // Spare payload packs & battery brick.
  for (let i = 0; i < 4; i++) box(0.15, 0.06, 0.08, i % 2 ? DARK : NAVY, bx - 0.12, 1.05, 1.38 + i * 0.12);
  box(0.34, 0.2, 0.3, paint('#f4f6f8', 0.72, 0.0, 0), bx, 1.12, 2.1);
  box(0.35, 0.05, 0.31, YELLOW, bx, 1.14, 2.1);

  // ---- Industrial shelving rack on left wall ----
  for (const y of [0.4, 1, 1.6]) box(1.9, 0.04, 0.48, STEEL, 1, y, w / 2 - 0.32);
  for (const x of [0.07, 1.93]) for (const z of [0.10, 0.54]) {
    box(0.045, 1.68, 0.045, STEEL_DARK, x, 0.86, w / 2 - z);
    box(0.09, 0.02, 0.09, RUBBER, x, FLOOR + 0.01, w / 2 - z);
  }
  for (const [x, y] of [[0.4, 0.4], [0.85, 0.4], [1.4, 1], [0.45, 1], [1.1, 1.6]]) {
    box(0.36, 0.26, 0.3, paint('#f4f6f8', 0.72, 0.0, 0), x, y + 0.15, w / 2 - 0.32);
    box(.38, .035, .33, paper, x, y + .268, w / 2 - .32);
    box(.37, .045, .31, YELLOW, x, y + .16, w / 2 - .32);
    box(.13, .041, .008, DARK, x, y + .215, w / 2 - .473);
    for (const side of [-1, 1]) box(.025, .072, .014, STEEL_DARK, x + side * .132, y + .24, w / 2 - .489);
  }
  box(0.5, 0.3, 0.34, NAVY, 1.55, 0.57, w / 2 - 0.32);
  box(0.42, 0.24, 0.3, DARK, 1.6, 1.74, w / 2 - 0.32);
  add(new THREE.TorusGeometry(0.16, 0.026, 8, 18).rotateX(Math.PI / 2), YELLOW, 0.55, 1.66, w / 2 - 0.32); // coiled bungee launch cord

  for (const [x, y, span] of [[1.55, .57, .5], [1.6, 1.74, .42]]) {
    box(span + .015, .02, .355, STEEL_DARK, x, y + .065, w / 2 - .32);
    box(.15, .038, .022, RUBBER, x, y, w / 2 - .50);
    for (const side of [-1, 1]) box(.032, .078, .022, CHROME, x + side * span * .35, y + .062, w / 2 - .50);
  }

  // ---- Realistic fire extinguisher (right wall) ----
  const ex = -2.6, ez = -w / 2 + 0.18;
  cyl(0.082, 0.082, 0.46, 14, RED, ex, 0.72, ez);
  add(new THREE.SphereGeometry(0.082, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), RED, ex, 0.95, ez); // shoulder dome
  cyl(.084, .084, .13, 14, paper, ex, .745, ez);
  for (const by of [0.62, 0.86]) box(0.19, 0.03, 0.18, STEEL_DARK, ex, by, ez - 0.01); // mounting straps
  cyl(0.024, 0.028, 0.08, 10, BRASS, ex, 1.05, ez); // brass valve
  const lever = box(0.024, 0.018, 0.12, DARK, ex, 1.10, ez + 0.04); lever.rotation.x = -0.22;
  cyl(0.018, 0.018, 0.016, 10, paint('#f4f6f8', 0.4, 0, 0), ex - 0.03, 1.06, ez).rotation.z = Math.PI / 2; // pressure gauge
  tubeCurve([[ex + 0.03, 1.04, ez], [ex + 0.12, 0.98, ez + 0.05], [ex + 0.13, 0.76, ez + 0.07], [ex + 0.09, 0.56, ez + 0.04]], 0.012, RUBBER);
  cyl(0.022, 0.012, 0.09, 8, RUBBER, ex + 0.09, 0.52, ez + 0.04); // nozzle horn

  // ---- Workshop swivel stool ----
  const sx = 1.9, sz = -2.1;
  cyl(0.20, 0.18, 0.07, 18, NAVY, sx, 0.67, sz); // thick cushion seat
  add(new THREE.TorusGeometry(0.195, 0.014, 6, 18).rotateX(Math.PI / 2), RUBBER, sx, 0.64, sz); // seat rim
  cyl(0.028, 0.032, 0.54, 10, CHROME, sx, 0.37, sz); // gas lift
  add(new THREE.TorusGeometry(0.18, 0.012, 6, 18).rotateX(Math.PI / 2), CHROME, sx, 0.25, sz); // foot ring
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    const leg = box(0.026, 0.026, 0.26, STEEL_DARK, sx + Math.sin(a) * 0.12, FLOOR + 0.05, sz + Math.cos(a) * 0.12);
    leg.rotation.y = a; leg.rotation.x = 0.22;
    cyl(0.022, 0.022, 0.032, 8, RUBBER, sx + Math.sin(a) * 0.23, FLOOR + 0.022, sz + Math.cos(a) * 0.23).rotation.z = Math.PI / 2;
  }

  // ---- Orange target sheet & upgraded aircraft maintenance stand ----
  box(1.5, 0.006, 1.5, paint('#f0701a', 0.85, 0, 3), 0, FLOOR + 0.011, 0);
  add(new THREE.RingGeometry(0.42, 0.52, 40).rotateX(-Math.PI / 2), LAMP, 0, FLOOR + 0.015, 0);
  const top = 1.25 + 0.027;
  for (const s of [-1, 1]) {
    box(0.038, top - 0.03, 0.038, STEEL, 0, FLOOR + (top - 0.03) / 2, s * 0.3);
    box(0.18, 0.032, 0.06, RUBBER, 0, FLOOR + top - 0.015, s * 0.3); // foam cradle pad
    box(0.74, 0.034, 0.052, STEEL, 0, FLOOR + 0.025, s * 0.3);
    for (const dx of [-0.14, 0.14]) {
      const brace = box(0.022, 0.28, 0.022, STEEL_DARK, dx, FLOOR + 0.14, s * 0.3);
      brace.rotation.z = dx > 0 ? 0.65 : -0.65; // gusset bracing
    }
    for (const fx of [-0.34, 0.34]) box(0.11, 0.018, 0.09, RUBBER, fx, FLOOR + 0.009, s * 0.3);
  }
  box(0.03, 0.03, 0.6, STEEL_DARK, 0, FLOOR + 0.28, 0); // central cross-tie
  g.userData.workshopShade = workshopShade(g);
  g.position.set(HANGAR.x, Y, HANGAR.z);
  return g;
}

/** Project static tools onto the pegboard, worktop and three shelves once.
 * The five strips share a single sampler in the airfield material. */
function workshopShade(room: THREE.Group) {
  return painted(1024, 512, g => {
    const mask = document.createElement('canvas');
    mask.width = 1024; mask.height = 512;
    const ctx = mask.getContext('2d')!, v = new THREE.Vector3();
    for (const mesh of room.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const { x, y, z } = mesh.position;
      const peg = x > 3.33 && x < 3.41 && y > 1.25 && y < 2.3 && Math.abs(z) < 1.82;
      const bench = x > 2.68 && x < 3.4 && y > 1.02 && y < 1.34 && Math.abs(z) < 2.55;
      const shelf = z > 2.85 && x > .12 && x < 1.87 && y > .43 && y < 1.93;
      if (!peg && !bench && !shelf) continue;
      mesh.updateMatrix();
      const geo = mesh.geometry, pos = geo.attributes.position, index = geo.index;
      // Fill separately: front and back faces of closed meshes have opposite
      // winding and would cancel out if filled together as a single path.
      for (let i = 0; i < (index?.count ?? pos.count); i++) {
        v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrix);
        const u = peg ? 512 + v.z * 260 : bench ? 512 + v.z * 190 : (v.x - .05) * 500;
        const t = peg ? 8 + (2.32 - v.y) * 220 : bench ? 266 + (v.x - 2.67) * 145 :
          388 + Math.round((y - .55) / .6) * 42 + (v.z - 2.94) * 76;
        if (i % 3 === 0) { ctx.beginPath(); ctx.moveTo(u, t); }
        else ctx.lineTo(u, t);
        if (i % 3 === 2) ctx.fill();
      }
    }
    g.fillStyle = 'white'; g.fillRect(0, 0, 1024, 512);
    g.filter = 'blur(6px)'; g.globalAlpha = .55; g.drawImage(mask, 2, 4);
    g.filter = 'blur(1.5px)'; g.globalAlpha = .52; g.drawImage(mask, 1, 2);
  }, true);
}
