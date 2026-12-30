import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Aircraft } from '../aircraft/aircraft';

const OPTICS = 3;

/** Show the live airframe from the pilot's bearing without a second terrain or shadow pass. */
export class Binoculars {
  private lens = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
  private glass = new FullScreenQuad(new THREE.MeshBasicMaterial({
    color: '#0a1e33', transparent: true, opacity: .67, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  private direction = new THREE.Vector3();
  private transform = new THREE.Matrix4();
  private bounds = new THREE.Box3();
  private partBounds = new THREE.Box3();
  private outline: THREE.Mesh[];
  private viewport = new THREE.Vector4();
  private scissor = new THREE.Vector4();

  constructor(private frame: HTMLElement, private craft: Aircraft, sun: THREE.DirectionalLight, private small: boolean) {
    this.lens.layers.set(OPTICS);
    sun.layers.enable(OPTICS);
    // Share the animated surfaces and livery. Omit sub-pixel fittings and the payload interior.
    const p = craft.parts;
    this.outline = [p.body, p.wingL, p.wingR, p.tail];
    for (const m of this.outline) if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    for (const part of [p.body, p.wingL, p.wingR, p.tail, p.ailL, p.ailR, p.rudL, p.rudR, p.prop])
      part.layers.enable(OPTICS);
  }

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, main: THREE.Camera) {
    const rect = this.frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const { lens, bounds, partBounds, transform } = this, aircraft = this.craft.root;
    const aspect = rect.width / rect.height;
    this.direction.subVectors(main.position, aircraft.position).setLength(5);
    lens.position.copy(aircraft.position).add(this.direction);
    lens.lookAt(aircraft.position);
    // Project the nose, wings and tail separately. A single box around
    // the whole aircraft would leave large empty corners during a bank.
    lens.updateMatrixWorld();
    bounds.makeEmpty();
    for (const part of this.outline) {
      transform.multiplyMatrices(lens.matrixWorldInverse, part.matrixWorld);
      bounds.union(partBounds.copy(part.geometry.boundingBox!).applyMatrix4(transform));
    }
    const x = (bounds.min.x + bounds.max.x) * .5, h = (bounds.min.y + bounds.max.y) * .5;
    const half = Math.max(.5, (bounds.max.x - bounds.min.x) * .61 / aspect, (bounds.max.y - bounds.min.y) * .62);
    lens.top = h + half; lens.bottom = h - half; lens.left = x - half * aspect; lens.right = x + half * aspect;
    lens.updateProjectionMatrix();

    // Reserve ten draws for the frame, flight surfaces and propeller.
    // Keep the two small belly doors when there is room on mobile.
    const doors = !this.small || renderer.info.render.calls <= 88;
    const { doorL, doorR } = this.craft.parts;
    if (doors !== doorL.layers.isEnabled(OPTICS)) {
      doorL.layers.toggle(OPTICS); doorR.layers.toggle(OPTICS);
    }
    const clear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate, clip = renderer.getScissorTest();
    renderer.getViewport(this.viewport); renderer.getScissor(this.scissor);
    const y = renderer.domElement.clientHeight - rect.bottom;
    try {
      renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
      renderer.setScissorTest(true);
      renderer.setViewport(rect.left, y, rect.width, rect.height);
      renderer.setScissor(rect.left, y, rect.width, rect.height);
      renderer.clearDepth();
      this.glass.render(renderer);
      renderer.render(scene, lens);
    } finally {
      renderer.setViewport(this.viewport); renderer.setScissor(this.scissor); renderer.setScissorTest(clip);
      renderer.autoClear = clear; renderer.shadowMap.autoUpdate = shadows;
    }
  }
}
