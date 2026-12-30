import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GOLD, SUN, air, painted, patch, random } from './shading';
import { riverNear } from './river';
import { CELL, FIELD, MAP_UV, groundHeight, isWater, wooded } from './terrain';

/** Nothing grows on the airfield and on the way in and out; the trees of the pit are placed one by one. */
const open = (x: number, z: number) => Math.abs(x - FIELD.x) < 85 && z > FIELD.z - 210 && z < FIELD.z + 420;

// ---- One picture for every plant, in four quarters: irregular leaf clump, palm frond, grass tuft and fissured bark ----
const CLUMP = [0, 0.5], FROND = [0.5, 0.5], TUFT = [0, 0];
const plants = (small = false) => {
  const S = small ? 512 : 1024;
  return painted(S, S, (g) => {
    const rnd = random(21);
    g.scale(S / 512, S / 512);
    const ovate = (x: number, y: number, l: number, w: number, turn: number, light: number) => {
      const v = Math.round(THREE.MathUtils.clamp(light, 0, 1) * 255);
      g.save(); g.translate(x, y); g.rotate(turn);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -w * 1.15, l, 0); g.quadraticCurveTo(0, w * 1.15, -l, 0); g.fill();
      if (l > 5) {
        g.fillStyle = 'rgba(38,43,26,.28)';
        g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, w * 1.15, l, 0); g.fill();
      }
      g.restore();
    };
    // Keep the dense distant crown in one tile. The other three hold a
    // twig each, with its root at the bottom and leaf tips toward the top.
    g.save(); g.scale(.5, .5);
    // CLUMP (top-left): fine compound tropical foliage sprays with delicate dappled air gaps.
    const lobes = [[128, 128, 56], [70, 108, 46], [186, 104, 48], [86, 170, 42], [170, 170, 44], [128, 68, 44], [60, 146, 32], [194, 146, 32]];
    g.strokeStyle = 'rgb(142,142,142)'; g.lineWidth = 1.6; g.lineCap = 'round';
    for (const [lx, ly] of lobes.slice(1)) { g.beginPath(); g.moveTo(128, 144); g.lineTo(lx, ly); g.stroke(); }
    for (let i = 0; i < 1500; i++) {
      const t = i / 1500, [cx, cy, rad] = lobes[Math.floor(rnd() * lobes.length)];
      const a = rnd() * 6.283, r = rad * Math.sqrt(rnd()) * (1.06 - 0.14 * t);
      const x = THREE.MathUtils.clamp(cx + Math.cos(a) * r, 8, 248), y = THREE.MathUtils.clamp(cy + Math.sin(a) * r, 8, 248);
      // Higher sunlit range on upper-right leaves, deeper inner occlusion behind.
      const shade = 0.25 + 0.32 * t + 0.37 * rnd() + 0.12 * (r / rad) + (x - 128) * 0.0007 - (y - 128) * 0.0014;
      ovate(x, y, 4.2 + rnd() * 4.8, 2.6 + rnd() * 3.1, a + (rnd() - 0.5) * 1.1, shade);
    }
    g.restore();
    const leaf = random(734);
    for (let tile = 1; tile <= 3; tile++) {
      g.save();
      g.translate((tile % 2) * 128, Math.floor(tile / 2) * 128);
      const lean = (tile - 2) * 9;
      function stem(x: number, y: number, u: number, v: number, width: number) {
        g.strokeStyle = '#837563'; g.lineWidth = width; g.beginPath();
        g.moveTo(x, y); g.lineTo(u, v); g.stroke();
      }
      stem(64, 125, 64 + lean, 14, 1.7);
      for (let i = 0; i < 15; i++) {
        const t = i / 15, side = i % 2 ? 1 : -1;
        const x = 64 + lean * (.18 + t * .72), y = 105 - t * 80;
        const tipX = x + side * (11 + t * 31) * (.72 + .28 * leaf()), tipY = Math.max(9, y - 18 - leaf() * 18);
        stem(x, y, tipX, tipY, 1.1);
        for (let j = 0; j < 9; j++) {
          const f = j / 9, bx = x + (tipX - x) * f, by = y + (tipY - y) * f;
          const a = Math.atan2(tipY - y, tipX - x) + (j % 2 ? 1 : -1) * (.42 + leaf() * .85);
          const len = 4.1 + leaf() * 4.7, cx = bx + len * Math.cos(a), cy = by + len * Math.sin(a);
          if (cy < 7 || Math.abs(cx - 64) > (126 - cy) * .5 - 3) continue;
          ovate(cx, cy, len, 2.7 + leaf() * 2.8, a, .43 + .29 * leaf() + .22 * f + .1 * t);
        }
      }
      g.restore();
    }
    // FROND (top-right): tapered curved palm leaflets along a central rachis.
    for (let i = 0; i < 58; i++) for (const s of [-1, 1]) {
      const t = i / 58, l = 58 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) ** 0.58;
      const v = Math.round(135 + 100 * rnd() - (s > 0 ? 18 : 0)), bx = 262 + t * 236;
      g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 3.1 * (1 - 0.28 * t); g.beginPath();
      g.moveTo(bx, 128); g.quadraticCurveTo(bx + 12, 128 + s * l * 0.55, bx + 26, 128 + s * l); g.stroke();
    }
    g.fillStyle = '#c8c8c8'; g.fillRect(258, 125, 244, 6);
    // TUFT (bottom-left): curved grass blades with dark root AO rising to bright sunlit tips.
    for (let i = 0; i < 105; i++) {
      const x = 128 + (rnd() - 0.5) * 168, lean = (x - 128) * 0.52 + (rnd() - 0.5) * 68, h = 95 + rnd() * 145;
      const tip = Math.round(168 + 52 * rnd()), base = Math.round(72 + 42 * rnd());
      const grad = g.createLinearGradient(x, 512, x + lean, 512 - h);
      grad.addColorStop(0, `rgb(${base},${base},${base})`);
      grad.addColorStop(0.55, `rgb(${Math.round((base + tip) * 0.52)},${Math.round((base + tip) * 0.52)},${Math.round((base + tip) * 0.52)})`);
      grad.addColorStop(1, `rgb(${tip},${tip},${tip})`);
      g.strokeStyle = grad; g.lineWidth = 2.4 + rnd() * 3.6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, 512); g.quadraticCurveTo(x + lean * 0.22, 512 - h * 0.62, x + lean, 512 - h); g.stroke();
    }
    // BARK (bottom-right): sunlit high-key tropical bark plates, shallow fissures and pale lichen flecks.
    g.save(); g.beginPath(); g.rect(256, 256, 256, 256); g.clip();
    g.fillStyle = 'rgb(188,188,188)'; g.fillRect(256, 256, 256, 256);
    for (let i = 0; i < 105; i++) {
      const x = 256 + rnd() * 256, w = 2.5 + rnd() * 11, v = Math.round(196 + 48 * rnd());
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.beginPath(); g.moveTo(x, 256);
      g.bezierCurveTo(x + 14, 320, x - 13, 430, x + 6, 512);
      g.lineTo(x + w, 512); g.quadraticCurveTo(x - 3, 400, x + w, 256); g.fill();
    }
    for (let i = 0; i < 140; i++) {
      let x = 256 + rnd() * 256, y = 256 + rnd() * 256;
      const len = 26 + rnd() * 130, v = Math.round(92 + 44 * rnd());
      g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1.2 + rnd() * 2.6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 5; s++) { x += (rnd() - 0.5) * 5; y += len / 5; g.lineTo(x, Math.min(512, y)); }
      g.stroke();
    }
    for (let i = 0; i < 85; i++) {
      const v = Math.round(218 + 30 * rnd());
      g.fillStyle = `rgba(${v},${v},${v},0.42)`;
      g.fillRect(256 + rnd() * 240, 256 + rnd() * 252, 5 + rnd() * 16, 2 + rnd() * 4);
    }
    const rootAO = g.createLinearGradient(0, 448, 0, 512);
    rootAO.addColorStop(0, 'rgba(0,0,0,0)'); rootAO.addColorStop(1, 'rgba(0,0,0,0.18)');
    g.fillStyle = rootAO; g.fillRect(256, 448, 256, 64); g.restore();
  }, true);
};

let shared: { material: THREE.Material; shadow: THREE.Material; depth: THREE.MeshDepthMaterial } | undefined;
/** The material of all plants: alpha-tested leaf cards, fissured bark bump, wind sway, dappled shadows and depth material. */
export function foliage(small = false) {
  if (shared) return shared;
  const map = plants(small);
  const windVertex = `
    #ifdef USE_INSTANCING
      // Advect gusts with integrated wind, independent of tree rotation and size.
      mat2 basis = mat2(instanceMatrix[0].xz, instanceMatrix[2].xz);
      vec2 stand = instanceMatrix[3].xz - windTravel;
      vec2 branch = basis * position.xz;
      float height = position.y * instanceMatrix[1].y;
      float crown = smoothstep(1.8, 10.0, height);
      float gust = .82 + .19 * sin(dot(stand, vec2(.21,.44))) + .11 * sin(dot(stand, vec2(-.57,.27)));
      float tips = smoothstep(.25, 3.8, length(branch)) * smoothstep(.1, 2.5, height);
      float rustle = .63 + .24 * sin(dot(stand + branch, vec2(.83,1.47)) + height * .38);
      vec2 push = windXZ * (.043 * crown * crown * gust + .016 * tips * rustle);
      // Invert the orthogonal scaled instance basis. Roots stay fixed in calm air and gusts.
      transformed.xz += (push * basis) / max(vec2(dot(basis[0],basis[0]), dot(basis[1],basis[1])), vec2(.0001));
    #endif`;
  const material = patch(new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide }), {
    colour: `if (vMapUv.x < 0.5 || vMapUv.y > 0.5) diffuseColor.rgb /= max(sampledDiffuseColor.a, 0.1);`,
    uniforms: { windTravel: air.drift, windXZ: air.wind },
    vertexHead: 'uniform vec2 windTravel; uniform vec2 windXZ; varying vec3 vPlantN;',
    vertex: `vPlantN = normalize(inverseTransformDirection(transformedNormal, viewMatrix));\n${windVertex}`,
    head: 'varying vec3 vPlantN;',
  });
  const cut = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    cut(s, r);
    s.fragmentShader = s.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (vMapUv.x > 0.5 && vMapUv.y < 0.5) {
        float b0 = texture2D(map, vMapUv).r;
        float bx = texture2D(map, vMapUv + vec2(0.004, 0.0)).r;
        float by = texture2D(map, vMapUv + vec2(0.0, 0.004)).r;
        vec3 wN = normalize(vPlantN);
        vec3 tX = normalize(cross(vec3(0.0, 1.0, 0.0), wN) + vec3(0.0001, 0.0, 0.0));
        vec3 tY = normalize(cross(wN, tX));
        normal = normalize(normal + mat3(viewMatrix) * ((tX * (b0 - bx) + tY * (b0 - by)) * 2.2));
      }`)
      .replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        float backlight = max(0., -dot(normal, directionalLights[0].direction));
        float topLight = max(0., normalize(vPlantN).y);
        if (vMapUv.y > .5) {
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * vec3(1.15, 1.05, 0.55) * (.17 * backlight);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.06, 0.08, 0.09) * (1.0 - topLight);
        }
      #endif`);
  };
  material.customProgramCacheKey = () => 'foliage-bark-v3';

  // Alpha-tested depth material for dappled real-time shadows when enabled on near trees.
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45, side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { windTravel: air.drift, windXZ: air.wind });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 windTravel; uniform vec2 windXZ;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${windVertex}`);
  };

  // Dappled shadow on the ground: trunk, main branches and irregular leaf clusters with sunlit gaps.
  const blot = painted(128, 256, (g) => {
    const rnd = random(4);
    g.fillStyle = '#000'; g.globalAlpha = 0.78; g.fillRect(61, 130, 6, 126);
    g.lineWidth = 4; g.strokeStyle = '#000';
    for (const dx of [-18, -8, 10, 20]) { g.beginPath(); g.moveTo(64, 148); g.lineTo(64 + dx, 98 + rnd() * 24); g.stroke(); }
    g.globalAlpha = 0.92; g.filter = 'blur(1.2px)';
    const patches = [[64, 78, 34], [40, 64, 24], [88, 66, 25], [46, 102, 22], [82, 100, 22], [64, 48, 22]];
    for (let i = 0; i < 95; i++) {
      const [px, py, pr] = patches[Math.floor(rnd() * patches.length)];
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * pr;
      g.beginPath(); g.ellipse(px + Math.cos(a) * r, py + Math.sin(a) * r, 5 + rnd() * 7, 4 + rnd() * 8, a, 0, 7); g.fill();
    }
    // Punched dappled sunlight pinholes inside the canopy shadow.
    g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.72;
    for (let i = 0; i < 28; i++) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 42;
      g.beginPath(); g.arc(64 + Math.cos(a) * r, 76 + Math.sin(a) * r * 1.15, 2 + rnd() * 3.5, 0, 7); g.fill();
    }
  });
  return shared = { material, shadow: new THREE.MeshBasicMaterial({ map: blot, transparent: true, opacity: 0.44, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -90 }), depth };
}

type Shape = { p: number[]; n: number[]; uv: number[]; c: number[] };
const build = ({ p, n, uv, c }: Shape) => { const g = new THREE.BufferGeometry(); for (const [name, a, k] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['color', c, 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k)); return g; };
/** Adds one square of the picture. `mid` its centre, `u` and `v` half its sides, `normal` for the light. */
function card(s: Shape, [u0, v0]: number[], mid: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, normal: THREE.Vector3, colour: THREE.Color) {
  // Bend light around the leaf cluster, even on a two-triangle card.
  const bend = v0 > 0 ? .16 : 0;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
    s.p.push(mid.x + a * u.x + b * v.x, mid.y + a * u.y + b * v.y, mid.z + a * u.z + b * v.z);
    s.n.push(normal.x + bend * (a * u.x + b * v.x), normal.y + bend * (a * u.y + b * v.y), normal.z + bend * (a * u.z + b * v.z));
    if (v0 > 0 && u0 === 0) s.uv.push(.125 + a * .123, .875 + b * .123);
    else s.uv.push(u0 + (a + 1) * .248 + .002, v0 + (b + 1) * .248 + .002);
    s.c.push(colour.r, colour.g, colour.b);
  }
}
// Each triangle starts on a branch and carries one fork of small leaves.
// Twist the forks around their own growth axes, including the undersides.
function twig(s: Shape, base: THREE.Vector3, axis: THREE.Vector3, width: number,
  spin: number, normal: THREE.Vector3, tint: THREE.Color, tile: number) {
  const tip = base.clone().add(axis);
  const across = new THREE.Vector3(-axis.z, 0, axis.x).normalize()
    .applyAxisAngle(axis.clone().normalize(), spin).multiplyScalar(width);
  const u = .125 + (tile % 2) * .25, v = .75 - Math.floor(tile / 2) * .25;
  for (const side of [0, -1, 1]) {
    const p = side ? tip.clone().addScaledVector(across, side) : base;
    const n = normal.clone().addScaledVector(across, side * .45).normalize();
    const light = side ? 1 + .08 * side : .48;
    s.p.push(p.x, p.y, p.z); s.n.push(n.x, n.y, n.z);
    s.uv.push(u + side * .123, v + (side ? .248 : .002));
    s.c.push(tint.r * light, tint.g * light, tint.b * light);
  }
}

/** Maps cylinder UVs into the BARK quadrant with subtle root AO darkening at the bottom. */
function barked(g: THREE.BufferGeometry, colour: string, rootAO = false) {
  const o = g.index ? g.toNonIndexed() : g, pos = o.getAttribute('position'), uv = o.getAttribute('uv'), n = pos.count;
  const base = new THREE.Color(colour), k = new Float32Array(n * 3), buv = new Float32Array(n * 2);
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { const y = pos.getY(i); if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const span = Math.max(0.1, maxY - minY);
  for (let i = 0; i < n; i++) {
    const shade = rootAO ? 0.78 + 0.22 * Math.min(1, (pos.getY(i) - minY) / (span * 0.28)) : 1.0;
    k[i * 3] = base.r * shade; k[i * 3 + 1] = base.g * shade; k[i * 3 + 2] = base.b * shade;
    const u = uv ? uv.getX(i) : 0.5, v = uv ? uv.getY(i) : 0.5;
    buv[i * 2] = 0.506 + u * 0.488;
    buv[i * 2 + 1] = 0.006 + v * 0.488;
  }
  o.setAttribute('color', new THREE.BufferAttribute(k, 3));
  o.setAttribute('uv', new THREE.BufferAttribute(buv, 2));
  return o;
}

/** Volumetric branching broadleaf trees with sunlit bark and multi-layered alpha-tested foliage sprays. */
export function broadleaf(clumps: number) {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, rnd = random(5), out = new THREE.Vector3(), mid = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), colour = new THREE.Color();
  const near = clumps > 20, parts: THREE.BufferGeometry[] = [], BARK_COL = '#9e8d77', crownCenter = new THREE.Vector3(0, 5.7, 0);
  const addLimb = (from: THREE.Vector3, dir: THREE.Vector3, len: number, rBot: number, rTop: number) => {
    const b = new THREE.CylinderGeometry(rTop, rBot, len, near ? 5 : 4, 1, true);
    b.translate(0, len / 2, 0);
    b.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    b.translate(from.x, from.y, from.z);
    parts.push(barked(b, BARK_COL, false));
    return from.clone().addScaledVector(dir, len);
  };
  if (near) {
    // Near pit trees: sturdy sinuous trunk, organic curved 2-segment limbs & twigs, lush layered foliage wrapping branches.
    const trunk = new THREE.CylinderGeometry(0.16, 0.36, 4.7, 8, 3, true);
    const tp = trunk.getAttribute('position');
    for (let i = 0; i < tp.count; i++) {
      const y = tp.getY(i) + 2.35, t = y / 4.7;
      const flare = y < 0.8 ? 1 + (0.8 - y) * 0.5 : 1;
      tp.setX(i, tp.getX(i) * flare + Math.sin(t * 2.1) * 0.14);
      tp.setZ(i, tp.getZ(i) * flare + Math.cos(t * 1.8) * 0.11);
      tp.setY(i, y - 0.15);
    }
    trunk.computeVertexNormals();
    parts.push(barked(trunk, BARK_COL, true));

    const branchDefs: [number, number, number, number][] = [
      [2.8, 0.15, 0.86, 2.1],
      [3.15, 1.48, 0.78, 1.95],
      [3.45, 2.75, 0.90, 2.15],
      [3.75, 4.05, 0.76, 1.9],
      [4.0, 5.25, 0.84, 2.05],
    ];
    // Continue the trunk into the upper crown instead of suspending it above the fork.
    const leader = addLimb(new THREE.Vector3(.1, 4.35, -.1), new THREE.Vector3(-.12, 1, .07).normalize(), 2.66, .15, .046);
    const lobes: { center: THREE.Vector3; rad: number }[] = [
      { center: leader, rad: 2.4 },
      { center: new THREE.Vector3(0.0, 5.8, 0.0), rad: 2.4 },
    ];
    for (const [sy, yaw, tilt, len1] of branchDefs) {
      const start = new THREE.Vector3(0.06 * Math.cos(yaw), sy, 0.06 * Math.sin(yaw));
      const d1 = new THREE.Vector3(Math.sin(tilt) * Math.cos(yaw), Math.cos(tilt), Math.sin(tilt) * Math.sin(yaw)).normalize();
      const midPt = addLimb(start, d1, len1, 0.13, 0.085);
      // Secondary arching segment reaching outward and slightly upward.
      const d2 = d1.clone().add(new THREE.Vector3(0.25 * Math.cos(yaw + 0.4), 0.35, 0.25 * Math.sin(yaw + 0.4))).normalize();
      const tip = addLimb(midPt, d2, len1 * 0.85, 0.085, 0.042);
      // Smaller side twig fork.
      const dSide = d1.clone().add(new THREE.Vector3(-0.35 * Math.sin(yaw), 0.45, 0.35 * Math.cos(yaw))).normalize();
      const sideTip = addLimb(midPt, dSide, len1 * 0.65, 0.06, 0.032);
      lobes.push({ center: midPt, rad: 1.9 });
      lobes.push({ center: tip, rad: 2.15 });
      lobes.push({ center: sideTip, rad: 1.65 });
    }
    // Short secondary shoots carry sprays at different heights. Use the
    // same triangle allowance as the old fans, but spend it on depth.
    const shoots = Math.ceil(clumps / lobes.length), sunlit = new THREE.Color('#a0ba59');
    for (const { center, rad } of lobes) {
      const phase = rnd() * 6.283;
      for (let i = 0; i < shoots; i++) {
        const a = phase + GOLD * i, rise = .1 + rnd() * .95;
        const dir = new THREE.Vector3(Math.cos(a), rise, Math.sin(a)).normalize();
        const base = center.clone().addScaledVector(dir, rad * (.22 + .24 * rnd()));
        // Taper each small woody stem to the shared origin of its leaves.
        for (const side of [-1, 1, 0]) {
          const p = side ? center : base;
          s.p.push(p.x - side * .028 * dir.z, p.y, p.z + side * .028 * dir.x);
          s.n.push(dir.x, dir.y, dir.z); s.uv.push(.74 + side * .06, side ? .01 : .48);
          s.c.push(.23, .17, .11);
        }
        const tone = rnd();
        for (let j = 0; j < 8; j++) {
          const yaw = a + j * GOLD, h = (j + rnd()) / 8 * 2 - 1;
          const r = Math.sqrt(1 - h * h);
          out.set(r * Math.cos(yaw), h, r * Math.sin(yaw)).addScaledVector(dir, .46).normalize();
          const axis = out.clone().multiplyScalar(rad * (.57 + .28 * rnd()));
          const normal = base.clone().sub(crownCenter).normalize().addScaledVector(out, .87);
          normal.y += .74; normal.normalize();
          const light = THREE.MathUtils.clamp((base.y + axis.y - 3.3) / 5.3, 0, 1);
          colour.set('#47682f').lerp(sunlit, light * light)
            .multiplyScalar(.70 + tone * .23 + rnd() * .28);
          twig(s, base, axis, axis.length() * (.44 + .2 * rnd()), rnd() * Math.PI, normal, colour, 1 + j % 3);
        }
      }
    }
    return mergeGeometries([build(s), ...parts]);
  }
  // World/background trees: compact volumetric multi-lobe dome + barked trunk (keeps 4,600 trees within 650k triangle budget).
  const farLobes: [number, number, number][] = [[0, 6.7, 0], [1.6, 5.4, 0.9], [-1.5, 5.7, -0.8]];
  const total = Math.max(clumps, 10);
  for (let i = 0; i < total; i++) {
    const [lx, ly, lz] = farLobes[i % farLobes.length];
    const y = 1 - ((i + 0.5) / total) * 1.45, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * GOLD;
    out.set(Math.cos(a) * r, y, Math.sin(a) * r);
    const spread = 1.16 + 0.48 * Math.sin(3 * a + i);
    mid.set(lx + out.x * spread, THREE.MathUtils.clamp(ly + out.y * 1.75, 3.2, 9.2), lz + out.z * spread);
    const nrm = mid.clone().sub(crownCenter).normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize();
    u.set(-out.z, rnd() * 0.5 - 0.25, out.x).normalize(); v.crossVectors(out, u).normalize();
    const spin = rnd() * 6.283, w = u.clone(), size = 2.22 + rnd() * 0.56;
    u.multiplyScalar(Math.cos(spin)).addScaledVector(v, Math.sin(spin)); v.multiplyScalar(Math.cos(spin)).addScaledVector(w, -Math.sin(spin));
    card(s, CLUMP, mid, u.multiplyScalar(size), v.multiplyScalar(size * 0.88), nrm, colour.set(['#5f823c', '#749849', '#507234'][i % 3]).multiplyScalar(0.72 + 0.34 * Math.max(0, y) + 0.08 * Math.sin(a * 5)));
  }
  // Two tapered forks support the outlying crown lobes instead of a bare pole.
  parts.push(barked(new THREE.CylinderGeometry(.13, .32, 5.6, 3, 1, true).translate(0, 2.6, 0), BARK_COL, true));
  for (const side of [-1, 1]) {
    const axis = new THREE.Vector3(1.65 * side, 2.1, .85 * side);
    const limb = new THREE.CylinderGeometry(0, .148, axis.length(), 3, 1, true).translate(0, axis.length() / 2, 0);
    limb.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    parts.push(barked(limb.translate(0, 2.7 + .3 * side, 0), BARK_COL));
  }
  return mergeGeometries([build(s), ...parts]);
}
function palm() {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, a = new THREE.Vector3(), b = new THREE.Vector3(), colour = new THREE.Color();
  for (let i = 0; i < 10; i++) {
    const turn = i * GOLD, up = i % 3 === 0 ? 0.8 : i % 3 === 1 ? 0.35 : 0.05, c = Math.cos(turn), d = Math.sin(turn);
    const at = (r: number, y: number, side: number) => new THREE.Vector3(c * r - d * side, y, d * r + c * side);
    const line: [number, number][] = [[0, 8.2], [2.1, 8.2 + up * 1.5], [4.2, 8.2 + up * 1.0 - 2.1]];
    colour.set(i % 2 ? '#7f9e4d' : '#658640');
    for (let k = 0; k < 2; k++) { // graceful 2-segment arch
      const [r, y] = line[k], [r1, y1] = line[k + 1], w = 0.86 * (1 - k * 0.1), q = [at(r, y, -w), at(r1, y1, -w), at(r1, y1, w), at(r, y, w)], t = [[k / 2, 0], [(k + 1) / 2, 0], [(k + 1) / 2, 1], [k / 2, 1]], n = a.set(c * 0.35, 0.9, d * 0.35).normalize();
      for (const j of [0, 1, 2, 0, 2, 3]) { b.copy(q[j]); s.p.push(b.x, b.y, b.z); s.n.push(n.x, n.y, n.z); s.uv.push(FROND[0] + 0.004 + t[j][0] * 0.49, FROND[1] + 0.13 + t[j][1] * 0.24); s.c.push(colour.r, colour.g, colour.b); }
    }
  }
  const stem = new THREE.CylinderGeometry(0.14, 0.29, 8.6, 4, 2, true).translate(0, 4, 0);
  const sp = stem.getAttribute('position');
  for (let i = 0; i < sp.count; i++) sp.setX(i, sp.getX(i) + Math.sin(sp.getY(i) * 0.22) * 0.38);
  stem.computeVertexNormals();
  return mergeGeometries([build(s), barked(stem, '#ad9b82', true)]);
}

/** Plants that only stand beside water, from the same picture: reeds in clumps, bananas and clumps of bamboo that lean over the river. */
export function bankPlants() {
  const fresh = (): Shape => ({ p: [], n: [], uv: [], c: [] }), up = new THREE.Vector3(0, 1, 0), colour = new THREE.Color(), rnd = random(77);
  /** A long leaf in two pieces that arches from `foot`: `wide` is half its width. */
  const leaf = (s: Shape, foot: THREE.Vector3, turn: number, long: number, rise: number, drop: number, wide: number) => {
    const c = Math.cos(turn), d = Math.sin(turn), at = (r: number, y: number, side: number) => new THREE.Vector3(foot.x + c * r - d * side, foot.y + y, foot.z + d * r + c * side), line = [[0, 0], [long * 0.52, rise], [long, rise - drop]], n = new THREE.Vector3(c * 0.3, 0.95, d * 0.3).normalize();
    for (let k = 0; k < 2; k++) {
      const [r, y] = line[k], [r1, y1] = line[k + 1], q = [at(r, y, -wide), at(r1, y1, -wide), at(r1, y1, wide), at(r, y, wide)], t = [[k / 2, 0], [(k + 1) / 2, 0], [(k + 1) / 2, 1], [k / 2, 1]];
      for (const j of [0, 1, 2, 0, 2, 3]) { s.p.push(q[j].x, q[j].y, q[j].z); s.n.push(n.x, n.y, n.z); s.uv.push(FROND[0] + 0.004 + t[j][0] * 0.49, FROND[1] + 0.13 + t[j][1] * 0.24); s.c.push(colour.r, colour.g, colour.b); }
    }
  };
  const reeds = fresh(); for (let i = 0; i < 5; i++) { const a = i * GOLD, r = 0.2 + 0.32 * i * 0.4, high = 0.75 + rnd() * 0.55; colour.set(['#7d8a45', '#8d9250', '#69793a'][i % 3]); card(reeds, TUFT, new THREE.Vector3(Math.cos(a) * r, high * 0.92, Math.sin(a) * r), new THREE.Vector3(Math.cos(a + 1) * 0.85, 0, Math.sin(a + 1) * 0.85), new THREE.Vector3(Math.cos(a) * 0.14, high, Math.sin(a) * 0.14), up, colour); }
  const banana = fresh(), stems: THREE.BufferGeometry[] = []; for (let k = 0; k < 3; k++) { const x = Math.cos(k * 2.1) * 0.75 * (k ? 1 : 0), z = Math.sin(k * 2.1) * 0.8 * (k ? 1 : 0), high = 2.5 - k * 0.55; for (let i = 0; i < 7; i++) { colour.set(i % 2 ? '#86a34a' : '#6d8f3c'); leaf(banana, new THREE.Vector3(x, high, z), i * GOLD + k, 1.9 + rnd() * 0.6, 0.9 + rnd() * 0.5, 0.7 + rnd() * 0.7, 0.62); } stems.push(barked(new THREE.CylinderGeometry(0.1, 0.17, high + 0.4, 4, 1, true).translate(x, high / 2 - 0.1, z), '#93a066')); }
  const bamboo = fresh(), poles: THREE.BufferGeometry[] = []; for (let k = 0; k < 9; k++) { const a = k * GOLD, lean = 0.10 + rnd() * 0.2, high = 7.5 + rnd() * 3, dir = new THREE.Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), foot = new THREE.Vector3(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
    poles.push(barked(new THREE.CylinderGeometry(0.03, 0.06, high, 3, 1, true).translate(0, high / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)).translate(foot.x, 0, foot.z), '#a3a95c'));
    for (let i = 0; i < 9; i++) { const t = 0.38 + (i / 9) * 0.62, base = foot.clone().addScaledVector(dir, high * t), b = a + i * GOLD; colour.set(['#8fa250', '#7b9443', '#a0ab5c'][i % 3]).multiplyScalar(0.8 + 0.3 * t); twig(bamboo, base, new THREE.Vector3(Math.cos(b) * 1.5, 0.35 - t * 0.9, Math.sin(b) * 1.5), 0.85, rnd() * 3, new THREE.Vector3(Math.cos(b) * 0.5, 0.9, Math.sin(b) * 0.5).normalize(), colour, 1 + (i % 3)); } }
  return { reeds: build(reeds), banana: mergeGeometries([build(banana), ...stems]), bamboo: mergeGeometries([build(bamboo), ...poles]) };
}

/** Shadows of trees that stand at x, y, z with a crown of radius `r` and a top at `high` above the ground. */
export function treeShadows(trees: { x: number; y: number; z: number; r: number; high: number }[]) {
  const long = Math.hypot(SUN.x, SUN.z) / SUN.y, mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), foliage().shadow, trees.length), o = new THREE.Object3D();
  o.rotation.y = Math.atan2(SUN.x, SUN.z);
  trees.forEach(({ x, y, z, r, high }, i) => { o.position.set(x, y + 0.16, z); o.scale.set(r * 2.6, 1, high * long + r * 0.5); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.frustumCulled = false; mesh.renderOrder = 2;
  return mesh;
}

export function buildTrees(count: number, gardens: [number, number][], groves: [number, number][], blocked: (x: number, z: number) => boolean) {
  const group = new THREE.Group(), lotsGroup = new THREE.Group(), rnd = random(7), { material } = foliage(), shadows: Parameters<typeof treeShadows>[0] = [];
  const lots = new Map<string, { palm: boolean; matrix: THREE.Matrix4; shade: THREE.Color }[]>(), solidAt = new Map<string, [number, number, number, number][]>();
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3();
  // Reserve part of the existing instance budget for trees in village yards.
  const yards = Math.min(gardens.length, Math.floor(count * .32));
  // The trees along the river come on top of the count, so the airfield keeps its own.
  for (let placed = 0, tries = -groves.length; placed < count && tries < count * 60; tries++) {
    const grove = tries < 0, yard = grove || tries < yards;
    const r = 3400 * (Math.max(0, tries) / (count * 60)) ** 0.5 * (0.6 + 0.4 * rnd()) + 60, a = tries * GOLD;
    const [x, z] = grove ? groves[-1 - tries] : yard ? gardens[tries] : [Math.cos(a) * r, Math.sin(a) * r];
    if (!yard && rnd() > wooded(x, z) ** 1.6 * 0.55 * Math.max(0.12, 1 - r / 3000)) continue;
    const h = groundHeight(x, z);
    if (h < 0.5 || open(x, z) || isWater(x, z) || blocked(x, z)) continue;
    const s = 0.6 + rnd() * 0.7, high = s * (0.85 + rnd() * 0.35), spin = rnd() * 6.283, tall = rnd() < 0.16, light = 0.8 + rnd() * 0.35;
    // The small map has only about 200 palms. Batch them together so the
    // moving fleet and its shadows fit alongside the approach guide.
    const lot = grove ? `river${Math.floor(z / 2200)},${tall && count > 1300}` : tall && count <= 1300 ? 'palms' : `${Math.floor(x / 1700)},${Math.floor(z / 1700)},${tall}`, cell = `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
    if (!lots.has(lot)) lots.set(lot, []); if (!solidAt.has(cell)) solidAt.set(cell, []);
    const palm = tall && !(grove && count <= 1300); // one draw less on phones
    lots.get(lot)!.push({ palm, matrix: new THREE.Matrix4().compose(at.set(x, h - 0.3, z), turn.setFromAxisAngle(up, spin), size.set(s, high, s)), shade: new THREE.Color(light * (0.86 + rnd() * 0.30), light * (0.94 + rnd() * 0.14), light * (0.72 + rnd() * 0.28)) });
    solidAt.get(cell)!.push([x, z, (tall ? 2 : 3) * s, h + (tall ? 8.8 : 8.6) * high]); shadows.push({ x, y: h, z, r: (tall ? 2.6 : 3.8) * s, high: 8.6 * high }); if (!grove) placed++;
  }
  // Index by the same cells as collision detection. Only nearby broadleaf
  // trees can borrow a slot in the single detailed canopy batch.
  type Tree = { mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4; shade: THREE.Color; distance: number };
  const nearby = new Map<string, Tree[]>();
  const shapes = [broadleaf(10), palm()];
  for (const lot of lots.values()) {
    const mesh = new THREE.InstancedMesh(shapes[Number(lot[0].palm)], material, lot.length);
    lot.forEach(({ palm, matrix, shade }, index) => {
      mesh.setMatrixAt(index, matrix); mesh.setColorAt(index, shade);
      if (palm) return;
      const e = matrix.elements, cell = `${Math.round(e[12] / CELL)},${Math.round(e[14] / CELL)}`;
      if (!nearby.has(cell)) nearby.set(cell, []);
      nearby.get(cell)!.push({ mesh, index, matrix, shade, distance: Infinity });
    });
    mesh.computeBoundingSphere(); lotsGroup.add(mesh);
  }
  const limit = count <= 1300 ? 6 : 14;
  const detail = new THREE.InstancedMesh(broadleaf(51).scale(.82, 1.04, .82), material, limit);
  detail.count = 0; detail.visible = false;
  // Over the lower bank and the river a flat shadow would hang in the air. There the baked shade of `light.ts` takes its place.
  const overWater = ({ x, z, high }: (typeof shadows)[0]) => [0, 0.5, 1].some((t) => (riverNear(x - (SUN.x / SUN.y) * high * t, z - (SUN.z / SUN.y) * high * t)?.out ?? 99) < 12);
  group.add(lotsGroup, detail, treeShadows(shadows.filter((s) => !overWater(s))));
  const last = new THREE.Vector3(Infinity, 0, 0), hidden = new THREE.Matrix4().makeTranslation(0, -20000, 0);
  let active: Tree[] = [];
  const selectDetail = (eye: THREE.Vector3) => {
    if (last.distanceToSquared(eye) < 4) return;
    last.copy(eye);
    const i = Math.round(eye.x / CELL), j = Math.round(eye.z / CELL), next: Tree[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cell = nearby.get(`${i + a},${j + b}`);
      if (!cell) continue;
      for (const tree of cell) {
        const e = tree.matrix.elements;
        // Prefer current slots by four metres to avoid flickering at the boundary.
        tree.distance = Math.hypot(eye.x - e[12], eye.y - e[13] - 6 * e[5], eye.z - e[14]) - (active.includes(tree) ? 4 : 0);
        if (tree.distance < 42) next.push(tree);
      }
    }
    next.sort((a, b) => a.distance - b.distance);
    if (next.length > limit) next.length = limit;
    if (next.length === active.length && next.every(t => active.includes(t))) return;
    const replace = ({ mesh, index }: Tree, matrix: THREE.Matrix4) => {
      mesh.setMatrixAt(index, matrix);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    };
    for (const t of active) if (!next.includes(t)) replace(t, t.matrix);
    next.forEach((t, index) => {
      if (!active.includes(t)) replace(t, hidden);
      detail.setMatrixAt(index, t.matrix); detail.setColorAt(index, t.shade);
    });
    active = next;
    detail.count = next.length; detail.visible = detail.count > 0;
    if (detail.visible) {
      detail.instanceMatrix.needsUpdate = detail.instanceColor!.needsUpdate = true;
      detail.computeBoundingSphere();
    }
  };
  /** True inside the crown or trunk of a tree. */
  const hits = (p: THREE.Vector3) => {
    const i = Math.round(p.x / CELL), j = Math.round(p.z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [x, z, r, top] of solidAt.get(`${i + a},${j + b}`) ?? []) if (p.y < top && (p.x - x) ** 2 + (p.z - z) ** 2 < (top - p.y > 6 ? 0.5 : r) ** 2) return true;
    return false;
  };
  /** A tree far away is a dot, and the picture of the ground shows it. `zoom` is 1 for the normal lens. */
  const show = (eye: THREE.Vector3, zoom: number) => {
    selectDetail(eye);
    for (const lot of lotsGroup.children as THREE.InstancedMesh[]) lot.visible = lot.boundingSphere!.distanceToPoint(eye) < 1700 * zoom;
  };
  return { group, hits, show, /** Crowns for the baked light and for the mirror in the river. */ bodies: shadows.map(({ x, z, r, high }) => ({ x, z, w: r * 2, high })) };
}

/** Low tropical shrubs & hedgerow bushes clustered along pit treeline, fence, village edges and field banks (1 InstancedMesh). */
export function buildBushes(count: number, bare: (x: number, z: number) => boolean) {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, colour = new THREE.Color(), rnd = random(31);
  for (let i = 0; i < 30; i++) {
    const a = i * GOLD, r = .46 + rnd() * .72;
    const axis = new THREE.Vector3(Math.cos(a) * r, 1.45 - .84 * r + rnd() * .38, Math.sin(a) * r);
    const base = new THREE.Vector3(axis.x * .14, .1 + .14 * rnd(), axis.z * .14);
    colour.set(['#4c6e32', '#5b7f3a', '#698e43', '#42612c'][i % 4]);
    twig(s, base, axis, .62, rnd() * Math.PI, axis.clone().normalize(), colour, 1 + i % 3);
  }
  const mesh = new THREE.InstancedMesh(build(s), foliage().material, count), o = new THREE.Object3D(), tint = new THREE.Color();
  let placed = 0;
  const put = (x: number, z: number, sc: number, sy: number) => {
    if (placed >= count || bare(x, z) || isWater(x, z) || Math.hypot(x - 11, z - 14) < 6.5) return;
    const h = groundHeight(x, z); if (h < 0.4) return;
    o.position.set(x, h - 0.12, z); o.rotation.set(0, rnd() * 6.283, 0); o.scale.set(sc, sy, sc); o.updateMatrix();
    mesh.setMatrixAt(placed, o.matrix);
    tint.setRGB(0.86 + rnd() * 0.26, 0.90 + rnd() * 0.18, 0.72 + rnd() * 0.24);
    mesh.setColorAt(placed, tint);
    placed++;
  };
  // Dense natural shrubbery under the east pit treeline & perimeter fence to break up flat ground.
  for (let i = 0; i < Math.floor(count * 0.28); i++) {
    const x = 44 + rnd() * 14.5, z = -66 + rnd() * 126;
    put(x, z, 0.85 + rnd() * 1.15, 0.8 + rnd() * 0.95);
  }
  // Scattered shrubs around village edges, field banks & wooded borders.
  for (let tries = 0; placed < count && tries < count * 20; tries++) {
    const r = 1200 * Math.sqrt(tries / (count * 20)) + 45, a = tries * GOLD;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (open(x, z) || wooded(x, z) < 0.12) continue;
    put(x, z, 0.9 + rnd() * 1.35, 0.85 + rnd() * 1.0);
  }
  mesh.count = placed;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Tufts of grass that stay around the camera: each one moves to the other side when it falls out of reach. They take the colour of the ground. */
export function buildGrass(ground: THREE.Texture, count: number, reach: number, bare: (x: number, z: number) => boolean) {
  const s: Shape = { p: [], n: [], uv: [], c: [] }, up = new THREE.Vector3(0, 1, 0), white = new THREE.Color(1, 1, 1);
  for (const a of [0, 1.9]) card(s, TUFT, new THREE.Vector3(0, 0.075, 0), new THREE.Vector3(Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32), new THREE.Vector3(0, 0.095, 0), up, white);
  const base = foliage().material as THREE.MeshLambertMaterial, material = patch(new THREE.MeshLambertMaterial({ map: base.map, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide }), {
    colour: 'diffuseColor.rgb = vSoil * vTint * (0.48 + 0.64 * diffuseColor.r / max(sampledDiffuseColor.a, 0.1));', head: 'varying vec3 vSoil; varying vec3 vTint;',
    uniforms: { soil: { value: ground }, windTravel: air.drift, windXZ: air.wind }, vertexHead: 'uniform sampler2D soil; uniform vec2 windTravel; uniform vec2 windXZ; varying vec3 vSoil; varying vec3 vTint;',
    vertex: `vec4 foot = instanceMatrix[3]; vec2 spot = ${MAP_UV('foot.xz')}; vSoil = texture2D(soil, vec2(spot.x, 1.0 - spot.y)).rgb;
      #ifdef USE_INSTANCING_COLOR
        vTint = instanceColor;
      #else
        vTint = vec3(1.0);
      #endif
      transformed *= 1.0 - smoothstep(0.52, 1.0, distance(foot.xyz, cameraPosition) / ${reach.toFixed(1)});
      float gust = .65 + .25 * sin(dot(foot.xz - windTravel, vec2(.83,1.47)));
      mat2 basis = mat2(instanceMatrix[0].xz, instanceMatrix[2].xz);
      vec2 localWind = (windXZ * gust * basis) / max(vec2(.001), vec2(dot(basis[0],basis[0]), dot(basis[1],basis[1])));
      transformed.xz += localWind * 0.06 * max(0.0, position.y);`,
  });
  const cut = material.onBeforeCompile; material.onBeforeCompile = (sh, r) => { cut(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
  const mesh = new THREE.InstancedMesh(build(s), material, count), rnd = random(9), tint = new THREE.Color(), spots = Array.from({ length: count }, (_, k) => {
    const sx = 0.72 + rnd() * 0.68, sy = 0.5 + rnd() * 1.03, warm = rnd();
    tint.setRGB(0.86 + warm * 0.26, 0.90 + rnd() * 0.20, 0.72 + (1 - warm) * 0.28);
    mesh.setColorAt(k, tint);
    return { x: rnd() * 2 * reach, z: rnd() * 2 * reach, i: NaN, j: NaN, sx, sy, leanX: (rnd() - 0.5) * 0.22, leanZ: (rnd() - 0.5) * 0.22, turn: rnd() * 6.283 };
  }), o = new THREE.Object3D();
  // Tufts wrap around the viewer but never change their rotation or scale.
  // Cache the basis and only write translations on a camera jump.
  spots.forEach((t, k) => {
    o.rotation.set(t.leanX, t.turn, t.leanZ);
    o.scale.set(t.sx, t.sy, t.sx);
    o.updateMatrix(); mesh.setMatrixAt(k, o.matrix);
  });
  const matrices = mesh.instanceMatrix.array, basis = matrices.slice();
  let lastX = Infinity, lastZ = Infinity;
  mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return {
    mesh,
    update(eye: THREE.Vector3) {
      mesh.visible = eye.y - groundHeight(eye.x, eye.z) < reach; if (!mesh.visible) return;
      if (Math.abs(eye.x - lastX) < .25 && Math.abs(eye.z - lastZ) < .25) return;
      lastX = eye.x; lastZ = eye.z;
      let moved = false;
      for (let k = 0; k < count; k++) {
        const t = spots[k], i = Math.round((eye.x - t.x) / (2 * reach)), j = Math.round((eye.z - t.z) / (2 * reach));
        if (i === t.i && j === t.j) continue;
        t.i = i; t.j = j; moved = true;
        const x = t.x + i * 2 * reach, z = t.z + j * 2 * reach, y = groundHeight(x, z), offset = k * 16;
        if (y < .3 || isWater(x, z) || bare(x, z)) matrices.fill(0, offset, offset + 12);
        else if (!matrices[offset + 5]) {
          for (let m = offset; m < offset + 12; m++) matrices[m] = basis[m];
        }
        matrices[offset + 12] = x; matrices[offset + 13] = y - .03; matrices[offset + 14] = z;
      }
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
