import * as THREE from 'three';
import { painted } from '../world/shading';
import { groundHeight } from '../world/terrain';
import { PLANS, RING, type Kind, type Place, type Point } from './missions';

const SIZE = 22, CELLS = 11, KINDS: Kind[] = ['orange', 'red', 'blue'], COLOURS = ['#ee6a1f', '#c4202b', '#1f5fc4']; // metres, cells of the draped patch
const STAR = 0.05, HIGH = 40; // share of the picture height at 56 degrees, metres above the ground

/** No grass on the tarps and around the lost aircraft, whichever mission is flown. */
const BARE = PLANS.flatMap((p) => (p.kind === 'drop' ? p.points : p.kind === 'search' ? p.places : []));
export const bareAtTargets = (x: number, z: number) => BARE.some(([a, b]) => Math.abs(x - a) < RING && Math.abs(z - b) < RING);

/** The three tarps side by side. Each has its own symbol, so colour is not the only sign. The white ring is the limit for ON TARGET. */
const tarps = () => painted(1536, 512, (g) => COLOURS.forEach((colour, i) => {
  const k = 512 / SIZE; g.setTransform(k, 0, 0, k, (i + 0.5) * 512, 256);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.55; g.beginPath(); g.arc(0, 0, RING - 0.3, 0, 7); g.stroke();
  g.fillStyle = '#fff'; g.fillRect(-3.25, -3.25, 6.5, 6.5); g.fillStyle = colour; g.fillRect(-3, -3, 6, 6);
  g.fillStyle = '#fff'; g.beginPath(); if (i === 0) { g.moveTo(0, -1.7); g.lineTo(1.8, 1.4); g.lineTo(-1.8, 1.4); } else if (i === 1) g.rect(-1.4, -1.4, 2.8, 2.8); else g.arc(0, 0, 1.6, 0, 7);
  g.fill();
}));

/** The four-pointed star of ESPYRO. */
const starPicture = () => painted(128, 128, (g) => {
  g.translate(64, 64); g.beginPath(); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; g[i ? 'lineTo' : 'moveTo'](Math.sin(a) * 58, -Math.cos(a) * 58); g.quadraticCurveTo(0, 0, Math.sin(a + Math.PI / 2) * 58, -Math.cos(a + Math.PI / 2) * 58); }
  g.closePath(); g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#0a1e33'; g.stroke(); g.fillStyle = '#f2c900'; g.fill();
});

/** Tarps on the ground and the yellow stars above the places to go to. */
export function buildTargets(renderer: THREE.WebGLRenderer) {
  const map = tarps(); map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sheet = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ map, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60 }));
  sheet.renderOrder = 1; sheet.frustumCulled = false;
  const stars = PLANS.map(() => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starPicture(), sizeAttenuation: false, fog: false, toneMapped: false })); sp.visible = false; return sp; }), group = new THREE.Group(); group.add(sheet, ...stars);
  return {
    group,
    hide() { for (const star of stars) star.visible = false; },
    lay(points: Point[]) {
      const position: number[] = [], uv: number[] = [], index: number[] = [], n = CELLS + 1;
      points.forEach((p, k) => {
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = p.x + (i / CELLS - 0.5) * SIZE, z = p.z + (j / CELLS - 0.5) * SIZE; position.push(x, groundHeight(x, z) + 0.06, z); uv.push((KINDS.indexOf(p.kind) + i / CELLS) / 3, 1 - j / CELLS); }
        for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const a = k * n * n + j * n + i; index.push(a, a + n + 1, a + 1, a, a + n, a + n + 1); }
      });
      sheet.geometry.dispose(); sheet.geometry = new THREE.BufferGeometry(); sheet.visible = points.length > 0;
      sheet.geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); sheet.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); sheet.geometry.setIndex(index); sheet.geometry.computeVertexNormals();
    },
    /** Stars above `places`. Closer than `fade` metres they go away, so the place itself can be seen. */
    mark(places: Place[], camera: THREE.PerspectiveCamera, fade: number) {
      const size = (STAR * Math.tan((camera.fov * Math.PI) / 360)) / Math.tan(Math.PI * 28 / 180);
      stars.forEach((star, i) => {
        const p = places[i]; star.visible = !!p; if (!p) return;
        star.position.set(p.x, Math.max(0, groundHeight(p.x, p.z)) + (p.high ?? HIGH), p.z); star.scale.setScalar(size); if (star.position.distanceTo(camera.position) < fade) star.visible = false;
      });
    },
  };
}
