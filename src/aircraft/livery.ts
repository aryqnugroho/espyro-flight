import * as THREE from 'three';
import type { AirframeId } from '../flight/airframes';

interface Map { x: number[]; v: number[] }
const at = (m: Map, u: string, v: string) =>
  `vec2((${u} - ${m.x[0].toFixed(1)}) / ${(m.x[1] - m.x[0]).toFixed(1)}, (${v} - ${m.v[0].toFixed(1)}) / ${(m.v[1] - m.v[0]).toFixed(1)})`;

// Flat maps of the airframe, as in livery.js of ESPYRO Base: wing and tail from above (x by |z|, mm), fuselage as x by the
// angle around its axis (degrees). The bake writes the pictures; this projects them, so they also fit parts that move.
const MAPS = {
  wing: { x: [335, 607], v: [68, 1012] }, tail: { x: [895, 1055], v: [38, 320] },
  front: { x: [0, 360], v: [-180, 180] }, rear: { x: [360, 1055], v: [-180, 180] },
};
// The same numbers as in scripts/livery-sadya.mjs; fin and fuselage are seen from the side (x by y).
const SADYA = {
  wing: { x: [296, 612], v: [56, 1040] }, tail: { x: [1030, 1182], v: [0, 304] }, fin: { x: [980, 1182], v: [44, 264] }, body: { x: [0, 1106], v: [-108, 84] },
};
const WRAP = 'dx.y -= 360.0 * floor(dx.y / 360.0 + 0.5); dy.y -= 360.0 * floor(dy.y / 360.0 + 0.5);'; // no line where the angle wraps, under the belly

/** Pictures of an airframe, how much its cloth shows, and the shader that sets `ink` from artA, artB and artC on a WING, a TAIL or a BODY. */
const AIRFRAMES: Record<AirframeId, { folder: string; art: [string, string]; weave: string; ink: string }> = {
  prigateir: {
    folder: 'livery/', art: ['rear', 'tail'], weave: '1.',
    ink: `
        #ifdef WING
          ink = mix(ink, texture2D(artA, ${at(MAPS.wing, 'vAt.x', 'abs(vAt.z)')}).rgb, smoothstep(0.0, 0.12, vOut.y));
        #else
          float up = vAt.y - 22.0 * (1.0 - exp(-max(vAt.x, 0.0) / 60.0)), phi = degrees(atan(vAt.z, up));
          vec2 dx = vec2(dFdx(vAt.x), dFdx(phi)), dy = vec2(dFdy(vAt.x), dFdy(phi));
          ${WRAP}
          vec2 f = vec2(1.0 / 360.0), r = vec2(1.0 / 695.0, 1.0 / 360.0);
          vec3 body = vAt.x < 360.0 ? textureGrad(artA, ${at(MAPS.front, 'vAt.x', 'phi')}, dx * f, dy * f).rgb : textureGrad(artB, ${at(MAPS.rear, 'vAt.x', 'phi')}, dx * r, dy * r).rgb;
          bool outer = dot(vOut.yz, vec2(up, vAt.z)) > 0.0;
          #ifdef TAIL
            if (length(vec2(up, vAt.z)) > 66.0) { body = texture2D(artC, ${at(MAPS.tail, 'vAt.x', 'abs(vAt.z)')}).rgb; outer = vAt.y > 0.0 && vOut.y > 0.05; }
          #endif
          if (outer) ink = body;
        #endif`,
  },
  sadya: {
    folder: 'livery/sadya/', art: ['fin', 'tail'], weave: '.08', // painted film, not cloth
    ink: `
        #ifdef WING
          vec3 above = texture2D(artA, ${at(SADYA.wing, 'vAt.x', 'abs(vAt.z)')}).rgb;
          float tip = abs(vAt.z) - 600.0 - 0.45 * (vAt.x - 320.0); // from below only the tips are navy, so the pilot on the ground can read the bank
          vec3 below = mix(vec3(1.0), vec3(0.008, 0.067, 0.198), smoothstep(-0.5, 0.5, tip / max(fwidth(tip), 1e-4)));
          ink = mix(below, above, smoothstep(-0.25, -0.05, vOut.y));
          if (vAt.x > 440.0 && vAt.x < 515.0 && abs(vOut.x) > 0.9) ink *= 0.4; // the walls in the hinge gap of the aileron
        #else
          ink = texture2D(artA, ${at(SADYA.body, 'vAt.x', 'vAt.y')}).rgb;
          if (vAt.x < 655.0 && vAt.y > 48.0 && vOut.y > 0.5) ink = vec3(0.008, 0.067, 0.198); // the saddle ends in a flat plate at the height where the map changes colour
          #ifdef TAIL
            if (vAt.y > 47.2) ink = texture2D(artB, ${at(SADYA.fin, 'vAt.x', 'vAt.y')}).rgb;
            if (vAt.y > 256.0 && abs(vOut.y) > 0.3 || vAt.y > 261.4 || abs(vAt.z) > 13.0 && vAt.y > 200.0) ink = texture2D(artC, ${at(SADYA.tail, 'vAt.x', 'abs(vAt.z)')}).rgb;
          #endif
        #endif`,
  },
};

export type Skin = 'body' | 'tail' | 'wingL' | 'wingR';

export async function loadSkins(small: boolean, id: AirframeId = 'prigateir'): Promise<{ skins: Record<Skin, THREE.Material>; pictures: THREE.Texture[] }> {
  const loader = new THREE.TextureLoader(), { folder, art, weave, ink } = AIRFRAMES[id], front = id === 'prigateir' ? 'front' : 'body';
  const names = ['wingL', 'wingR', front, ...art], files = Object.fromEntries(await Promise.all(names.map(async (name) => {
    const t = await loader.loadAsync(`${import.meta.env.BASE_URL}${folder}${name}${small ? '-s' : ''}.webp`);
    t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
    return [name, t] as const;
  })));
  // Pack two tangent slopes and finish variation in one tile, in airframe millimetres.
  const size = 128, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = Math.PI * x / 4, v = Math.PI * y / 4;
    const grain = Math.sin(u) * Math.sin(v);
    pixels.set([128 + 48 * Math.cos(u) * Math.sin(v), 128 + 48 * Math.sin(u) * Math.cos(v),
      128 + 70 * grain + 32 * Math.sin(u / 8 + Math.sin(v / 4)), 255], 4 * (y * size + x));
  }
  const finish = new THREE.DataTexture(pixels, size, size);
  finish.wrapS = finish.wrapT = THREE.RepeatWrapping;
  finish.generateMipmaps = true;
  finish.minFilter = THREE.LinearMipmapLinearFilter;
  finish.magFilter = THREE.LinearFilter;
  finish.needsUpdate = true;
  const paint = (kind: 'WING' | 'TAIL' | 'BODY', a: THREE.Texture) => {
    const m = new THREE.MeshPhysicalMaterial({ color: '#f4f6f9', roughness: 0.34, metalness: 0.04, clearcoat: 0.65, clearcoatRoughness: 0.18, envMapIntensity: 1.15 });
    m.defines = { ...m.defines, [kind]: '' };
    m.customProgramCacheKey = () => `${id}/${kind}`;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { finish: { value: finish }, artA: { value: a }, artB: { value: files[art[0]] }, artC: { value: files[art[1]] } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vOut = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut; uniform mat3 normalMatrix; uniform sampler2D finish, artA, artB, artC;')
        .replace('#include <map_fragment>', `
        vec3 ink = vec3(1.0);${ink}
        diffuseColor.rgb *= ink;
        vec2 weave = vec2(vAt.x, vAt.z + .65 * vAt.y) / 96.;
        vec3 surface = (texture2D(finish, weave).rgb - .5) * ${weave};`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor += .18 * surface.b + .055 * (1. - ink.r);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 axis = normalize(normalMatrix * vec3(1.,0.,0.));
          vec3 across = cross(normal, axis);
          normal = normalize(normal + .075 * (surface.x * cross(across, normal) + surface.y * across));`);
    };
    return m;
  };
  const skins = { body: paint('BODY', files[front]), tail: paint('TAIL', files[front]), wingL: paint('WING', files.wingL), wingR: paint('WING', files.wingR) };
  return { skins, pictures: [finish, ...Object.values(files)] };
}
