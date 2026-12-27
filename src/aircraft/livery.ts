import * as THREE from 'three';

// Flat maps of the airframe, as in livery.js of ESPYRO Base: wing and tail from above (x by |z|, mm), fuselage as x by the
// angle around its axis (degrees). The bake writes the pictures; this projects them, so they also fit parts that move.
const MAPS = {
  wing: { x: [335, 607], v: [68, 1012] }, tail: { x: [895, 1055], v: [38, 320] },
  front: { x: [0, 360], v: [-180, 180] }, rear: { x: [360, 1055], v: [-180, 180] },
};
const at = (m: { x: number[]; v: number[] }, u: string, v: string) =>
  `vec2((${u} - ${m.x[0].toFixed(1)}) / ${(m.x[1] - m.x[0]).toFixed(1)}, (${v} - ${m.v[0].toFixed(1)}) / ${(m.v[1] - m.v[0]).toFixed(1)})`;

export type Skin = 'body' | 'tail' | 'wingL' | 'wingR';

export async function loadSkins(small: boolean): Promise<Record<Skin, THREE.Material>> {
  const loader = new THREE.TextureLoader();
  const [wingL, wingR, tail, front, rear] = await Promise.all(['wingL', 'wingR', 'tail', 'front', 'rear'].map(async (name) => {
    const t = await loader.loadAsync(`${import.meta.env.BASE_URL}livery/${name}${small ? '-s' : ''}.webp`);
    t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
    return t;
  }));
  const paint = (kind: 'WING' | 'TAIL' | 'BODY', a: THREE.Texture) => {
    const m = new THREE.MeshPhysicalMaterial({ color: '#f4f6f9', roughness: 0.34, metalness: 0.04, clearcoat: 0.65, clearcoatRoughness: 0.18, envMapIntensity: 1.15 });
    m.defines = { ...m.defines, [kind]: '' };
    m.customProgramCacheKey = () => kind;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { artA: { value: a }, artB: { value: rear }, artC: { value: tail } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vOut = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut; uniform sampler2D artA, artB, artC;')
        .replace('#include <map_fragment>', `
        vec3 ink = vec3(1.0);
        #ifdef WING
          ink = mix(ink, texture2D(artA, ${at(MAPS.wing, 'vAt.x', 'abs(vAt.z)')}).rgb, smoothstep(0.0, 0.12, vOut.y));
        #else
          float up = vAt.y - 22.0 * (1.0 - exp(-max(vAt.x, 0.0) / 60.0)), phi = degrees(atan(vAt.z, up));
          vec2 dx = vec2(dFdx(vAt.x), dFdx(phi)), dy = vec2(dFdy(vAt.x), dFdy(phi));
          dx.y -= 360.0 * floor(dx.y / 360.0 + 0.5); dy.y -= 360.0 * floor(dy.y / 360.0 + 0.5); // no line where the angle wraps, under the belly
          vec2 f = vec2(1.0 / 360.0), r = vec2(1.0 / 695.0, 1.0 / 360.0);
          vec3 body = vAt.x < 360.0 ? textureGrad(artA, ${at(MAPS.front, 'vAt.x', 'phi')}, dx * f, dy * f).rgb : textureGrad(artB, ${at(MAPS.rear, 'vAt.x', 'phi')}, dx * r, dy * r).rgb;
          bool outer = dot(vOut.yz, vec2(up, vAt.z)) > 0.0;
          #ifdef TAIL
            if (length(vec2(up, vAt.z)) > 66.0) { body = texture2D(artC, ${at(MAPS.tail, 'vAt.x', 'abs(vAt.z)')}).rgb; outer = vAt.y > 0.0 && vOut.y > 0.05; }
          #endif
          if (outer) ink = body;
        #endif
        diffuseColor.rgb *= ink;`);
    };
    return m;
  };
  return { body: paint('BODY', front), tail: paint('TAIL', front), wingL: paint('WING', wingL), wingR: paint('WING', wingR) };
}
