import * as THREE from 'three';
import { buildHouses, buildPoles, buildRoads } from './built';
import { buildBushes, buildGrass, buildTrees, foliage } from './plants';
import { SKY, SUNLIGHT } from './atmosphere';
import { SUN, air, mineralTile, painted, patch, random } from './shading';
import { CELL, CELLS, HALF, coverMap, gridAt, gridHeight, groundHeight } from './terrain';
import { trafficShadows } from './traffic-shadows';
import { buildTraffic, buildTrain } from './traffic';

const CHUNK = 40; // cells

export interface MapFiles { ground: THREE.Texture; buildings: Int16Array; features: { roads: number[][]; skyline: number[][] } }

/** Soft noise that repeats without a seam: for clouds, grass from above and ripples. */
function noisePicture(size: number, cells: number, octaves: number) {
  const out = new Float32Array(size * size), rnd = random(17), smooth = (t: number) => t * t * (3 - 2 * t);
  for (let o = 0, n = cells, amp = 0.5; o < octaves; o++, n *= 2, amp *= 0.55) {
    const grid = Float32Array.from({ length: n * n }, rnd);
    for (let y = 0; y < size; y++) { const v = (y / size) * n, j = Math.floor(v), fv = smooth(v - j), r0 = j * n, r1 = ((j + 1) % n) * n; for (let x = 0; x < size; x++) { const u = (x / size) * n, i = Math.floor(u), fu = smooth(u - i), i1 = (i + 1) % n, top = grid[r0 + i] + (grid[r0 + i1] - grid[r0 + i]) * fu, low = grid[r1 + i] + (grid[r1 + i1] - grid[r1 + i]) * fu; out[y * size + x] += (top + (low - top) * fv - 0.5) * amp; } }
  }
  const data = Uint8Array.from(out, (v) => Math.min(255, Math.max(0, (v * 1.5 + 0.5) * 255))), map = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = 4; map.needsUpdate = true;
  return map;
}

const PLOTS = 620; // metres covered by one picture of plots
/** Fields and their banks, split again and again as heirs do. Red: brightness, green: ripeness, blue: banks. */
const plotPicture = (small: boolean) => painted(small ? 1024 : 2048, small ? 1024 : 2048, (g) => {
  const rnd = random(23), k = g.canvas.width / PLOTS; g.scale(k, k);
  const split = (x: number, y: number, w: number, h: number) => {
    const long = Math.max(w, h), short = Math.min(w, h);
    if (long > 95 || (long > 42 && rnd() < 0.78) || short > 46) { const t = 0.36 + rnd() * 0.28; if (w > h * (0.75 + rnd() * 0.5)) { split(x, y, w * t, h); split(x + w * t, y, w * (1 - t), h); } else { split(x, y, w, h * t); split(x, y + h * t, w, h * (1 - t)); } return; }
    const tone = 88 + rnd() * 82, ripe = rnd() < 0.24 ? 130 + rnd() * 110 : rnd() * 70; g.fillStyle = `rgb(${tone},${ripe},0)`; g.fillRect(x, y, w, h);
    if (rnd() < 0.66) { const across = rnd() < 0.5, gap = 1.3 + rnd() * 0.9; g.strokeStyle = `rgba(${rnd() < 0.5 ? 60 : 185},${ripe},0,0.4)`; g.lineWidth = gap * 0.42; g.beginPath(); for (let d = gap; d < (across ? h : w) - 1; d += gap) { if (across) { g.moveTo(x + 1, y + d); g.lineTo(x + w - 1, y + d); } else { g.moveTo(x + d, y + 1); g.lineTo(x + d, y + h - 1); } } g.stroke(); }
    g.strokeStyle = 'rgb(112,60,255)'; g.lineWidth = 0.7 + rnd() * 1.1; g.strokeRect(x, y, w, h);
  };
  split(0, 0, PLOTS, PLOTS);
}, true);

// A seamless four-metre patch of cut stems, leaf litter and their contact shadows.
// Mipmaps integrate the fine blades into a neutral tone on a fast fly-by.
function stubble(small: boolean) {
  const size = small ? 256 : 512;
  const map = painted(size, size, g => {
    const rnd = random(217);
    g.scale(size / 512, size / 512);
    g.fillStyle = '#787878'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 14500; i++) {
      const x = rnd() * 512, y = rnd() * 512, angle = rnd() * 6.28 + Math.sin(y * .04);
      const length = 2 + rnd() * 10, dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
      const v = Math.floor(83 + rnd() * 152);
      g.lineWidth = .55 + rnd() * 1.25;
      for (const u of [x, x + (x < 256 ? 512 : -512)]) {
        if (u < -18 || u > 530) continue;
        for (const t of [y, y + (y < 256 ? 512 : -512)]) {
          if (t < -18 || t > 530) continue;
          for (const off of [-1.5, 0]) {
            g.strokeStyle = off ? 'rgba(20,20,20,.37)' : `rgb(${v},${v},${v})`;
            g.beginPath(); g.moveTo(u + off, t); g.lineTo(u + dx + off, t + dy); g.stroke();
          }
        }
      }
    }
    // Store signed slopes in the spare channels. The colour fetch now also
    // supplies the ground normal, including its distance-filtered mip levels.
    const image = g.getImageData(0, 0, size, size), data = image.data;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i + 1] = 128 + (data[i] - data[(y * size + (x + 2) % size) * 4]) * .65;
      data[i + 2] = 128 + (data[i] - data[(((y + size - 2) % size) * size + x) * 4]) * .65;
    }
    g.putImageData(image, 0, 0);
  }, true);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

function buildTerrain(ground: THREE.Texture, small: boolean, noise: THREE.Texture) {
  const group = new THREE.Group(), { data, size } = coverMap(), cover = new THREE.DataTexture(data, size, size, THREE.RGFormat), plots = plotPicture(small);
  cover.minFilter = cover.magFilter = THREE.LinearFilter; cover.needsUpdate = true; plots.wrapS = plots.wrapT = THREE.RepeatWrapping; plots.anisotropy = 8;
  // One pixel of the satellite picture is 10 m. Plots, banks and tufts add what it cannot show; near the ground they also show the speed.
  const material = patch(new THREE.MeshLambertMaterial({ map: ground }), {
    uniforms: { aggregate: { value: mineralTile() }, stems: { value: stubble(small) }, coverMap: { value: cover }, plotMap: { value: plots }, noiseMap: { value: noise }, drift: air.drift, ...SKY.uniforms },
    vertexHead: `varying vec3 vWorldN;`,
    vertex: `vWorldN = normalize(mat3(modelMatrix) * objectNormal);`,
    head: `uniform sampler2D aggregate, stems, coverMap, plotMap, noiseMap; uniform vec2 drift; varying vec3 vWorldN; ${SKY.glsl}`,
    colour: `
    vec2 at = vWorld.xz; float broad = texture2D(noiseMap, at / 410.0).r, middle = texture2D(noiseMap, at / 67.0).r, fine = texture2D(noiseMap, mat2(0.8, 0.6, -0.6, 0.8) * at / 11.0).r * 0.6 + texture2D(noiseMap, mat2(0.28, 0.96, -0.96, 0.28) * at / 29.0).r * 0.4;
    vec2 bend = vec2(textureLod(noiseMap, at / 4100.0, 5.0).r, textureLod(noiseMap, at.yx / 4700.0 + 0.3, 5.0).r) - 0.5; // so smooth that plots stay plots
    vec2 cover = texture2D(coverMap, (at + (vec2(broad, middle) - 0.5) * 16.0) / ${(2 * HALF).toFixed(1)} + 0.5).rg; float wet = smoothstep(0.42, 0.58, cover.r);
    // None on the airfield, in villages and on water.
    vec2 field = abs(at - vec2(0.0, 480.0)); float farm = (1.0 - smoothstep(0.3, 0.7, cover.g)) * smoothstep(0.0, 14.0, max(field.x - 75.0, field.y - 640.0));
    vec3 plot = texture2D(plotMap, (at + bend * 420.0) / ${PLOTS}.0).rgb; float grey = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    float tuft = texture2D(noiseMap, mat2(0.6, 0.8, -0.8, 0.6) * at / 2.3).r;
    float grit = texture2D(noiseMap, mat2(0.92, -0.39, 0.39, 0.92) * at / 0.85).r;
    vec3 soil = mix(vec3(grey), diffuseColor.rgb, 0.86), land = soil * (0.50 + 0.36 * middle + 0.28 * fine + 0.18 * tuft + 0.05 * grit);
    vec3 blades = texture2D(stems, at * .25 + .16 * vec2(fine, middle)).rgb;
    vec2 stones = texture2D(aggregate, at / 2.4).rg - vec2(.50,.46);
    float patches = texture2D(noiseMap, at / 5.7 + .08 * vec2(tuft, middle)).r;
    float exposed = smoothstep(.54, .73, .54 * patches + .32 * fine + .14 * grit);
    float straw = smoothstep(0.52, 0.81, 0.42 * middle + 0.32 * fine + 0.26 * tuft);
    land *= mix(vec3(0.86, 1.02, 0.88), vec3(1.42, 1.08, 0.68), straw);
    land *= 1.0 + (blades.r - 0.49) * 1.05 + 0.33 * (tuft - 0.5) + .52 * (patches - .5);
    land = mix(land, vec3(.188,.132,.074) * (.9 + stones.g + .45 * stones.r), exposed * .68);
    // Variation at the scale of a field, then soft mowed grass stripes beside the runway.
    land *= mix(vec3(0.76, 0.85, 0.78), vec3(1.26, 1.13, 0.92), broad);
    float verge = (1.0 - smoothstep(6.0, 28.0, abs(at.x))) * (1.0 - smoothstep(74.0, 120.0, abs(at.y)));
    land *= 1.0 + verge * (0.12 * sin(2.4 * at.x + middle * 0.4) + 0.18 * (fine - 0.5));
    // Subtle dirt & gravel splatting hugging strip shoulders, pit apron, and steeper slopes.
    float stripEdge = (1.0 - smoothstep(4.6, 7.0 + 1.5 * middle, abs(at.x))) * (1.0 - smoothstep(72.0, 77.0, abs(at.y)));
    float pitZone = (1.0 - smoothstep(10.0, 28.0, length(at - vec2(32.0, -4.0)))) * smoothstep(0.4, 0.78, fine + 0.25 * broad - 0.1);
    float slopeMask = (1.0 - smoothstep(0.86, 0.975, abs(vWorldN.y))) * (1.0 - wet);
    vec3 gravel = vec3(0.28, 0.26, 0.19) * (0.66 + 0.46 * fine + 0.19 * grit + 1.2 * stones.g);
    vec3 dryEarth = vec3(0.24, 0.22, 0.15) * (0.72 + 0.34 * tuft + 0.18 * grit + stones.g);
    land = mix(land, gravel, clamp(stripEdge * (0.22 + 0.32 * fine + .34 * (patches - .5)) + slopeMask * 0.55, 0.0, 0.42));
    land = mix(land, dryEarth, clamp(pitZone * 0.26, 0.0, 0.26));
    // Richer agricultural plot variety and crisper irrigation bunds/ditches.
    vec3 crop = land * (0.22 + 1.58 * plot.r); crop = mix(crop, crop.g * vec3(1.36, 1.14, 0.48), 0.78 * plot.g); crop = mix(crop, land * vec3(0.84, 0.76, 0.58), 0.94 * plot.b);
    // Narrow shaded channel and raised dry bank follow each paddy.
    float bund = smoothstep(0.2, 0.85, plot.b);
    crop *= 1.0 - 0.38 * (1.0 - abs(2.0 * bund - 1.0));
    crop = mix(crop, vec3(0.185, 0.154, 0.081) * (0.65 + 0.72 * fine), bund * 0.63);
    vec3 way = normalize(vWorld - cameraPosition);
    vec3 meadow = mix(land, crop, farm) + vec3(1.0, 0.92, 0.72) * 0.034 * pow(max(0.0001, dot(reflect(way, vec3(0.0, 1.0, 0.0)), sunWay)), 48.0);
    diffuseColor.rgb = meadow;
    // Skip reflection, bank and ripple shading on dry ground.
    if (wet > 0.0) {
      // Fish ponds: larger basins with earth banks, brown-green water and the sky in it.
      float bank = texture2D(plotMap, (at + bend * 420.0) / ${(PLOTS * 2.6).toFixed(1)} + 0.37).b, ripple = texture2D(noiseMap, (at - drift * 0.22) / vec2(14.0, 7.0)).r + texture2D(noiseMap, (at - drift * 0.09) / vec2(5.3, 2.7)).r - 1.0;
      float mirror = 0.05 + 0.95 * pow(1.0 - min(1.0, abs(way.y) + 0.05 * abs(ripple)), 4.0); vec3 pond = mix(vec3(0.115, 0.13, 0.085) * (0.8 + 0.5 * broad), min(skyAt(normalize(reflect(way, vec3(0.0, 1.0, 0.0)) + vec3(ripple * 0.05, 0.0, ripple * 0.04))), 1.4) / 0.55, mirror); // the light on the pond is taken out again
      vec3 up = normalize(vec3(ripple * 0.09, 1.0, ripple * 0.07)); pond += vec3(1.0, 0.88, 0.62) * 1.35 * pow(max(0.0001, dot(reflect(way, up), sunWay)), 420.0);
      // Shallow margins, damp bank toes and a dry earthen crest.
      pond *= 1.0 - 0.34 * smoothstep(0.08, 0.38, bank);
      vec3 levee = land * mix(vec3(0.64, 0.57, 0.39), vec3(1.36, 1.08, 0.76), smoothstep(0.44, 0.86, bank));
      pond = mix(pond, levee, smoothstep(0.28, 0.53, bank));
      diffuseColor.rgb = mix(meadow, pond, wet);
    }`.replaceAll('sunWay', `vec3(${SUN.toArray().map((v) => v.toFixed(4)).join()})`) });
  // Directional micro-normal relief fading smoothly with distance so low sun catches soil, grass, and gravel.
  const terrainPatch = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    terrainPatch(s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    {
      float distCam = length(vWorld - cameraPosition);
      float bumpFade = (1.0 - smoothstep(24.0, 120.0, distCam)) * (1.0 - wet);
      if (bumpFade > 0.005) {
        vec2 relief = (blades.gb - vec2(128.0 / 255.0)) * 0.43;
        vec3 wSlope = vec3(relief.x, 0.0, relief.y) * bumpFade;
        normal = normalize(normal + mat3(viewMatrix) * wSlope);
      }
    }`);
  };
  material.customProgramCacheKey = () => 'terrain-splat-v2';
  for (let cj = 0; cj < CELLS; cj += CHUNK) for (let ci = 0; ci < CELLS; ci += CHUNK) {
    const n = CHUNK + 1, position = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), index: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = ci + i, b = cj + j, p = j * n + i;
      position.set([gridAt(a), gridHeight(a, b), gridAt(b)], p * 3); uv.set([a / CELLS, 1 - b / CELLS], p * 2);
      if (i < CHUNK && j < CHUNK && Math.max(gridHeight(a, b), gridHeight(a + 1, b), gridHeight(a, b + 1), gridHeight(a + 1, b + 1)) > -3.5) index.push(p, p + n + 1, p + 1, p, p + n, p + n + 1); // split as in groundHeight
    }
    if (!index.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(index); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material); mesh.receiveShadow = true; group.add(mesh);
  }
  // Land goes on outside the map, except over the Madura Strait in the north-east.
  const beyond = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[-11000, -11000], [-11000, 7000], [1500, 7000], [2600, 4700], [4600, -1600], [11000, -4500], [11000, -11000]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#718162' }));
  beyond.position.y = 0.5; group.add(beyond);
  return group;
}

/** The volcanoes south of Pasuruan (Penanggungan, Arjuno, Bromo, Semeru) as they stand on the horizon. */
function buildSkyline(layers: number[][]) {
  const group = new THREE.Group(), tints = ['#4f6f80', '#5b7b8e', '#6f8ea1'].map((c) => new THREE.Color(c)), material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.forceSinglePass = true;
  const position: number[] = [], colour: number[] = [], index: number[] = [];
  layers.forEach((angles, layer) => {
    const n = angles.length, r = 7600 + layer * 350, base = position.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, top = angles[i % n];
      for (const [y, blend] of [[-900, 0], [0, 0.1], [top * r, Math.min(1, 0.4 + top * 12)]]) { position.push(Math.sin(a) * r, y, -Math.cos(a) * r); colour.push(...tints[layer].toArray(), blend * [0.85, 0.66, 0.46][layer]); }
      if (i < n) for (const k of [0, 1]) { const p = base + i * 3 + k; index.push(p, p + 1, p + 3, p + 1, p + 4, p + 3); }
    }
  });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 4)); geo.setIndex(index); // the feet are lost in the haze
  const mesh = new THREE.Mesh(geo, material); mesh.frustumCulled = false; group.add(mesh);
  return { group, material };
}

/** The strait: brown and shallow along the mangroves, darker outside. */
function buildSea() {
  const n = CELLS + 1, depth = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) depth[j * n + i] = THREE.MathUtils.clamp((gridHeight(i, j) + 4) / 8, 0, 1) * 255;
  const map = new THREE.DataTexture(depth, n, n, THREE.RedFormat); map.minFilter = map.magFilter = THREE.LinearFilter; map.unpackAlignment = 1; map.needsUpdate = true;
  const material = patch(new THREE.MeshLambertMaterial({ transparent: true }), {
    uniforms: { seaBed: { value: map }, seaTime: air.time, ...SKY.uniforms }, head: `uniform sampler2D seaBed; uniform float seaTime; ${SKY.glsl}`, colour: `
    vec2 cell = (vWorld.xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)};
    float deep = -mix(-4.0, 4.0, texture2D(seaBed, (cell + 0.5) / ${n.toFixed(1)}).r);
    float size = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
    float swell = noise2(vWorld.xz * vec2(0.022, 0.035) + seaTime * vec2(0.05, 0.09)) - 0.5, chop = noise2(vWorld.xz * vec2(0.16, 0.27) + seaTime * vec2(-0.22, 0.31)) - 0.5;
    float ripple = noise2(vWorld.xz * vec2(0.9, 1.5) + seaTime * vec2(0.5, -0.7)) - 0.5; // close to the water this shows the speed
    float wave = swell * (1.0 - smoothstep(12.0, 40.0, size)) + chop * 0.8 * (1.0 - smoothstep(1.5, 5.0, size)) + ripple * 0.7 * (1.0 - smoothstep(0.2, 0.7, size));
    diffuseColor.rgb = mix(vec3(0.30, 0.33, 0.25), vec3(0.09, 0.25, 0.31), smoothstep(1.5, 4.0, deep)) * (1.0 + 0.28 * wave);
    vec3 way = normalize(vWorld - cameraPosition); float mirror = 0.03 + 0.97 * pow(1.0 - min(1.0, abs(way.y) + 0.12), 5.0); diffuseColor.rgb = mix(diffuseColor.rgb, min(skyAt(reflect(way, normalize(vec3(wave * 0.12, 1.0, wave * 0.1)))), 1.6) / 0.55, mirror);
    diffuseColor.a = smoothstep(-0.5, 1.5, deep);` });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(11000, 48).rotateX(-Math.PI / 2), material); sea.renderOrder = 1; sea.receiveShadow = true;
  return sea;
}

function buildSky(noise: THREE.Texture) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...SKY.uniforms, sun: { value: SUN }, light: { value: SUNLIGHT }, noiseMap: { value: noise }, seconds: air.time, mist: air.mist },
    vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
    fragmentShader: `varying vec3 vWay; uniform vec3 sun, light; uniform sampler2D noiseMap; uniform float seconds, mist; ${SKY.glsl}
      float cloud(vec2 p) { return texture2D(noiseMap, p).r * 0.62 + texture2D(noiseMap, p * 2.9 + 0.4).r * 0.27 + texture2D(noiseMap, p * 9.0).r * 0.11; }
      void main() {
        vec3 way = normalize(vWay); float up = max(way.y, 0.0), near = max(dot(way, sun), 0.0);
        vec3 c = skyAt(way) + light * 6.0 * smoothstep(0.99985, 0.99995, near);
        // Fair-weather clouds on a flat layer; the side toward the sun is brighter.
        vec2 p = way.xz / (up + 0.09) * 0.075 + seconds * 0.00012; float d = cloud(p), thick = smoothstep(0.57, 0.74, d), lit = clamp(0.72 + 3.2 * (d - cloud(p + sun.xz * 0.012)), 0.0, 1.0);
        c = mix(c, mix(vec3(0.42, 0.50, 0.62), light * 1.24, lit) * (0.9 + 1.1 * pow(near, 12.0) * (1.0 - 0.6 * thick)), thick * 0.9 * smoothstep(0.03, 0.2, up));
        c = mix(c, vec3(0.66, 0.74, 0.78), mist * (1.0 - smoothstep(0.1, 0.9, up)));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 20), material); sky.renderOrder = 0.5; sky.frustumCulled = false; // behind everything, and after the solid things, so nothing is painted twice
  return sky;
}

export function buildWorld(renderer: THREE.WebGLRenderer, small: boolean, files: MapFiles, bare: (x: number, z: number) => boolean) {
  foliage(small);
  const noise = noisePicture(small ? 256 : 512, 8, 5), scene = new THREE.Scene(), sky = buildSky(noise), sea = buildSea(), houses = buildHouses(files.buildings, small ? 2500 : 9000), skyline = buildSkyline(files.features.skyline), roads = buildRoads(files.features.roads);
  const traffic = buildTraffic(files.features.roads), train = buildTrain(files.features.roads);
  const shadows = trafficShadows(traffic.mesh.count + train.capacity);
  const foot = new THREE.Vector3();
  const trees = buildTrees(small ? 1300 : 4600, houses.gardens, (x, z) =>
    roads.paved(x, z, 3.8) || houses.hits(foot.set(x, groundHeight(x, z), z), 4) || bare(x, z));
  const grass = buildGrass(files.ground, small ? 1800 : 7000, small ? 20 : 30, (x, z) => bare(x, z) || roads.paved(x, z)), fog = scene.fog = new THREE.FogExp2(0, 0); // only switches the haze on; its density carries the mist
  const bushes = buildBushes(small ? 160 : 420, (x, z) => bare(x, z) || roads.paved(x, z, 2)), poles = buildPoles(roads.poles, houses.hits);
  // Image-based light: sky above and graduated ground bounce below replace a duplicate HemisphereLight.
  const bounce = (inner: string, outer: string) => painted(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, inner); grad.addColorStop(1, outer);
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  });
  const landMat = new THREE.MeshBasicMaterial({ map: bounce('#53593a', '#70848a'), fog: false });
  const land = new THREE.Mesh(new THREE.CircleGeometry(8000, 24).rotateX(-Math.PI / 2).translate(0, -300, 0), landMat), reflected = new THREE.Scene(); reflected.add(sky, land);
  const light = new THREE.PMREMGenerator(renderer), open = light.fromScene(reflected, 0.03, 1, 10000).texture;
  landMat.map = bounce('#989ca3', '#7f8ea0'); landMat.needsUpdate = true;
  const roofed = light.fromScene(reflected, 0.03, 1, 10000).texture; // in the hangar a pale concrete floor bounces neutral light

  // The shadow box follows the aircraft along the light, so its shadow shows on the ground from any height.
  const sun = new THREE.DirectionalLight(SUNLIGHT, 5.2);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 512 : 1024); sun.shadow.radius = small ? 1.5 : 2.4; sun.shadow.normalBias = 0.015; sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1 });
  const terrain = buildTerrain(files.ground, small, noise);
  const exterior = new THREE.Group();
  exterior.add(skyline.group, terrain, roads.mesh, houses.group, poles, traffic.mesh, train.group, shadows.mesh, sea, trees.group, bushes, grass.mesh);
  scene.add(sky, exterior, sun, sun.target);
  // Three has updated the active camera here, including the GCS feed.
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    if (camera.layers.test(houses.group.layers) && exterior.visible && houses.group.visible) houses.cull(camera);
  };

  return {
    exterior,
    // The inset does not need individual blades of grass.
    monitor: [sky, terrain, roads.mesh, sea, bushes, sun],
    scene, sun, /** Daylight in the open, or through the cloth of the hangar. */ shine(indoors: boolean) { scene.environment = indoors ? roofed : open; scene.environmentIntensity = indoors ? 1.85 : 1.12; }, blocked: (p: THREE.Vector3) => trees.hits(p) || houses.hits(p),
    /** `mist` from 0 to 1 closes the view at the edge of the map; `zoom` is above 1 for a long lens. */
    update(dt: number, eye: THREE.Vector3, craft: THREE.Vector3, wind?: THREE.Vector3, mist = 0, zoom = 1) {
      air.time.value += dt; air.wind.value.set(wind?.x ?? 0, wind?.z ?? 0);
      air.drift.value.addScaledVector(air.wind.value, dt);
      air.mist.value = mist; fog.density = mist; skyline.material.opacity = Math.max(0, 1 - 1.4 * mist);
      shadows.begin();
      traffic.update(air.time.value, eye, shadows, small ? Math.min(1300, 850 * zoom) : 1300);
      train.update(air.time.value, eye, shadows);
      shadows.end();
      trees.show(eye, zoom); grass.update(eye);
      sky.position.copy(eye); skyline.group.position.set(eye.x, eye.y * 0.7, eye.z); sea.position.set(eye.x, 0, eye.z);
      sun.target.position.copy(craft); sun.position.copy(craft).addScaledVector(SUN, 20);
      const far = Math.min(1600, 50 + (craft.y - Math.max(0, groundHeight(craft.x, craft.z)) + 60) / SUN.y);
      if (Math.abs(sun.shadow.camera.far - far) > 5) { sun.shadow.camera.far = far; sun.shadow.camera.updateProjectionMatrix(); }
    },
  };
}
export type World = ReturnType<typeof buildWorld>;
