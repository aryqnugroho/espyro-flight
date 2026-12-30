import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from './shading';

// Each ring describes height, half width, rear, nose and corner bevel in metres.
// UV.x selects the finish. Only painted bodywork takes the instance colour.
const TRIM = 0, BODY = 1, GLASS = 2, COACH = 3, GRILLE = 4, ROOF = 5, CAB = 6, LAMP = 7, WHEEL = 8, PILOT = 9;
type Ring = [number, number, number, number, number];
const steel = '#808990', dark = '#20272d', cream = '#e8e6dc', orange = '#dc531b';

function kit() {
  const parts: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, paint: string, finish: number) {
    const geo = g.index ? g.toNonIndexed() : g;
    const n = geo.attributes.position.count, colors = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const c = new THREE.Color(paint);
    for (let i = 0; i < n; i++) { c.toArray(colors, i * 3); uv[2 * i] = finish; }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    parts.push(geo);
  }
  function shell(rings: Ring[], paint: string, finish = TRIM) {
    const points: number[] = [], indices: number[] = [];
    for (const [y, w, rear, nose, r] of rings) {
      const base = points.length / 3;
      for (const [x, z] of [[-w+r,rear],[w-r,rear],[w,rear+r],[w,nose-r],[w-r,nose],[-w+r,nose],[-w,nose-r],[-w,rear+r]]) points.push(x, y, z);
      if (base) for (let i = 0; i < 8; i++) {
        const a = base + i, b = base + (i + 1) % 8;
        indices.push(a - 8, a, b, a - 8, b, b - 8);
      }
    }
    const last = points.length / 3 - 8;
    for (let i = 1; i < 7; i++) {
      if (finish !== GLASS && finish !== ROOF) indices.push(0, i, i + 1);
      if (finish !== GLASS && finish !== COACH) indices.push(last, last + i + 1, last + i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const flat = g.setIndex(indices).toNonIndexed();
    flat.computeVertexNormals();
    add(flat, paint, finish);
  }
  function box(w: number, h: number, l: number, x: number, y: number, z: number, paint: string, finish = TRIM) {
    add(new THREE.BoxGeometry(w, h, l).translate(x, y, z), paint, finish);
  }
  function wheel(x: number, z: number, r: number, width: number) {
    // One open inner face. The outer cap gets a hub and tyre in the shader.
    const g = new THREE.CylinderGeometry(r, r, width, 8).rotateZ(-Math.sign(x) * Math.PI / 2);
    g.setIndex(Array.from(g.index!.array.slice(0, g.groups[2].start)));
    add(g.translate(x, r, z), '#16191d', WHEEL);
  }
  return { shell, box, wheel, build: () => mergeGeometries(parts) };
}

export function roadCar() {
  const { shell, wheel, box, build } = kit();
  shell([[.22,.78,-2.05,2.08,.22],[.39,.91,-2.21,2.22,.24],[.78,.93,-2.18,2.16,.22],[.97,.85,-2.06,1.48,.23]], '#ffffff', BODY);
  shell([[.965,.84,-2.05,1.45,.19],[1.51,.69,-1.63,.57,.19]], dark, GLASS);
  shell([[1.49,.71,-1.71,.6,.17],[1.60,.62,-1.59,.49,.17]], '#fafafa', BODY);
  box(1.04,.19,.05,0,.58,2.19,dark,GRILLE);
  box(.51,.13,.05,0,.47,-2.21,cream);
  for (const side of [-1, 1]) {
    box(.19,.1,.18,side*.92,1.03,.84,dark);
    for (const axle of [-1, 1]) wheel(side*.86, axle*1.41, .355, .25);
  }
  return build();
}

export function railVehicle(engine: boolean) {
  const { shell, box, wheel, build } = kit();
  box(2.65,.48,18.5,0,.95,0,dark);
  box(2.13,.54,7.3,0,.65,0,'#374049');
  for (const end of [-1, 1]) {
    box(2.41,.48,3.8,0,.68,end*6.5,'#31373b');
    box(1.15,.48,.63,0,1.05,end*9.22,dark);
    for (const side of [-1,1]) for (const z of [5.45,7.55]) wheel(side*1.18,end*z,.48,.24);
  }
  if (engine) {
    shell([[.94,1.34,-9.2,9.2,.32],[1.38,1.49,-9.2,9.2,.28],[1.78,1.4,-9,9,.24]],orange);
    shell([[1.76,1.14,-8.55,4.65,.18],[3.31,1.14,-8.55,4.65,.18],[3.57,.93,-8.4,4.65,.13]],cream);
    shell([[1.77,1.46,4.35,9,.28],[3.02,1.46,4.35,8.96,.33],[3.95,1.26,4.52,8.52,.31]],cream,CAB);
    shell([[3.94,1.41,4.34,8.78,.28],[4.17,1.12,4.51,8.5,.22]],steel,ROOF);
    box(2.32,1.24,5.68,0,2.57,-4.56,'#505c64',GRILLE);
    shell([[.21,1.48,8.6,9.52,.3],[.87,1.33,8.61,9.25,.21]],'#ad3820',PILOT);
    box(1.1,.34,.11,0,2.07,8.99,dark);
    box(.66,.16,.12,0,3.82,8.66,dark);
    box(1.79,.14,5.82,0,3.61,-4.5,dark,ROOF);
    for (const side of [-1,1]) {
      box(.55,.31,.11,side*.92,2.38,8.96,dark);
      box(.36,.15,.055,side*.92,2.38,9.03,'#fff2b1',LAMP);
      box(.16,.10,.05,side*.14,3.82,8.73,'#ffdf9a',LAMP);
      box(.05,.06,12.45,side*1.39,2.38,-2.04,steel);
      for (let i = 0; i < 6; i++) box(.045,.75,.045,side*1.39,2.02,-8.2+i*2.46,steel);
    }
  } else {
    shell([[1.12,1.27,-9.16,9.16,.15],[1.45,1.46,-9.2,9.2,.14],[3.52,1.46,-9.2,9.2,.14]],cream,COACH);
    shell([[3.51,1.49,-9.25,9.25,.17],[3.77,1.33,-9.2,9.2,.18],[3.96,.94,-9.1,9.1,.16],[4,.45,-9,9,.18]],'#9ba3a6',ROOF);
    for (const end of [-1,1]) {
      box(1.42,2.41,.32,0,2.37,end*9.24,dark,GRILLE);
      box(1.72,.31,2.46,0,4.12,end*5.7,steel,ROOF);
    }
  }
  return build();
}

// Detail is evaluated only on visible vehicle pixels. No extra materials for
// individual panes, rubber seals, vents, hubs, door seams or running lights.
export function vehicleMaterial() {
  const material = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    vertexHead: 'varying vec3 localP; varying float finish;',
    vertex: `
      localP = position; finish = uv.x;
      #ifdef USE_INSTANCING_COLOR
        // Vary cabin length and rake without separating the roof and glass.
        float profile = smoothstep(.9,1.1,length(instanceMatrix[2].xyz));
        float upper = smoothstep(.96,1.49,position.y);
        transformed.y += upper * (.18*profile-.10);
        transformed.z += upper * (.12-.19*profile);
      #endif`,
    head: 'varying vec3 localP; varying float finish;',
    colour: `
      vec3 p = localP, base = diffuseColor.rgb;
      float kind = floor(finish + .5), z = abs(p.z);
      float px = max(length(dFdx(p)), length(dFdy(p)));
      float detail = 1. - smoothstep(.045, .23, px);
      float pane = 0.;
      if (kind == 1.) {
        float seam = min(abs(p.z+.47), abs(z-1.54));
        float side = smoothstep(.81,.9,abs(p.x));
        base *= .59 + .48 * smoothstep(.22,.81,p.y);
        base *= 1. - .56 * side * detail * (1.-smoothstep(.005,.026,seam));
        float nose = step(0.,p.z);
        if (z > 1.95) {
          float lamp = abs(p.y - .71 + .06*(abs(p.x)-.5));
          float strip = smoothstep(.37,.44,abs(p.x)) * (1.-smoothstep(.82,.87,abs(p.x)));
          base = mix(base,vec3(.013,.018,.021),strip*(1.-smoothstep(.075,.108,lamp)));
          base = mix(base,mix(vec3(1.1,.018,.006),vec3(1.5,1.42,1.21),nose),strip*(1.-smoothstep(.038,.066,lamp)));
          if (p.y < .46) base *= .42;
        }
        if (p.y > .82 && p.y < .87 && (abs(p.z+.29)<.09 || abs(p.z+1.39)<.09)) base *= 1. - .55*side*detail;
      } else if (kind == 2.) {
        float pillar = abs(p.z+.47);
        pane = smoothstep(.045,.095,pillar) * smoothstep(.97,1.03,p.y);
        pane *= 1.-smoothstep(.69,.74,abs(p.x)+.14*(p.y-1.5))*smoothstep(.47,.6,p.z);
      } else if (kind == 3.) {
        float bay = mod(p.z+.82,1.64)-.82;
        float door = step(7.68,z)*step(z,8.82);
        float stripe = step(abs(p.y-1.79),.145);
        base = mix(base, vec3(.79,.105,.012), max(door,stripe));
        base *= 1.-.42*detail*(1.-smoothstep(.005,.024,abs(fract(p.z/3.28)-.5)));
        vec2 q = abs(vec2(door>.5 ? z-8.25 : bay,p.y-2.76))-vec2(door>.5 ? .29 : .64,.36);
        float frame = length(max(q,0.)) + min(max(q.x,q.y),0.);
        float exists = max(door,step(z,7.43));
        base = mix(base,vec3(.014,.02,.024),exists*(1.-smoothstep(.075,.115,frame)));
        pane = exists*(1.-smoothstep(.025,.05,frame));
        base *= .67+.33*smoothstep(1.1,1.64,p.y);
      } else if (kind == 4.) {
        float rib = step(.38,fract(p.y*7.));
        float divider = step(.94,fract(p.z*1.25));
        base *= mix(.88,.18+1.36*rib,detail);
        base += vec3(.15)*divider*detail;
      } else if (kind == 5.) {
        float ridge = abs(fract(p.z*.58)-.5);
        base *= 1. - .25*detail*(1.-smoothstep(.005,.04,ridge));
        if (p.y > 4.24 || (p.y > 3.64 && p.y < 3.71 && p.z < -1.6 && abs(p.x)<.9 && base.r < .04)) {
          float r = length(vec2(p.x, p.y > 4.24 ? z-5.7 : mod(z+.72,1.44)-.72));
          base *= .28 + .72*smoothstep(.5,.58,r) + .14*detail*sin(65.*r);
        }
      } else if (kind == 6.) {
        pane = step(3.08,p.y)*step(p.y,3.86)*step(.09,abs(p.x))*step(.09,abs(p.z-6.4));
        base *= .82+.18*smoothstep(1.8,2.6,p.y);
        base *= 1.-.52*step(abs(p.y-2.68),.07);
        if (p.z < 8.5 && abs(p.x)>1.2) {
          float door = min(abs(p.z-4.98),abs(p.z-6.37));
          base *= 1.-.7*(1.-smoothstep(.01,.045,door))*detail;
          if (abs(p.z-5.3)<.13 && abs(p.y-2.8)<.05) base *= .16;
        }
      } else if (kind == 7.) {
        base *= 1.8;
      } else if (kind == 8.) {
        bool rail = abs(p.x)>1.;
        float radius = rail ? .48 : .355;
        float hub = rail ? min(abs(z-5.45),abs(z-7.55)) : abs(z-1.41);
        float r = length(vec2(hub,p.y-radius))/radius;
        float spokes = cos(6.*atan(hub,p.y-radius+.0001));
        vec3 alloy = vec3(.39,.42,.45) * (1.-detail*.69*step(.28,r)*step(.35,spokes));
        if (rail) alloy = vec3(.16,.17,.18) * (.65+.35*step(.43,r));
        base = mix(base,alloy,(1.-smoothstep(.53,.64,r))*smoothstep(.09,.14,r));
      } else if (kind == 9.) {
        base = mix(base,vec3(.92,.57,.075),step(.53,fract(2.2*(abs(p.x)+p.y)))*step(p.y,.43));
      }
      if (pane > 0.) {
        float edge = 1.-abs(dot(normalize(vViewPosition),normalize(vNormal)));
        vec3 glass = mix(vec3(.018,.046,.074),vec3(.25,.39,.51),.16+.73*edge);
        float level = kind == 2. ? (p.y-.97)*1.85 : (kind == 3. ? p.y-2.29 : p.y-3.08);
        glass *= .52+.93*smoothstep(.16,.76,level);
        glass += vec3(.025,.033,.04)*detail*smoothstep(.52,.86,noise2(vec2(p.z*.88,p.y*2.3)));
        base = mix(base,glass,pane);
      }
      float dust = noise2(p.xz*vec2(9.,2.)+p.y*4.);
      diffuseColor.rgb = base * (.91+.18*dust) * mix(vec3(.65,.59,.51),vec3(1.),smoothstep(.1,1.1,p.y));
    `,
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
      vColor = vec4(color, 1.);
      #ifdef USE_INSTANCING_COLOR
        if (uv.x == 1.) vColor.rgb *= instanceColor.rgb;
      #endif
    `);
  };
  return material;
}
