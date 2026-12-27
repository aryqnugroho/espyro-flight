import * as THREE from 'three';
import type { Aircraft } from '../aircraft/aircraft';
import { Bay } from '../aircraft/bay';
import { Fall, PACKAGE } from '../flight/drop';
import { MASS, type Flight, type Ground } from '../flight/flight';
import { painted } from '../world/shading';
import { groundHeight } from '../world/terrain';
import { Mission, PLANS, type Plan, type Verdict } from './missions';
import { buildTargets } from './targets';

const NEAR = 250, LEAVE = 400, KEPT = 6, PUFF = 0.9; // m to start a mission by flying to its star, m to arm that again, packages left on the ground, s

/** Package, targets and the running mission: everything between the pure rules and the picture. */
export class Sortie {
  mission: Mission | null = null; bay = new Bay();
  /** Called when the package leaves the aircraft, and when it reaches the ground. */
  onRelease = () => {}; onLand = (_verdict: Verdict | null, _place: THREE.Vector3) => {}; onStart = (_plan: Plan) => {};
  private fall: Fall; private ahead: Fall; private falling: THREE.Object3D | null = null; private lying: THREE.Object3D[] = []; private armed = false; private puffed = PUFF;
  private targets: ReturnType<typeof buildTargets>; private parcel: THREE.Object3D; private puff: THREE.Sprite; private seen = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private craft: Aircraft, private flight: Flight, ground: Ground, renderer: THREE.WebGLRenderer) {
    this.fall = new Fall(ground); this.ahead = new Fall(ground); this.targets = buildTargets(renderer);
    // The box alone is a dot from 60 m up, so it trails a ribbon.
    this.parcel = new THREE.Group(); const box = craft.payload.clone(); box.position.set(0, 0.02, 0); box.scale.setScalar(0.001);
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1.8).translate(0, 0.95, 0), new THREE.MeshLambertMaterial({ color: '#f2c900', side: THREE.DoubleSide })); ribbon.name = 'ribbon'; this.parcel.add(box, ribbon);
    const soft = painted(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 4, 32, 32, 31); r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    this.puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, transparent: true, depthWrite: false })); this.puff.visible = false; scene.add(this.targets.group, this.puff);
  }

  /** Lays out a mission, or clears the ground for free flight. */
  begin(plan: Plan | null) { this.mission = plan && new Mission(plan); this.targets.lay(this.mission?.points ?? []); this.armed = false; }
  /** A new flight: full bay, nothing in the air. A finished mission starts again with other colours, an open one goes on. */
  reset() { this.bay = new Bay(); if (this.falling) this.scene.remove(this.falling); this.falling = null; if (this.mission?.done) this.begin(this.mission.plan); }

  get falls() { return this.falling !== null; }
  get ready() { return this.flight.phase === 'air' && this.bay.loaded && !this.bay.dropping && !this.falls; }
  drop() { return this.ready && this.bay.drop(); }
  /** Where the package would land if it were released now. */
  aim() { const { flight, bay } = this; return this.ahead.release(flight.position, flight.velocity, flight.time, bay.wait).finish().position; }
  /** Distance to the target when the camera has it in the picture, otherwise null. */
  sighted(camera: THREE.PerspectiveCamera) {
    const t = this.mission?.target; if (!t) return null;
    const p = this.seen.set(t.x, groundHeight(t.x, t.z), t.z), away = p.distanceTo(camera.position); p.project(camera);
    return Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && p.z < 1 ? away : null;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, gimbal: boolean) {
    const { bay, craft, flight, fall, mission, puff } = this;
    if (bay.update(dt)) { this.falling = this.parcel.clone(); this.falling.rotation.y = -Math.PI / 2 - flight.heading; this.scene.add(this.falling); fall.release(flight.position, flight.velocity, flight.time); this.onRelease(); }
    craft.setDoors(bay.door); craft.payload.visible = bay.loaded; flight.mass = bay.loaded ? MASS : MASS - PACKAGE;
    if (this.falling) {
      fall.advance(dt); this.falling.position.copy(fall.position); const ribbon = this.falling.getObjectByName('ribbon')!;
      if (fall.done) {
        ribbon.rotation.set(-1.52, 0, 0.7); puff.position.copy(fall.position).setY(fall.position.y + 0.8); puff.material.color.set(fall.wet ? '#eef6fa' : '#cbb896'); this.puffed = 0;
        this.falling.visible = !fall.wet; this.lying.push(this.falling); if (this.lying.length > KEPT) this.scene.remove(this.lying.shift()!); this.falling = null;
        this.onLand(mission?.landed(fall.position.x, fall.position.z) ?? null, fall.position);
      } else ribbon.rotation.set(0, 0, 0.25 * Math.sin(flight.time * 17));
    }
    this.puffed += dt; puff.visible = this.puffed < PUFF; if (puff.visible) { const t = this.puffed / PUFF; puff.scale.setScalar(1.5 + 5 * Math.sqrt(t)); puff.material.opacity = 0.8 * (1 - t); }
    const starts = PLANS.map((p) => ({ x: p.points[0][0], z: p.points[0][1] })); this.targets.mark(mission ? (mission.target ? [mission.target] : []) : starts, camera, gimbal);
    if (!mission) { // in free flight a star is an invitation
      const near = starts.map((s) => Math.hypot(s.x - flight.position.x, s.z - flight.position.z)), i = near.findIndex((d) => d < NEAR);
      if (near.every((d) => d > LEAVE)) this.armed = true; else if (this.armed && i >= 0) { this.begin(PLANS[i]); this.onStart(PLANS[i]); }
    }
  }
}
