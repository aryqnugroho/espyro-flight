import { Cinema } from '../world/cinema';
import { ImpactView } from './impact';
import * as THREE from 'three';
import { loadAircraft } from '../aircraft/aircraft';
import { HOUSING, TILT_MAX } from '../aircraft/gimbal';
import { Sound } from '../audio/sound';
import { Autopilot, type AutoCommand } from '../flight/auto';
import { AIRFRAMES, type AirframeId } from '../flight/airframes';
import { Flight, type Ground } from '../flight/flight';
import { LOST, Link, WEAK, homeward, signalAt } from '../flight/link';
import { FROM, edge, windAt } from '../flight/wind';
import { Input } from '../input/input';
import { Delivery, PLANS, clock as timed, planFor, type Start, type Verdict } from '../missions/missions';
import { Sortie } from '../missions/sortie';
import { bareAtTargets } from '../missions/targets';
import { Mapping } from '../missions/mapping';
import { Glide, Race, Search, Survey } from '../missions/trials';
import { Orthophoto } from './orthophoto';
import { Quality, fitting } from '../quality';
import { enclosedView, STAND } from '../world/hangar';
import { ON_RAIL, bareAtField, blockedAtField, buildAirfield, whiteLamps } from '../world/airfield';
import { FIELD, groundHeight, isWater, setGround } from '../world/terrain';
import { Rays } from '../world/rays';
import { buildWorld, type MapFiles } from '../world/world';
import { Binoculars } from './binoculars';
import { Board, stars } from './board';
import { Compass } from './compass';
import { Crafts } from './crafts';
import { Gcs } from './gcs';
import { BENCH_CAMERA, Hangar } from './hangar';
import { advice, crashed, distance, hint, landed, whole } from './hints';
import { drawPlan } from './plan-map';
import { Progress } from './progress';
import { loadSettings, saveSettings, type Switch } from './settings';
import { Views, type View } from './views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const write = (e: Element, text: string) => { if (e.textContent !== text) e.textContent = text; };
/** Free flight begins where the first mission does: over the fields in line with the strip. */
const IN_AIR: Start = PLANS[0].start;
/** What the hands do; names of keys stand in brackets. The first ones are also shown before the launch. */
const KEYS = [['Roll', '[A] [D]'], ['Pitch Up, Down', '[S] [W]'], ['Throttle Up, Down', '[Shift] [Z]'], ['Gimbal Camera', '[G]'], ['Drop Payload, Report', '[Space] [T]'], ['Yaw', '[Q] [E]'], ['FPV Camera', '[V]'], ['Next Camera', '[C]'], ['Gimbal Tilt', '[R] [F]'], ['FBWA, Manual', '[M]'], ['RTL', '[H]'], ['Ground Station', '[L]'], ['Focus View', '[I]'], ['Pause', '[Esc]']], FIRST = 5, THUMBS = [['Pitch, Roll', 'Stik kiri'], ['Throttle', 'Slider kanan'], ['Gimbal Tilt', 'Seret sisi kanan'], ['Flight Mode', 'Ketuk mode aktif'], ['Focus View', 'Ikon bingkai'], ['Camera', 'Ikon kamera']];
/** Text with every [key] drawn as a key. */
const keyed = (text: string) => text.split(/\[(.+?)\]/).map((t, i) => { if (!(i % 2)) return t; const k = document.createElement('kbd'); k.textContent = t; return k; });
const table = (rows: string[][]) => rows.flatMap(([what, how]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = what; dd.append(...keyed(how)); return [dt, dd]; });
const NORTH = 11, COVER = 280; // degrees from true north to the strip; ms until the sweep covers the screen

async function loadMap(small: boolean): Promise<MapFiles> {
  const at = `${import.meta.env.BASE_URL}map/`, get = async (name: string) => { const r = await fetch(at + name); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; };
  const [picture, ground, buildings, features] = await Promise.all([new THREE.TextureLoader().loadAsync(`${at}ground${small ? '-s' : ''}.webp`), get('ground.bin').then((r) => r.arrayBuffer()), get('buildings.bin').then((r) => r.arrayBuffer()), get('features.json').then((r) => r.json())]);
  picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 4; setGround(ground);
  return { ground: picture, buildings: new Int16Array(buildings), features };
}

export async function startGame() {
  const canvas = $<HTMLCanvasElement>('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
  const small = Math.min(innerWidth, innerHeight) < 600 || renderer.capabilities.maxTextureSize < 4096;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.04; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const stage = (number: number, message: string) => {
    $('load-step').textContent = `0${number} / 04`;
    $('loading').style.setProperty('--stage', String(number));
    $('status').textContent = message;
  };
  const files = await loadMap(small), picture = files.ground.image as HTMLImageElement;
  stage(2, 'Menyiapkan medan dan pencahayaan…');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const world = buildWorld(renderer, small, files, (x, z) => bareAtField(x, z) || bareAtTargets(x, z)), { scene } = world, camera = new THREE.PerspectiveCamera(56, 1, 0.4, 12000), gcsCamera = new THREE.PerspectiveCamera(62, 16 / 9, 0.4, 12000);
  camera.layers.enable(HOUSING);
  gcsCamera.layers.disable(HOUSING); // onboard live cam never sees its own housing
  const settings = loadSettings();
  stage(3, `Memuat ${AIRFRAMES[settings.craft].name} dan perlengkapan lapangan…`);
  const [craft, field] = await Promise.all([loadAircraft(small).then((c) => c.load(settings.craft).then(() => c, () => c)), buildAirfield(renderer)]), compass = new Compass($('compass'));
  craft.root.traverse((o) => { if (o.layers.isEnabled(HOUSING)) o.castShadow = false; }); // a few centimetres, but a dozen draw calls
  const impact = new ImpactView(scene, craft);
  const pilotInset = new Binoculars($('pilot-inset'), craft, world.sun, small);
  scene.add(craft.root, field.group);
  for (const object of [...world.monitor, field.group]) object.traverse(o => o.layers.enable(BENCH_CAMERA));

  // From the river the pit and its tools are a few pixels, but 35,000 triangles.
  const cull = scene.onBeforeRender; scene.onBeforeRender = (...seen) => { cull.apply(scene, seen); field.solid.visible = seen[2].position.length() < 2200; };

  let cinema: Cinema | undefined;
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  $('cinema-option').hidden = $('blur-option').hidden = !hdr;
  const ground: Ground = { height: groundHeight, water: isWater, blocked: (p) => blockedAtField(p) || world.blocked(p), wind: (p, above, time, out) => { windAt(p, above, time, settings.wind, out); } };
  const flight = new Flight(ground), autopilot = new Autopilot(ground), sortie = new Sortie(scene, craft, flight, ground, renderer), sound = new Sound(), input = new Input($('zone'), $('stick'), $('gas'));
  const still = matchMedia('(prefers-reduced-motion: reduce)'), views = new Views(camera, canvas, () => still.matches, craft.eye), quality = new Quality(world.power), link = new Link(), rays = new Rays(), progress = new Progress(), breeze = new THREE.Vector3(), sight = new THREE.Vector3();
  const ortho = new Orthophoto(renderer, scene, picture, $('ortho-map') as HTMLCanvasElement, small, hdr, () => [...sortie.marks, field.guide]);
  $('ortho-save').onclick = () => void ortho.save(`ESPYRO · River Mapping · ${flight.model.name}`, $('ortho-credit').textContent!);
  const hangar = new Hangar(scene, canvas, craft, input, () => still.matches, (cue) => sound.cue(cue));
  const floor = (x: number, z: number) => Math.max(0, groundHeight(x, z));
  let playing = false, launched = false, airborne = 0, over = 0, prop = Math.PI / 2, clock = 0, notice = '', noticed = 0, judged = 0, was = flight.phase, warned = false, from: 'launcher' | 'air' = 'launcher', ending = 0, record = false;
  let autoPlan: AutoCommand[] | null = null, usedAuto = false, gcsAssist = false, gcsFromMenu = false, trailTick = 0, gcsYaw = 0;
  const trail: { x: number; z: number }[] = [], gcsGaze = new THREE.Euler(0, 0, 0, 'YXZ');
  const say = (text: string) => { notice = text; noticed = 2.5; };
  const judge = (v: Verdict) => { const e = $('verdict'); write(e.firstElementChild!, v.title); write(e.lastElementChild!, v.text); e.classList.toggle('good', v.good); e.classList.add('on'); judged = 3; };

  // ---- Screens ----
  const menu = $<HTMLDialogElement>('menu'), paused = $<HTMLDialogElement>('paused'), result = $<HTMLDialogElement>('result'), dialogs = [menu, paused, result];
  const setPicker = (openPicker: boolean) => {
    $('mission-picker').hidden = !openPicker;
    $('home-stage').hidden = openPicker;
    if (openPicker) { $('brief-content').scrollTop = 0; draw(); (menu.querySelector<HTMLInputElement>('#missions input:checked') ?? $('close-missions')).focus(); }
    else $('open-missions').focus();
  };
  menu.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        $('home-stage').hidden || $('sweep').matches(':popover-open')) return;
    const step = ['ArrowLeft', 'ArrowRight'].indexOf(event.key) * 2 - 1, ids = Object.keys(AIRFRAMES) as AirframeId[];
    if (step >= -1) { event.preventDefault(); void choose(ids[(ids.indexOf(wanted) + step + ids.length) % ids.length]); return; }
    if (!/^[1-4]$/.test(event.key)) return;
    event.preventDefault();
    menu.querySelector<HTMLButtonElement>(`.home-nav [aria-keyshortcuts="${event.key}"]`)?.click();
  });
  menu.addEventListener('cancel', (e) => { e.preventDefault(); if (!$('mission-picker').hidden) setPicker(false); });
  menu.addEventListener('click', (e) => {
    const pick = (e.target as Element).closest<HTMLElement>('[data-pick]');
    if (pick) { setPicker(pick.dataset.pick === 'open'); return; }
    if (e.target === $('mission-picker')) setPicker(false);
  });
  const plan = () => planFor(flight.model.id, settings.mission), dead = () => sortie.mission instanceof Glide || flight.battery.empty;
  function batteryAlert() {
    if (flight.battery.empty) return 'Baterai habis. Mendarat tanpa motor.';
    if (link.landing) return 'Baterai kritis. RTL dan Land aktif.';
    return flight.battery.low || link.batteryTriggered ? 'Baterai rendah. Segera mendarat.' : '';
  }
  /** Without a motor there is nothing to launch, so only Engine-Out Landing uses Air Start. */
  const offer = () => {
    const airborneOnly = plan()?.kind === 'glide';
    for (const b of menu.querySelectorAll<HTMLButtonElement>('.launch-btn')) {
      b.dataset.do = airborneOnly ? 'air' : 'launcher';
      write(b.firstElementChild!, airborneOnly ? 'Air Start' : 'Launcher Start');
    }
    paused.querySelector<HTMLElement>('[data-do=again]')!.hidden = !sortie.mission;
    paused.querySelector<HTMLElement>('[data-do=launcher]')!.hidden = !!sortie.mission;
  };
  const open = (d: HTMLDialogElement) => {
    playing = false; input.release(); d.returnValue = '';
    if (d === menu) { $('mission-picker').hidden = true; $('home-stage').hidden = false; }
    offer(); d.showModal(); d.scrollTop = 0;
    if (d === result) result.querySelector('.debrief')!.scrollTop = 0;
    draw();
  };
  /** The maps on the screens that are open. */
  const draw = () => { if (menu.open && !$('mission-picker').hidden) drawPlan($<HTMLCanvasElement>('plan'), picture, plan()); if (paused.open) drawPlan($<HTMLCanvasElement>('where'), picture, plan(), { x: flight.position.x, z: flight.position.z, heading: flight.heading }); };
  const pose = () => { craft.root.position.copy(flight.position); craft.root.quaternion.copy(flight.attitude); craft.setSurfaces(flight.surfaces); craft.setProp(prop, 0); };
  /** Where the camera stands while nobody flies. */
  let place: 'missions' | 'hangar' | null = null; const middle = { x: 0.5, y: 0.5 };
  /** Changes places behind a sweep over the whole screen. The popover lies above the dialogs, and is raised again above the one that opens behind it. */
  const sweep = (then: () => void) => {
    const e = $('sweep'); if (still.matches || e.matches(':popover-open')) { then(); return; }
    e.className = 'in'; e.showPopover(); setTimeout(() => { e.hidePopover(); then(); e.className = 'out'; e.showPopover(); setTimeout(() => e.hidePopover(), 340); }, COVER);
  };
  const outside: THREE.Object3D[] = []; scene.traverse((o) => { if (o.receiveShadow && o !== field.solid) outside.push(o); }); craft.root.traverse((o) => { const i = outside.indexOf(o); if (i >= 0) outside.splice(i, 1); });
  /** Things that stand still have a painted shadow on the ground. Under its roof the hangar throws a real one, which must not darken the ground a second time. */
  const roofed = (on: boolean) => {
    field.solid.castShadow = on; for (const o of outside) o.receiveShadow = !on;
    const s = world.sun.shadow.camera, r = on ? 5.5 : 3;
    s.left = s.bottom = -r; s.right = s.top = r; s.updateProjectionMatrix();
    world.sun.shadow.bias = on ? -0.0005 : -0.0004;
    world.sun.shadow.normalBias = on ? 0.022 : 0.014;
    world.sun.shadow.radius = small ? 1.5 : on ? 2.0 : 2.4;
    world.shine(on);
  };
  /** The aircraft waits on the launcher, and the camera stands at `to`. */
  function settle(to: 'missions' | 'hangar') {
    impact.reset();
    link.reset();
    if (hangar.on) hangar.leave(); flight.toLauncher(ON_RAIL); input.throttle = 0; prop = Math.PI / 2; pose(); craft.setDoors(0); usedAuto = false; trail.length = 0; trailTick = 0; sortie.reset(); board.refresh(); $('hud').hidden = $('lens').hidden = true; camera.layers.enable(HOUSING);
    place = to; $('hangar').hidden = to !== 'hangar'; $('touch').hidden = to !== 'hangar' && !touch; if (to === 'hangar') { hangar.enter(); panel(!touch && !small); (document.activeElement as HTMLElement | null)?.blur(); } else open(menu);
    roofed(to === 'hangar'); frameUp();
  }
  function act(what: string) {
    if (what === 'gcs') { openGcs('plan', true); return; }
    if (what === 'hangar') { sweep(() => settle('hangar')); return; } if (what === 'menu') { if (place) sweep(() => settle('missions')); else settle('missions'); return; }
    place = null; camera.clearViewOffset(); roofed(false);
    if (what === 'again') { usedAuto = false; sortie.begin(plan()); what = from; }
    if (what === 'launcher' && plan()?.kind === 'glide') what = 'air';
    if (what === 'launcher') { flight.toLauncher(ON_RAIL); input.throttle = 0; from = what; }
    if (what === 'air') { const s = plan()?.start ?? IN_AIR; flight.toAir(sight.set(s.x, s.y, s.z), s.heading, 27, s.power); input.throttle = s.power; from = what; }
    if (what !== 'resume') { impact.reset(); launched = warned = false; airborne = over = noticed = judged = ending = 0; trail.length = 0; trailTick = 0; was = flight.phase; sortie.reset(); link.reset(); views.snap(flight.attitude, flight.heading); views.show(views.id, flight.heading); }
    (document.activeElement as HTMLElement | null)?.blur(); // or Space would press the last button again
    $('hud').hidden = false; playing = true;
  }
  for (const d of dialogs) {
    d.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-do]'); if (b) d.close(b.dataset.do); });
    d.addEventListener('close', () => act(d.returnValue || d.dataset.escape!));
  }
  const guideButton = $('control-guide'), preferences = $('settings');
  const showControls = (on: boolean) => {
    preferences.classList.toggle('show-controls', on);
    guideButton.setAttribute('aria-expanded', String(on));
    write(guideButton, on ? 'Back' : 'Controls');
    preferences.querySelector('.columns')!.scrollTop = 0;
  };
  for (const b of document.querySelectorAll<HTMLElement>('[data-open]')) b.onclick = () => {
    $<HTMLDialogElement>(b.dataset.open!).showModal();
    showControls(false);
  };
  guideButton.onclick = () => showControls(!preferences.classList.contains('show-controls'));
  matchMedia('(max-width: 600px) and (orientation: portrait)').addEventListener('change', () => showControls(false));
  $('settings').addEventListener('click', (e) => { if ((e.target as Element).closest('[data-close]')) $<HTMLDialogElement>('settings').close(); });
  $('leave').onclick = () => act('menu'); addEventListener('keydown', (e) => { if (hangar.on && e.code === 'Escape') { e.preventDefault(); act('menu'); } });
  const pause = () => { if (!playing) return; const m = sortie.mission; write($('paused-text'), m ? `${m.plan.name}. ${m.label}.` : 'Free Flight.'); open(paused); };
  const launch = () => { if (playing && flight.phase === 'rail' && !launched) { launched = true; flight.launch(); input.launch(); sound.cue('launch'); } };
  const turnHome = () => {
    if (!playing || (link.landing && link.strength < LOST)) return;
    if (dead()) { say('Motor mati, jadi RTL tidak bisa dipakai.'); return; }
    if (flight.phase !== 'air' || link.pilot === 'failsafe') return;
    link.toggle();
    noticed = 0;
    sound.cue('click');
    if (link.pilot === 'player') say('Kendali kembali ke Anda.');
  };
  const setAuto = (on = true) => {
    if (!playing) return;
    if (link.landing) { say('RTL baterai aktif. Pilih FBWA atau Manual untuk mengambil alih.'); return; }
    if (dead()) { say('Motor mati, jadi AUTO tidak tersedia.'); return; }
    if (link.pilot === 'failsafe') { say('Sinyal hilang. RTL selesai begitu sinyal pulih.'); return; }
    if (!on) { link.setAuto(false); sound.cue('click'); say('Kendali kembali ke Anda.'); return; }
    if (!autoPlan?.length) { say('Upload rencana misi dulu di Ground Station.'); return; }
    if (flight.phase === 'rail' && !launched) { launched = true; flight.launch(); input.launch(); sound.cue('launch'); }
    autopilot.start(autoPlan, flight, flight.phase === 'air');
    link.setAuto(true); usedAuto = true; noticed = 0; sound.cue('click'); say('AUTO aktif mengikuti rencana misi.');
  };
  const setMode = (assisted: boolean) => {
    if (!playing || (link.landing && link.strength < LOST)) return; if (link.pilot === 'failsafe') { say('Sinyal hilang. RTL selesai begitu sinyal pulih.'); return; }
    if (link.pilot === 'rtl') link.toggle(); if (link.pilot === 'auto') link.setAuto(false); settings.assisted = assisted; apply(); saveSettings(settings); sound.cue('click'); say(assisted ? 'FBWA: sayap rata sendiri dan stall dicegah.' : 'Manual: stik mengatur laju putar, awas stall.');
  };
  const binoculars = () => {
    if (!playing || views.id !== 'pilot') return;
    views.binoculars = !views.binoculars;
  };
  const look = (to?: View) => {
    if (!playing) return;
    const message = to ? views.show(to, flight.heading) : views.next(flight.heading);
    say(views.id === 'pilot' ? (touch ? 'Pilot Camera' : 'Pilot Camera · Binoculars [B]') : message);
  };
  const drop = () => { if (playing && sortie.drop()) sound.cue('doors'); };
  const report = () => {
    if (!playing || flight.phase !== 'air' || !sortie.mission?.subject) return;
    const useGcs = gcs.open && gcs.tab === 'fly';
    const answer = sortie.mission.report(useGcs ? sortie.sighted(gcsCamera) : views.onboard ? sortie.sighted(camera) : null); if (typeof answer === 'string') say(answer); else { judge(answer); sound.cue('report'); }
  };
  sortie.onRelease = () => sound.cue('release'); sortie.onStart = (plan) => { settings.mission = plan.id; board.show(plan.id); saveSettings(settings); say(`${plan.name} dimulai.`); };
  sortie.onLand = (verdict, place) => { sound.cue('impact', Math.min(1, 40 / place.distanceTo(camera.position))); if (verdict) { judge(verdict); sound.cue(verdict.good ? 'tepat' : 'meleset'); } };
  sortie.onNews = ({ cue, say: text, photo }) => { if (photo && gcs.open && gcs.tab === 'plan') world.update(0, craft.root.position, craft.root.position, breeze, 0); if (photo) ortho.shoot(sortie.mission as Mapping, craft.eye(sight), views.tilt, flight.heading); if (cue) sound.cue(cue); if (text) say(text); };
  sortie.onDone = (m) => {
    record = usedAuto ? false : progress.add(m); sortie.ghost = progress.ghost; if (m instanceof Glide) return; sound.cue('done');
    if (m instanceof Delivery) say(usedAuto ? 'Misi selesai dengan AUTO, tanpa bintang dan rekor.' : record ? 'Misi selesai dengan rekor baru.' : 'Misi selesai.'); else { ending = 3; if (m instanceof Race || m instanceof Survey || m instanceof Mapping) judge({ title: timed(m.time), text: usedAuto ? 'AUTO, tanpa rekor' : record ? 'Rekor baru' : m.label, good: true }); }
  };
  for (const [id, work] of [['pause', pause], ['launch', launch], ['rtl', turnHome], ['fbwa', () => setMode(true)], ['manual', () => setMode(false)], ['auto', () => setAuto(link.pilot !== 'auto')], ['cam', () => look(touch && views.id === 'gimbal' ? 'chase' : undefined)], ['free-camera', () => look('free')], ['binoculars', binoculars], ['drop', drop], ['report', report], ['to-gimbal', () => look('gimbal')]] as const) $(id).onclick = (e) => { if (e.detail) $(id).blur(); work(); }; // after a click Space must launch or drop, not press the same button again
  for (const type of ['click', 'keydown', 'pointerup']) addEventListener(type, () => sound.start());
  const openGcs = (tab: 'plan' | 'fly', fromMenu = false) => {
    if (gcs.open) return;
    gcsFromMenu = fromMenu;
    sweep(() => {
      if (!fromMenu && playing && !settings.assisted && link.pilot === 'player') gcsAssist = true; // G5: keep aircraft level without changing saved mode
      input.muted = true; input.release();
      gcs.setLocked(link.pilot === 'auto');
      gcs.show(tab);
      if (tab === 'plan') gcs.drawPlanMap();
    });
  };
  const closeGcs = () => {
    if (!gcs.open) return;
    sweep(() => {
      gcs.hide(); gcsAssist = false; input.muted = false;
      if (gcsFromMenu) { gcsFromMenu = false; settle('missions'); }
      else { (document.activeElement as HTMLElement | null)?.blur(); $('hud').hidden = false; }
    });
  };
  const gcs = new Gcs(picture, {
    getMission: plan,
    onUpload: (uploaded) => { autoPlan = uploaded.map((c) => ({ ...c })); },
    onClose: closeGcs,
    onTabChange: () => {},
    onAutoTakeoff: () => {
      if (!autoPlan?.length || dead()) return;
      sweep(() => {
        gcsFromMenu = false; gcs.hide(); gcsAssist = false; input.muted = false;
        place = null; camera.clearViewOffset(); roofed(false);
        flight.toLauncher(ON_RAIL); input.throttle = 0; from = 'launcher';
        launched = warned = false; airborne = over = noticed = judged = ending = 0; trail.length = 0; trailTick = 0; was = flight.phase;
        sortie.reset(); link.reset(); views.snap(flight.attitude, flight.heading); views.show('chase', flight.heading);
        $('hud').hidden = false; playing = true;
        setAuto(true);
      });
    },
    onAuto: () => setAuto(link.pilot !== 'auto'),
    onRtl: () => turnHome(),
    onReport: () => report(),
    onDrop: () => drop(),
    onTiltBy: (delta) => views.tiltBy(delta),
  });
  $('gcs-btn').onclick = (e) => { if (e.detail) $('gcs-btn').blur(); openGcs('fly', false); };
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (gcs.open) {
      if (e.code === 'Escape') { e.preventDefault(); closeGcs(); }
      else if (e.code === 'KeyL' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); closeGcs(); }
      return;
    }
    if (!playing) return;
    // Direct selection, including while Shift is held for throttle. Unlike
    // the toggle buttons, a second press never cancels AUTO or RTL.
    if (/^(Digit|Numpad)[1-4]$/.test(e.code) && !e.altKey && !e.metaKey && !e.ctrlKey && !e.defaultPrevented) {
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input, textarea, select'))) return;
      e.preventDefault();
      expandModes(false);
      switch (e.code.at(-1)) {
        case '1': setMode(true); break;
        case '2': setMode(false); break;
        case '3': if (link.pilot !== 'auto') setAuto(); break;
        case '4': if (link.pilot !== 'rtl') turnHome(); break;
      }
      return;
    }
    if (e.code === 'Escape' && modes.classList.contains('expanded')) { expandModes(false); modeSelect.focus(); return; }
    if (e.code === 'KeyI' && !e.ctrlKey && !e.altKey && !e.metaKey) toggleFocus();
    if (e.code === 'KeyL') { e.preventDefault(); openGcs('fly', false); return; }
    if (e.code === 'KeyB' && !e.ctrlKey && !e.altKey && !e.metaKey) binoculars();
    if (e.code === 'KeyC') look(); if (e.code === 'KeyG') look(views.id === 'gimbal' ? 'chase' : 'gimbal'); if (e.code === 'KeyV') look(views.id === 'fpv' ? 'chase' : 'fpv'); if (e.code === 'KeyH') turnHome(); if (e.code === 'KeyM') setMode(!settings.assisted); if (e.code === 'KeyT') report();
    if (e.code === 'Escape') { e.preventDefault(); pause(); }
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (flight.phase === 'rail') launch(); else drop(); }
  });
  addEventListener('keydown', (e) => { if (playing && e.code.startsWith('Arrow')) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); sound.pause(document.hidden); });

  /** After a landing or a crash, and in the air at the end of a race, a survey or a search. */
  function showResult(ended: boolean) {
    const { mission } = sortie, done = !!mission?.done, { title, text, facts } = !ended ? { title: 'Mission Complete', text: '', facts: [] } : flight.crash ? crashed(flight.crash, flight.model) : landed(flight.landing!, flight.position), points = mission?.facts() ?? [];
    write($('result-title'), title); write($('result-text'), [usedAuto ? 'Diterbangkan dengan AUTO, tanpa bintang dan rekor.' : done && record ? 'Rekor baru.' : '', mission?.summary() ?? '', text].filter(Boolean).join(' ')); $('won').replaceChildren(...(done && !usedAuto ? [stars(mission!.result().stars)] : []));
    // A delivery goes on from the launcher after a crash; every other mission starts over.
    const again = ['again', 'Restart Mission'], menu = ['menu', 'Missions'], options = !ended ? [['resume', 'Resume'], again, menu] : done || (mission && !(mission instanceof Delivery)) ? [again, menu] : [['launcher', 'Launcher Start'], menu];
    $('choices').replaceChildren(...options.map(([what, name], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.dataset.do = what; b.classList.toggle('primary', !i); b.autofocus = !i; return b; })); result.dataset.escape = options[0][0]; judged = 0; $('verdict').classList.remove('on');
    $('facts').replaceChildren(...[...points, ...facts].flatMap(([name, value]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = name; dd.textContent = value; return [dt, dd]; }));
    const map = ortho.show(mission instanceof Mapping ? mission : null); $('ortho').hidden = !map; result.classList.toggle('mapped', map);
    open(result);
  }

  // ---- Settings and touch ----
  const apply = () => {
    $('settings').querySelector<HTMLInputElement>('[name=blur]')!.disabled = !settings.cinema || still.matches;
    if (!settings.cinema && cinema) { cinema.dispose(); cinema = undefined; }
    flight.assisted = settings.assisted; input.invert = settings.invert; Object.assign(sound, { effects: settings.effects, music: settings.music });
    for (const e of $('settings').querySelectorAll<HTMLInputElement>('input')) e.checked = e.name === 'mode' ? settings.assisted === (e.value === 'assisted') : settings[e.name as Switch];
  };
  for (const e of $('settings').querySelectorAll<HTMLInputElement>('input')) e.onchange = () => { if (e.name === 'mode') settings.assisted = e.value === 'assisted'; else settings[e.name as Switch] = e.checked; apply(); saveSettings(settings); };
  const board = new Board(progress, (id) => { settings.mission = id; saveSettings(settings); usedAuto = false; sortie.ghost = progress.ghost; sortie.begin(plan()); offer(); draw(); });
  // ---- The aircraft of the player ----
  let wanted: AirframeId = settings.craft; const crafts = new Crafts((id) => void choose(id));
  /** Changes everything that belongs to one aircraft: shape, flight model, stars, records and names. */
  function become(id: AirframeId) {
    wanted = id; craft.use(id); flight.change(AIRFRAMES[id]); progress.open(id); hangar.show(flight.model); crafts.show(id); write($('home-craft'), flight.model.name);
    board.show(settings.mission); board.refresh(); sortie.ghost = progress.ghost; sortie.begin(plan());
  }
  const prepare = async (id: AirframeId) => { await craft.load(id); await craft.warm(id, renderer, scene, camera); };
  /** From the home screen or the hangar. Until the files are here, or when they fail, the present aircraft stays. */
  async function choose(id: AirframeId) {
    wanted = id; sound.cue('click'); crafts.note(''); if (id === flight.model.id) { settings.craft = id; saveSettings(settings); return; }
    const { name } = AIRFRAMES[id], waits = () => wanted === id && !!place; if (!craft.ready(id)) crafts.note(`Memuat ${name}…`);
    try { await prepare(id); } catch { if (wanted === id) { wanted = flight.model.id; crafts.note(place ? `${name} gagal dimuat. Periksa koneksi, lalu pilih lagi.` : ''); } return; }
    if (!waits()) { if (wanted === id) { wanted = flight.model.id; crafts.note(''); } return; }
    become(id); settings.craft = id; saveSettings(settings);
  }
  apply(); become(craft.ready(settings.craft) ? settings.craft : 'prigateir'); // without its files the saved choice waits for the next visit
  const modeSelect = $('mode-select'), modes = $('modes'), focusView = $('focus-view');
  const expandModes = (open: boolean) => {
    modes.classList.toggle('expanded', open);
    modeSelect.setAttribute('aria-expanded', String(open));
  };
  modeSelect.onclick = (event) => {
    expandModes(true);
    if (!event.detail) modes.querySelector<HTMLButtonElement>('button[aria-pressed=true]:enabled:not(#focus-view)')?.focus({ preventScroll: true });
  };
  modes.addEventListener('click', (event) => {
    if (modes.classList.contains('expanded') && !modeSelect.contains(event.target as Node)) {
      expandModes(false);
      if (!event.detail) modeSelect.focus();
    }
  });
  addEventListener('pointerdown', event => {
    if (modes.classList.contains('expanded') && !modes.contains(event.target as Node)) expandModes(false);
  });
  let focused = false;
  function toggleFocus() {
    focused = !focused;
    focusView.setAttribute('aria-checked', String(focused));
    $('hud').classList.toggle('focused', focused);
    focusView.title = focused ? 'Full HUD (I)' : 'Focus View (I)';
  }
  focusView.onclick = (event) => { if (event.detail) focusView.blur(); toggleFocus(); };
  let touch = false;
  const compactHud = matchMedia('(max-width: 800px), (max-height: 500px)');
  const updateModes = () => {
    expandModes(false);
    modes.classList.toggle('compact', touch || compactHud.matches);
  };
  compactHud.addEventListener('change', updateModes);
  function setTouch(on: boolean) {
    touch = on; updateModes(); $('touch').hidden = !on;
    document.querySelector('.controls')!.replaceChildren(...table(on ? [...THUMBS, ...(innerHeight > innerWidth ? [['Wider View', 'Putar HP']] : [])] : KEYS));
  }
  $('legend').replaceChildren(...table(KEYS.slice(0, FIRST))); setTouch(matchMedia('(pointer: coarse)').matches);
  addEventListener('pointerdown', (e) => { if (playing && (e.pointerType === 'touch') !== touch && e.pointerType !== 'pen') setTouch(e.pointerType === 'touch'); });

  // ---- Picture ----
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.6 : 2) * quality.scale); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  /** Shares of the screen: where the middle of the picture belongs so that no panel lies over the aircraft. */
  const toggle = $('panel-toggle');
  function panel(open: boolean) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide Controls' : 'Show Controls';
    toggle.setAttribute('aria-label', toggle.textContent);
    $('hangar').classList.toggle('clean', !open);
    $('touch').hidden = !open;
  }
  toggle.onclick = () => { panel($('hangar').classList.contains('clean')); frameUp(); };
  const frameUp = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, share = (id: string) => $(id).getBoundingClientRect();
    if (hangar.on) {
      if ($('hangar').classList.contains('clean')) {
        const top = share('views').bottom, bottom = share('panel-toggle').top;
        middle.x = 0.5;
        middle.y = (top + bottom) / (2 * h);
        hangar.shape(w / h, 1, Math.max(0.2, (bottom - top) / h));
        return;
      }
      const r = share('bench'), beside = r.left > w * 0.4;
      const tags = share('tags');
      const header = tags.top > 0 ? tags.bottom : share('views').bottom;
      middle.x = beside ? r.left / w / 2 : 0.5;
      middle.y = beside ? 0.5 : (r.top + header) / (2 * h);
      hangar.shape(w / h, beside ? r.left / w : 1, beside ? 0.86 : Math.max(0.1, (r.top - header) / h));
      return;
    }
    if (!menu.open) return;
    if (w > h) { middle.x = 0.56; middle.y = 0.54; }
    else { middle.x = 0.5; middle.y = 0.45; }
  };
  new ResizeObserver(() => { resize(); if (place) frameUp(); draw(); if (gcs.open && gcs.tab === 'plan') gcs.drawPlanMap(); }).observe(canvas.parentElement!); resize();

  /** Behind the start menu: the aircraft on its launcher, with the pit and its hangar behind. */
  function showLauncher() {
    const a = 2.45 + (still.matches ? 0 : Math.sin(clock * 0.12) * 0.1), wide = camera.aspect > 1, r = wide ? (camera.aspect > 1.9 ? 5.1 : 4.75) : 4.75;
    camera.up.set(0, 1, 0); camera.fov = wide ? 40 : 54; camera.position.set(ON_RAIL.x + r * Math.cos(a), ON_RAIL.y + 0.78, ON_RAIL.z + r * Math.sin(a)); camera.lookAt(ON_RAIL.x, ON_RAIL.y + 0.36, ON_RAIL.z);
  }
  /** Camera and aircraft while nobody flies. */
  function ashore(dt: number) {
    const own = place === 'hangar' ? hangar : null, { x, y } = middle, w = canvas.clientWidth, h = canvas.clientHeight; if (own) { own.update(dt); camera.up.set(0, 1, 0); camera.position.copy(own.view.position); camera.quaternion.copy(own.view.quaternion); camera.fov = own.view.fov; } else showLauncher();
    camera.setViewOffset(w, h, (0.5 - x) * w, (0.5 - y) * h, w, h);
    camera.updateProjectionMatrix(); if (own) own.seat(); else pose();
  }

  function updateThrottle() {
    const gas = Math.round(input.throttle * 100);
    const slider = $('gas');
    if (slider.getAttribute('aria-valuenow') !== String(gas)) {
      slider.style.setProperty('--gas', String(gas / 100));
      slider.setAttribute('aria-valuenow', String(gas));
      write($('gas-value'), String(gas));
    }
    return gas;
  }

  function readouts() {
    const p = flight.position, dx = FIELD.x - p.x, dz = FIELD.z - p.z, gas = updateThrottle();
    write($('speed'), whole(flight.speed)); write($('height'), whole(Math.round(p.y - FIELD.height) || 0)); write($('power'), String(gas)); write($('home'), distance(Math.hypot(dx, dz)));
    const returnChase = touch && views.id === 'gimbal';
    const cam = $('cam'), optics = $('binoculars'), free = $('free-camera');
    if (free.hidden === returnChase) {
      free.hidden = !returnChase;
      cam.setAttribute('aria-label', returnChase ? 'Chase Camera' : 'Next camera');
      cam.title = returnChase ? 'Chase Camera' : 'Next camera (C)';
    }
    if (optics.hidden !== (views.id !== 'pilot')) optics.hidden = views.id !== 'pilot';
    if (optics.getAttribute('aria-pressed') !== String(views.binoculars)) optics.setAttribute('aria-pressed', String(views.binoculars));
    write($('cam-name'), returnChase ? 'Chase' : views.name); $('legend').hidden = touch || flight.phase !== 'rail' || launched; $('power-bar').style.setProperty('--full', String(gas / 100)); [...$('bars').children].forEach((e, i) => e.classList.toggle('on', link.strength > Math.max(LOST, i / 5)));
    // Before the launch: where the wind blows to, as seen by the camera. Its mean comes from 19 degrees east of north (see windAt, and the map is turned by 11).
    $('wind').hidden = flight.phase !== 'rail'; const view = camera.getWorldDirection(sight), blows = flight.wind.lengthSq() > 0;
    $('wind').firstElementChild!.toggleAttribute('hidden', !blows); $('wind').querySelector('svg')!.style.rotate = `${Math.round((Math.atan2(-Math.sin(FROM), -Math.cos(FROM)) - Math.atan2(view.x, -view.z)) * 57.3)}deg`;
    write($('wind').lastElementChild!, blows ? 'Wind N, 3 m/s' : 'No Wind');
    $('launch').hidden = flight.phase !== 'rail' || launched;
    write($('battery'), String(flight.battery.percent));
    $('battery-gauge').classList.toggle('low', flight.battery.low || link.batteryTriggered);
    const signal = Math.round(link.strength * 100); write($('signal'), String(signal)); $('gauges').classList.toggle('weak', link.strength < WEAK); write($('link'), link.strength < LOST ? 'NO LINK' : link.strength < WEAK ? 'LOW LINK' : 'LINK');
    const home = link.pilot === 'rtl' || link.pilot === 'failsafe', autoOn = link.pilot === 'auto';
    for (const [id, on] of [['rtl', home], ['auto', autoOn], ['fbwa', !home && !autoOn && settings.assisted], ['manual', !home && !autoOn && !settings.assisted]] as const) $(id).setAttribute('aria-pressed', String(on));
    write(modeSelect.firstElementChild!, home ? 'RTL' : autoOn ? 'AUTO' : settings.assisted ? 'FBWA' : 'Manual');
    $<HTMLButtonElement>('rtl').disabled = flight.phase !== 'air' || dead();
    $<HTMLButtonElement>('auto').disabled = !autoPlan?.length || dead() || link.landing || link.pilot === 'failsafe';

    const { mission } = sortie, target = mission?.target, gimbal = views.id === 'gimbal', busy = !!mission && !mission.done && !(mission instanceof Delivery) && !dead(), flying = flight.phase === 'air', away = target ? Math.hypot(target.x - p.x, target.z - p.z) : 0, task = $('task'), way = (x: number, z: number) => (Math.atan2(x - p.x, p.z - z) - flight.heading) * 57.296;
    compass.update(flight.heading * 57.296 + NORTH, way(FIELD.x, FIELD.z), target ? way(target.x, target.z) : null);
    task.hidden = !mission || flight.phase === 'rail'; 
    // One step at a time: first the camera that shows the place, then what to do there.
    const { subject } = mission ?? {}; $('to-gimbal').hidden = !subject || views.onboard || (mission instanceof Search ? mission.strength < 0.66 : away > 900); $('report').hidden = !subject || !views.onboard; $('drop').hidden = !sortie.drops || (!!subject && !views.onboard); $('actions').hidden = !flying; $('tilt').hidden = !gimbal && !((mission instanceof Survey || mission instanceof Mapping) && !mission.done); field.guide.visible = settings.guide && views.id !== 'pilot' && !busy; write($('tilt').firstElementChild!, `−${Math.round(views.tilt * 57.3)}°`);
    if (mission) { task.firstElementChild!.toggleAttribute('hidden', !target); write(task.children[1], mission.label); write(task.children[2], mission.aside(target ? distance(away) : '')); }
    const box = $<HTMLButtonElement>('drop'); box.disabled = !sortie.ready; write(box.firstElementChild!, sortie.ready ? 'Drop Payload' : sortie.bay.loaded && !sortie.bay.dropping ? 'Payload Falling' : 'Reloading');
    $('verdict').classList.toggle('on', judged > 0);
    const quiet = focused || judged > 0;
    const line = flight.stalled ? 'STALL. Turunkan hidung untuk memulihkan kecepatan.' : noticed > 0 ? notice : batteryAlert() || hint(flight, airborne, launched, touch, whiteLamps(p), link, quiet ? '' : advice(mission, away, gimbal, touch, views.tilt, flight.above), mission, quiet || views.id === 'pilot');
    if ($('hint').dataset.line !== line) { $('hint').dataset.line = line; $('hint').replaceChildren(...keyed(line)); }
  }

  // Grain for the picture of the gimbal when the signal gets weak.
  const grain = document.createElement('canvas').getContext('2d')!; grain.canvas.width = grain.canvas.height = 128; const dots = grain.createImageData(128, 128); for (let i = 0; i < dots.data.length; i += 4) { dots.data.fill(Math.random() * 255, i, i + 3); dots.data[i + 3] = 255; }
  grain.putImageData(dots, 0, 0); const grainUrl = grain.canvas.toDataURL(); $('noise').style.backgroundImage = `url(${grainUrl})`; gcs.setNoiseImage(grainUrl);
  function showLens() {
    const on = views.onboard; $('lens').hidden = !on; if (!on) return;
    const noise = $('noise').style, aim = $('aim'); noise.opacity = String(THREE.MathUtils.clamp((0.55 - link.strength) * 1.1, 0, 0.5)); if (!still.matches) noise.backgroundPosition = `${Math.floor(Math.random() * 128) * 3}px ${Math.floor(Math.random() * 128) * 3}px`;
    const wanted = settings.aim && sortie.drops && flight.phase === 'air' && sortie.bay.loaded && !sortie.falls;
    if (wanted) { camera.updateMatrixWorld(); sight.copy(sortie.aim()).project(camera); }
    const inside = Math.abs(sight.x) < 0.95 && Math.abs(sight.y) < 0.95 && sight.z < 1; const y = ((1 - sight.y) / 2) * canvas.clientHeight; aim.hidden = !wanted || !inside || y < $('chips').getBoundingClientRect().bottom + 24; /* not under the readouts, which let it shine through */ $('tilt').lastElementChild!.toggleAttribute('hidden', !wanted || inside);
    if (!aim.hidden) aim.style.transform = `translate(${((sight.x + 1) / 2) * canvas.clientWidth}px, ${y}px)`;
  }

  let before = performance.now(), shown = false;
  function frame(now: number) {
    const ms = now - before, dt = Math.min(0.1, ms / 1000); before = now; clock += dt;
    if (playing) {
      let controls = input.read(dt); noticed -= dt; judged -= dt; views.tiltBy(input.tilt * 0.9 * dt);
      if (flight.phase === 'air') {
        const changed = link.update(dt, signalAt(flight.position, FIELD, groundHeight), controls);
        if (changed === 'returned') say(link.pilot === 'auto' ? 'Sinyal pulih. AUTO dilanjutkan.' : 'Kendali kembali ke Anda.');
        const onApproach = link.pilot === 'auto' && autopilot.active?.kind === 'land';
        if (!dead() && flight.battery.needsReturn(flight) && link.returnForBattery()) {
          if (!onApproach) autopilot.start([{ kind: 'land' }], flight, true);
          noticed = 0;
          sound.cue('alarm');
        }
        if (link.pilot === 'auto' || link.landing) {
          const step = autopilot.step(flight, sortie.bay.wait, sortie.ready);
          controls = step.controls; input.setThrottle(input.throttle + (controls.throttle - input.throttle) * Math.min(1, 3 * dt)); controls.throttle = input.throttle;
          if (step.drop && sortie.ready && sortie.drop()) sound.cue('doors');
          if (step.status === 'done-rtl' || step.status === 'aborted-rtl') {
            if (link.landing) link.releaseLanding();
            link.toggle();
          }
          if (step.notice) say(step.notice);
        } else if (link.pilot === 'rtl' || link.pilot === 'failsafe') {
          controls = homeward(flight, FIELD); input.setThrottle(input.throttle + (controls.throttle - input.throttle) * Math.min(1, 3 * dt)); controls.throttle = input.throttle;
        }
      }
      if (dead()) { input.setThrottle(0); controls.throttle = 0; }
      flight.assisted = settings.assisted || link.pilot !== 'player' || gcsAssist;
      const wasLow = flight.battery.low;
      const part = flight.advance(dt, controls);
      if (!wasLow && flight.battery.low) sound.cue('alarm');
      if (flight.battery.empty) {
        if (link.landing) link.releaseLanding();
        input.setThrottle(0);
        noticed = 0;
      }
      craft.root.position.lerpVectors(flight.lastPosition, flight.position, part); craft.root.quaternion.slerpQuaternions(flight.lastAttitude, flight.attitude, part);
      craft.setSurfaces(flight.surfaces);
      if (flight.phase === 'air') airborne += dt;
      if (flight.phase === 'air' && (trailTick += dt) >= 0.5) {
        trailTick = 0;
        const last = trail.at(-1);
        if (!last || Math.hypot(flight.position.x - last.x, flight.position.z - last.z) >= 15) {
          trail.push({ x: flight.position.x, z: flight.position.z });
          if (trail.length > 400) trail.shift();
        }
      }
      // Stopped, the blades lie level: a blade pointing down would be the first thing to touch the grass.
      if (flight.power > 0.02 || (flight.phase === 'air' && flight.above > 4)) prop += (6 + flight.power * 46) * dt;
      else { const rest = Math.round((prop - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2; prop += (rest - prop) * (1 - Math.exp(-9 * dt)); }
      craft.setProp(prop, flight.power);
      craft.setTilt(THREE.MathUtils.clamp(views.tilt + Math.asin(sight.set(0, 0, -1).applyQuaternion(craft.root.quaternion).y), 0, TILT_MAX));
      impact.update(flight, over, still.matches, camera);
      if (flight.impact && was !== 'crashed' && views.onboard) views.show('chase', flight.heading);
      views.update(dt, craft.root.position, craft.root.quaternion, flight.heading, flight.speed, flight.phase === 'rail' && !launched, floor);
      sortie.update(dt, camera, views.onboard, views.tilt, link.pilot === 'auto'); readouts(); showLens();
      if (flight.phase !== was) { was = flight.phase; if (was === 'slide') sound.cue('belly'); if (was === 'crashed') sound.cue('crash'); }
      const lost = link.countdown > 0 || link.pilot === 'failsafe'; if (lost && !warned) sound.cue('alarm'); warned = lost;
      if ((flight.phase === 'stopped' || flight.phase === 'crashed') && (over += dt) > (flight.impact && !still.matches ? 1.65 : 0.8)) { if (gcs.open) { gcs.hide(); gcsAssist = false; input.muted = false; gcsFromMenu = false; } showResult(true); } else if (ending > 0 && (ending -= dt) <= 0) { if (gcs.open) { gcs.hide(); gcsAssist = false; input.muted = false; gcsFromMenu = false; } showResult(false); }
    } else if (place) {
      flight.time += dt;
      ashore(dt);
      if (hangar.on) updateThrottle();
    }
    sound.update(playing ? { power: flight.power, speed: flight.speed, away: craft.root.position.distanceTo(camera.position), sliding: flight.phase === 'slide' } : hangar.on ? { power: hangar.power * 0.7, speed: 0, away: STAND.distanceTo(camera.position), sliding: false } : null);
    const moving = playing || !!place, eye = camera.position; field.sock.update(windAt(field.sock.at, 4, flight.time, settings.wind, breeze), flight.time);
    if (!gcs.open || gcs.tab !== 'plan') world.update(moving ? dt : 0, eye, craft.root.position, breeze, edge(eye.x, eye.z), playing ? views.zoom : 1); field.updatePapi(craft.root.position, camera.position);
    if (gcs.open) {
      gcs.setLocked(link.pilot === 'auto');
      if (gcs.tab === 'plan') {
        if (!shown) { shown = true; $('loading').hidden = true; }
        requestAnimationFrame(frame);
        return; // zero 3D render cost while planning
      }
      // Fly Data: render only inside the live cam frame via scissor test (no full-screen render).
      const r = gcs.camRect();
      const angleDiff = Math.atan2(Math.sin(flight.heading - gcsYaw), Math.cos(flight.heading - gcsYaw));
      gcsYaw += angleDiff * (1 - Math.exp(-12 * dt));
      if (r.width > 0 && r.height > 0) {
        const aspect = r.width / r.height;
        if (Math.abs(gcsCamera.aspect - aspect) > 0.01) gcsCamera.aspect = aspect;
        craft.eye(gcsCamera.position);
        gcsCamera.position.y = Math.max(gcsCamera.position.y, floor(gcsCamera.position.x, gcsCamera.position.z) + 0.5);
        if (gcs.cam === 'fpv') {
          gcsCamera.quaternion.copy(craft.root.quaternion);
          gcsCamera.fov = aspect < 1 ? 92 : 78;
        } else {
          gcsCamera.up.set(0, 1, 0);
          gcsCamera.quaternion.setFromEuler(gcsGaze.set(-views.tilt, -gcsYaw, 0));
          gcsCamera.fov = aspect < 1 ? 74 : 62;
        }
        gcsCamera.updateProjectionMatrix();
        if (link.strength >= LOST) {
          renderer.info.reset();
          renderer.setScissorTest(true);
          const box = [r.left, canvas.clientHeight - (r.top + r.height), r.width, r.height] as const;
          renderer.setViewport(...box);
          renderer.setScissor(...box);
          renderer.render(scene, gcsCamera);
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
        }
      }
      const noLink = link.strength < LOST;
      let aimPx: { x: number; y: number } | null = null;
      if (!noLink && settings.aim && sortie.drops && flight.phase === 'air' && sortie.bay.loaded && !sortie.falls && r.width > 0) {
        gcsCamera.updateMatrixWorld();
        sight.copy(sortie.aim()).project(gcsCamera);
        if (Math.abs(sight.x) < 0.95 && Math.abs(sight.y) < 0.95 && sight.z < 1) {
          aimPx = { x: ((sight.x + 1) / 2) * r.width, y: ((1 - sight.y) / 2) * r.height };
        }
      }
      const nose = sight.set(0, 0, -1).applyQuaternion(flight.attitude);
      const modeLabel = noLink ? 'NO LINK' : link.pilot === 'auto' ? 'AUTO' : link.pilot === 'rtl' || link.pilot === 'failsafe' ? 'RTL' : flight.assisted ? 'FBWA' : 'Manual';
      const payloadState = !sortie.drops ? '-' : sortie.ready ? 'Loaded' : sortie.bay.loaded && !sortie.bay.dropping ? 'Falling' : 'Reloading';
      const activeIdx = link.pilot === 'auto' ? autopilot.index : -1;
      const activeCmd = link.pilot === 'auto' ? autopilot.active : null;
      const cmdDist = activeCmd && 'x' in activeCmd ? Math.hypot(activeCmd.x - flight.position.x, activeCmd.z - flight.position.z) : null;
      gcs.updateFly({
        phase: flight.phase,
        mode: modeLabel,
        asMs: flight.speed,
        gsMs: Math.hypot(flight.velocity.x, flight.velocity.z),
        altM: Math.round(flight.position.y - FIELD.height),
        vsMs: flight.velocity.y,
        hdgDeg: flight.heading * 57.296 + NORTH,
        pitchRad: Math.asin(THREE.MathUtils.clamp(nose.y, -1, 1)),
        rollRad: flight.bank,
        thrPct: input.throttle * 100,
        batteryPct: flight.battery.percent,
        batteryAlert: batteryAlert(),
        linkPct: link.strength * 100,
        linkWeak: link.strength < WEAK,
        noLink,
        runwayDist: Math.hypot(FIELD.x - flight.position.x, FIELD.z - flight.position.z),
        flightTime: airborne,
        cmdLabel: link.pilot === 'auto' ? (activeCmd ? `${activeIdx + 1}/${autopilot.commands.length} ${activeCmd.kind.toUpperCase()}` : 'RTL') : modeLabel,
        cmdDist,
        payloadState,
        hasPlan: !!autoPlan?.length && !link.landing,
        dead: dead(),
        subjectAvailable: !!sortie.mission?.subject,
        canDrop: sortie.drops,
        dropReady: sortie.ready,
        autoActive: link.pilot === 'auto',
        rtlActive: link.pilot === 'rtl' || link.pilot === 'failsafe',
        tiltRad: views.tilt,
        aimPx,
        craft: { x: flight.position.x, z: flight.position.z, heading: flight.heading },
        trail,
        activeIndex: activeIdx,
      }, still.matches);
      if (!shown) { shown = true; $('loading').hidden = true; }
      requestAnimationFrame(frame);
      return;
    }
    renderer.info.reset();
    // Only the main view can be enclosed. The gimbal may still see the strip.
    world.exterior.visible = !hangar.on || !enclosedView(camera);
    if (hdr && settings.cinema) (cinema ??= new Cinema()).draw(renderer, scene, camera, settings.blur && playing && !still.matches);
    else renderer.render(scene, camera);
    world.exterior.visible = true;
    if (!small && quality.scale === 1) rays.draw(renderer, camera); // the first thing to go when frames take too long
    if (playing && views.binoculars) pilotInset.draw(renderer, scene, camera);
    if (hangar.on && !$('hangar').classList.contains('clean')) { hangar.label(camera, canvas.clientWidth, canvas.clientHeight); hangar.inset(renderer, scene); }
    if (playing && airborne > 1 && quality.feed(ms)) { world.power = quality.power; resize(); }
    if (!shown) { shown = true; $('loading').hidden = true; }
    requestAnimationFrame(frame);
  }

  renderer.info.autoReset = false; world.shine(false); flight.toLauncher(ON_RAIL); pose();
  showLauncher(); world.update(0, camera.position, ON_RAIL);
  stage(4, 'Menyiapkan tampilan penerbangan…');
  await renderer.compileAsync(scene, camera);
  { // reading one pixel waits until the card is done, so this is its real time
    const gl = renderer.getContext(), pixel = new Uint8Array(4), times = Array.from({ length: 5 }, () => { const from = performance.now(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return performance.now() - from; });
    world.power = quality.power = fitting(times.sort((a, b) => a - b)[1], world.power);
  }
  settle('missions');
  setTimeout(() => { for (const id of Object.keys(AIRFRAMES) as AirframeId[]) if (id !== flight.model.id) prepare(id).catch(() => {}); }, 1500); // the other aircraft (360 kB), so that the choice answers at once
  Object.assign(window, { espyro: { craft, hangar, flight, input, link, autopilot, gcs, sortie, views, sound, progress, rays, renderer, scene, camera, world, ortho, setAutoPlan: (p: AutoCommand[] | null) => { autoPlan = p; } } }); // for the page test and for measuring
  requestAnimationFrame((now) => { before = now; frame(now); });
}
