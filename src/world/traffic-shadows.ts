import * as THREE from 'three';
import { SUN, patch } from './shading';
import { groundHeight } from './terrain';

// One quad per vehicle. In its local frame the shadow is a rounded footprint
// swept along the sun direction. All cars and coaches share one draw.
export function trafficShadows(capacity: number) {
  const shape = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  plane.setAttribute('footprint', shape);
  // Consecutive coaches overlap in projection under a low sun.
  const material = patch(new THREE.MeshBasicMaterial({
    stencilWrite: true, stencilRef: 2, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    transparent: true, depthWrite: false, color: '#101923', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -65,
  }), {
    vertexHead: 'attribute vec4 footprint; varying vec4 dimensions; varying vec2 at;',
    vertex: 'dimensions = footprint; at = position.xz * (2. * footprint.xy + abs(footprint.zw) + 2.);',
    head: 'varying vec4 dimensions; varying vec2 at;',
    colour: `
      vec2 halfSize = dimensions.xy, span = dimensions.zw;
      vec2 across = normalize(vec2(span.y,-span.x));
      vec2 border = abs(at) - halfSize - .5*abs(span);
      float diagonal = abs(dot(at,across)) - dot(halfSize, abs(across));
      float edge = max(max(border.x,border.y), diagonal);
      float contact = length(max(abs(at+.5*span)-halfSize,0.));
      float blur = .13 + .11*halfSize.x;
      float shade = 1.-smoothstep(-blur,blur,edge+.12);
      diffuseColor.a = .47*shade + .35*(1.-smoothstep(0.,.54,contact));
      if (diffuseColor.a < .01) discard;
    `,
  });
  const mesh = new THREE.InstancedMesh(plane, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1.6;
  mesh.count = 0;
  const quad = new THREE.Object3D();
  function add(o: THREE.Object3D, rail: boolean) {
    const { x, z } = o.position;
    const angle = Math.atan2(o.matrix.elements[8], o.matrix.elements[10]);
    const c = Math.cos(angle), s = Math.sin(angle);
    const h = rail ? 3.78 : 1.36 * o.scale.y;
    const dx = -SUN.x * h / SUN.y, dz = -SUN.z * h / SUN.y;
    const u = c * dx - s * dz, v = s * dx + c * dz;
    const w = rail ? 1.42 : .88, l = rail ? 9.22 : 2.04 * o.scale.z;
    const cx = x + dx / 2, cz = z + dz / 2;
    quad.position.set(cx, groundHeight(cx, cz) + .17, cz);
    quad.rotation.y = angle;
    quad.scale.set(2*w + Math.abs(u) + 2, 1, 2*l + Math.abs(v) + 2);
    quad.updateMatrix();
    shape.setXYZW(mesh.count, w, l, u, v);
    mesh.setMatrixAt(mesh.count++, quad.matrix);
  }
  return {
    mesh, add,
    begin() { mesh.count = 0; },
    end() { mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = shape.needsUpdate = true; },
  };
}
export type TrafficShadows = ReturnType<typeof trafficShadows>;
