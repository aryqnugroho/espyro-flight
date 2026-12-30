import * as THREE from 'three';
import type { Aircraft } from '../aircraft/aircraft';
import { Bay } from '../aircraft/bay';
import { Fall, PACKAGE } from '../flight/drop';
import type { Flight, Ground } from '../flight/flight';
import { painted } from '../world/shading';
import { groundHeight } from '../world/terrain';
import { Delivery, PLANS, SEEN, planFor, type Mission, type News, type Place, type Plan, type Verdict } from './missions';
import { buildScenery } from './scenery';
import { buildTargets } from './targets';
import { Race, start, type Ghost } from './trials';

const STARS = PLANS.filter((p): p is Plan & { star: Place } => !!p.star), NEAR = 250, LEAVE = 400, KEPT = 6, PUFF = 0.9; // m to start a mission by flying to its star, m to arm that again, packages left on the ground, s

/** Package, targets and the running mission: everything between the pure rules and the picture. */
export class Sortie {
  mission: Mission | null = null; bay = new Bay();
  /** Called when the package leaves the aircraft, and when it reaches the ground. */
  onRelease = () => {}; onLand = (_verdict: Verdict | null, _place: THREE.Vector3) => {}; onStart = (_plan: Plan) => {}; /** Something happened on the way, and the end of a mission. */ onNews = (_news: News) => {}; onDone = (_mission: Mission) => {};
  /** The best race so far; it flies along. */ ghost: Ghost | null = null; private told = false;
  private fall: Fall; private ahead: Fall; private falling: THREE.Object3D | null = null; private lying: THREE.Object3D[] = []; private armed = false; private puffed = PUFF;
  private targets: ReturnType<typeof buildTargets>; private scenery: ReturnType<typeof buildScenery>; private parcel: THREE.Object3D; private puff: THREE.Sprite; private seen = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private craft: Aircraft, private flight: Flight, ground: Ground, renderer: THREE.WebGLRenderer) {
    this.fall = new Fall(ground); this.ahead = new Fall(ground); this.targets = buildTargets(renderer); this.scenery = buildScenery(craft);
    // The box alone is a dot from 60 m up, so it trails a ribbon.
    this.parcel = new THREE.Group(); const box = craft.payload.clone(); box.position.set(0, 0.02, 0); box.scale.setScalar(0.001);
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1.8).translate(0, 0.95, 0), new THREE.MeshLambertMaterial({ color: '#f2c900', side: THREE.DoubleSide })); ribbon.name = 'ribbon'; this.parcel.add(box, ribbon);
    const soft = painted(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 4, 32, 32, 31); r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    this.puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, transparent: true, depthWrite: false })); this.puff.visible = false; scene.add(this.targets.group, this.scenery.group, this.puff);
  }

  /** Lays out a mission, or clears the ground for free flight. */
  begin(plan: Plan | null) { const m = this.mission = plan && start(plan, this.ghost); this.targets.lay(m instanceof Delivery ? m.points : []); this.scenery.lay(m, this.ghost); this.armed = this.told = false; }
  /** A new flight: full bay, nothing in the air. Packages already delivered still count; every other mission starts again. */
  reset() { this.bay = new Bay(); this.targets.hide(); if (this.falling) this.scene.remove(this.falling); this.falling = null; if (this.mission && (this.mission.done || !(this.mission instanceof Delivery))) this.begin(this.mission.plan); }

  /** What the missions draw into the landscape. It must not lie on the photographs. */
  get marks() { return [this.targets.group, this.scenery.group]; }
  get falls() { return this.falling !== null; }
  /** Packages are for deliveries and for free flight. */
  get drops() { return !this.mission || this.mission instanceof Delivery; }
  get ready() { return this.drops && this.flight.phase === 'air' && this.bay.loaded && !this.bay.dropping && !this.falls; }
  drop() { return this.ready && this.bay.drop(); }
  /** Where the package would land if it were released now. */
  aim() { const { flight, bay } = this; return this.ahead.release(flight.position, flight.velocity, flight.time, bay.wait).finish().position; }
  /** Distance to what a report is about when the camera has it in the picture, otherwise null. */
  sighted(camera: THREE.PerspectiveCamera) {
    const t = this.mission?.subject; if (!t) return null;
    const p = this.seen.set(t.x, groundHeight(t.x, t.z), t.z), away = p.distanceTo(camera.position); p.project(camera);
    return Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && p.z < 1 ? away : null;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, onboard: boolean, tilt: number, auto = false) {
    const { bay, craft, flight, fall, mission, puff } = this;
    if (bay.update(dt)) { this.falling = this.parcel.clone(); this.falling.rotation.y = -Math.PI / 2 - flight.heading; this.scene.add(this.falling); fall.release(flight.position, flight.velocity, flight.time); this.onRelease(); }
    craft.setDoors(bay.door); craft.payload.visible = bay.loaded; flight.mass = flight.model.mass - (bay.loaded ? 0 : PACKAGE);
    if (this.falling) {
      fall.advance(dt); this.falling.position.copy(fall.position); const ribbon = this.falling.getObjectByName('ribbon')!;
      if (fall.done) {
        ribbon.rotation.set(-1.52, 0, 0.7); puff.position.copy(fall.position).setY(fall.position.y + 0.8); puff.material.color.set(fall.wet ? '#eef6fa' : '#cbb896'); this.puffed = 0;
        this.falling.visible = !fall.wet; this.lying.push(this.falling); if (this.lying.length > KEPT) this.scene.remove(this.lying.shift()!); this.falling = null;
        this.onLand(mission instanceof Delivery ? mission.landed(fall.position.x, fall.position.z) : null, fall.position);
      } else ribbon.rotation.set(0, 0, 0.25 * Math.sin(flight.time * 17));
    }
    this.puffed += dt; puff.visible = this.puffed < PUFF; if (puff.visible) { const t = this.puffed / PUFF; puff.scale.setScalar(1.5 + 5 * Math.sqrt(t)); puff.material.opacity = 0.8 * (1 - t); }
    if (mission && flight.phase === 'air') { const { x, y, z } = flight.position, news = mission.track(dt, { x, y, z, heading: flight.heading, above: flight.above, tilt, attitude: flight.attitude }); if (news) this.onNews(news); }
    if (mission && (flight.phase === 'stopped' || flight.phase === 'crashed')) mission.end(flight.landing && !flight.crash ? flight.landing : null);
    if (mission?.done && !this.told) { this.told = true; this.onDone(mission); }
    this.scenery.update(mission); const goal = mission?.target; this.targets.mark(mission ? (goal ? [goal] : []) : STARS.map((p) => p.star), camera, !mission || mission instanceof Race ? 0 : mission instanceof Delivery ? (onboard ? SEEN : 0) : 300);
    if (!mission && !auto) { // in free flight a star is an invitation, unless AUTO is flying
      const near = STARS.map(({ star: s }) => Math.hypot(s.x - flight.position.x, s.z - flight.position.z)), i = near.findIndex((d) => d < NEAR);
      if (near.every((d) => d > LEAVE)) this.armed = true; else if (this.armed && i >= 0) { const plan = planFor(flight.model.id, STARS[i].id)!; this.begin(plan); this.onStart(plan); }
    }
  }
}
