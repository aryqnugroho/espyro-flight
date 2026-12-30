import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAIL } from '../flight/flight';
import { buildHangar, inHangar, HANGAR } from './hangar';
import { broadleaf, foliage, treeShadows } from './plants';
import { SUN, mineralTile, painted, random, stillShadow } from './shading';
import { FIELD, TOUCHDOWN } from './terrain';

const Y = FIELD.height, SOUTH = FIELD.z + FIELD.length / 2, NORTH = FIELD.z - FIELD.length / 2;
const MARKERS = Array.from({ length: 18 }, (_, i) => [
  FIELD.x + (i % 2 ? 1 : -1) * (FIELD.width / 2 + 1.05), NORTH + (SOUTH - NORTH) * Math.floor(i / 2) / 8,
]);
/** Low end of the launcher, beside the strip on the side of the pit. It points along the strip. */
const LAUNCHER = new THREE.Vector3(11, Y, 16);
const LOW = 0.95, HIGH = 1.5713, RUN = 4.3817, WIDE = 0.23, TUBE = 0.039; // metres, from the team's drawing
/** Centre of gravity on the launcher: 0.9 m up the rail, wing underside (28 mm above it) on the tubes. */
export const ON_RAIL = new THREE.Vector3(LAUNCHER.x, Y + LOW + 0.9 * Math.tan(RAIL.angle) - 0.028, LAUNCHER.z - 0.9);
/** The pit: tent and tables at the edge of the trees, where the path from the strip ends. */
const TENT = { x: 36, z: -13, wide: 6, long: 4, high: 3 };
/** Trees between the pit and the access road, traced from the owner's picture: x, z and radius of the crown in metres. */
const PIT_TREES = [[47.7, -60.1, 9.8], [45.8, -51.2, 7.6], [46.3, -33.8, 8.6], [54.7, -35.6, 6.4], [49.1, -15.1, 8.8], [50.5, -1.9, 6.6], [43.8, 10.9, 7.4], [49.5, 13.1, 7.4], [47.3, 25.6, 8.4], [46.5, 40.4, 7.4], [51.9, 43, 7.4], [49.5, 55.7, 4.6]];
/** Eyes of the pilot: behind the launcher and a few steps to the side, clear of the rail, with the strip and the way in on the left. */
export const PILOT = new THREE.Vector3(LAUNCHER.x + 4, Y + 1.7, LAUNCHER.z + 4);
const treeHeight = (r: number) => 5 + r * 0.75;
/** True when the row of pit trees stands between the pilot and the aircraft. The row counts as closed, or the camera would bob at every gap. */
export function behindTrees(p: THREE.Vector3) {
  const row = 44, t = (row - PILOT.x) / (p.x - PILOT.x); if (p.x <= row) return false;
  const z = PILOT.z + (p.z - PILOT.z) * t; return z > -76 && z < 68 && PILOT.y + (p.y - PILOT.y) * t < Y + 14;
}
export function blockedAtField(p: THREE.Vector3) {
  if (p.y < Y + TENT.high && Math.abs(p.x - TENT.x) < TENT.wide / 2 + 0.3 && Math.abs(p.z - TENT.z) < TENT.long / 2 + 0.3) return true;
  if (inHangar(p, 0.3)) return true;
  return PIT_TREES.some(([x, z, r]) => { const top = Y + treeHeight(r), away = Math.hypot(p.x - x, p.z - z); return p.y < top && away < (p.y < top * 0.55 + Y * 0.45 ? 0.7 : r * 0.85); });
}

const paint = (color: string, roughness = 0.78, metalness = 0, kind = 0) => {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  m.userData.kind = kind;
  return m;
};
function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; }
/** Square tube between two points. */
function tube(m: THREE.Material, a: number[], b: number[], size = TUBE) {
  const from = new THREE.Vector3(...(a as [number, number, number])), to = new THREE.Vector3(...(b as [number, number, number])), o = new THREE.Mesh(new THREE.BoxGeometry(size, size, from.distanceTo(to)), m);
  o.position.copy(from).add(to).multiplyScalar(0.5); o.lookAt(to); return o;
}

/** Converts a grayscale height canvas into a tangent-space normal map via a 3x3 Sobel filter. */
function normalFromHeight(height: HTMLCanvasElement, strength: number, anisotropy: number) {
  const w = height.width, h = height.height, src = height.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  const at = (x: number, y: number) => src[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
    const l = at(x - 1, y), r = at(x + 1, y);
    const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
    const dx = ((tr + 2 * r + br) - (tl + 2 * l + bl)) * strength;
    const dy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const k = (y * w + x) * 4;
    out[k] = Math.round((-dx / len * 0.5 + 0.5) * 255);
    out[k + 1] = Math.round((dy / len * 0.5 + 0.5) * 255);
    out[k + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
    out[k + 3] = 255;
  }
  const map = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  map.colorSpace = THREE.NoColorSpace; map.flipY = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true; map.anisotropy = anisotropy; map.needsUpdate = true;
  return map;
}

interface PatchPbr { density: number; normalStrength: number; roughness: (g: CanvasRenderingContext2D) => void; height: (g: CanvasRenderingContext2D) => void }
/** Paints a level patch of ground, `w` by `l` metres, on a canvas with north (-z) at the top. */
function patch(w: number, l: number, density: number, anisotropy: number, draw: (g: CanvasRenderingContext2D) => void, pbr?: PatchPbr) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = Math.round(w * density); c.height = Math.round(l * density); g.scale(density, density); draw(g);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = anisotropy;
  let material: THREE.Material;
  if (pbr) {
    const rw = Math.max(8, Math.round(w * pbr.density)), rl = Math.max(8, Math.round(l * pbr.density));
    const rc = document.createElement('canvas'), rg = rc.getContext('2d')!; rc.width = rw; rc.height = rl; rg.scale(pbr.density, pbr.density); pbr.roughness(rg);
    const roughnessMap = new THREE.CanvasTexture(rc); roughnessMap.colorSpace = THREE.NoColorSpace; roughnessMap.anisotropy = anisotropy;
    const hc = document.createElement('canvas'), hg = hc.getContext('2d')!; hc.width = rw; hc.height = rl; hg.scale(pbr.density, pbr.density); pbr.height(hg);
    const normalMap = normalFromHeight(hc, pbr.normalStrength, anisotropy);
    material = new THREE.MeshStandardMaterial({ map, roughnessMap, normalMap, normalScale: new THREE.Vector2(1, 1), roughness: 1, metalness: 0, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60 });
  } else {
    material = new THREE.MeshLambertMaterial({ map, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60 });
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), material);
  mesh.receiveShadow = true; mesh.renderOrder = 1;
  return mesh;
}
const between = (a: number, b: number) => a + Math.random() * (b - a);

/** Weathered dark asphalt runway with crushed gravel shoulders and ICAO markings (01/19, piano keys, centerline, aiming bars). */
function buildStrip(anisotropy: number) {
  const { width: w, length: l } = FIELD;
  const padX = 1.8, padZ = 2.0, pw = w + padX * 2, pl = l + padZ * 2;
  const drawMarkings = (g: CanvasRenderingContext2D, color: string, alpha = 1) => {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = color;
    // Continuous edge lines inset 0.35 m from the bitumen border.
    g.fillRect(padX + 0.35, padZ + 1.0, 0.22, l - 2.0);
    g.fillRect(padX + w - 0.57, padZ + 1.0, 0.22, l - 2.0);
    // Dashed centerline stripes down the strip (skipping numbers & threshold zones).
    for (let z = padZ + 22; z < padZ + l - 24; z += 11.0) g.fillRect(padX + w / 2 - 0.12, z, 0.24, Math.min(5.5, padZ + l - 24 - z));
    // Threshold piano keys (4 bars each side) at both ends.
    for (const tz of [padZ + 1.8, padZ + l - 9.8]) {
      for (const offset of [1.0, 2.0, 3.0, 4.0]) {
        g.fillRect(padX + w / 2 - offset - 0.22, tz, 0.44, 8.0);
        g.fillRect(padX + w / 2 + offset - 0.22, tz, 0.44, 8.0);
      }
    }
    // Aiming point bars flanking the touchdown zone.
    const tdY = TOUCHDOWN.z - FIELD.z + l / 2 + padZ;
    g.fillRect(padX + 1.7, tdY - 3.6, 1.05, 7.2);
    g.fillRect(padX + w - 2.75, tdY - 3.6, 1.05, 7.2);
    // ICAO runway stencil numbers: 01 south (approaching from +z), 19 north (rotated 180°).
    g.font = 'bold 6.4px "IBM Plex Mono", monospace';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(padX + w / 2, padZ + l - 16.5); g.scale(0.95, 1.4); g.fillText('01', 0, 0); g.restore();
    g.save(); g.translate(padX + w / 2, padZ + 16.5); g.rotate(Math.PI); g.scale(0.95, 1.4); g.fillText('19', 0, 0); g.restore();
    g.restore();
  };
  const strip = patch(pw, pl, 18, anisotropy, (g) => {
    // Crushed dusty gravel shoulder tapering softly to alpha = 0 so edges blend into grass turf.
    g.clearRect(0, 0, pw, pl);
    const sx = g.createLinearGradient(0, 0, pw, 0);
    sx.addColorStop(0, 'rgba(116,108,88,0)'); sx.addColorStop(padX / pw, 'rgba(116,108,88,0.92)');
    sx.addColorStop((pw - padX) / pw, 'rgba(116,108,88,0.92)'); sx.addColorStop(1, 'rgba(116,108,88,0)');
    g.fillStyle = sx; g.fillRect(0, padZ * 0.3, pw, pl - padZ * 0.6);
    for (let i = 0; i < 6500; i++) {
      const side = Math.random() < 0.5;
      const x = side ? between(0.25, padX + 0.15) : pw - between(0.25, padX + 0.15);
      const y = between(0.5, pl - 0.5);
      g.fillStyle = i % 3 === 0 ? `rgba(148,136,112,${between(0.35, 0.72)})` : i % 3 === 1 ? `rgba(82,76,62,${between(0.32, 0.65)})` : `rgba(88,104,56,${between(0.3, 0.65)})`;
      g.fillRect(x, y, between(0.08, 0.24), between(0.08, 0.24));
    }
    // Base weathered dark charcoal-grey asphalt tarmac.
    g.fillStyle = '#33373d';
    g.fillRect(padX, padZ, w, l);
    // Longitudinal asphalt paver lanes with slight age/shade shift.
    for (let lx = 0; lx < 3; lx++) {
      const laneX = padX + (lx * w) / 3, shade = ['#30343a', '#373b42', '#32363c'][lx];
      g.fillStyle = shade; g.fillRect(laneX, padZ, w / 3 + 0.04, l);
    }
    // Mottled oil/heat/weathering blotches.
    for (let i = 0; i < 680; i++) {
      const r = between(0.18, 1.45);
      g.fillStyle = Math.random() < 0.55 ? `rgba(26,28,32,${between(0.06, 0.22)})` : `rgba(74,78,84,${between(0.05, 0.16)})`;
      g.beginPath(); g.ellipse(between(padX, padX + w), between(padZ, padZ + l), r * 0.7, r * between(1.2, 3.6), between(-0.15, 0.15), 0, 7); g.fill();
    }
    // Fine crushed mineral aggregate speckle across tarmac.
    for (let i = 0; i < 36000; i++) {
      g.fillStyle = i % 2 ? 'rgba(20,22,25,0.28)' : 'rgba(130,136,144,0.20)';
      g.fillRect(between(padX, padX + w), between(padZ, padZ + l), between(0.04, 0.13), between(0.04, 0.12));
    }
    // Darkened center rubber/belly touchdown streaks near south aiming zone.
    const tdY = TOUCHDOWN.z - FIELD.z + l / 2 + padZ;
    for (let i = 0; i < 34; i++) {
      const ox = (Math.random() - 0.5) * 3.4, sy = tdY + between(-22, 16), sl = between(3.5, 16);
      g.fillStyle = `rgba(18,19,22,${between(0.08, 0.22)})`;
      g.fillRect(padX + w / 2 + ox - 0.09, sy, between(0.10, 0.26), sl);
    }
    // Authentic off-white ICAO runway markings, then weathered with asphalt speckles.
    drawMarkings(g, '#e6e3d8', 0.90);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = i % 2 ? 'rgba(50,54,60,0.22)' : 'rgba(32,35,38,0.18)';
      g.fillRect(between(padX, padX + w), between(padZ, padZ + l), between(0.04, 0.15), between(0.04, 0.14));
    }
    // Tar-sealed hairline cracks meandering across aged asphalt.
    g.strokeStyle = 'rgba(19,21,24,0.68)'; g.lineWidth = 0.06;
    for (let i = 0; i < 38; i++) {
      let x = between(padX + 0.3, padX + w - 0.3), z = between(padZ + 2, padZ + l - 2);
      g.beginPath(); g.moveTo(x, z);
      for (let k = 0; k < 5; k++) g.lineTo(x += between(-0.7, 0.7), z += between(-1.1, 1.1));
      g.stroke();
    }
    // Creeping dust & small tufts softening the outer bitumen border.
    for (let i = 0; i < 420; i++) {
      const side = Math.random() < 0.5;
      g.fillStyle = Math.random() < 0.6 ? `rgba(110,102,82,${between(0.28, 0.65)})` : `rgba(82,98,52,${between(0.35, 0.72)})`;
      g.beginPath(); g.arc(side ? padX + between(-0.25, 0.28) : padX + w - between(-0.25, 0.28), between(padZ, padZ + l), between(0.07, 0.32), 0, 7); g.fill();
    }
    // Project the folded profile onto the same shoulder texture, so it never flickers.
    for (const [x, z] of MARKERS) {
      g.save(); g.translate(x + pw / 2, z + pl / 2);
      g.fillStyle = 'rgba(16,21,24,.66)';
      const dx = -.385 * SUN.x / SUN.y, dz = -.385 * SUN.z / SUN.y;
      g.beginPath();
      g.moveTo(-.5, .28); g.lineTo(.5, .28); g.lineTo(.5, -.28);
      g.lineTo(dx + .5, dz); g.lineTo(dx - .5, dz); g.closePath(); g.fill();
      g.fillStyle = 'rgba(9,12,15,.8)';
      for (const side of [-1, 1]) g.fillRect(-.53, side * .25 - .07, 1.06, .14);
      g.restore();
    }
  }, {
    density: 6, normalStrength: 1.05,
    roughness(g) {
      g.fillStyle = 'rgb(244,244,244)'; g.fillRect(0, 0, pw, pl); // gravel shoulders matte (~0.96)
      g.fillStyle = 'rgb(206,206,206)'; g.fillRect(padX, padZ, w, l); // asphalt base (~0.81)
      // Slightly smoother tire/belly worn paths catch low golden sunlight.
      const wear = g.createLinearGradient(padX, 0, padX + w, 0);
      wear.addColorStop(0, 'rgba(224,224,224,0.45)'); wear.addColorStop(0.25, 'rgba(156,156,156,0.55)');
      wear.addColorStop(0.5, 'rgba(176,176,176,0.45)'); wear.addColorStop(0.75, 'rgba(156,156,156,0.55)'); wear.addColorStop(1, 'rgba(224,224,224,0.45)');
      g.fillStyle = wear; g.fillRect(padX, padZ, w, l);
      const tdY = TOUCHDOWN.z - FIELD.z + l / 2 + padZ;
      const td = g.createRadialGradient(padX + w / 2, tdY, 0.5, padX + w / 2, tdY, 15);
      td.addColorStop(0, 'rgba(142,142,142,0.82)'); td.addColorStop(1, 'rgba(142,142,142,0)');
      g.fillStyle = td; g.fillRect(padX, tdY - 22, w, 44);
      drawMarkings(g, 'rgb(232,232,232)', 0.9); // matte painted stripes
    },
    height(g) {
      g.fillStyle = 'rgb(122,122,122)'; g.fillRect(0, 0, pw, pl); // slightly lower shoulders
      g.fillStyle = 'rgb(164,164,164)'; g.fillRect(padX, padZ, w, l); // crowned asphalt mat
      // Coarse mineral texture grain.
      for (let i = 0; i < 12000; i++) {
        const v = i % 2 ? 194 : 134;
        g.fillStyle = `rgba(${v},${v},${v},0.48)`;
        g.fillRect(between(padX, padX + w), between(padZ, padZ + l), between(0.08, 0.22), between(0.08, 0.22));
      }
      // Subtle paver seam lines & hairline tar cracks.
      g.strokeStyle = 'rgb(138,138,138)'; g.lineWidth = 0.14;
      for (const frac of [1 / 3, 2 / 3]) { g.beginPath(); g.moveTo(padX + w * frac, padZ); g.lineTo(padX + w * frac, padZ + l); g.stroke(); }
      g.strokeStyle = 'rgb(106,106,106)'; g.lineWidth = 0.1;
      for (let i = 0; i < 24; i++) { let x = between(padX + 0.4, padX + w - 0.4), z = between(padZ + 2, padZ + l - 2); g.beginPath(); g.moveTo(x, z); for (let k = 0; k < 4; k++) g.lineTo(x += between(-0.7, 0.7), z += between(-0.9, 0.9)); g.stroke(); }
    },
  });
  // Keep millimetre-scale stone independent of the full-length markings map.
  strip.material.onBeforeCompile = shader => {
    shader.uniforms.aggregate = { value: mineralTile() };
    shader.fragmentShader = 'uniform sampler2D aggregate;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec2 metres = (vMapUv - .5) * vec2(${pw.toFixed(2)}, ${pl.toFixed(2)});
      vec2 rock = texture2D(aggregate, metres / 2.4).rg - vec2(.50,.46);
      float verge = smoothstep(${(w/2-.12).toFixed(2)}, ${(w/2+.12).toFixed(2)}, abs(metres.x) + rock.g * .55);
      diffuseColor.rgb *= 1.0 + mix(rock.r * .98 + rock.g * .27, rock.g * 1.48, verge);
      diffuseColor.a = clamp(diffuseColor.a + verge * rock.g * diffuseColor.a * (1.0 - diffuseColor.a), 0.0, 1.0);
    `);
  };
  strip.position.set(FIELD.x, Y + 0.03, FIELD.z);
  return strip;
}

/** Graded crushed-gravel access lane, hangar service apron, launcher pad, and wheel tracks. */
function buildApron(anisotropy: number) {
  const x0 = 3, z0 = -72, w = 62, l = 140, apron = patch(w, l, 7, anisotropy, (g) => {
    g.translate(-x0, -z0);
    const soil = (x: number, z: number, a: number, b: number, colour: string, amount: number, count = 90) => { for (let i = 0; i < count; i++) { const t = Math.random() * 6.283, r = Math.sqrt(Math.random()); g.fillStyle = `rgba(${colour},${amount * between(0.4, 1)})`; g.beginPath(); g.ellipse(x + Math.cos(t) * r * a, z + Math.sin(t) * r * b, between(0.12, 0.3) * a, between(0.12, 0.3) * b, t, 0, 7); g.fill(); } };
    for (const [x, z, r] of PIT_TREES) soil(x, z, r * 0.85, r * 0.85, '62,58,38', 0.08);
    // Hangar & pit compacted gravel apron pad (blends smoothly at borders).
    soil(31, -23.7, 7.5, 11, '136,124,102', 0.14);
    soil(33.3, -2.3, 8.2, 8.0, '118,112,102', 0.16);
    soil(28.5, 7, 7.2, 6.4, '124,114,96', 0.11);
    soil(37, -13, 5.5, 5.5, '132,120,98', 0.15);
    // Hangar front paved tarmac/gravel turnout apron.
    g.save();
    const grad = g.createRadialGradient(HANGAR.x - 4.8, HANGAR.z, 1.5, HANGAR.x - 4.8, HANGAR.z, 6.8);
    grad.addColorStop(0, 'rgba(72,76,80,0.72)'); grad.addColorStop(0.65, 'rgba(94,92,84,0.48)'); grad.addColorStop(1, 'rgba(94,92,84,0)');
    g.fillStyle = grad; g.fillRect(HANGAR.x - 12, HANGAR.z - 8, 13, 16);
    g.restore();
    // Subtle gravel pad around the launcher.
    soil(LAUNCHER.x, LAUNCHER.z - 2.0, 3.8, 4.5, '114,106,88', 0.09, 60);
    // Crushed gravel access lane linking runway edge to pit tent & hangar apron.
    g.strokeStyle = 'rgba(104,100,90,0.82)'; g.lineWidth = 2.0; g.lineCap = 'round'; g.beginPath(); g.moveTo(5.2, -10.2); g.lineTo(39, -12.5); g.stroke();
    g.strokeStyle = 'rgba(84,82,76,0.45)'; g.lineWidth = 0.55;
    for (const off of [-0.55, 0.55]) {
      g.beginPath(); g.moveTo(5.2, -10.2 + off); g.lineTo(39, -12.5 + off); g.stroke();
      g.beginPath(); g.moveTo(28.5 + off, -2.5); g.quadraticCurveTo(22 + off, 7.2, LAUNCHER.x + 2.2 + off, LAUNCHER.z - 1.6); g.stroke();
    }
    // Fine gravel aggregate pebbles along paths and aprons.
    for (let i = 0; i < 6200; i++) {
      const px = between(5, 52), pz = between(-42, 26);
      const near = Math.hypot(px - LAUNCHER.x, pz - LAUNCHER.z + 2) < 4.8 || Math.hypot(px - HANGAR.x + 4.5, pz - HANGAR.z) < 7.5 || Math.abs(pz + 11.4) < 2.1 || Math.hypot(px - 31, pz + 20) < 9;
      if (!near) continue;
      g.fillStyle = i % 2 ? 'rgba(164,154,134,0.36)' : 'rgba(66,64,58,0.32)';
      g.fillRect(px, pz, between(0.08, 0.22), between(0.08, 0.22));
    }
  }, {
    density: 3.5, normalStrength: 1.25,
    roughness(g) {
      g.translate(-x0, -z0);
      g.fillStyle = 'rgb(245,245,245)'; g.fillRect(x0, z0, w, l);
      g.strokeStyle = 'rgba(205,205,205,0.85)'; g.lineWidth = 2.0; g.lineCap = 'round';
      g.beginPath(); g.moveTo(5.2, -10.2); g.lineTo(39, -12.5); g.stroke();
      g.fillStyle = 'rgba(196,196,196,0.72)';
      g.beginPath(); g.ellipse(HANGAR.x - 4.8, HANGAR.z, 5.2, 4.0, 0, 0, 7); g.fill();
      g.beginPath(); g.ellipse(LAUNCHER.x, LAUNCHER.z - 2.0, 3.6, 4.2, 0, 0, 7); g.fill();
    },
    height(g) {
      g.translate(-x0, -z0);
      g.fillStyle = 'rgb(142,142,142)'; g.fillRect(x0, z0, w, l);
      g.strokeStyle = 'rgba(104,104,104,0.75)'; g.lineWidth = 0.6; g.lineCap = 'round';
      for (const off of [-0.55, 0.55]) {
        g.beginPath(); g.moveTo(28.5 + off, -2.5); g.quadraticCurveTo(22 + off, 7.2, LAUNCHER.x + 2.2 + off, LAUNCHER.z - 1.6); g.stroke();
      }
      g.strokeStyle = 'rgba(110,110,110,0.8)'; g.lineWidth = 1.9; g.beginPath(); g.moveTo(5.2, -10.2); g.lineTo(39, -12.5); g.stroke();
      for (let i = 0; i < 6500; i++) {
        const px = between(5, 52), pz = between(-42, 26), v = i % 2 ? 192 : 112;
        g.fillStyle = `rgba(${v},${v},${v},0.38)`; g.fillRect(px, pz, between(0.14, 0.35), between(0.14, 0.35));
      }
    },
  });
  apron.position.set(x0 + w / 2, Y + 0.02, z0 + l / 2);
  return apron;
}

function buildPitTrees() {
  const g = new THREE.Group(), fol = foliage(), trees = new THREE.InstancedMesh(broadleaf(84), fol.material, PIT_TREES.length), o = new THREE.Object3D(), shade = new THREE.Color();
  const tints = ['#dce8c8', '#eef2d4', '#cfe0be', '#e5e2be', '#c9ddb8', '#e6f0cb'];
  trees.customDepthMaterial = fol.depth;
  PIT_TREES.forEach(([x, z, r], i) => {
    const asym = 0.92 + ((i * 3) % 5) * 0.04;
    o.scale.set((r / 4.4) * asym, treeHeight(r) / 9.4, (r / 4.4) / asym);
    o.rotation.y = i * 1.9 + 0.35;
    o.position.set(x, Y - 0.22, z);
    o.updateMatrix();
    trees.setMatrixAt(i, o.matrix);
    shade.set(tints[i % tints.length]).multiplyScalar(0.88 + ((i * 7) % 5) * 0.055);
    trees.setColorAt(i, shade);
  });
  return g.add(trees, treeShadows(PIT_TREES.map(([x, z, r]) => ({ x, y: Y, z, r: r * 0.9, high: treeHeight(r) * 0.92 }))));
}
/** Where no grass grows: asphalt runway, launcher, path, tent and bare pit soil. */
export const bareAtField = (x: number, z: number) => (Math.abs(x - FIELD.x) < FIELD.width / 2 + 1.85 && Math.abs(z - FIELD.z) < FIELD.length / 2 + 0.65) || (x > 4 && x < 40 && Math.abs(z + 11.4) < 1.1) || Math.hypot((x - 31) / 8, (z + 20) / 14) < 1 || Math.hypot((x - 32) / 8, (z + 2) / 8) < 1 || (Math.abs(x - TENT.x) < 4 && Math.abs(z - TENT.z) < 3) || (Math.abs(x - HANGAR.x + 1) < 5.5 && Math.abs(z - HANGAR.z) < 4);

function buildLauncher() {
  const g = new THREE.Group(), steel = paint('#aeb8c2', 0.34, 0.74, 2), t = TUBE / 2, foot = paint('#5d6976', 0.48, 0.62, 2);
  const put = (a: number[], b: number[]) => { g.add(tube(steel, a, b)); };
  for (const s of [-1, 1]) {
    const x = s * WIDE;
    for (const drop of [0, 0.26]) put([x, LOW - t - drop, 0], [x, HIGH - t - drop, -RUN]);
    put([x, LOW, 0], [x, LOW - 0.33, 0]); put([x, HIGH, -RUN], [x, HIGH - 0.33, -RUN]); put([x, (LOW + HIGH) / 2 - t, -RUN / 2], [x, (LOW + HIGH) / 2 - 0.26, -RUN / 2]);
    put([x, LOW - 0.31, 0], [s * 0.725, 0, 0.476]); put([x, HIGH - 0.31, -RUN], [s * 1.163, 0, -RUN - 0.914]); put([x, LOW - 0.31, 0], [0, LOW - 0.31, 0.26]);
    g.add(box(0.14, 0.014, 0.14, foot, s * 0.725, 0.007, 0.476), box(0.14, 0.014, 0.14, foot, s * 1.163, 0.007, -RUN - 0.914));
  }
  for (const [y, z] of [[LOW - 0.31, 0], [LOW - 0.21, -0.45], [HIGH - 0.31, -RUN]]) put([-WIDE, y, z], [WIDE, y, z]);
  g.position.copy(LAUNCHER);
  return g;
}

/** Tent and hangar of the ground crew: tables, laptop, chairs, boxes, the antenna mast and the banner of the team. */
async function buildPit() {
  const g = new THREE.Group(), { wide: w, long: l } = TENT, steel = paint('#aeb8c2', 0.36, 0.72, 2), foot = paint('#4c5762', 0.5, 0.6, 2), cloth = paint('#f4f6f8', 0.88, 0, 3), navy = paint('#16497b', 0.86, 0, 3);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    g.add(box(0.06, 2.3, 0.06, steel, (x * w) / 2, 1.15, (z * l) / 2));
    g.add(box(0.16, 0.02, 0.16, foot, (x * w) / 2, 0.01, (z * l) / 2));
    g.add(tube(steel, [(x * w) / 2, 2.28, (z * l) / 2], [(x * w) / 2 - x * 0.9, 2.66, (z * l) / 2 - z * 0.6], 0.03)); // corner roof brace
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 0.9, 4, 1, true).rotateY(Math.PI / 4).scale(w, 1, l), cloth); roof.position.y = 2.75; g.add(roof);
  for (const s of [-1, 1]) g.add(box(w, 0.3, 0.03, navy, 0, 2.2, (s * l) / 2), box(0.03, 0.3, l, navy, (s * w) / 2, 2.2, 0));
  g.add(box(2.2, 0.05, 0.8, steel, 0.6, 0.75, 0), box(2, 0.72, 0.6, navy, 0.6, 0.36, 0), box(0.36, 0.02, 0.26, paint('#20262d', 0.52, 0.22, 0), 0.6, 0.79, 0), box(0.36, 0.24, 0.02, paint('#20262d', 0.52, 0.22, 0), 0.6, 0.91, -0.14));
  // Ground Station screen on the pit tent laptop (1 extra draw call, skipped by join() because it has a map).
  const scr = document.createElement('canvas'); scr.width = 256; scr.height = 160; const sg = scr.getContext('2d')!;
  sg.fillStyle = '#0a1e33'; sg.fillRect(0, 0, 256, 160);
  sg.fillStyle = '#16497b'; sg.fillRect(8, 8, 240, 20); sg.fillStyle = '#f2c900'; sg.fillRect(14, 12, 48, 12);
  sg.fillStyle = '#5e704e'; sg.fillRect(8, 34, 152, 118); sg.strokeStyle = '#ffffff'; sg.lineWidth = 2; sg.beginPath(); sg.moveTo(28, 126); sg.lineTo(68, 62); sg.lineTo(132, 74); sg.lineTo(106, 130); sg.stroke();
  sg.fillStyle = '#f2c900'; for (const [x, y] of [[28, 126], [68, 62], [132, 74], [106, 130]]) { sg.beginPath(); sg.arc(x, y, 4, 0, 7); sg.fill(); }
  sg.fillStyle = '#102944'; sg.fillRect(166, 34, 82, 118); sg.strokeStyle = '#ffffff'; sg.lineWidth = 1.5; sg.beginPath(); sg.moveTo(176, 86); sg.lineTo(238, 86); sg.stroke();
  sg.fillStyle = '#d6e3ef'; for (let i = 0; i < 5; i++) sg.fillRect(176, 102 + i * 9, i % 2 ? 42 : 60, 4);
  const scrMap = new THREE.CanvasTexture(scr); scrMap.colorSpace = THREE.SRGBColorSpace;
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.2), new THREE.MeshBasicMaterial({ map: scrMap })); scrMesh.position.set(0.6, 0.91, -0.128); g.add(scrMesh);
  g.add(box(1.8, 0.05, 0.8, steel, -1.6, 0.75, 0.9), box(1.7, 0.7, 0.05, steel, -1.6, 0.37, 0.9), box(0.55, 0.28, 0.4, paint('#f2c900', 0.48, 0.08, 0), -2.1, 0.92, 0.9), box(0.4, 0.2, 0.3, paint('#20262d', 0.56, 0.18, 0), -1.2, 0.88, 0.9), box(1.1, 0.5, 0.6, paint('#2b6f9e', 0.6, 0.05, 0), 1.9, 0.25, 1.3));
  // Folding camp chairs with tubular X-legs & fabric seat/back.
  for (const [x, z] of [[0.2, 0.9], [1.1, 1], [-1.4, -0.3]]) {
    g.add(box(0.46, 0.04, 0.44, paint('#b8322a', 0.86, 0, 3), x, 0.44, z), box(0.46, 0.44, 0.04, paint('#b8322a', 0.86, 0, 3), x, 0.72, z + 0.21));
    for (const sx of [-0.2, 0.2]) g.add(tube(steel, [x + sx, 0, z - 0.19], [x + sx, 0.44, z + 0.19], 0.02), tube(steel, [x + sx, 0, z + 0.19], [x + sx, 0.44, z - 0.19], 0.02), tube(steel, [x + sx, 0.44, z + 0.2], [x + sx, 0.94, z + 0.21], 0.02));
  }
  // Safety cones framing the pit-to-apron entrance.
  for (const [cx, cz] of [[-12, -2], [-12, 4]]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.48, 8), paint('#e8641b', 0.55, 0, 0)); cone.position.set(cx, 0.25, cz);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 0.11, 8), paint('#f4f6f8', 0.4, 0, 0)); band.position.set(cx, 0.28, cz);
    g.add(cone, band, box(0.36, 0.025, 0.36, paint('#20262d', 0.85, 0, 0), cx, 0.012, cz));
  }
  // The banner faces the strip.
  const plate = async (name: string, wide: number) => { const map = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}brand/${name}.png`), { width, height } = map.image as HTMLImageElement; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; return new THREE.Mesh(new THREE.PlaneGeometry(wide, (wide * height) / width), new THREE.MeshLambertMaterial({ map, transparent: true })); };
  const sign = await plate('typograph', 2.9);
  sign.rotation.y = -Math.PI / 2; sign.position.set(-w / 2 - 0.44, 1.12, 3.4); g.add(sign, box(0.04, 1.1, 3.2, cloth, -w / 2 - 0.4, 1.15, 3.4), box(0.05, 1.8, 0.05, steel, -w / 2 - 0.4, 0.9, 1.8), box(0.05, 1.8, 0.05, steel, -w / 2 - 0.4, 0.9, 5));
  const over = sign.clone(); over.scale.setScalar(0.86); const hangar = buildHangar(over);
  // Telemetry antenna mast + anemometer weather tripod.
  const mast = new THREE.Group(); mast.add(box(0.05, 4.2, 0.05, steel, 0, 2.1, 0), box(0.24, 0.24, 0.05, cloth, 0, 4.2, -0.05));
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; mast.add(tube(steel, [0, 1.1, 0], [Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8], 0.03)); }
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; mast.add(tube(steel, [0, 3.6, 0], [Math.cos(a) * 0.35, 3.6, Math.sin(a) * 0.35], 0.015), box(0.06, 0.06, 0.04, paint('#e8641b', 0.5, 0, 0), Math.cos(a) * 0.37, 3.6, Math.sin(a) * 0.37)); }
  mast.position.set(-w / 2 - 1.2, 0, -2.6); g.add(mast);
  // East perimeter airfield fence behind pit trees (outside all flight/approach paths).
  const fence = new THREE.Group(), postMat = paint('#8a9299', 0.82, 0.05, 4), railMat = paint('#9da6ae', 0.42, 0.68, 2);
  for (let fz = -66; fz <= 60; fz += 6) {
    fence.add(box(0.11, 1.85, 0.11, postMat, 57, Y + 0.92, fz));
    if (fz < 60) for (const ry of [0.65, 1.45]) fence.add(box(0.04, 0.045, 6.0, railMat, 57, Y + ry, fz + 3));
  }
  // Yellow safety bollards framing the pit access lane.
  const bollardY = paint('#f2c900', 0.45, 0.1, 0), bollardD = paint('#20262d', 0.6, 0.2, 0);
  for (const bz of [-13.4, -9.2]) fence.add(box(0.16, 0.85, 0.16, bollardY, 24.5, Y + 0.42, bz), box(0.17, 0.12, 0.17, bollardD, 24.5, Y + 0.72, bz));
  g.position.set(TENT.x, Y, TENT.z);
  return new THREE.Group().add(g, hangar, fence);
}

/** Joins the plain parts into one multi-material PBR mesh with world-scale box UVs, weathering, AO, and still ground shadow. */
function join(parts: THREE.Object3D) {
  const shapes: THREE.BufferGeometry[] = [], out = new THREE.Group(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  let workshopShade: THREE.Texture | undefined;
  parts.updateMatrixWorld(true);
  parts.traverse((m) => {
    if (m.userData.workshopShade) workshopShade = m.userData.workshopShade;
    if (!(m instanceof THREE.Mesh)) return;
    const material = m.material as THREE.MeshStandardMaterial;
    if (material.map) { const sign = m.clone(); m.matrixWorld.decompose(sign.position, sign.quaternion, sign.scale); out.add(sign); return; }
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld) as THREE.BufferGeometry;
    const pos = g.getAttribute('position'), n = pos.count;
    const colours = new Float32Array(n * 3), uvs = new Float32Array(n * 2), matInfo = new Float32Array(n * 4);
    const rough = THREE.MathUtils.clamp(material.roughness ?? 0.75, 0.1, 1.0);
    const metal = THREE.MathUtils.clamp(material.metalness ?? 0.0, 0.0, 1.0);
    const kind = Number(material.userData?.kind ?? 0);
    const isLamp = (material.color.r > 1.4 || material.color.g > 1.4 || material.color.b > 1.4) ? 1.0 : 0.0;
    for (let i = 0; i < n; i++) {
      material.color.toArray(colours, i * 3);
      matInfo[i * 4] = rough; matInfo[i * 4 + 1] = metal; matInfo[i * 4 + 2] = kind; matInfo[i * 4 + 3] = isLamp;
    }
    // Box-project UVs in metres per triangle so corrugation ribs align vertically on walls and downslope on roofs.
    for (let i = 0; i + 2 < n; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      e1.subVectors(b, a); e2.subVectors(c, a); fn.crossVectors(e1, e2);
      const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
      for (const k of [i, i + 1, i + 2]) {
        const px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k);
        if (ay >= ax && ay >= az) { uvs[k * 2] = px; uvs[k * 2 + 1] = pz; }
        else if (ax >= az) { uvs[k * 2] = pz; uvs[k * 2 + 1] = py; }
        else { uvs[k * 2] = px; uvs[k * 2 + 1] = py; }
      }
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('matInfo', new THREE.BufferAttribute(matInfo, 4));
    shapes.push(g);
  });
  const whole = mergeGeometries(shapes);
  const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1.0, metalness: 1.0, side: THREE.DoubleSide });
  solidMat.customProgramCacheKey = () => 'airfield-pbr-v1';
  solidMat.onBeforeCompile = (sh) => {
    sh.uniforms.workshopShade = { value: workshopShade };
    sh.uniforms.groundY = { value: Y };
    sh.uniforms.hangarAt = { value: new THREE.Vector3(HANGAR.x, HANGAR.z, HANGAR.deep * 0.5) };
    sh.uniforms.hangarHalfW = { value: HANGAR.wide * 0.5 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 matInfo;\nvarying vec3 vWorldP;\nvarying vec3 vNormW;\nvarying vec2 vTexM;\nvarying vec4 vMat;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNormW = normalize(mat3(modelMatrix) * objectNormal);\nvTexM = uv;\nvMat = matInfo;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D workshopShade; uniform float groundY; uniform vec3 hangarAt; uniform float hangarHalfW;
varying vec3 vWorldP; varying vec3 vNormW; varying vec2 vTexM; varying vec4 vMat;
float afHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float afNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(afHash(i), afHash(i + vec2(1, 0)), f.x), mix(afHash(i + vec2(0, 1)), afHash(i + 1.0), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float afKind = floor(vMat.z + 0.5);
float afIsLamp = vMat.w;
float afRoughD = 0.0;
float afBumpU = 0.0;
float afBumpV = 0.0;
if (afIsLamp < 0.5) {
  float hAbove = vWorldP.y - groundY;
  float distFade = 1.0 - smoothstep(26.0, 95.0, length(vWorldP - cameraPosition));
  float n1 = afNoise(vTexM * 2.2), n2 = afNoise(vTexM * 9.5);
  if (afKind > 0.5 && afKind < 1.5) {
    // Corrugated / ribbed metal sheets (hangar walls & roof).
    float ribPhase = vTexM.x * 41.8879;
    float rib = sin(ribPhase);
    float seam = smoothstep(0.955, 0.992, fract(vTexM.x / 1.05));
    float wear = smoothstep(2.45, 3.65, hAbove) * smoothstep(0.45, 0.85, n1);
    diffuseColor.rgb *= 1.0 + rib * 0.028 * distFade - seam * 0.12 * distFade;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.80, 0.74), wear * 0.42);
    afRoughD += (0.07 * (n1 - 0.5) - 0.04 * rib + 0.14 * wear) * distFade;
    afBumpU = cos(ribPhase) * 0.18 * distFade;
  } else if (afKind > 1.5 && afKind < 2.5) {
    // Brushed / galvanized steel (frame, trusses, launcher, mast).
    float brush = afNoise(vec2(vTexM.x * 4.0, vTexM.y * 42.0)) - 0.5;
    diffuseColor.rgb *= 1.0 + brush * 0.08 * distFade + (n1 - 0.5) * 0.05;
    afRoughD += (brush * 0.12 + (n1 - 0.5) * 0.08) * distFade;
  } else if (afKind > 2.5 && afKind < 3.5) {
    // Heavy canvas / tarpaulin (pit tent & ceiling liner).
    float weave = (sin(vTexM.x * 95.0) * sin(vTexM.y * 95.0)) * 0.5;
    diffuseColor.rgb *= 0.96 + 0.08 * n1 + weave * 0.03 * distFade;
    afRoughD += (n2 - 0.5) * 0.06;
    afBumpU = cos(vTexM.x * 95.0) * 0.05 * distFade;
    afBumpV = cos(vTexM.y * 95.0) * 0.05 * distFade;
  } else if (afKind > 3.5 && afKind < 4.5) {
    // Concrete slab & foundation.
    float speck = afNoise(vTexM * 26.0) - 0.5;
    float joint = max(smoothstep(0.975, 0.996, fract(vTexM.x / 1.75)), smoothstep(0.975, 0.996, fract(vTexM.y / 1.75)));
    float centerOil = (1.0 - smoothstep(0.4, 2.6, length(vWorldP.xz - hangarAt.xy))) * 0.16;
    diffuseColor.rgb *= (0.88 + 0.22 * n1 + 0.09 * speck * distFade) * (1.0 - joint * 0.22 * distFade) * (1.0 - centerOil);
    afRoughD += (n1 - 0.5) * 0.12 - centerOil * 0.45;
    afBumpU = (afNoise(vTexM * 18.0 + vec2(0.05, 0.0)) - afNoise(vTexM * 18.0)) * 0.8 * distFade;
    afBumpV = (afNoise(vTexM * 18.0 + vec2(0.0, 0.05)) - afNoise(vTexM * 18.0)) * 0.8 * distFade;
  } else if (afKind > 4.5 && afKind < 5.5) {
    // Workbench timber grain.
    float grain = afNoise(vec2(vTexM.x * 26.0, vTexM.y * 3.5));
    float growth = afNoise(vec2(vTexM.x * 88. + grain * 2., vTexM.y * 4.));
    diffuseColor.rgb *= vec3(1.14, .95, .78) * (.68 + .38 * grain + .31 * growth);
    afRoughD += (grain - 0.5) * 0.18;
    afBumpU = (grain - 0.5) * 0.12 * distFade;
  } else if (afKind > 6.5) {
    // Powder-coated drawer fronts, with a recessed pull shadow.
    vec2 p = vWorldP.xz - hangarAt.xy;
    float dz = abs(mod(p.y + .875, 1.75) - .875);
    float dy = min(abs(hAbove - .33), min(abs(hAbove - .57), abs(hAbove - .80)));
    diffuseColor.rgb *= (.85 + .21*n2) * (1.0 - .48 * (1.0 - smoothstep(.0,.043,dy)) * (1.0 - smoothstep(.19,.26,dz)));
  } else if (afKind > 5.5) {
    // Perforated workshop pegboard hole grid.
    vec2 cell = fract(vTexM * 26.0) - 0.5;
    float hole = 1.0 - smoothstep(0.16, 0.24, length(cell));
    diffuseColor.rgb *= 1.0 - hole * 0.48 * distFade;
    afRoughD += hole * 0.35 * distFade;
  } else {
    diffuseColor.rgb *= 0.96 + 0.08 * n1;
  }
  // Surface weathering: ground splash grime along lower walls, bases and hangar corners.
  float grime = (1.0 - smoothstep(0.0, 0.62, hAbove)) * (0.42 + 0.58 * n1);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.58, 0.53, 0.46), grime * 0.52);
  vec2 inH = abs(vWorldP.xz - hangarAt.xy);
  if (inH.x < hangarAt.z + 0.35 && inH.y < hangarHalfW + 0.35 && hAbove < 3.85) {
    vec2 local = vWorldP.xz - hangarAt.xy;
    vec2 atlas = vec2(-1.);
    if (afKind == 6.0) atlas = vec2(512. + local.y * 260., 8. + (2.32 - hAbove) * 220.);
    if (afKind == 5.0 && vNormW.y > .9) atlas = vec2(512. + local.y * 190., 266. + (local.x - 2.67) * 145.);
    float level = round((hAbove - .42) / .6);
    if (afKind == 2.0 && local.y > 2.93 && local.x > .04 && local.x < 1.96 && vNormW.y > .9 && abs(hAbove - .42 - level * .6) < .002)
      atlas = vec2((local.x - .05) * 500., 388. + level * 42. + (local.y - 2.94) * 76.);
    if (atlas.x >= 0.) diffuseColor.rgb *= texture2D(workshopShade, vec2(atlas.x / 1024., 1. - atlas.y / 512.)).r;
    // Skylight falls off towards the rear. Shelves shade the bins below them.
    diffuseColor.rgb *= 1.0 - .20 * smoothstep(-1.,3.5,local.x);
    if (local.y > 2.9 && local.x > .04 && local.x < 1.96 && hAbove < 1.6)
      diffuseColor.rgb *= .86 - .34 * smoothstep(.03,.55,mod(hAbove-.42,.6));
    float wallDist = min(hangarAt.z - inH.x, hangarHalfW - inH.y);
    float edgeAO = 1.0 - smoothstep(0.0, 0.55, max(0.0, wallDist));
    float floorAO = 1.0 - smoothstep(0.05, 0.65, hAbove);
    float roofAO = smoothstep(2.15, 2.75, hAbove) * (1.0 - smoothstep(0.0, 0.5, hangarHalfW - inH.y));
    float depthFade = smoothstep(-hangarAt.z * 0.8, hangarAt.z, vWorldP.x - hangarAt.x);
    diffuseColor.rgb *= 1.0 - clamp(edgeAO * floorAO * 0.32 + roofAO * 0.24 + depthFade * edgeAO * 0.16, 0.0, 0.48);
  }
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = clamp(vMat.x + afRoughD, 0.14, 0.98);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\nmetalnessFactor = clamp(vMat.y, 0.0, 0.95);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (afIsLamp < 0.5 && (abs(afBumpU) + abs(afBumpV)) > 0.001) {
  vec3 wN = normalize(vNormW);
  vec3 tX = abs(wN.x) > max(abs(wN.y), abs(wN.z)) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 tY = normalize(cross(wN, tX));
  tX = normalize(cross(tY, wN));
  vec3 wPerturb = tX * afBumpU + tY * afBumpV;
  normal = normalize(normal + mat3(viewMatrix) * wPerturb);
}`);
  };
  const solid = new THREE.Mesh(whole, solidMat); solid.receiveShadow = true;
  const s = SUN, y = Y + 0.025, flat = new THREE.Mesh(whole, stillShadow(0.32));
  flat.material.forceSinglePass = true;
  flat.matrixAutoUpdate = false; flat.frustumCulled = false; flat.renderOrder = 2; flat.matrix.set(1, -s.x / s.y, 0, (y * s.x) / s.y, 0, 0, 0, y, 0, -s.z / s.y, 1, (y * s.z) / s.y, 0, 0, 0, 1);
  return { group: out.add(solid, flat), solid };
}

/** Four lamps beside the touchdown point. Each turns from red to white when the aircraft is above its own angle. */
function buildPapi() {
  const lights = new THREE.Group(), boxes = new THREE.Group(), body = paint('#f2c900'), c = document.createElement('canvas'), k = c.getContext('2d')!; c.width = c.height = 64;
  k.fillStyle = '#fff'; k.beginPath(); k.arc(32, 32, 26, 0, 7); k.fill();
  const map = new THREE.CanvasTexture(c), lamps = PAPI_ANGLES.map((_, i) => {
    const x = FIELD.x - FIELD.width / 2 - 5 - i * 3, lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map, fog: false, toneMapped: false })); // the lowest angle stands farthest from the strip
    lamp.position.set(x, Y + 0.62, TOUCHDOWN.z + 0.36); lights.add(lamp);
    boxes.add(box(0.72, 0.28, 0.50, body, x, Y + 0.32, TOUCHDOWN.z), box(0.08, 0.18, 0.08, body, x - 0.24, Y + 0.09, TOUCHDOWN.z), box(0.08, 0.18, 0.08, body, x + 0.24, Y + 0.09, TOUCHDOWN.z));
    return lamp;
  });
  const white = new THREE.Color('#ffffff'), red = new THREE.Color('#e02a1f');
  return {
    lights, boxes,
    update(craft: THREE.Vector3, eye: THREE.Vector3) {
      const angle = glideAngle(craft);
      lamps.forEach((lamp, i) => {
        lamp.visible = craft.z > TOUCHDOWN.z + 5; lamp.material.color.copy(angle > PAPI_ANGLES[PAPI_ANGLES.length - 1 - i] ? white : red);
        lamp.scale.setScalar(THREE.MathUtils.clamp(lamp.position.distanceTo(eye) * 0.008, 0.35, 5.5));
      });
    },
  };
}
const PAPI_ANGLES = [-0.02, -0.007, 0.007, 0.02].map((d) => TOUCHDOWN.slope + d);
/** Angle of the aircraft above the touchdown point, in radians. */
export const glideAngle = (p: THREE.Vector3) => Math.atan2(p.y - Y, Math.max(1, p.z - TOUCHDOWN.z));
/** Number of white lamps: 2 is on the path, more is too high. */
export const whiteLamps = (p: THREE.Vector3) => PAPI_ANGLES.filter((a) => glideAngle(p) > a).length;

/** Yellow frames along the way down; they get smaller toward the strip. */
function buildGuide() {
  const count = 9, bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#f2c900', toneMapped: false }), count * 4), o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const away = 90 + i * 95, w = 9 + i * 1.5, h = 5.5 + i * 0.9, t = 0.12 + i * 0.05, y = Y + away * TOUCHDOWN.slope;
    [[0, h / 2, w + t, t], [0, -h / 2, w + t, t], [w / 2, 0, t, h], [-w / 2, 0, t, h]].forEach(([x, dy, sx, sy], n) => { o.position.set(FIELD.x + x, y + dy, TOUCHDOWN.z + away); o.scale.set(sx, sy, t); o.updateMatrix(); bars.setMatrixAt(i * 4 + n, o.matrix); });
  }
  return bars;
}

/** Windsock beside the strip: it points away from the wind and hangs down when the air is calm. */
function buildSock() {
  const RINGS = 6, SIDES = 10, at = new THREE.Vector3(FIELD.x - 11, Y + 4.1, FIELD.z - 14), geo = new THREE.BufferGeometry(), position = new THREE.BufferAttribute(new Float32Array((RINGS - 1) * 2 * SIDES * 3), 3), colours: number[] = [], index: number[] = [], bands = ['#e8641b', '#f4f4f0'].map((c) => new THREE.Color(c));
  for (let r = 0; r < RINGS - 1; r++) for (const end of [0, 1]) for (let i = 0; i < SIDES; i++) { bands[r % 2].toArray(colours, colours.length); if (!end) { const a = r * 2 * SIDES + i, b = r * 2 * SIDES + ((i + 1) % SIDES); index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES); } }
  geo.setAttribute('position', position); geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3)); geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })), p = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(); mesh.position.copy(at); mesh.frustumCulled = false;
  return {
    mesh, at,
    update(wind: THREE.Vector3, time: number) {
      const v = Math.hypot(wind.x, wind.z), to = Math.atan2(wind.x, wind.z), rings: [THREE.Vector3, THREE.Vector3, number][] = []; p.set(0, 0, 0);
      for (let r = 0; r < RINGS; r++) {
        const droop = 1.18 * Math.exp(-v * (0.42 - r * 0.035)) + 0.05 * Math.sin(time * 6 - r) * Math.min(1, v / 3), c = Math.cos(droop), yaw = to + 0.07 * Math.sin(time * 4.3 - r * 0.8) * Math.min(1, v / 3);
        rings.push([p.clone(), up.set(Math.sin(yaw) * Math.sin(droop), c, Math.cos(yaw) * Math.sin(droop)).clone(), 0.3 - r * 0.03]); p.add(side.set(Math.sin(yaw) * c, -Math.sin(droop), Math.cos(yaw) * c).multiplyScalar(0.46));
      }
      side.set(Math.cos(to), 0, -Math.sin(to));
      for (let r = 0, k = 0; r < RINGS - 1; r++) for (const [mid, high, size] of [rings[r], rings[r + 1]]) for (let i = 0; i < SIDES; i++, k++) { const a = (i / SIDES) * Math.PI * 2; p.copy(mid).addScaledVector(side, Math.cos(a) * size).addScaledVector(high, Math.sin(a) * size); position.setXYZ(k, p.x, p.y, p.z); }
      position.needsUpdate = true;
    },
  };
}

/** One InstancedMesh of soft contact AO decals under static structures, launcher feet, hangar, tent, and pit tree trunks (+1 draw call). */
function buildContactAO() {
  const tex = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 128, height: 128 }));
  const c = tex.image as HTMLCanvasElement, g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(8,14,18,0.50)');
  grad.addColorStop(0.42, 'rgba(8,14,18,0.22)');
  grad.addColorStop(1, 'rgba(8,14,18,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  tex.needsUpdate = true;

  const spots: [number, number, number, number, number][] = []; // [x, y, z, sx, sz]
  const add = (x: number, y: number, z: number, sx: number, sz: number) => spots.push([x, y, z, sx, sz]);

  // Launcher footplates + soft frame belly AO (keeps the launcher grounded on the home screen).
  for (const s of [-1, 1]) {
    add(LAUNCHER.x + s * 0.725, Y + 0.036, LAUNCHER.z + 0.476, 0.72, 0.72);
    add(LAUNCHER.x + s * 1.163, Y + 0.036, LAUNCHER.z - RUN - 0.914, 0.78, 0.78);
  }
  add(LAUNCHER.x, Y + 0.034, LAUNCHER.z - RUN / 2, 2.3, 6.2);

  // Hangar perimeter foundation contact AO + interior furniture/stand contact AO (keep front open clear).
  const { x: hx, z: hz, deep: hd, wide: hw } = HANGAR, fl = Y + 0.088;
  add(hx + 0.2, Y + 0.035, hz + hw / 2 + 0.3, hd + 0.6, 0.9);
  add(hx + 0.2, Y + 0.035, hz - hw / 2 - 0.3, hd + 0.6, 0.9);
  add(hx + hd / 2 + 0.3, Y + 0.035, hz, 0.9, hw + 0.6);
  add(hx + hd / 2 - 0.45, fl, hz, 1.1, 5.2); // back workbench
  add(hx + 1.0, fl, hz + hw / 2 - 0.32, 2.0, 0.72); // left shelf
  add(hx + 1.9, fl, hz - 2.1, 0.62, 0.62); // stool
  add(hx - 2.6, fl, hz - hw / 2 + 0.18, 0.44, 0.44); // extinguisher
  add(hx, Y + .096, hz, 1.65, 1.4);
  for (const s of [-1, 1]) {
    add(hx, Y + .096, hz + s * .3, 1.0, .34);
    for (const x of [-.34, .34]) add(hx + x, Y + .096, hz + s * .3, .25, .22);
  } // stand feet

  // Pit tent canopy, corner poles, tables and banner posts.
  const { x: tx, z: tz, wide: tw, long: tl } = TENT;
  add(tx, Y + 0.032, tz, tw + 1.2, tl + 1.2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(tx + (sx * tw) / 2, Y + 0.037, tz + (sz * tl) / 2, 0.65, 0.65);
  add(tx + 0.6, Y + 0.037, tz, 2.4, 1.0);
  add(tx - 1.6, Y + 0.037, tz + 0.9, 2.0, 1.0);
  add(tx - tw / 2 - 1.2, Y + 0.037, tz - 2.6, 1.1, 1.1); // antenna mast base

  // Pit tree trunk root-base contact AO.
  for (const [x, z, r] of PIT_TREES) add(x, Y + 0.042, z, r * 0.45, r * 0.45);

  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.24, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -70 }),
    spots.length,
  );
  const o = new THREE.Object3D();
  spots.forEach(([x, y, z, sx, sz], i) => { o.position.set(x, y, z); o.scale.set(sx, 1, sz); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.renderOrder = 1.5;
  mesh.frustumCulled = false;
  return mesh;
}

// Folded low-profile marker with two reflective faces and a recessed dark base.
// The end profile and exposed lip remain visible from the side of the launcher.
function buildMarkers() {
  const map = painted(256, 128, g => {
    const rnd = random(401);
    const coat = g.createLinearGradient(0, 0, 0, 128);
    coat.addColorStop(0, '#ffcf16'); coat.addColorStop(.7, '#eaa307'); coat.addColorStop(1, '#956008');
    g.fillStyle = coat; g.fillRect(0, 0, 256, 128);
    for (const x of [35, 198]) {
      g.fillStyle = '#473b24'; g.fillRect(x - 2, 4, 27, 118);
      g.fillStyle = '#ece9d8'; g.fillRect(x, 5, 23, 115);
    }
    g.fillStyle = '#ffdf61'; g.fillRect(0, 0, 256, 5);
    g.fillStyle = '#483719'; g.fillRect(0, 119, 256, 9);
    for (let i = 0; i < 2200; i++) {
      g.fillStyle = i % 3 ? 'rgba(54,34,12,.21)' : 'rgba(255,248,183,.44)';
      g.fillRect(rnd() * 256, 125 * Math.sqrt(rnd()), rnd() * 2, 1);
    }
    for (const x of [13, 243]) for (const y of [15, 106]) {
      g.fillStyle = '#473821'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
      g.fillStyle = '#c9c6b5'; g.beginPath(); g.arc(x + .6, y - 1, 2.6, 0, 7); g.fill();
    }
  });
  const parts = [];
  for (const side of [-1, 1]) {
    const face = new THREE.BoxGeometry(.98, .44, .025);
    const uv = face.attributes.uv;
    for (let i = 0; i < 16; i++) uv.setXY(i, .5, i < 8 ? .36 : .93);
    face.rotateX(side * -.64).translate(0, .21, side * .131);
    parts.push(face);
    const foot = new THREE.BoxGeometry(1.02, .045, .108).translate(0, .053, side * .25);
    for (let i = 0; i < foot.attributes.uv.count; i++) foot.attributes.uv.setXY(i, .5, .035);
    parts.push(foot);
  }
  const boards = new THREE.InstancedMesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map, roughness: .56 }), MARKERS.length);
  const matrix = new THREE.Matrix4();
  MARKERS.forEach(([x,z], i) => boards.setMatrixAt(i, matrix.makeTranslation(x, Y, z)));
  boards.receiveShadow = true;
  return boards;
}

export async function buildAirfield(renderer: THREE.WebGLRenderer) {
  const group = new THREE.Group(), papi = buildPapi(), guide = buildGuide(), sock = buildSock(), still = new THREE.Group();
  const boards = buildMarkers();
  // Alternating red/white windsock pole with concrete base collar.
  const poleGroup = new THREE.Group();
  poleGroup.add(box(0.32, 0.18, 0.32, paint('#7c848c', 0.88, 0, 4), sock.at.x, Y + 0.09, sock.at.z));
  for (let s = 0; s < 6; s++) poleGroup.add(box(0.075, 0.68, 0.075, paint(s % 2 ? '#e03a26' : '#f4f6f8', 0.5, 0.1, 2), sock.at.x, Y + 0.48 + s * 0.68, sock.at.z));
  still.add(await buildPit(), buildLauncher(), papi.boxes, poleGroup);
  const joined = join(still), sharp = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  group.add(buildStrip(sharp), buildApron(sharp), buildContactAO(), boards, buildPitTrees(), joined.group, papi.lights, guide, sock.mesh);
  return { group, guide, sock, /** Everything that stands still, for the one place where it has to throw a real shadow. */ solid: joined.solid, updatePapi: papi.update };
}
export type Airfield = Awaited<ReturnType<typeof buildAirfield>>;
