import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadAircraft } from '../aircraft/aircraft';
import { Bay } from '../aircraft/bay';
import { HOUSING } from '../aircraft/gimbal';
import { approach, mix, servos } from '../flight/mixer';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DEG = Math.PI / 180;
const HEIGHT = 1.25; // of the centre of gravity above the floor, metres
const LENS_FOV = 62; // vertical, of the 16:9 gimbal picture
const TARGET = [0, HEIGHT, 0.1] as const;

// Camera places: direction from the aircraft and the width that has to fit, metres.
const VIEWS: [string, [number, number, number], number, [number, number, number]?][] = [
  ['Samping', [-0.78, 0.5, -0.95], 2.35],
  ['Hidung', [-0.55, -0.02, -1], 0.62, [0, HEIGHT - 0.04, -0.38]],
  ['Perut', [0.42, -0.74, -0.42], 0.95, [0, HEIGHT - 0.06, 0]],
  ['Ekor', [-0.2, 0.5, 1], 2.3, [0, HEIGHT + 0.02, 0.1]],
];

/** Navy floor with the contour lines of ESPYRO Base, drawn per pixel. */
function buildFloor() {
  const m = new THREE.MeshStandardMaterial({ color: '#123a63', roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;').replace('#include <map_fragment>', `
      float h = 6.0 * (sin(vFloor.x * 0.42 + 1.3) * cos(vFloor.y * 0.5) + 0.6 * sin(vFloor.x * 0.9 - vFloor.y * 0.66) + 0.3 * cos(vFloor.x * 1.5 + vFloor.y * 1.3));
      float line = 1.0 - smoothstep(0.0, 1.4, abs(fract(h - 0.5) - 0.5) / max(fwidth(h), 1e-4));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.45, 0.68), line * 0.26 * (1.0 - smoothstep(0.25, 0.9, fwidth(h))));`);
  };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), m);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  return floor;
}

/** Two padded uprights under the wing, so the belly stays free. */
function buildStand() {
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: '#7f8d9c', roughness: 0.5, metalness: 0.4 }), pad = new THREE.MeshStandardMaterial({ color: '#20262d', roughness: 0.9 });
  const box = (x: number, y: number, z: number, m: THREE.Material, at: [number, number, number]) => { const o = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m); o.position.set(...at); o.castShadow = o.receiveShadow = true; g.add(o); };
  const top = HEIGHT + 0.027; // underside of the wing
  for (const s of [-1, 1]) {
    box(0.035, top - 0.03, 0.035, steel, [s * 0.3, (top - 0.03) / 2, 0]); box(0.05, 0.03, 0.16, pad, [s * 0.3, top - 0.015, 0]); box(0.05, 0.03, 0.7, steel, [s * 0.3, 0.015, 0]);
  }
  return g;
}

/** Orange target sheet; the ring says the same as the colour. */
function buildTarget() {
  const g = new THREE.Group(), flat = (geo: THREE.BufferGeometry, color: string, y: number) => { const o = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.85 })); o.position.y = y; o.receiveShadow = true; g.add(o); };
  flat(new THREE.PlaneGeometry(1.5, 1.5), '#f0701a', 0.004); flat(new THREE.RingGeometry(0.42, 0.52, 48), '#ffffff', 0.007);
  return g;
}

export async function startHangar() {
  const canvas = $<HTMLCanvasElement>('view'), stage = $('stage');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const small = Math.min(innerWidth, innerHeight) < 600 || renderer.capabilities.maxTextureSize < 4096;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60), lens = new THREE.PerspectiveCamera(LENS_FOV, 16 / 9, 0.008, 60);
  camera.layers.enable(HOUSING);
  scene.background = new THREE.Color('#0a1e33'); scene.fog = new THREE.Fog('#0a1e33', 6, 17);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.6;
  const sun = new THREE.DirectionalLight('#ffffff', 2.1), rim = new THREE.DirectionalLight('#b9cde0', 1.6);
  sun.position.set(-1.6, 4.4, -1.2); sun.castShadow = true; sun.shadow.camera.layers.enable(HOUSING);
  Object.assign(sun.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 1, far: 8 });
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004;
  rim.position.set(2, 1, 3);
  const bounce = new THREE.HemisphereLight('#dfe9f3', '#7d9cbb', 1.1); // the belly is what the hangar is for
  scene.add(sun, rim, bounce, buildFloor(), buildStand(), buildTarget());

  const craft = await loadAircraft(small);
  craft.root.position.y = HEIGHT; scene.add(craft.root);
  const fallen = craft.payload.clone(); fallen.visible = false; fallen.scale.setScalar(0.001); fallen.rotation.y = -Math.PI / 2; scene.add(fallen);

  // ---- State ----
  const bay = new Bay(), keys = new Set<string>(), drag = { roll: 0, pitch: 0 };
  let surfaces = mix({ roll: 0, pitch: 0, yaw: 0 }), tilt = 0, power = 0, angle = 0.4, fall = 0, dirty = true;
  const yaw = $<HTMLInputElement>('yaw'), throttle = $<HTMLInputElement>('throttle'), tiltInput = $<HTMLInputElement>('tilt'), pad = $('pad'), knob = pad.firstElementChild as HTMLElement;
  const drop = $<HTMLButtonElement>('drop'), door = $<HTMLButtonElement>('door');

  // ---- View ----
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, { enableDamping: true, enablePan: false, minDistance: 0.45, maxDistance: 9 });
  orbit.addEventListener('change', () => { dirty = true; });
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let flight: { eye: THREE.Vector3; at: THREE.Vector3 } | null = null, view = 0;
  const buttons = VIEWS.map(([name], i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.onclick = () => look(i); $('views').append(b);
    return b;
  });
  const mark = (i: number) => buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
  function look(i: number, now = still.matches) {
    const [, direction, width, at = TARGET] = VIEWS[i];
    const half = Math.tan((camera.fov / 2) * DEG), distance = width / 2 / (half * Math.min(camera.aspect, 1.5)) * 1.08;
    const target = new THREE.Vector3(...at), eye = target.clone().addScaledVector(new THREE.Vector3(...direction).normalize(), distance);
    eye.y = Math.max(0.12, eye.y);
    view = i; mark(i); dirty = true;
    if (now) { camera.position.copy(eye); orbit.target.copy(target); flight = null; } else flight = { eye, at: target };
  }
  orbit.addEventListener('start', () => { flight = null; view = -1; mark(-1); });
  const resize = () => {
    const { width, height } = stage.getBoundingClientRect();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(width, height, false);
    camera.aspect = lens.aspect = width / height; camera.updateProjectionMatrix(); dirty = true;
    lens.fov = 2 * Math.atan(Math.tan((LENS_FOV / 2) * DEG) * Math.max(1, 16 / 9 / lens.aspect)) / DEG; lens.updateProjectionMatrix(); // its centred 16:9 part is copied out
    if (view >= 0) look(view, true);
  };
  new ResizeObserver(resize).observe(stage); resize(); look(0, true);

  // ---- Input ----
  const place = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1, k = Math.max(1, Math.hypot(x, y) / 0.64) * 0.64;
    drag.roll = x / k; drag.pitch = y / k;
  };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); place(e); });
  pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) place(e); });
  for (const type of ['pointerup', 'pointercancel'] as const) pad.addEventListener(type, () => { drag.roll = drag.pitch = 0; });
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrows = e.code.startsWith('Arrow'); // arrows also move sliders and turn the view, so they steer only from the stick
    if (arrows && document.activeElement !== pad) return;
    if (arrows) e.preventDefault();
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  canvas.addEventListener('keydown', (e) => {
    const turn = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key], zoom = { '+': 0.88, '=': 0.88, '-': 1.14 }[e.key];
    if (!turn && !zoom) return;
    e.preventDefault(); flight = null; view = -1; mark(-1);
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
    s.theta += turn?.[0] ?? 0; s.phi = THREE.MathUtils.clamp(s.phi + (turn?.[1] ?? 0), 0.05, 2.6); s.radius = THREE.MathUtils.clamp(s.radius * (zoom ?? 1), orbit.minDistance, orbit.maxDistance);
    camera.position.setFromSpherical(s).add(orbit.target);
  });
  yaw.addEventListener('pointerup', () => { yaw.value = '0'; }); // springs back like the stick; from the keyboard it stays
  drop.onclick = () => { bay.drop(); };
  door.onclick = () => bay.toggle();

  // ---- Readouts ----
  const angles = (['ailL', 'ailR', 'rudL', 'rudR'] as const).map((id, i) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = ['Aileron kiri', 'Aileron kanan', 'Ruddervator kiri', 'Ruddervator kanan'][i]; $('angles').append(dt, dd);
    return { id, dd };
  });
  const write = (e: HTMLElement, text: string) => { if (e.textContent !== text) e.textContent = text; };
  function readouts() {
    for (const { id, dd } of angles) { const a = Math.round(surfaces[id] / DEG); write(dd, a ? `${Math.abs(a)}° ${a > 0 ? 'naik' : 'turun'}` : '0°'); }
    write($('yaw-now'), `${yaw.value}%`); write($('throttle-now'), `${throttle.value}%`); write($('tilt-value'), `${-tiltInput.value || 0}°`.replace('-', '−'));
    write($('tilt-now'), `${-Math.round(tilt / DEG) || 0}°`.replace('-', '−'));
    write(door, bay.wantOpen ? 'Tutup pintu' : 'Buka pintu'); door.setAttribute('aria-pressed', String(bay.wantOpen)); door.disabled = drop.disabled = bay.dropping;
  }

  // ---- Frame ----
  const fpv = $('fpv').querySelector('canvas')!, fpvContext = fpv.getContext('2d')!, down = new THREE.Euler(0, 0, 0, 'YXZ');
  function draw() {
    // The gimbal picture goes first through the same canvas and is copied out, so one WebGL context does both.
    craft.eye(lens.position); lens.quaternion.setFromEuler(down.set(-tilt, 0, 0));
    renderer.render(scene, lens);
    // The main canvas has another shape: take the centred part that matches the small one.
    const { width: w, height: h } = canvas, k = Math.min(w / 16, h / 9);
    fpvContext.drawImage(canvas, (w - 16 * k) / 2, (h - 9 * k) / 2, 16 * k, 9 * k, 0, 0, fpv.width, fpv.height);
    renderer.render(scene, camera);
  }

  let last = performance.now();
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const held = (...codes: string[]) => (codes.some((c) => keys.has(c)) ? 1 : 0);
    const roll = THREE.MathUtils.clamp(drag.roll + held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'), -1, 1), pitch = THREE.MathUtils.clamp(drag.pitch + held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp'), -1, 1);
    const rudder = Number(yaw.value) / 100 + held('KeyE') - held('KeyQ');
    const next = servos(surfaces, mix({ roll, pitch, yaw: rudder }), dt), wantTilt = Number(tiltInput.value) * DEG, wantPower = Number(throttle.value) / 100;
    const doorBefore = bay.door;
    if (bay.update(dt)) { fall = 0; craft.payload.getWorldPosition(fallen.position); fallen.visible = true; }
    if (fallen.visible && fallen.position.y > 0.03) { fall += 9.81 * dt; fallen.position.y = Math.max(0.026, fallen.position.y - fall * dt); dirty = true; }
    if (bay.door !== doorBefore || tilt !== wantTilt || power !== wantPower || power > 0 || Object.entries(next).some(([k, v]) => v !== surfaces[k as keyof typeof next])) dirty = true;
    surfaces = next; tilt = approach(tilt, wantTilt, 2.2 * dt); power = approach(power, wantPower, 1.4 * dt); angle += (power * 48 + (power > 0 ? 4 : 0)) * dt;
    if (flight) {
      const k = 1 - Math.exp(-dt * 7); camera.position.lerp(flight.eye, k); orbit.target.lerp(flight.at, k); dirty = true;
      if (camera.position.distanceTo(flight.eye) < 0.002) flight = null;
    }
    orbit.update();
    knob.style.transform = `translate(${roll * 42}px, ${pitch * 42}px)`;
    readouts();
    if (dirty) {
      dirty = false;
      craft.setSurfaces(surfaces); craft.setDoors(bay.door); craft.setTilt(tilt); craft.setProp(angle, power); craft.payload.visible = bay.loaded;
      draw();
    }
    requestAnimationFrame(frame);
  }
  $('status').hidden = true; $('panel').inert = false;
  requestAnimationFrame((now) => { last = now; frame(now); });
}
