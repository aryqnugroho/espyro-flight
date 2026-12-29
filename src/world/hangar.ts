import * as THREE from 'three';
import { FIELD } from './terrain';

const Y = FIELD.height, FLOOR = 0.08;
/** The hangar stands beside the tent of the pit and opens toward the strip. Metres; `deep` runs along x. */
export const HANGAR = { x: 34.5, z: -1.5, deep: 7, wide: 7, eaves: 2.7, high: 3.7 };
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
// Material kinds match join() shader in airfield.ts: 1 corrugated metal, 2 steel, 3 canvas, 4 concrete, 5 wood.
const CLOTH = paint('#f4f6f8', 0.44, 0.42, 1), NAVY_PANEL = paint('#16497b', 0.46, 0.38, 1), NAVY = paint('#16497b', 0.62, 0.12, 0);
const STEEL = paint('#aeb8c2', 0.36, 0.72, 2), STEEL_DARK = paint('#3d4854', 0.44, 0.62, 2), DARK = paint('#20262d', 0.58, 0.18, 0);
const YELLOW = paint('#f2c900', 0.46, 0.08, 0), WOOD = paint('#b89368', 0.72, 0.0, 5), CONCRETE = paint('#8a949e', 0.86, 0.0, 4), CONCRETE_EDGE = paint('#75808a', 0.90, 0.0, 4);
const LINER = paint('#7f97bd', 0.88, 0.0, 3), LAMP = paint('#ffffff', 0.25, 0.0, 0); LAMP.color.setScalar(2.4);

/** Steel frame, corrugated panels, concrete slab, roof trusses and a work bench. `sign` is the original typograph of the team; the caller merges the rest into one mesh. */
export function buildHangar(sign: THREE.Mesh) {
  const g = new THREE.Group(), { deep: d, wide: w, eaves, high } = HANGAR, x0 = -d / 2, x1 = d / 2, rise = high - eaves;
  const slopeAngle = Math.atan2(rise, w / 2), slopeLen = Math.hypot(w / 2, rise);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  const box = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number) => add(new THREE.BoxGeometry(sx, sy, sz), m, x, y, z);
  const gable = () => new THREE.ShapeGeometry(new THREE.Shape([[-w / 2, 0], [w / 2, 0], [0, rise]].map(([a, b]) => new THREE.Vector2(a, b)))).rotateY(Math.PI / 2);

  // Concrete foundation slab with slightly stepped perimeter curb extending into the ground so nothing floats.
  box(d + 0.44, FLOOR + 0.14, w + 0.44, CONCRETE_EDGE, 0, (FLOOR - 0.14) / 2, 0);
  box(d, FLOOR, w, CONCRETE, 0, FLOOR / 2, 0);
  box(3, 0.01, 3, NAVY, 0, FLOOR + 0.005, 0);
  // Subtle entry threshold lip along the hangar opening.
  box(0.28, 0.045, w + 0.44, CONCRETE_EDGE, x0 - 0.34, 0.02, 0);

  // Shell: navy corrugated base band below, light ribbed sheet above, with recessed clerestory vent frames.
  for (const s of [-1, 1]) {
    box(d, 0.7, 0.04, NAVY_PANEL, 0, 0.35, (s * w) / 2);
    box(d, eaves - 0.7, 0.03, CLOTH, 0, (eaves + 0.7) / 2, (s * w) / 2);
    // Horizontal drip/wainscot flashing trim separating lower navy band from upper wall sheet.
    box(d + 0.08, 0.04, 0.07, STEEL_DARK, 0, 0.7, (s * w) / 2);
    // Clerestory recessed vent/window bands high on both side walls (above camera line).
    for (const bx of [-1.15, 1.15]) {
      const zW = s * (w / 2), zOut = s * (w / 2 + 0.035);
      box(1.56, 0.34, 0.05, STEEL_DARK, bx, 2.26, zW); // recessed dark backing
      box(1.66, 0.04, 0.09, STEEL, bx, 2.45, zOut); // lintel
      box(1.66, 0.04, 0.09, STEEL, bx, 2.07, zOut); // sill
      for (const jx of [-0.81, -0.27, 0.27, 0.81]) box(0.04, 0.42, 0.08, STEEL, bx + jx, 2.26, zOut);
    }
    // Outer roof panel, darker inner cloth liner (keeps white belly readable), eave flashing and longitudinal purlins.
    const roof = box(d + 0.56, 0.045, Math.hypot(w / 2 + 0.28, rise * (1 + 0.56 / w)), CLOTH, 0, eaves + rise / 2 - 0.035, (s * (w / 2 + 0.28)) / 2);
    roof.rotation.x = s * slopeAngle;
    const liner = box(d - 0.06, 0.02, slopeLen - 0.05, LINER, 0, eaves + rise / 2 - 0.1, (s * w) / 4);
    liner.rotation.x = roof.rotation.x;
    // Eave fascia gutter trim.
    box(d + 0.62, 0.12, 0.05, STEEL_DARK, 0, eaves - 0.06, s * (w / 2 + 0.28));
    // Two steel roof purlins running along the hangar length under each slope.
    for (const f of [0.34, 0.68]) {
      const pur = box(d - 0.04, 0.045, 0.045, STEEL, 0, eaves + rise * (1 - f) - 0.09, s * (w / 2) * f);
      pur.rotation.x = s * slopeAngle;
    }
  }
  // Ridge beam and outer flashing cap.
  box(d + 0.58, 0.065, 0.12, STEEL_DARK, 0, high + 0.01, 0);
  box(d - 0.04, 0.08, 0.06, STEEL, 0, high - 0.11, 0);

  // Back wall, wainscot trim, vertical panel seam battens, and gable faces.
  box(0.04, 0.7, w, NAVY_PANEL, x1, 0.35, 0);
  box(0.03, eaves - 0.7, w, CLOTH, x1, (eaves + 0.7) / 2, 0);
  box(0.07, 0.04, w + 0.08, STEEL_DARK, x1, 0.7, 0);
  for (const bz of [-1.75, 0, 1.75]) box(0.06, eaves, 0.04, STEEL_DARK, x1 + 0.025, eaves / 2, bz);
  add(gable(), CLOTH, x1, eaves, 0);
  add(gable(), CLOTH, x0, eaves, 0);

  // Structural columns, base plates, roof rafters, tie beams and truss web diagonals.
  for (const x of [x0, x0 + d / 3, x1 - d / 3, x1]) {
    for (const s of [-1, 1]) {
      box(0.075, eaves, 0.075, STEEL, x, eaves / 2, s * (w / 2 - 0.05));
      box(0.18, 0.025, 0.18, STEEL_DARK, x, FLOOR + 0.012, s * (w / 2 - 0.05)); // anchor base plate
      const beam = box(0.06, 0.06, slopeLen, STEEL, x, eaves + rise / 2 - 0.07, (s * w) / 4);
      beam.rotation.x = s * slopeAngle;
      // Diagonal web bracing inside each truss bay.
      const web = box(0.035, 0.035, Math.hypot(w / 4, rise * 0.45), STEEL, x, eaves + rise * 0.24 - 0.03, s * (w / 8));
      web.rotation.x = -s * Math.atan2(rise * 0.45, w / 4);
    }
    box(0.05, 0.05, w, STEEL, x, eaves - 0.03, 0);
    box(0.035, rise - 0.08, 0.035, STEEL, x, eaves + (rise - 0.08) / 2 - 0.02, 0); // king post
  }
  // Portal fascia framing & header sign mount (keeps team typograph placement identical).
  box(0.06, 0.46, w + 0.12, CLOTH, x0 - 0.05, eaves - 0.05, 0);
  box(0.07, 0.07, w + 0.14, NAVY_PANEL, x0 - 0.05, eaves - 0.31, 0);
  box(0.06, 0.04, w + 0.16, STEEL_DARK, x0 - 0.06, eaves + 0.18, 0);
  box(0.05, 0.94, 2.8, CLOTH, x0 - 0.1, eaves + 0.17, 0);
  box(0.065, 0.035, 2.84, STEEL_DARK, x0 - 0.105, eaves + 0.64, 0);
  box(0.065, 0.035, 2.84, STEEL_DARK, x0 - 0.105, eaves - 0.3, 0);
  sign.rotation.y = -Math.PI / 2; sign.position.set(x0 - 0.14, eaves + 0.17, 0); g.add(sign); // tall enough to read the line below the name
  for (const z of [-1.5, 1.5]) {
    box(2.46, 0.04, 0.22, STEEL_DARK, 0.2, eaves - 0.09, z);
    box(2.4, 0.05, 0.16, LAMP, 0.2, eaves - 0.12, z);
  }

  // Bench along the back wall, with what the team works on.
  const bx = x1 - 0.45; box(0.7, 0.05, 5, WOOD, bx, 0.98, 0); for (const z of [-1.75, 0, 1.75]) box(0.6, 0.86, 1.4, NAVY, bx + 0.02, 0.52, z); for (const z of [-1.75, 0, 1.75]) for (const y of [0.35, 0.62, 0.86]) box(0.02, 0.02, 0.5, STEEL, bx - 0.3, y, z);
  box(0.04, 1.1, 3.6, paint('#c9d4e0', 0.55, 0.25, 2), x1 - 0.07, 1.75, 0); for (const [z, h] of [[-1.5, 0.5], [-1.2, 0.36], [-0.95, 0.44], [-0.7, 0.3], [0.9, 0.42], [1.15, 0.42], [1.4, 0.3]]) { box(0.03, h, 0.05, DARK, x1 - 0.11, 2.1 - h / 2, z); box(0.04, 0.12, 0.08, h > 0.4 ? YELLOW : NAVY, x1 - 0.12, 2.1 - h, z); }
  const prop = box(0.03, 0.36, 0.045, DARK, x1 - 0.12, 1.85, 0.25); prop.rotation.x = 0.5; const spare = box(0.03, 0.36, 0.045, DARK, x1 - 0.12, 1.85, -0.2); spare.rotation.x = 0.5;
  box(0.3, 0.26, 0.6, YELLOW, bx, 1.14, -1.9); box(0.04, 0.04, 0.3, DARK, bx, 1.3, -1.9); box(0.26, 0.02, 0.36, DARK, bx - 0.05, 1.02, 0.1); const screen = box(0.02, 0.25, 0.36, DARK, bx + 0.12, 1.14, 0.1); screen.rotation.z = -0.2;
  for (let i = 0; i < 4; i++) { box(0.15, 0.06, 0.08, i % 2 ? DARK : NAVY, bx - 0.1, 1.035, 1.2 + i * 0.13); } box(0.34, 0.2, 0.3, paint('#f4f6f8', 0.72, 0.0, 0), bx, 1.1, 2.1); box(0.35, 0.05, 0.31, YELLOW, bx, 1.12, 2.1);
  // Shelf with packages on the left, stool and extinguisher on the right.
  for (const y of [0.4, 1, 1.6]) box(1.9, 0.04, 0.45, STEEL, 1, y, w / 2 - 0.32); for (const x of [0.07, 1.93]) for (const z of [0.12, 0.52]) box(0.04, 1.65, 0.04, STEEL, x, 0.85, w / 2 - z);
  for (const [x, y] of [[0.4, 0.4], [0.85, 0.4], [1.4, 1], [0.45, 1], [1.1, 1.6]]) { box(0.36, 0.26, 0.3, paint('#f4f6f8', 0.72, 0.0, 0), x, y + 0.15, w / 2 - 0.32); box(0.37, 0.06, 0.31, YELLOW, x, y + 0.16, w / 2 - 0.32); } box(0.5, 0.3, 0.32, NAVY, 1.55, 0.57, w / 2 - 0.32); box(0.42, 0.24, 0.3, DARK, 1.6, 1.74, w / 2 - 0.32);
  add(new THREE.CylinderGeometry(0.08, 0.08, 0.46, 12), paint('#b8322a', 0.38, 0.25, 0), -2.6, 0.75, -w / 2 + 0.16); box(0.05, 0.1, 0.05, DARK, -2.6, 1.02, -w / 2 + 0.16);
  add(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 16), NAVY, 1.9, 0.66, -2.1); add(new THREE.CylinderGeometry(0.025, 0.2, 0.56, 8), STEEL, 1.9, 0.36, -2.1);

  // The orange target sheet, and the stand: two padded uprights under the wing, so the belly stays free.
  box(1.5, 0.01, 1.5, paint('#f0701a', 0.85, 0, 3), 0, FLOOR + 0.012, 0); add(new THREE.RingGeometry(0.42, 0.52, 40).rotateX(-Math.PI / 2), LAMP, 0, FLOOR + 0.022, 0);
  const top = 1.25 + 0.027; for (const s of [-1, 1]) {
    box(0.035, top - 0.03, 0.035, STEEL, 0, FLOOR + (top - 0.03) / 2, s * 0.3);
    box(0.16, 0.03, 0.05, DARK, 0, FLOOR + top - 0.015, s * 0.3);
    box(0.7, 0.03, 0.05, STEEL, 0, FLOOR + 0.025, s * 0.3);
    box(0.12, 0.015, 0.1, STEEL_DARK, -0.32, FLOOR + 0.008, s * 0.3);
    box(0.12, 0.015, 0.1, STEEL_DARK, 0.32, FLOOR + 0.008, s * 0.3);
  }
  g.position.set(HANGAR.x, Y, HANGAR.z);
  return g;
}
