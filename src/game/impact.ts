import * as THREE from 'three';
import type { Aircraft } from '../aircraft/aircraft';
import type { Flight, Impact } from '../flight/flight';
import { FIELD, groundHeight } from '../world/terrain';

const floor = (p: THREE.Vector3) => Math.max(0, groundHeight(p.x, p.z));

function plume() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'white');
  fade.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** Reuse the outer skin and one particle batch across retries. */
export class ImpactView {
  private piece = new THREE.Group();
  private mount = new THREE.Group();
  private start = new THREE.Vector3();
  private orientation = new THREE.Quaternion();
  private settled = new THREE.Quaternion();
  private rest = new THREE.Quaternion();
  private particle = new THREE.Object3D();
  private spray = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ map: plume(), transparent: true, depthWrite: false }), 72);
  private hit: Impact | null = null;

  constructor(private scene: THREE.Scene, private craft: Aircraft) {
    this.piece.add(this.mount);
    this.spray.frustumCulled = false;
    this.spray.renderOrder = 3;
  }

  reset() {
    if (!this.hit) return;
    for (const part of [...this.mount.children]) this.craft.frame.add(part);
    this.scene.remove(this.piece, this.spray);
    this.hit = null;
  }

  private breakOff(part: Impact['part']) {
    const { frame, parts } = this.craft;
    const names = {
      wingL: ['wingL', 'ailL'], wingR: ['wingR', 'ailR'],
      tail: ['tail', 'rudL', 'rudR'], nose: ['prop'], belly: ['doorL', 'doorR'],
    }[part];
    const mesh = parts[names[0]];
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const center = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3()).add(mesh.position);
    this.start.copy(frame.localToWorld(center.clone()));
    frame.getWorldQuaternion(this.orientation);
    frame.getWorldScale(this.piece.scale);
    this.mount.position.copy(center).negate();
    for (const name of names) this.mount.add(parts[name]);
    this.scene.add(this.piece);
  }

  update(f: Flight, elapsed: number, reduced: boolean, camera: THREE.Camera) {
    const hit = f.impact;
    if (!hit) { this.reset(); return; }
    const water = f.crash === 'water';
    const side = hit.part === 'wingL' ? -1 : hit.part === 'wingR' ? 1 : 0;
    const force = Math.min(1, (hit.normalSpeed + hit.velocity.length() * 0.18) / 12);
    if (this.hit !== hit) {
      this.reset();
      this.hit = hit;
      if (!water && (side || force > 0.38)) this.breakOff(hit.part);
      this.rest.setFromEuler(new THREE.Euler(f.model.restPitch, -f.heading - side * (0.7 + force), 0, 'YXZ'));
      this.settled.setFromEuler(new THREE.Euler(0, -f.heading - Math.PI / 2, 0));
      const runway = Math.abs(hit.point.x - FIELD.x) < FIELD.width / 2 && Math.abs(hit.point.z - FIELD.z) < FIELD.length / 2;
      this.spray.material.color.setHex(water ? 0xd4edf5 : runway ? 0xb0aaa0 : 0xab905f);
      if (!reduced) this.scene.add(this.spray);
    }
    const t = reduced ? 1.5 : elapsed;
    const body = this.craft.root;
    const slide = (1 - Math.exp(-4 * t)) * (water ? 0.045 : 0.17);
    body.position.copy(f.position).addScaledVector(hit.velocity, slide);
    const bounce = Math.max(0, 3.2 * force * t - 4.905 * t * t);
    const ground = floor(body.position);
    body.position.y = Math.max(ground + f.model.restHeight + bounce, f.position.y - 4.905 * t * t);
    if (water) body.position.y -= Math.min(0.22, t * 0.2);
    body.quaternion.copy(f.attitude).slerp(this.rest, 1 - Math.exp(-5 * t));
    body.rotateX(bounce * (hit.part === 'tail' ? -1 : 1));
    if (this.mount.children.length) {
      const p = this.piece.position;
      p.copy(this.start).addScaledVector(hit.velocity, slide * 0.48);
      p.x += (side || 0.6) * (1 - Math.exp(-3 * t));
      p.y = Math.max(floor(p) + 0.07, this.start.y + t * (1 + 2 * force) - 4.905 * t * t);
      this.piece.quaternion.copy(this.orientation).slerp(this.settled, Math.min(1, t * 1.6));
      this.piece.rotateY((side || 1) * 4 * (1 - Math.exp(-3 * t)));
      this.piece.rotateX(Math.max(0, p.y - floor(p) - 0.07) * 2);
    }
    this.spray.visible = t < 1 && !reduced;
    if (!this.spray.visible) return;
    this.spray.material.opacity = (water ? 0.82 : 0.46) * (1 - t);
    for (let i = 0; i < this.spray.count; i++) {
      const angle = i * 2.4, radius = t * (1 + i % 8) * (0.25 + force * 0.42);
      const o = this.particle;
      o.position.copy(hit.point).addScaledVector(hit.velocity, slide * (i % 5) / 5);
      o.position.x += radius * Math.cos(angle) + f.wind.x * t * 0.25;
      o.position.z += radius * Math.sin(angle) + f.wind.z * t * 0.25;
      o.position.y = hit.point.y + Math.max(0, t * (1 + i % 11 * 0.48) * (force + 0.4) - 4.905 * t * t);
      o.quaternion.copy(camera.quaternion);
      o.scale.setScalar((water ? 0.042 : 0.08 + t * 0.22) * (1 + i % 3));
      if (water) o.scale.y *= 1.8;
      o.updateMatrix();
      this.spray.setMatrixAt(i, o.matrix);
    }
    this.spray.instanceMatrix.needsUpdate = true;
  }
}
