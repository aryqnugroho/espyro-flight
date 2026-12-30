import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { HANGAR_FLOOR, HANGAR } from './hangar';

// Reconstruct positions from the camera depth buffer. Keep all sampling in linear HDR.
const fragmentShader = `
varying vec2 coord;
uniform vec3 eye;
uniform sampler2D picture, depths;
uniform mat4 inverseVP, previous;
uniform vec2 px, centre;
uniform float floorY, shutter;

vec3 worldAt(vec2 uv) {
  vec4 p = inverseVP * vec4(vec3(uv, texture2D(depths, uv).r) * 2. - 1., 1.);
  return p.xyz / p.w;
}
vec3 reflection(vec3 p, vec3 ray, vec3 base) {
  // Broad reflection of the two shop lights on honed concrete. The mat
  // and cloth are matte. No depth marching across thin shelf silhouettes.
  vec2 local = p.xz - centre;
  if (max(abs(local.x), abs(local.y)) < 1.51 || ray.y >= -.05) return base;
  vec2 lamp = local + ray.xz * (2.46 / -ray.y);
  vec2 d = max(abs(vec2(lamp.x - .2, abs(lamp.y) - 1.5)) - vec2(1.15,.07), 0.);
  return base + vec3(.055,.062,.068) * exp(-dot(d,d)*1.35);
}
void main() {
  vec3 p = worldAt(coord);
  vec3 c = texture2D(picture,coord).rgb;
  float dist = length(p-eye);
  vec3 ray = normalize(p-eye);
  vec3 n = normalize(cross(dFdx(p),dFdy(p)));
  vec3 glow = vec3(0.);
  float ao = 0.;
  for(int i=0;i<12;i++) {
    float angle = float(i)*2.4;
    vec2 offset = vec2(cos(angle),sin(angle)) * (2.+float(i));
    vec3 light = texture2D(picture,coord+px*offset*1.6).rgb;
    glow += clamp(light-1.1,0.,4.);
    if(dist < 30.) {
      vec3 delta = worldAt(coord+px*offset) - p;
      ao += max(0.,dot(n,delta)/max(.001,length(delta))-.1)*(1.-smoothstep(.03,.46,length(delta)));
    }
  }
  c *= 1.-min(.38,.075*ao);
  if(abs(p.y-floorY)<.024 && all(lessThan(abs(p.xz-centre),vec2(3.5))) && n.y>.92)
    c = reflection(p,ray,c);
  if(shutter>0. && dist>4.) {
    vec4 last = previous*vec4(p,1.);
    vec2 velocity = (last.xy/last.w*.5+.5-coord)*shutter;
    if(last.w>0. && length(velocity)<.05) {
      vec2 stepUV = velocity/max(1.,length(velocity/px)/7.);
      for(int j=1;j<=4;j++) c += texture2D(picture,coord+stepUV*float(j)*.25).rgb;
      c *= .2;
    }
  }
  c += glow*.008;
  float luminance = dot(c,vec3(.2126,.7152,.0722));
  c = mix(vec3(luminance),c,1.06)*mix(vec3(.96,1.,1.045),vec3(1.045,1.,.95),smoothstep(.1,.9,luminance));
  gl_FragColor = vec4(max(c,0.),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Cinema {
  private target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, stencilBuffer: true,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type, undefined, undefined, undefined,
      undefined, undefined, undefined, THREE.DepthStencilFormat),
  });
  private uniforms = {
    picture: { value: this.target.texture }, depths: { value: this.target.depthTexture },
    inverseVP: { value: new THREE.Matrix4() }, vp: { value: new THREE.Matrix4() },
    previous: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() },
    centre: { value: new THREE.Vector2(HANGAR.x, HANGAR.z) },
    floorY: { value: HANGAR_FLOOR }, shutter: { value: 0 }, eye: { value: new THREE.Vector3() },
  };
  private quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.uniforms, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader,
  }));
  private valid = false;
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, blur: boolean) {
    const { width, height } = renderer.domElement, u = this.uniforms;
    this.target.setSize(width, height);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    u.eye.value.copy(camera.position);
    u.px.value.set(1 / width, 1 / height);
    u.vp.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.inverseVP.value.copy(u.vp.value).invert();
    u.shutter.value = blur && this.valid ? 0.35 : 0;
    this.quad.render(renderer);
    u.previous.value.copy(u.vp.value);
    this.valid = blur;
  }
  dispose() { this.target.dispose(); this.quad.material.dispose(); this.quad.dispose(); }
}
