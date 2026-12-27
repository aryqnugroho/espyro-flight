import * as THREE from 'three';
import { loadAircraft } from '../aircraft/aircraft';
import { HOUSING } from '../aircraft/gimbal';
import { Flight } from '../flight/flight';
import { Link, WEAK, homeward, signalAt } from '../flight/link';
import { FROM, edge, windAt } from '../flight/wind';
import { Input } from '../input/input';
import { Quality } from '../quality';
import { ON_RAIL, bareAtField, blockedAtField, buildAirfield, whiteLamps } from '../world/airfield';
import { FIELD, groundHeight, isWater, setGround } from '../world/terrain';
import { buildWorld, type MapFiles } from '../world/world';
import { crashed, distance, hint, landed, whole } from './hints';
import { Views } from './views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const write = (e: Element, text: string) => { if (e.textContent !== text) e.textContent = text; };
/** Over the fields in line with the strip, with a landing within reach. */
const IN_AIR = new THREE.Vector3(0, 112, 880);
const KEYS = [['Naik, turun', 'S, W'], ['Belok', 'A, D'], ['Yaw', 'Q, E'], ['Gas', 'Shift, Z'], ['Ganti kamera', 'C'], ['Pulang sendiri (RTL)', 'H'], ['Jeda', 'Esc']], THUMBS = [['Naik, turun, belok', 'Stik kiri'], ['Gas', 'Slider kanan'], ['Kamera, RTL', 'Kanan atas']];

const STORE = 'espyro-flight', DEFAULTS = { assisted: true, guide: true, invert: false, wind: true };
function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, typeof saved?.[k] === 'boolean' ? saved[k] : v])) as typeof DEFAULTS;
  } catch { return { ...DEFAULTS }; }
}
const saveSettings = (s: typeof DEFAULTS) => { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode: the choice lasts until the page closes */ } };

async function loadMap(small: boolean): Promise<MapFiles> {
  const at = `${import.meta.env.BASE_URL}map/`, get = async (name: string) => { const r = await fetch(at + name); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; };
  const [picture, ground, buildings, features] = await Promise.all([new THREE.TextureLoader().loadAsync(`${at}ground${small ? '-s' : ''}.webp`), get('ground.bin').then((r) => r.arrayBuffer()), get('buildings.bin').then((r) => r.arrayBuffer()), get('features.json').then((r) => r.json())]);
  picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 4; setGround(ground);
  return { ground: picture, buildings: new Int16Array(buildings), features };
}

export async function startGame() {
  const canvas = $<HTMLCanvasElement>('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
  const small = Math.min(innerWidth, innerHeight) < 600 || renderer.capabilities.maxTextureSize < 4096;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const world = buildWorld(renderer, small, await loadMap(small), bareAtField), { scene } = world, camera = new THREE.PerspectiveCamera(56, 1, 0.4, 12000);
  camera.layers.enable(HOUSING); world.sun.shadow.camera.layers.enable(HOUSING);
  const [craft, field] = await Promise.all([loadAircraft(small), buildAirfield(renderer)]);
  scene.add(craft.root, field.group);

  const settings = loadSettings(), flight = new Flight({ height: groundHeight, water: isWater, blocked: (p) => blockedAtField(p) || world.blocked(p), wind: (p, above, time, out) => { windAt(p, above, time, settings.wind, out); } }), input = new Input($('zone'), $('stick'), $('gas'));
  const still = matchMedia('(prefers-reduced-motion: reduce)'), views = new Views(camera, canvas, () => still.matches), quality = new Quality(), link = new Link(), breeze = new THREE.Vector3(), sight = new THREE.Vector3();
  const floor = (x: number, z: number) => Math.max(0, groundHeight(x, z));
  let playing = false, launched = false, airborne = 0, over = 0, prop = Math.PI / 2, clock = 0, notice = '', noticed = 0;
  const say = (text: string) => { notice = text; noticed = 2.5; };

  // ---- Screens ----
  const menu = $<HTMLDialogElement>('menu'), paused = $<HTMLDialogElement>('paused'), result = $<HTMLDialogElement>('result'), dialogs = [menu, paused, result];
  const open = (d: HTMLDialogElement) => { playing = false; input.release(); d.returnValue = ''; d.showModal(); d.scrollTop = 0; };
  function act(what: string) {
    if (what === 'launcher') { flight.toLauncher(ON_RAIL); input.throttle = 0; }
    if (what === 'air') { flight.toAir(IN_AIR, 0, 27, 0.5); input.throttle = 0.5; }
    if (what !== 'resume') { launched = false; airborne = over = noticed = 0; link.reset(); views.snap(flight.attitude, flight.heading); }
    (document.activeElement as HTMLElement | null)?.blur(); // or Space would press the last button again
    $('hud').hidden = false; playing = true;
  }
  for (const d of dialogs) {
    d.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-do]'); if (b) d.close(b.dataset.do); });
    d.addEventListener('close', () => act(d.returnValue || d.dataset.escape!));
  }
  const pause = () => { if (playing) open(paused); };
  const launch = () => { if (playing && flight.phase === 'rail' && !launched) { launched = true; flight.launch(); input.launch(); } };
  const turnHome = () => { if (playing && flight.phase === 'air' && link.pilot !== 'failsafe') { link.toggle(); noticed = 0; if (link.pilot === 'player') say('Kendali kembali ke Anda.'); } }, look = () => { if (playing) { say(views.next(flight.heading)); apply(); } };
  for (const [id, work] of [['pause', pause], ['launch', launch], ['rtl', turnHome], ['cam', look]] as const) $(id).onclick = (e) => { if (e.detail) $(id).blur(); work(); }; // after a click Space must launch, not press the same button again
  addEventListener('keydown', (e) => {
    if (!playing || e.repeat) return;
    if (e.code === 'KeyC') look(); if (e.code === 'KeyH') turnHome();
    if (e.code === 'Escape') { e.preventDefault(); pause(); }
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); launch(); }
  });
  addEventListener('keydown', (e) => { if (playing && e.code.startsWith('Arrow')) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function showResult() {
    const { title, text, facts } = flight.crash ? crashed(flight.crash) : landed(flight.landing!, flight.position);
    write($('result-title'), title); write($('result-text'), text);
    $('facts').replaceChildren(...facts.flatMap(([name, value]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = name; dd.textContent = value; return [dt, dd]; }));
    open(result);
  }

  // ---- Settings and touch ----
  const apply = () => { flight.assisted = settings.assisted; field.guide.visible = settings.guide && views.id !== 'pilot'; input.invert = settings.invert; };
  for (const e of paused.querySelectorAll<HTMLInputElement>('input')) {
    e.checked = e.name === 'mode' ? settings.assisted === (e.value === 'assisted') : settings[e.name as 'guide' | 'invert' | 'wind'];
    e.onchange = () => { if (e.name === 'mode') settings.assisted = e.value === 'assisted'; else settings[e.name as 'guide' | 'invert' | 'wind'] = e.checked; apply(); saveSettings(settings); };
  }
  apply();
  let touch = false;
  function setTouch(on: boolean) {
    touch = on; $('touch').hidden = !on;
    for (const list of document.querySelectorAll('.controls')) { const dl = document.createElement('dl'); dl.className = 'controls'; for (const [what, how] of on ? [...THUMBS, ...(innerHeight > innerWidth ? [['Pandangan lebih luas', 'Putar HP']] : [])] : KEYS) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = what; dd.textContent = how; dl.append(dt, dd); } list.replaceWith(dl); }
  }
  setTouch(matchMedia('(pointer: coarse)').matches);
  addEventListener('pointerdown', (e) => { if (playing && (e.pointerType === 'touch') !== touch && e.pointerType !== 'pen') setTouch(e.pointerType === 'touch'); });

  // ---- Picture ----
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.6 : 2) * quality.scale); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas.parentElement!); resize();

  /** Behind the start menu: the aircraft on its launcher with the pit and its trees, and room for the panel. */
  function showLauncher() {
    const a = 2.5 + (still.matches ? 0 : Math.sin(clock * 0.12) * 0.12), wide = camera.aspect > 1, side = wide ? 1.3 : 0, r = 4.9;
    camera.up.set(0, 1, 0); camera.fov = wide ? 42 : 58; camera.position.set(ON_RAIL.x + r * Math.cos(a), ON_RAIL.y + 1, ON_RAIL.z + r * Math.sin(a));
    camera.lookAt(ON_RAIL.x - side * Math.sin(a), ON_RAIL.y + (wide ? 0.35 : -1.1), ON_RAIL.z + side * Math.cos(a)); camera.updateProjectionMatrix();
  }

  function readouts() {
    const p = flight.position, dx = FIELD.x - p.x, dz = FIELD.z - p.z, gas = Math.round(input.throttle * 100);
    write($('speed'), whole(flight.speed * 3.6)); write($('height'), whole(Math.round(p.y - FIELD.height) || 0)); write($('power'), String(gas)); write($('home'), distance(Math.hypot(dx, dz)));
    $('arrow').style.rotate = `${Math.round((Math.atan2(dx, -dz) - flight.heading) * 57.3)}deg`;
    $('gas').style.setProperty('--gas', String(gas / 100)); $('gas').setAttribute('aria-valuenow', String(gas));
    // Before the launch: where the wind blows to, as seen by the camera. Its mean comes from 19 degrees east of north (see windAt, and the map is turned by 11).
    $('wind').hidden = flight.phase !== 'rail'; const view = camera.getWorldDirection(sight), blows = flight.wind.lengthSq() > 0;
    $('wind').firstElementChild!.toggleAttribute('hidden', !blows); $('wind').querySelector('svg')!.style.rotate = `${Math.round((Math.atan2(-Math.sin(FROM), -Math.cos(FROM)) - Math.atan2(view.x, -view.z)) * 57.3)}deg`;
    write($('wind').lastElementChild!, blows ? 'Angin dari utara, 3 m/dtk' : 'Tidak ada angin');
    $('launch').hidden = flight.phase !== 'rail' || launched;
    const signal = Math.round(link.strength * 100); write($('signal'), String(signal)); $('signal').parentElement!.classList.toggle('weak', link.strength < WEAK); $('rtl').setAttribute('aria-pressed', String(link.pilot !== 'player'));
    write($('hint'), noticed > 0 ? notice : hint(flight, airborne, launched, touch, whiteLamps(p), link));
  }

  let last = performance.now(), shown = false;
  function frame(now: number) {
    const ms = now - last, dt = Math.min(0.1, ms / 1000); last = now; clock += dt;
    if (playing) {
      let controls = input.read(dt); noticed -= dt;
      if (flight.phase === 'air') { if (link.update(dt, signalAt(flight.position, FIELD, groundHeight), controls) === 'returned') say('Kendali kembali ke Anda.'); if (link.pilot !== 'player') { controls = homeward(flight, FIELD); input.setThrottle(input.throttle + (controls.throttle - input.throttle) * Math.min(1, 3 * dt)); controls.throttle = input.throttle; } }
      flight.assisted = settings.assisted || link.pilot !== 'player';
      const part = flight.advance(dt, controls);
      craft.root.position.lerpVectors(flight.lastPosition, flight.position, part); craft.root.quaternion.slerpQuaternions(flight.lastAttitude, flight.attitude, part);
      craft.setSurfaces(flight.surfaces);
      if (flight.phase === 'air') airborne += dt;
      // Stopped, the blades lie level: a blade pointing down would be the first thing to touch the grass.
      if (flight.power > 0.02 || (flight.phase === 'air' && flight.above > 4)) prop += (6 + flight.power * 46) * dt;
      else { const rest = Math.round((prop - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2; prop += (rest - prop) * (1 - Math.exp(-9 * dt)); }
      craft.setProp(prop, flight.power);
      views.update(dt, craft.root.position, craft.root.quaternion, flight.heading, flight.speed, flight.phase === 'rail' && !launched, floor);
      readouts();
      if ((flight.phase === 'stopped' || flight.phase === 'crashed') && (over += dt) > 0.8) showResult();
    } else if (menu.open) { flight.time += dt; showLauncher(); }
    const moving = playing || menu.open, eye = camera.position; field.sock.update(windAt(field.sock.at, 4, flight.time, settings.wind, breeze), flight.time);
    world.update(moving ? dt : 0, eye, craft.root.position, breeze.length(), edge(eye.x, eye.z), playing ? views.zoom : 1); field.updatePapi(craft.root.position, camera.position);
    renderer.render(scene, camera);
    if (playing && airborne > 1 && quality.feed(ms)) resize();
    if (!shown) { shown = true; $('status').hidden = true; }
    requestAnimationFrame(frame);
  }

  flight.toLauncher(ON_RAIL); craft.root.position.copy(ON_RAIL); craft.root.quaternion.copy(flight.attitude); craft.setProp(prop, 0);
  showLauncher(); world.update(0, camera.position, ON_RAIL);
  await renderer.compileAsync(scene, camera);
  open(menu);
  Object.assign(window, { espyro: { flight, input, link, renderer, scene, camera } }); // for the page test and for measuring
  requestAnimationFrame((now) => { last = now; frame(now); });
}
