import * as THREE from 'three';
import { loadAircraft } from '../aircraft/aircraft';
import { HOUSING, TILT_MAX } from '../aircraft/gimbal';
import { Sound } from '../audio/sound';
import { Flight, type Ground } from '../flight/flight';
import { Link, WEAK, homeward, signalAt } from '../flight/link';
import { FROM, edge, windAt } from '../flight/wind';
import { Input } from '../input/input';
import { Delivery, PLANS, clock as timed, type Start, type Verdict } from '../missions/missions';
import { Sortie } from '../missions/sortie';
import { bareAtTargets } from '../missions/targets';
import { Glide, Race, Survey } from '../missions/trials';
import { Quality } from '../quality';
import { ON_RAIL, bareAtField, blockedAtField, buildAirfield, whiteLamps } from '../world/airfield';
import { FIELD, groundHeight, isWater, setGround } from '../world/terrain';
import { Rays } from '../world/rays';
import { buildWorld, type MapFiles } from '../world/world';
import { Board, stars } from './board';
import { advice, crashed, distance, hint, landed, whole } from './hints';
import { Progress } from './progress';
import { loadSettings, saveSettings, type Switch } from './settings';
import { Views, type View } from './views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const write = (e: Element, text: string) => { if (e.textContent !== text) e.textContent = text; };
/** Free flight begins where the first mission does: over the fields in line with the strip. */
const IN_AIR: Start = PLANS[0].start;
const KEYS = [['Naik, turun', 'S, W'], ['Belok', 'A, D'], ['Yaw', 'Q, E'], ['Gas', 'Shift, Z'], ['Lepas paket, lapor', 'Spasi, T'], ['Kamera FPV, Gimbal', 'V, G'], ['Tilt gimbal', 'R, F'], ['Kamera lain', 'C'], ['Mode FBWA, Manual', 'M'], ['Pulang sendiri (RTL)', 'H'], ['Jeda', 'Esc']], THUMBS = [['Naik, turun, belok', 'Stik kiri'], ['Gas', 'Slider kanan'], ['Tilt gimbal', 'Seret sisi kanan'], ['Mode, kamera', 'Tombol di atas']];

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
  const world = buildWorld(renderer, small, await loadMap(small), (x, z) => bareAtField(x, z) || bareAtTargets(x, z)), { scene } = world, camera = new THREE.PerspectiveCamera(56, 1, 0.4, 12000);
  camera.layers.enable(HOUSING);
  const [craft, field] = await Promise.all([loadAircraft(small), buildAirfield(renderer)]);
  craft.root.traverse((o) => { if (o.layers.isEnabled(HOUSING)) o.castShadow = false; }); // a few centimetres, but a dozen draw calls
  scene.add(craft.root, field.group);

  const settings = loadSettings(), ground: Ground = { height: groundHeight, water: isWater, blocked: (p) => blockedAtField(p) || world.blocked(p), wind: (p, above, time, out) => { windAt(p, above, time, settings.wind, out); } };
  const flight = new Flight(ground), sortie = new Sortie(scene, craft, flight, ground, renderer), sound = new Sound(), input = new Input($('zone'), $('stick'), $('gas'));
  const still = matchMedia('(prefers-reduced-motion: reduce)'), views = new Views(camera, canvas, () => still.matches, craft.eye), quality = new Quality(), link = new Link(), rays = new Rays(), progress = new Progress(), breeze = new THREE.Vector3(), sight = new THREE.Vector3();
  const floor = (x: number, z: number) => Math.max(0, groundHeight(x, z));
  let playing = false, launched = false, airborne = 0, over = 0, prop = Math.PI / 2, clock = 0, notice = '', noticed = 0, judged = 0, was = flight.phase, warned = false, from: 'launcher' | 'air' = 'launcher', ending = 0, record = false;
  const say = (text: string) => { notice = text; noticed = 2.5; };
  const judge = (v: Verdict) => { const e = $('verdict'); write(e.firstElementChild!, v.title); write(e.lastElementChild!, v.text); e.classList.toggle('good', v.good); e.classList.add('on'); judged = 3; };

  // ---- Screens ----
  const menu = $<HTMLDialogElement>('menu'), paused = $<HTMLDialogElement>('paused'), result = $<HTMLDialogElement>('result'), dialogs = [menu, paused, result];
  const plan = () => PLANS.find((p) => p.id === settings.mission) ?? null, dead = () => sortie.mission instanceof Glide;
  /** Without a motor there is nothing to launch, so that mission has one way to begin. */
  const offer = () => { const airborneOnly = plan()?.kind === 'glide'; for (const b of document.querySelectorAll<HTMLElement>('[data-do=launcher]')) b.hidden = airborneOnly; menu.querySelector('[data-do=air]')!.classList.toggle('primary', airborneOnly); paused.querySelector<HTMLElement>('[data-do=again]')!.hidden = !sortie.mission; };
  const open = (d: HTMLDialogElement) => { playing = false; input.release(); d.returnValue = ''; offer(); d.showModal(); d.scrollTop = 0; };
  const pose = () => { craft.root.position.copy(flight.position); craft.root.quaternion.copy(flight.attitude); craft.setSurfaces(flight.surfaces); craft.setProp(prop, 0); };
  function toMenu() { flight.toLauncher(ON_RAIL); input.throttle = 0; prop = Math.PI / 2; pose(); craft.setDoors(0); sortie.reset(); board.refresh(); $('hud').hidden = $('lens').hidden = true; camera.layers.enable(HOUSING); open(menu); }
  function act(what: string) {
    if (what === 'menu') { toMenu(); return; }
    if (what === 'again') { sortie.begin(plan()); what = from; }
    if (what === 'launcher' && plan()?.kind === 'glide') what = 'air';
    if (what === 'launcher') { flight.toLauncher(ON_RAIL); input.throttle = 0; from = what; }
    if (what === 'air') { const s = plan()?.start ?? IN_AIR; flight.toAir(sight.set(s.x, s.y, s.z), s.heading, 27, s.power); input.throttle = s.power; from = what; }
    if (what !== 'resume') { launched = warned = false; airborne = over = noticed = judged = ending = 0; was = flight.phase; sortie.reset(); link.reset(); views.snap(flight.attitude, flight.heading); views.show(views.id, flight.heading); }
    (document.activeElement as HTMLElement | null)?.blur(); // or Space would press the last button again
    $('hud').hidden = false; playing = true;
  }
  for (const d of dialogs) {
    d.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-do]'); if (b) d.close(b.dataset.do); });
    d.addEventListener('close', () => act(d.returnValue || d.dataset.escape!));
  }
  const pause = () => { if (playing) open(paused); };
  const launch = () => { if (playing && flight.phase === 'rail' && !launched) { launched = true; flight.launch(); input.launch(); sound.cue('launch'); } };
  const turnHome = () => { if (playing && dead()) { say('Motor mati, jadi RTL tidak bisa dipakai.'); return; } if (playing && flight.phase === 'air' && link.pilot !== 'failsafe') { link.toggle(); noticed = 0; sound.cue('click'); if (link.pilot === 'player') say('Kendali kembali ke Anda.'); } };
  const setMode = (assisted: boolean) => {
    if (!playing) return; if (link.pilot === 'failsafe') { say('Sinyal hilang. RTL selesai begitu sinyal pulih.'); return; }
    if (link.pilot === 'rtl') link.toggle(); settings.assisted = assisted; apply(); saveSettings(settings); sound.cue('click'); say(assisted ? 'FBWA: sayap rata sendiri dan stall dicegah.' : 'Manual: stik mengatur laju putar, awas stall.');
  };
  const look = (to?: View) => { if (playing) { say(to ? views.show(to, flight.heading) : views.next(flight.heading)); apply(); } };
  const drop = () => { if (playing && sortie.drop()) sound.cue('doors'); };
  const report = () => {
    if (!playing || flight.phase !== 'air' || !sortie.mission?.subject) return;
    const answer = sortie.mission.report(views.onboard ? sortie.sighted(camera) : null); if (typeof answer === 'string') say(answer); else { judge(answer); sound.cue('report'); }
  };
  sortie.onRelease = () => sound.cue('release'); sortie.onStart = (plan) => { settings.mission = plan.id; board.show(plan.id); saveSettings(settings); say(`Misi ${plan.name} dimulai.`); };
  sortie.onLand = (verdict, place) => { sound.cue('impact', Math.min(1, 40 / place.distanceTo(camera.position))); if (verdict) { judge(verdict); sound.cue(verdict.good ? 'tepat' : 'meleset'); } };
  sortie.onNews = ({ cue, say: text }) => { if (cue) sound.cue(cue); if (text) say(text); };
  sortie.onDone = (m) => {
    record = progress.add(m); sortie.ghost = progress.ghost; if (m instanceof Glide) return; sound.cue('done');
    if (m instanceof Delivery) say(record ? 'Misi selesai dengan rekor baru.' : 'Misi selesai.'); else { ending = 3; if (m instanceof Race || m instanceof Survey) judge({ title: timed(m.time), text: record ? 'Rekor baru' : m.label, good: true }); }
  };
  for (const [id, work] of [['pause', pause], ['launch', launch], ['rtl', turnHome], ['fbwa', () => setMode(true)], ['manual', () => setMode(false)], ['cam', () => look()], ['drop', drop], ['report', report]] as const) $(id).onclick = (e) => { if (e.detail) $(id).blur(); work(); }; // after a click Space must launch or drop, not press the same button again
  for (const type of ['click', 'keydown', 'pointerup']) addEventListener(type, () => sound.start());
  addEventListener('keydown', (e) => {
    if (!playing || e.repeat) return;
    if (e.code === 'KeyC') look(); if (e.code === 'KeyG') look(views.id === 'gimbal' ? 'chase' : 'gimbal'); if (e.code === 'KeyV') look(views.id === 'fpv' ? 'chase' : 'fpv'); if (e.code === 'KeyH') turnHome(); if (e.code === 'KeyM') setMode(!settings.assisted); if (e.code === 'KeyT') report();
    if (e.code === 'Escape') { e.preventDefault(); pause(); }
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (flight.phase === 'rail') launch(); else drop(); }
  });
  addEventListener('keydown', (e) => { if (playing && e.code.startsWith('Arrow')) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); sound.pause(document.hidden); });

  /** After a landing or a crash, and in the air at the end of a race, a survey or a search. */
  function showResult(ended: boolean) {
    const { mission } = sortie, done = !!mission?.done, { title, text, facts } = !ended ? { title: 'Misi selesai', text: '', facts: [] } : flight.crash ? crashed(flight.crash) : landed(flight.landing!, flight.position), points = mission?.facts() ?? [];
    write($('result-title'), title); write($('result-text'), [done && record ? 'Rekor baru.' : '', mission?.summary() ?? '', text].filter(Boolean).join(' ')); $('won').replaceChildren(...(done ? [stars(mission!.result().stars)] : []));
    // A delivery goes on after a crash; every other mission starts over.
    const again = ['again', 'Ulangi misi'], menu = ['menu', 'Pilih misi'], options = !ended ? [['resume', 'Lanjut terbang'], again, menu] : done || (mission && !(mission instanceof Delivery)) ? [again, menu] : [['launcher', 'Kembali ke launcher'], ['air', 'Lanjut di udara'], menu];
    $('choices').replaceChildren(...options.map(([what, name], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.dataset.do = what; b.classList.toggle('primary', !i); b.autofocus = !i; return b; })); result.dataset.escape = options[0][0]; judged = 0; $('verdict').classList.remove('on');
    $('facts').replaceChildren(...[...points, ...facts].flatMap(([name, value]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = name; dd.textContent = value; return [dt, dd]; }));
    open(result);
  }

  // ---- Settings and touch ----
  const apply = () => {
    flight.assisted = settings.assisted; input.invert = settings.invert; Object.assign(sound, { effects: settings.effects, music: settings.music });
    for (const e of paused.querySelectorAll<HTMLInputElement>('input')) e.checked = e.name === 'mode' ? settings.assisted === (e.value === 'assisted') : settings[e.name as Switch];
  };
  for (const e of paused.querySelectorAll<HTMLInputElement>('input')) e.onchange = () => { if (e.name === 'mode') settings.assisted = e.value === 'assisted'; else settings[e.name as Switch] = e.checked; apply(); saveSettings(settings); };
  const board = new Board($('missions'), progress, (id) => { settings.mission = id; saveSettings(settings); sortie.ghost = progress.ghost; sortie.begin(plan()); offer(); });
  apply(); board.show(settings.mission); sortie.ghost = progress.ghost; sortie.begin(plan());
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
    const signal = Math.round(link.strength * 100); write($('signal'), String(signal)); $('signal').parentElement!.classList.toggle('weak', link.strength < WEAK);
    const home = link.pilot !== 'player'; for (const [id, on] of [['rtl', home], ['fbwa', !home && settings.assisted], ['manual', !home && !settings.assisted]] as const) $(id).setAttribute('aria-pressed', String(on));
    $<HTMLButtonElement>('rtl').disabled = flight.phase !== 'air' || dead();

    const { mission } = sortie, target = mission?.target, gimbal = views.id === 'gimbal', busy = !!mission && !mission.done && !(mission instanceof Delivery) && !dead(), flying = flight.phase === 'air', away = target ? Math.hypot(target.x - p.x, target.z - p.z) : 0, task = $('task');
    task.hidden = !mission || flight.phase === 'rail'; $('report').hidden = !mission?.subject; $('drop').hidden = !sortie.drops; $('actions').hidden = !flying || ($('report').hidden && $('drop').hidden); $('tilt').hidden = !gimbal && !(mission instanceof Survey && !mission.done); field.guide.visible = settings.guide && views.id !== 'pilot' && !busy; write($('tilt').firstElementChild!, `−${Math.round(views.tilt * 57.3)}°`);
    if (mission) { task.firstElementChild!.toggleAttribute('hidden', !target); if (target) (task.firstElementChild as SVGElement).style.rotate = `${Math.round((Math.atan2(target.x - p.x, p.z - target.z) - flight.heading) * 57.3)}deg`; write(task.children[1], mission.label); write(task.children[2], mission.aside(target ? distance(away) : '')); }
    const box = $<HTMLButtonElement>('drop'); box.disabled = !sortie.ready; write(box.firstElementChild!, sortie.ready ? 'Lepas paket' : sortie.bay.loaded && !sortie.bay.dropping ? 'Paket jatuh' : 'Mengisi paket');
    $('verdict').classList.toggle('on', judged > 0);
    write($('hint'), noticed > 0 ? notice : hint(flight, airborne, launched, touch, whiteLamps(p), link, judged > 0 ? '' : advice(mission, away, gimbal, touch, views.tilt, flight.above), mission));
  }

  // Grain for the picture of the gimbal when the signal gets weak.
  const grain = document.createElement('canvas').getContext('2d')!; grain.canvas.width = grain.canvas.height = 128; const dots = grain.createImageData(128, 128); for (let i = 0; i < dots.data.length; i += 4) { dots.data.fill(Math.random() * 255, i, i + 3); dots.data[i + 3] = 255; }
  grain.putImageData(dots, 0, 0); $('noise').style.backgroundImage = `url(${grain.canvas.toDataURL()})`;
  function showLens() {
    const on = views.onboard; $('lens').hidden = !on; if (!on) return;
    const noise = $('noise').style, aim = $('aim'); noise.opacity = String(THREE.MathUtils.clamp((0.55 - link.strength) * 1.1, 0, 0.5)); if (!still.matches) noise.backgroundPosition = `${Math.floor(Math.random() * 128) * 3}px ${Math.floor(Math.random() * 128) * 3}px`;
    const wanted = settings.aim && sortie.drops && flight.phase === 'air' && sortie.bay.loaded && !sortie.falls;
    if (wanted) { camera.updateMatrixWorld(); sight.copy(sortie.aim()).project(camera); }
    const inside = Math.abs(sight.x) < 0.95 && Math.abs(sight.y) < 0.95 && sight.z < 1; aim.hidden = !wanted || !inside; $('tilt').lastElementChild!.toggleAttribute('hidden', !wanted || inside);
    if (!aim.hidden) aim.style.transform = `translate(${((sight.x + 1) / 2) * canvas.clientWidth}px, ${((1 - sight.y) / 2) * canvas.clientHeight}px)`;
  }

  let last = performance.now(), shown = false;
  function frame(now: number) {
    const ms = now - last, dt = Math.min(0.1, ms / 1000); last = now; clock += dt;
    if (playing) {
      let controls = input.read(dt); noticed -= dt; judged -= dt; views.tiltBy(input.tilt * 0.9 * dt);
      if (flight.phase === 'air') { if (link.update(dt, signalAt(flight.position, FIELD, groundHeight), controls) === 'returned') say('Kendali kembali ke Anda.'); if (link.pilot !== 'player') { controls = homeward(flight, FIELD); input.setThrottle(input.throttle + (controls.throttle - input.throttle) * Math.min(1, 3 * dt)); controls.throttle = input.throttle; } }
      if (dead()) { input.setThrottle(0); controls.throttle = 0; }
      flight.assisted = settings.assisted || link.pilot !== 'player';
      const part = flight.advance(dt, controls);
      craft.root.position.lerpVectors(flight.lastPosition, flight.position, part); craft.root.quaternion.slerpQuaternions(flight.lastAttitude, flight.attitude, part);
      craft.setSurfaces(flight.surfaces);
      if (flight.phase === 'air') airborne += dt;
      // Stopped, the blades lie level: a blade pointing down would be the first thing to touch the grass.
      if (flight.power > 0.02 || (flight.phase === 'air' && flight.above > 4)) prop += (6 + flight.power * 46) * dt;
      else { const rest = Math.round((prop - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2; prop += (rest - prop) * (1 - Math.exp(-9 * dt)); }
      craft.setProp(prop, flight.power);
      craft.setTilt(THREE.MathUtils.clamp(views.tilt + Math.asin(sight.set(0, 0, -1).applyQuaternion(craft.root.quaternion).y), 0, TILT_MAX));
      views.update(dt, craft.root.position, craft.root.quaternion, flight.heading, flight.speed, flight.phase === 'rail' && !launched, floor);
      sortie.update(dt, camera, views.onboard, views.tilt); readouts(); showLens();
      if (flight.phase !== was) { was = flight.phase; if (was === 'slide') sound.cue('belly'); if (was === 'crashed') sound.cue('crash'); }
      const lost = link.countdown > 0 || link.pilot === 'failsafe'; if (lost && !warned) sound.cue('alarm'); warned = lost;
      if ((flight.phase === 'stopped' || flight.phase === 'crashed') && (over += dt) > 0.8) showResult(true); else if (ending > 0 && (ending -= dt) <= 0) showResult(false);
    } else if (menu.open) { flight.time += dt; showLauncher(); }
    sound.update(playing ? { power: flight.power, speed: flight.speed, away: craft.root.position.distanceTo(camera.position), sliding: flight.phase === 'slide' } : null);
    const moving = playing || menu.open, eye = camera.position; field.sock.update(windAt(field.sock.at, 4, flight.time, settings.wind, breeze), flight.time);
    world.update(moving ? dt : 0, eye, craft.root.position, breeze.length(), edge(eye.x, eye.z), playing ? views.zoom : 1); field.updatePapi(craft.root.position, camera.position);
    renderer.info.reset(); renderer.render(scene, camera); if (!small && quality.scale === 1) rays.draw(renderer, camera); // the first thing to go when frames take too long
    if (playing && airborne > 1 && quality.feed(ms)) resize();
    if (!shown) { shown = true; $('status').hidden = true; }
    requestAnimationFrame(frame);
  }

  renderer.info.autoReset = false; flight.toLauncher(ON_RAIL); pose();
  showLauncher(); world.update(0, camera.position, ON_RAIL);
  await renderer.compileAsync(scene, camera);
  open(menu);
  Object.assign(window, { espyro: { flight, input, link, sortie, views, sound, progress, rays, renderer, scene, camera } }); // for the page test and for measuring
  requestAnimationFrame((now) => { last = now; frame(now); });
}
