import { MathUtils, Vector3, type PerspectiveCamera, type Quaternion } from 'three';

const { clamp, lerp } = MathUtils, WORLD_UP = new Vector3(0, 1, 0);

/** Follows from behind and above. It turns a little later than the aircraft and hardly rolls, so the horizon stays readable. */
export class Chase {
  private rush = 0;
  private forward = new Vector3(0, 0, -1); private up = new Vector3(0, 1, 0); private nose = new Vector3(); private roof = new Vector3(); private at = new Vector3();
  constructor(private camera: PerspectiveCamera, private calm: () => boolean) {}

  private aim(attitude: Quaternion) {
    this.nose.set(0, 0, -1).applyQuaternion(attitude); this.roof.set(0, 1, 0).applyQuaternion(attitude);
    this.roof.multiplyScalar(this.calm() ? 0.05 : 0.22).addScaledVector(WORLD_UP, 1 - Math.abs(this.nose.y) ** 3); // no world up while pointing straight up in a loop
  }
  snap(attitude: Quaternion) { this.rush = 0; this.aim(attitude); this.forward.copy(this.nose); this.up.copy(this.roof).normalize(); }

  update(dt: number, position: Vector3, attitude: Quaternion, speed: number, floor: (x: number, z: number) => number, active = true) {
    this.aim(attitude);
    this.forward.lerp(this.nose, 1 - Math.exp(-5 * dt)).normalize(); this.up.lerp(this.roof, 1 - Math.exp(-3.5 * dt)).addScaledVector(this.forward, -this.up.dot(this.forward)).normalize();
    // Filter acceleration separately from attitude so the bungee impulse and
    // throttle changes do not yank the lens back on a single frame.
    this.rush += (clamp((speed - 14) / 27, 0, 1) - this.rush) * (1 - Math.exp(-3.2 * dt));
    // Keep the filters warm while another view owns the projection.
    if (!active) return;
    const { camera } = this, tall = clamp((1.2 - camera.aspect) / 0.7, 0, 1), rush = this.calm() ? 0.4 : this.rush;
    camera.position.copy(position).addScaledVector(this.forward, -(4.1 + 0.7 * rush + 1.6 * tall)).addScaledVector(this.up, 1.2 + 0.4 * tall);
    camera.position.y = Math.max(camera.position.y, floor(camera.position.x, camera.position.z) + 0.6);
    camera.up.copy(this.up); camera.lookAt(this.at.copy(position).addScaledVector(this.up, 0.5));
    const fov = lerp(54, 66, rush) + 8 * tall;
    if (Math.abs(fov - camera.fov) > 0.02) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
}
