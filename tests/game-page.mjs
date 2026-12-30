// Flies the built game in a real browser: keyboard, two thumbs, both phone directions, and a browser without WebGL.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const OUT = 'tests/out', PORT = Number(process.env.PORT ?? 4318); mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ok = (value, text) => { if (!value) throw new Error(text); };

/** Changes something in the settings, from the pause or from the menu. */
const set = async (page, work) => { await page.locator('dialog[open]').getByRole('button', { name: 'Settings' }).click(); await opened(page, 'settings'); await work(page.locator('#settings')); await page.getByRole('button', { name: 'Done' }).click(); await page.waitForFunction(() => !document.getElementById('settings').open); };
/** `node tests/game-page.mjs mission` runs only the flights with that word in their name. */
// Isolate frame-timed input tests when several WebGL contexts share a GPU.
async function batch(flights) {
  if (process.env.ESPYRO_SERIAL === '1') {
    for (const args of flights) await run(...args);
  } else await Promise.all(flights.map(args => run(...args)));
}
async function run(name, options, work) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  const context = await browser.newContext(options), page = await context.newPage(), errors = [], began = Date.now();
  page.setDefaultTimeout(15000);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  if (name === 'game-nowebgl') await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type.startsWith('webgl') ? null : get.call(this, type, ...rest); }; });
  await page.goto(`http://localhost:${PORT}/`);
  try { await work(page); if (name !== 'game-nowebgl') ok(!errors.length, 'console is not clean'); } catch (e) { await page.screenshot({ path: `${OUT}/${name}-failed.png` }); throw new Error(`${name}: ${e.message}\n${errors.join('\n')}`); }
  await context.close(); console.log(`${name} ok, ${((Date.now() - began) / 1000).toFixed(0)} s`);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const state = (page) => page.evaluate(() => { const f = window.espyro.flight; return { phase: f.phase, crash: f.crash, speed: f.speed, bank: f.bank, heading: f.heading, y: f.position.y, z: f.position.z, throttle: window.espyro.input.throttle, assisted: f.assisted }; });
/** Waits for a condition on the flight; `f` and `i` are the flight and the input. */
const until = (page, test, timeout = 15000) => page.waitForFunction(`(() => { const f = window.espyro.flight, i = window.espyro.input; return ${test}; })()`, null, { timeout }).catch(async () => { throw new Error(`never: ${test}, but ${JSON.stringify(await state(page))}`); });
const choose = async (page, id) => {
  if (await page.locator('#mission-picker').isHidden()) {
    await page.locator('#open-missions').click();
    await page.waitForFunction(() => !document.getElementById('mission-picker').hidden);
  }
  await page.locator(`#missions input[value=${id}]`).check({ force: true });
};
const opened = (page, id) => page.waitForFunction((d) => document.getElementById(d).open, id, { timeout: 30000 });
/** Waits for the main hub / mission menu to be open and settled. */
const menu = async (page) => { await opened(page, 'menu'); await still(page); };
/** The blade between two places has gone. */
const still = (page) => page.waitForFunction(() => !document.getElementById('sweep').matches(':popover-open'));
const closed = async (page) => { await page.waitForFunction(() => !document.querySelector('dialog[open]') && !document.getElementById('hud').hidden); await page.waitForTimeout(80); }; // the close event comes just after the dialog has gone
const place = (page, x, y, z, speed = 20, power = 0.2) => page.evaluate(([x, y, z, speed, power]) => { const { flight, input } = window.espyro; flight.toAir(flight.position.clone().set(x, y, z), 0, speed, power); input.throttle = power; }, [x, y, z, speed, power]);
const airborne = async (page) => {
  await page.getByRole('button', { name: 'Launcher Start' }).click();
  await closed(page);
  await page.evaluate(() => {
    const { flight, input, sortie } = window.espyro;
    const s = sortie.mission?.plan.start ?? { x: 0, y: 112, z: 880, heading: 0, power: 0.5 };
    flight.toAir(flight.position.clone().set(s.x, s.y, s.z), s.heading, 27, s.power);
    input.throttle = s.power;
  });
  await page.waitForTimeout(80);
};
async function fits(page, where) {
  const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth)]);
  ok(wide[0] <= wide[1] && !(wide[2] > 0), `${where}: content is wider than the screen ${wide}`);
  const tiny = await page.evaluate(() => [...document.querySelectorAll('button, label, input[type=range], #gas, #stick')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && (r.height < 44 || r.width < 44); }).map((e) => e.id || e.textContent));
  ok(!tiny.length, `${where}: touch target below 44 px: ${tiny}`);
  const covered = await page.evaluate(() => { const r = [...document.querySelectorAll('#gauges, #bar, #pause, #cam, #gcs-btn, #binoculars, #free-camera, #pilot-inset, #modes, #hint, #task, #strip, #tilt, #wind, #legend, #launch, #to-gimbal, #report, #drop, #verdict.on, #stick, #gas, #gas span, .wall h2, #views, #leave, #panel-toggle, #bench, #try, .home-rail, .home-brief, #dock-head, #missions, #brief')].map((e) => [e.id || e.className || 'label', e.getBoundingClientRect()]).filter(([, b]) => b.width); return r.flatMap(([a, p], i) => r.slice(i + 1).filter(([, q]) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom).map(([b]) => `${a} on ${b}`)); });
  ok(!covered.length, `${where}: ${covered}`);
}

async function keyboard(page) {
  // Opens directly on the frameless editorial home screen over the live launcher.
  await menu(page); await page.waitForTimeout(200); await shot(page, 'game-menu'); await fits(page, 'menu');
  ok((await page.evaluate(() => document.activeElement.textContent.trim())) === 'Launcher Start', 'Launcher Start is not focused at the start');
  ok((await page.locator('#menu').getByRole('button', { name: 'Air Start' }).count()) === 0, 'Air Start should not be shown for default mission');
  await page.keyboard.press('Escape'); await page.waitForTimeout(80); ok(await page.evaluate(() => document.getElementById('menu').open), 'Escape closed the root home screen');
  await page.locator('#menu [data-open=settings]').click(); await opened(page, 'settings'); await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.getElementById('settings').open); ok(await page.evaluate(() => document.getElementById('menu').open), 'Settings did not return to home');
  // Short wide laptop home screen stays frameless and clear.
  await page.setViewportSize({ width: 1366, height: 660 }); await page.waitForTimeout(200); await shot(page, 'game-menu-short'); await fits(page, 'menu short');
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(150);
  // Open the on-demand Mission Picker, check every mission plan and launch buttons, then close with Escape.
  await page.locator('#open-missions').click(); await page.waitForFunction(() => !document.getElementById('mission-picker').hidden); await page.waitForTimeout(150); await shot(page, 'game-missions-picker');
  const checkStartVisible = async (where) => {
    const bad = await page.evaluate(() => {
      const m = document.getElementById('mission-picker');
      const btns = [...m.querySelectorAll('.go button')].filter((b) => !b.hidden);
      return { overflow: document.getElementById('menu').scrollHeight > innerHeight + 1, canvas: document.getElementById('plan').width, clipped: btns.filter((b) => b.getBoundingClientRect().bottom > innerHeight + 0.5).map((b) => b.textContent) };
    });
    ok(!bad.overflow && bad.canvas > 0 && !bad.clipped.length, `${where}: ${JSON.stringify(bad)}`);
  };
  for (const id of ['keliling', 'gerbang', 'survei', 'sungai', 'suar', 'luncur', 'bebas', 'dekat']) {
    await choose(page, id); await page.waitForTimeout(40); await fits(page, `menu, ${id}`); await checkStartVisible(`menu, ${id}`);
    const hasAir = (await page.locator('#mission-picker .go button', { hasText: 'Air Start' }).count()) > 0;
    ok(hasAir === (id === 'luncur'), `mission ${id}: Air Start should ${id === 'luncur' ? 'be shown' : 'be hidden'}`);
  }
  await page.keyboard.press('Escape'); await page.waitForFunction(() => document.getElementById('mission-picker').hidden && !document.getElementById('home-stage').hidden);
  await page.locator('#home-stage [data-do=launcher]').focus();
  await page.keyboard.press('Enter'); await closed(page); ok((await state(page)).phase === 'rail', 'not on the launcher');
  // Look around before the launch, right in front of the nose; the launch brings the camera back behind the aircraft.
  const side = () => page.evaluate(() => { const { camera, flight } = window.espyro; return { z: camera.position.z - flight.position.z, away: camera.position.distanceTo(flight.position) }; });
  await page.waitForTimeout(100); ok((await side()).z > 3, 'the camera does not start behind the aircraft'); const arrow = () => page.evaluate(() => Math.abs(((parseFloat(document.querySelector('#wind svg').style.rotate) % 360) + 360) % 360 - 180)); ok((await arrow()) < 20, 'looking north, the wind arrow does not point at the player'); await page.mouse.move(400, 500); await page.mouse.down(); await page.mouse.move(400 + Math.PI / 0.006, 470, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(100); ok((await side()).z < -3, 'the camera does not turn on the launcher'); ok((await arrow()) > 160, 'the wind arrow does not turn with the view'); await shot(page, 'game-look');
  await page.keyboard.press('Space'); await until(page, "f.phase === 'air'", 4000); await page.waitForTimeout(1500); const back = await side(); ok(back.z > 3 && back.away < 7, `the camera does not come back: ${JSON.stringify(back)}`); await until(page, 'f.position.y > 29'); await shot(page, 'game-climb');
  const star = () => page.evaluate(() => { const c = document.getElementById('compass').getBoundingClientRect(), s = document.querySelector('#compass .task').getBoundingClientRect(); return (s.x + s.width / 2 - c.x) / c.width; }); ok((await star()) < 0.3, 'point 1 lies to the left, but the compass does not say so');
  await page.keyboard.down('d'); await until(page, 'f.bank > 0.6 && f.heading > 0.3'); await shot(page, 'game-turn'); await page.keyboard.up('d'); await until(page, 'Math.abs(f.bank) < 0.05');
  await until(page, 'i.throttle === 0.55'); // the launch power has settled to cruise by itself
  await page.keyboard.down('Shift'); await until(page, 'i.throttle === 1'); await page.keyboard.up('Shift');
  await page.keyboard.down('s'); await until(page, 'f.climb > 0.2'); await page.keyboard.up('s');
  await page.keyboard.press('Escape'); await opened(page, 'paused'); ok((await page.locator('#paused').getByRole('button', { name: 'Air Start' }).count()) === 0, 'Paused dialog should not show Air Start'); const held = await state(page); await page.waitForTimeout(300); ok((await state(page)).y === held.y, 'the aircraft moves during a pause');
  await page.locator('dialog[open]').getByRole('button', { name: 'Settings' }).click(); await opened(page, 'settings'); await page.locator('#settings').getByLabel('Manual').check(); await shot(page, 'game-settings'); await fits(page, 'settings'); await page.keyboard.press('Escape'); ok(await page.evaluate(() => document.getElementById('paused').open), 'Escape in the settings also ends the pause'); await page.keyboard.press('Escape'); await closed(page); ok(!(await state(page)).assisted, 'manual mode is not used');
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await set(page, (s) => s.getByLabel('FBWA').check()); await page.getByRole('button', { name: 'Resume' }).click(); await closed(page);
}
async function landing(page) {
  await page.evaluate(() => localStorage.setItem('espyro-flight', '{"wind":false}')); await page.reload(); // hands off, so without wind; tests/air.test.ts lands in it
  await menu(page); await airborne(page); ok((await state(page)).phase === 'air', 'failed to enter airborne test state');
  await place(page, 0.6, 16 + 150 * 0.105, 199, 19, 0.15); await page.keyboard.down('z'); await page.waitForTimeout(2500); await shot(page, 'game-final');
  await opened(page, 'result'); await page.keyboard.up('z'); await shot(page, 'game-landed'); await fits(page, 'result');
  const text = await page.locator('#result').innerText(); ok(/^(Smooth|Runway) Landing/.test(text) && text.includes('Centerline Offset'), `landing reads: ${text}`);
  await page.keyboard.press('Enter'); await closed(page); ok((await state(page)).phase === 'rail', 'Enter does not lead back to the launcher');
}
async function crash(page) {
  await menu(page); await airborne(page); await shot(page, 'game-air');
  await page.getByRole('button', { name: 'Pause' }).click(); await opened(page, 'paused'); await set(page, (s) => s.getByLabel('Manual').check()); await page.keyboard.press('Escape'); await closed(page);
  await page.reload(); await menu(page); ok(!(await state(page)).assisted, 'the mode is forgotten after a reload');
  await airborne(page); await place(page, 4300, 40, -3300, 24, 0.3); await page.keyboard.down('w'); await page.waitForTimeout(900); await page.keyboard.up('w');
  await until(page, 'f.phase === "crashed"');
  await page.waitForTimeout(260);
  await shot(page, 'game-splash');
  await opened(page, 'result'); await shot(page, 'game-crash'); ok((await page.locator('#result-title').textContent()) === 'Water Impact', 'wrong reason for the crash');
  ok((await page.locator('#result').getByRole('button', { name: 'Air Start' }).count()) === 0, 'Result dialog should not show Air Start');
  await page.getByRole('button', { name: 'Launcher Start' }).click(); await closed(page); await page.waitForTimeout(400); const s = await state(page); ok(s.phase === 'rail' && !s.crash, 'does not reset to launcher after a crash');
  await place(page, 0, 16.65, 25, 24, 0);
  await page.evaluate(() => {
    const f = window.espyro.flight;
    f.attitude.setFromAxisAngle(f.velocity.clone().normalize(), 0.9);
    f.velocity.y = -4;
  });
  await until(page, 'f.phase === "crashed"');
  await page.waitForTimeout(350);
  await shot(page, 'game-wing-impact');
  ok(await page.evaluate(() => {
    const { craft, flight } = window.espyro;
    return flight.impact.part === 'wingR' && craft.parts.wingR.parent !== craft.frame && craft.parts.wingL.parent === craft.frame;
  }), 'wrong wing detached');
  await opened(page, 'result');
  await page.locator('#result').getByRole('button', { name: 'Launcher Start' }).click();
  await closed(page);
  ok(await page.evaluate(() => {
    const { craft, flight } = window.espyro;
    return !flight.impact && craft.parts.wingR.parent === craft.frame;
  }), 'damaged wing after retry');
}
async function link(page) {
  await menu(page); await airborne(page);
  const reads = (text) => page.waitForFunction((t) => document.getElementById('hint').textContent.includes(t), text), lens = () => page.evaluate(() => { const { camera, flight } = window.espyro; return { fov: camera.fov, away: camera.position.distanceTo(flight.position), x: camera.position.x }; });
  await page.keyboard.press('c'); await reads('FPV Camera'); await page.keyboard.press('c'); await reads('Gimbal Camera'); await page.keyboard.press('c'); await reads('Free Camera'); await page.waitForTimeout(100); const before = await lens(); await page.mouse.move(500, 500); await page.mouse.down(); await page.mouse.move(250, 480, { steps: 5 }); await page.mouse.up(); await page.mouse.wheel(0, 600); await page.waitForTimeout(100);
  const after = await lens(); ok(after.away > before.away * 1.3 && Math.abs(after.x - before.x) > 2, 'the free camera does not turn or zoom');
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await page.keyboard.press('Escape'); await closed(page); await page.getByRole('button', { name: 'Next camera' }).click(); await reads('Pilot Camera'); await page.waitForTimeout(100); const pilot = await lens(); ok(pilot.away > 500 && pilot.fov === 56 && pilot.x < -5, 'pilot moved off the shoulder or auto-zoomed');
  await page.keyboard.press('b');
  await page.locator('#pilot-inset').waitFor();
  ok((await lens()).fov === pilot.fov, 'the close-up zoomed the pilot view');
  await fits(page, 'pilot binoculars');
  await shot(page, 'game-binoculars');
  await page.getByRole('button', { name: 'Binoculars' }).click();
  await page.locator('#pilot-inset').waitFor({ state: 'hidden' });
  await page.keyboard.press('c'); await reads('Chase Camera');
  await page.keyboard.press('h'); await reads('RTL aktif'); await until(page, 'Math.abs(f.bank) < 1 && f.phase === "air"'); await shot(page, 'game-rtl'); await page.keyboard.down('a'); await reads('Kendali kembali'); await page.keyboard.up('a'); ok((await page.locator('#rtl').getAttribute('aria-pressed')) === 'false', 'RTL stays on');
  await place(page, -4330, 200, 0, 27, 0.5); await reads('RTL aktif dalam'); ok((await page.locator('#link').textContent()) === 'NO LINK' && (await page.locator('#bars .on').count()) === 0, 'the link bars do not show the loss'); await shot(page, 'game-edge'); await fits(page, 'edge'); await page.waitForFunction(() => window.espyro.link.pilot === 'failsafe', null, { timeout: 14000 }); await reads('RTL membawa');
  await until(page, '(f.velocity.x > 15)'); await place(page, -1500, 200, 0, 27, 0.5); await reads('Kendali kembali');
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await set(page, (s) => s.getByLabel('Wind').uncheck()); await page.keyboard.press('Escape'); await closed(page); await page.waitForTimeout(100); ok((await page.evaluate(() => window.espyro.flight.wind.length())) === 0, 'the wind does not stop');
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await page.getByRole('button', { name: 'Restart Mission' }).click(); await closed(page); for (let i = 0; i < 4; i++) await page.keyboard.press('c'); await page.waitForTimeout(150); await shot(page, 'game-pilot'); await page.keyboard.press('Space'); await until(page, 'f.position.z < -40'); await shot(page, 'game-pilot-launch');
  await place(page, 700, 70, 100, 25, 0.5); await page.waitForTimeout(1800); await shot(page, 'game-pilot-east');
}
async function modes(page) {
  await menu(page); await airborne(page);
  const active = () => page.evaluate(() => [...document.querySelectorAll('#modes [aria-pressed=true]')].map((b) => b.id).join()), is = async (id, why) => { await page.waitForFunction((x) => [...document.querySelectorAll('#modes [aria-pressed=true]')].map((b) => b.id).join() === x, id, { timeout: 3000 }).catch(async () => { throw new Error(`${why}: ${await active()} instead of ${id}`); }); };
  await is('fbwa', 'at the start'); ok((await page.locator('#bars .on').count()) === 5, 'a good link does not show five bars'); await page.keyboard.press('m'); await is('manual', 'key M'); ok(!(await state(page)).assisted, 'Manual shows, but the assistant still flies'); await page.keyboard.press('m'); await is('fbwa', 'key M again');
  await page.click('#rtl'); await is('rtl', 'button RTL'); await page.waitForTimeout(300); await shot(page, 'game-mode-rtl'); await page.click('#manual'); await is('manual', 'button Manual during RTL'); ok((await page.evaluate(() => window.espyro.link.pilot)) === 'player', 'RTL goes on under Manual'); await page.click('#fbwa'); await is('fbwa', 'button FBWA');
  await page.keyboard.press('2'); await is('manual', 'number 2');
  await page.keyboard.press('Numpad1'); await is('fbwa', 'numpad 1');
  await page.keyboard.press('3'); await is('fbwa', 'AUTO without a plan');
  await page.evaluate(() => window.espyro.setAutoPlan([{kind: 'waypoint', x: 0, z: -550, alt: 95}, {kind: 'land'}]));
  await page.keyboard.press('3'); await is('auto', 'number 3');
  await page.keyboard.press('Numpad3'); await is('auto', 'reselect AUTO');
  await page.keyboard.press('4'); await is('rtl', 'number 4');
  await page.keyboard.press('4'); await is('rtl', 'reselect RTL');
  await page.keyboard.press('1'); await is('fbwa', 'return to FBWA');
  await page.evaluate(() => window.espyro.setAutoPlan(null));
  // Sound: runs after the first press, and both parts can be switched off alone.
  const sound = () => page.evaluate(() => window.espyro.sound.state); await page.waitForTimeout(500); const on = await sound(); ok(on.running && on.effects > 0.5 && on.music > 0.15, `no sound: ${JSON.stringify(on)}`);
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await page.waitForTimeout(500); ok((await sound()).effects < 0.02, 'the motor is heard during a pause'); await set(page, (s) => s.getByLabel('Sound Effects').uncheck()); await page.keyboard.press('Escape'); await closed(page); await page.waitForTimeout(400); const quiet = await sound(); ok(quiet.effects < 0.02 && quiet.music > 0.15, `effects do not stop alone: ${JSON.stringify(quiet)}`);
  // Free flight: the star of a mission is an invitation.
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await set(page, (s) => s.getByLabel('Music').uncheck()); await page.getByRole('button', { name: 'Missions' }).click(); await opened(page, 'menu'); await choose(page, 'bebas'); await airborne(page); await page.waitForTimeout(1600); ok((await sound()).music < 0.02, 'the music does not stop'); ok(await page.locator('#task').isHidden() && await page.locator('#report').isHidden(), 'free flight shows a mission');
  await place(page, -500, 90, -900, 27, 0.5); await page.waitForFunction(() => window.espyro.sortie.mission?.plan.id === 'keliling', null, { timeout: 12000 }); ok((await page.locator('#task').innerText()).includes('Target 1/5'), 'the mission is not shown');
}
/** Flies the near mission: a drop by the mark, a report, a drop on the wrong place, and the landing. */
async function mission(page) {
  await page.evaluate(() => localStorage.setItem('espyro-flight', '{"wind":true}')); await page.reload(); await menu(page); await airborne(page);
  await page.evaluate(() => { const { sortie } = window.espyro; ['orange', 'blue', 'red'].forEach((k, i) => { sortie.mission.points[i].kind = k; }); });
  const over = (back) => page.evaluate((b) => { const { flight, sortie, input } = window.espyro, t = sortie.mission.target; flight.toAir(flight.position.clone().set(t.x, 95, t.z + b), 0, 26, 0.45); input.throttle = 0.45; }, back), verdict = (word) => page.waitForFunction((w) => { const v = document.getElementById('verdict'); return v.classList.contains('on') && v.textContent.includes(w); }, word, { timeout: 12000 }).catch(async () => { throw new Error(`no ${word}: ${JSON.stringify(await page.evaluate(() => { const { sortie, flight } = window.espyro, m = sortie.mission; return { scores: m.scores, kinds: m.points.map((p) => p.kind), fall: sortie.fall.position, falls: sortie.falls, at: flight.position, time: flight.time }; }))}`); });
  await over(330); await page.keyboard.press('t'); await page.waitForFunction(() => document.getElementById('hint').textContent.includes('belum terlihat')); // not in the chase view
  await page.keyboard.press('g'); await page.waitForTimeout(100); const tilt = () => page.evaluate(() => window.espyro.views.tilt), first = await tilt(); await page.keyboard.down('f'); await page.waitForTimeout(400); await page.keyboard.up('f'); ok((await tilt()) > first + 0.1, 'F does not tilt the gimbal down');
  await page.mouse.move(700, 400); const low = await tilt(); await page.mouse.wheel(0, -500); await page.waitForTimeout(500); ok((await tilt()) < low - 0.1, 'the wheel does not tilt the gimbal'); await page.evaluate(() => { window.espyro.views.wanted = 0.6; });
  await page.keyboard.press('t'); await page.waitForFunction(() => /oranye|Terlalu jauh/.test(document.getElementById('hint').textContent));
  await over(260); // the checks above may have flown past the point on a busy machine
  await page.waitForFunction(() => { const { sortie } = window.espyro, a = sortie.aim(), t = sortie.mission.target; if (a.z > t.z + 1) return false; window.espyro.flight.position.x += t.x - a.x; dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); return true; }, null, { polling: 'raf' }); /* a player steers the mark onto the tarp; here the drift by the wind is taken out at once */ await page.waitForTimeout(900); await shot(page, 'game-gimbal');
  await verdict('ON TARGET'); await shot(page, 'game-tepat'); await fits(page, 'verdict'); ok((await page.locator('#task').innerText()).includes('Target 2/3'), 'the mission does not go on');
  await over(230); await page.waitForTimeout(300); await shot(page, 'game-blue'); await page.click('#report'); await verdict('REPORTED');
  await over(130); await page.waitForTimeout(100); await page.click('#drop'); await page.waitForTimeout(700); ok(await page.locator('#drop').isDisabled(), 'a second package can leave at once'); const light = await page.evaluate(() => window.espyro.flight.mass); ok(light < 4, `the aircraft weighs ${light} kg without its package`); await page.waitForFunction(() => window.espyro.sortie.mission.done || document.getElementById('verdict').classList.contains('on') && document.getElementById('verdict').textContent.includes('NOT COUNTED'), null, { timeout: 12000 });
  await page.evaluate(() => { const m = window.espyro.sortie.mission; if (!m.done) m.landed(m.target.x + 20, m.target.z); }); await page.keyboard.press('g');
  await place(page, 0.6, 16 + 150 * 0.105, 199, 19, 0.15); await page.keyboard.down('z'); await opened(page, 'result'); await page.keyboard.up('z'); await shot(page, 'game-mission-result'); await fits(page, 'mission result');
  const text = await page.locator('#result').innerText(); ok(text.includes('2 dari 3 target benar di Short Range Delivery.') && text.includes('Target 1, orange') && text.includes('REPORTED'), `mission reads: ${text}`);
  ok((await page.locator('#won [role=img]').getAttribute('aria-label')) === '2/3 stars', 'wrong stars for two of three points');
  await page.keyboard.press('Enter'); await closed(page); ok(await page.evaluate(() => window.espyro.sortie.mission.number === 1 && !window.espyro.sortie.mission.done), 'a finished mission does not start again');
}
/** The hangar beside the pit: every part moves by the same keys and thumbs as in flight. `press` clicks or taps. */
const surface = (page, i, text) => page.waitForFunction(([n, t]) => document.querySelectorAll('#tags b')[n].textContent === t, [i, text], { timeout: 4000 }).catch(async () => { throw new Error(`surface ${i} should be "${text}" but is "${await page.locator('#tags b').nth(i).textContent()}"`); });
const stand = async (page, press) => { await opened(page, 'menu'); await still(page); await press(page.getByRole('button', { name: 'Hangar' })); await page.waitForFunction(() => window.espyro.hangar.on && window.espyro.flight.phase === 'rail' && !document.getElementById('tags').hidden); await still(page); await page.waitForTimeout(200); };
async function hangar(page) {
  await stand(page, (b) => b.click()); await shot(page, 'game-hangar'); await fits(page, 'hangar'); ok((await page.evaluate(() => window.espyro.craft.root.position.distanceTo(window.espyro.flight.position))) > 20, 'the aircraft does not stand in the hangar');
  await page.keyboard.down('d'); await page.keyboard.down('s'); await surface(page, 1, '20° up'); await surface(page, 2, '23° up'); await surface(page, 3, '23° up'); await page.keyboard.up('d'); await page.keyboard.up('s'); await page.keyboard.down('e'); await surface(page, 2, '23° up'); await surface(page, 3, '23° down'); await page.keyboard.up('e');
  for (const [name, file] of [['Nose', 'nose'], ['Belly', 'belly'], ['Tail', 'tail']]) { await page.getByRole('button', { name, exact: true }).click(); if (file === 'belly') await page.getByRole('button', { name: 'Open Doors' }).click(); await page.waitForTimeout(900); await shot(page, `game-hangar-${file}`); }
  await page.locator('#tilt-set').focus(); await page.keyboard.press('End'); await page.waitForFunction(() => document.getElementById('tilt-now').textContent === '−90°'); await shot(page, 'game-hangar-down'); ok(await page.getByRole('button', { name: 'Close Doors' }).isVisible(), 'the door button does not change');
  await page.locator('#release').click(); await page.waitForFunction(() => document.getElementById('release').disabled); await page.waitForFunction(() => !document.getElementById('release').disabled); ok(await page.getByRole('button', { name: 'Open Doors' }).isVisible(), 'the doors stay open after a drop');
  const eye = () => page.evaluate(() => window.espyro.camera.position.toArray()), first = await eye(); await page.mouse.move(700, 300); await page.mouse.down(); await page.mouse.move(900, 330, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(200); const then = await eye(); ok(Math.hypot(...first.map((v, i) => v - then[i])) > 0.3, 'dragging does not turn the view');
  await page.keyboard.press('Escape'); await menu(page); await page.getByRole('button', { name: 'Launcher Start' }).click(); await closed(page); ok((await state(page)).phase === 'rail' && (await state(page)).throttle === 0, 'no way back to the launcher'); ok((await page.evaluate(() => window.espyro.craft.root.position.distanceTo(window.espyro.flight.position))) < 0.1, 'the aircraft stays in the hangar');
}
/** The second aircraft: chosen in the hangar, kept after a reload, flown with its own numbers, and with stars of its own. */
async function crafts(page) {
  const now = () => page.evaluate(() => { const { craft, flight, progress } = window.espyro; return { id: flight.model.id, mass: flight.mass, stars: progress.stars, foot: document.getElementById('home-craft').textContent, skids: craft.frame.children.some((o) => o.children.some((c) => c.visible && c.children.length === 2)) }; });
  const pick = (name) => page.locator('#bench .crafts').getByRole('button', { name }).click(), flies = (id) => page.waitForFunction((id) => window.espyro.flight.model.id === id, id);
  // Without the files the present aircraft stays, and the player may try again.
  await menu(page); await page.route('**/sadya.glb', (r) => r.fulfill({ status: 200, contentType: 'model/gltf-binary', body: 'broken' })); await page.reload(); await menu(page);
  const meshes = await page.evaluateHandle(() => ({ ...window.espyro.craft.parts })); await stand(page, (b) => b.click()); await pick('SADYA'); await page.waitForFunction(() => document.querySelector('#bench .craft-note').textContent.includes('gagal dimuat'));
  ok((await now()).id === 'prigateir' && await page.locator('#bench .crafts').getByRole('button', { name: 'PRIGATEIR', pressed: true }).isVisible(), 'a failed download changes the aircraft'); await shot(page, 'game-crafts-failed'); await page.unroute('**/sadya.glb');
  await pick('SADYA'); await flies('sadya'); ok(await page.locator('#bench .craft-note').isHidden(), 'the message stays after the download'); ok(await page.evaluate((m) => Object.entries(window.espyro.craft.parts).every(([k, v]) => m[k] === v), meshes), 'the aircraft got new meshes, so the other views lose it');
  const near = await page.evaluate(() => window.espyro.craft.parts.wingL.geometry.boundingBox.max.z); ok(near > 1030 && near < 1040, `the shape is not that of SADYA: ${near}`);
  ok((await page.locator('#tags').innerText()).includes('Elevator') && !(await page.locator('#tags').innerText()).includes('Ruddervator'), 'the surfaces have the wrong names'); await fits(page, 'hangar, SADYA'); await shot(page, 'game-crafts');
  // Elevator and rudder are apart, so both have their full travel at once.
  await page.keyboard.down('s'); await page.keyboard.down('e'); await surface(page, 2, '23° up'); await surface(page, 3, '23° right'); await page.locator('#views').getByRole('button', { name: 'Tail' }).click(); await page.waitForTimeout(900); await shot(page, 'game-crafts-tail'); await page.keyboard.up('s'); await page.keyboard.up('e');
  await page.locator('#release').click(); await page.waitForFunction(() => document.getElementById('release').disabled); await page.waitForFunction(() => !document.getElementById('release').disabled);
  await page.keyboard.press('Escape'); await menu(page); await page.reload(); await menu(page); const kept = await now(); ok(kept.id === 'sadya' && kept.foot === 'SADYA NADYANTARA' && Math.abs(kept.mass - 5.183) < 0.001, `the choice is lost after a reload: ${JSON.stringify(kept)}`);
  // The home screen has the same choice below the aircraft: arrow keys, a click, and a phone without room for the tabs in the hangar.
  const cards = page.locator('.home-crafts'), marked = (name) => cards.getByRole('button', { name, pressed: true }).waitFor(); ok((await page.locator('.home-foot').textContent()) === 'ESPYRO · SADYA NADYANTARA · RACI', 'the line at the foot is wrong');
  await page.keyboard.press('ArrowLeft'); await flies('prigateir'); await marked('PRIGATEIR'); await page.keyboard.press('ArrowRight'); await flies('sadya'); await marked('SADYA'); await cards.getByRole('button', { name: 'PRIGATEIR' }).click(); await flies('prigateir');
  await shot(page, 'game-crafts-home'); await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(200); await fits(page, 'menu, aircraft on a small phone'); await cards.getByRole('button', { name: 'SADYA' }).click(); await flies('sadya'); await shot(page, 'game-crafts-home-small'); await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(200);
  // From the launcher into the air, one package, and into the ground.
  await page.getByRole('button', { name: 'Launcher Start' }).click(); await closed(page); await page.waitForTimeout(300); await page.keyboard.press('Space'); await page.waitForTimeout(60); await until(page, "f.phase === 'air' && f.above > 15", 20000); await shot(page, 'game-crafts-flight'); ok((await state(page)).speed > 13, 'SADYA leaves the launcher below its stall');
  await page.keyboard.press('v'); await page.waitForTimeout(150); ok(await page.evaluate(() => { const { camera, craft } = window.espyro; return !craft.parts.prop.layers.test(camera.layers) && craft.parts.body.layers.test(camera.layers); }), 'the propeller stands in the FPV picture'); await shot(page, 'game-crafts-fpv');
  await page.evaluate(() => { const { sortie } = window.espyro; sortie.drop(); }); await until(page, 'f.mass < 4.7'); await page.keyboard.press('v');
  await page.keyboard.press('m'); await page.evaluate(() => { const { flight: f, input } = window.espyro; f.toAir(f.position.clone().set(40, 24, 300), 0, 25, 0.2); input.throttle = 0.2; f.attitude.set(-0.5, 0, 0, 0.866); f.velocity.set(0, 0, -25).applyQuaternion(f.attitude); }); await until(page, "f.phase === 'crashed'"); await page.waitForTimeout(500); ok(await page.evaluate(() => { const { craft, flight } = window.espyro; return flight.impact.part === 'nose' && craft.parts.prop.parent !== craft.frame; }), 'the propeller stays on after a dive into the ground'); await shot(page, 'game-crafts-crash'); await opened(page, 'result');
  // Its stars are its own.
  await page.evaluate(() => { localStorage.setItem('espyro-flight-progress', JSON.stringify({ best: { dekat: { stars: 3, value: 60 } }, ghost: null })); }); await page.reload(); await menu(page); ok((await now()).stars === 0, 'the stars of PRIGATEIR count for SADYA');
  await stand(page, (b) => b.click()); await pick('PRIGATEIR'); await flies('prigateir'); await page.keyboard.press('Escape'); await menu(page); const back = await now(); ok(back.stars === 3 && back.foot === 'PRIGATEIR' && Math.abs(back.mass - 4.3) < 0.001 && back.skids, `the way back to PRIGATEIR is not whole: ${JSON.stringify(back)}`); await shot(page, 'game-crafts-back');
}
/** The camera on the airframe: the horizon tilts with the wings, while the gimbal keeps it level. */
async function fpv(page) {
  await menu(page); await airborne(page);
  const view = () => page.evaluate(() => { const { camera, flight } = window.espyro, right = camera.up.clone().set(1, 0, 0).applyQuaternion(camera.quaternion), nose = camera.up.clone().set(0, 0, -1).applyQuaternion(camera.quaternion); return { roll: Math.asin(-right.y), pitch: Math.asin(nose.y), bank: flight.bank, away: camera.position.distanceTo(flight.position) }; });
  await page.keyboard.press('v'); await page.keyboard.down('d'); await page.waitForTimeout(1500); const banked = await view(); await shot(page, 'game-fpv'); ok(banked.bank > 0.6 && Math.abs(banked.roll - banked.bank) < 0.12 && banked.away < 0.7, `the FPV camera does not roll with the aircraft: ${JSON.stringify(banked)}`); ok(await page.locator('#centre').isVisible(), 'no mark in the FPV picture');
  await page.keyboard.press('g'); await page.waitForTimeout(150); const level = await view(); ok(level.bank > 0.6 && Math.abs(level.roll) < 0.02, `the gimbal does not hold the horizon: ${JSON.stringify(level)}`); await page.keyboard.up('d'); await page.keyboard.press('v');
  await until(page, 'Math.abs(f.bank) < 0.05'); await page.keyboard.down('s'); await page.waitForTimeout(1200); const climb = await view(); await page.keyboard.up('s'); ok(climb.pitch > 0.15, `the FPV camera does not pitch with the aircraft: ${JSON.stringify(climb)}`); await page.keyboard.press('v'); await page.waitForTimeout(100); ok((await view()).away > 3, 'V does not lead back to the chase');
}
/** The four extra missions, the stars they give, and what is left of them after a reload. */
async function trials(page) {
  await menu(page); await choose(page, 'gerbang'); await airborne(page);
  const gate = (i, high = 0) => page.evaluate(([i, high]) => { const { sortie, flight, input } = window.espyro, g = sortie.mission.gates[i]; flight.toAir(flight.position.clone().set(g.x - g.dx * 30, g.y + high, g.z - g.dz * 30), Math.atan2(g.dx, -g.dz), 28, 0.55); input.throttle = 0.55; }, [i, high]), passed = (n) => page.waitForFunction((n) => window.espyro.sortie.mission.next === n, n, { timeout: 6000 });
  await gate(0); await passed(1); await page.waitForFunction(() => document.getElementById('hint').textContent === 'Waktu berjalan.'); await gate(1, 30); await page.waitForFunction(() => document.getElementById('hint').textContent.includes('Gate 2 terlewat')); await shot(page, 'game-gates');
  for (let i = 1; i < 12; i++) { await gate(i); await passed(i + 1); }
  await opened(page, 'result'); const first = await page.locator('#result').innerText(); await shot(page, 'game-race-result'); await fits(page, 'race result'); ok(/Mission Complete/.test(first) && /Semua 12 gate/.test(first) && !/Rekor/.test(first), `race reads: ${first}`);
  await page.keyboard.press('Escape'); await closed(page); ok((await state(page)).phase === 'air', 'the flight does not go on after the race');
  // After a reload the stars are still there, and the record flies along.
  await page.reload(); await menu(page); await fits(page, 'menu with stars'); await choose(page, 'gerbang'); await page.waitForTimeout(80); const row = page.locator('#missions label', { hasText: 'Gate Race' }); ok(/Best \d:\d\d,\d/.test(await page.locator('#plan-best').innerText()) && (await row.locator('[role=img]').getAttribute('aria-label')) !== '0/3 stars' && (await page.locator('#sum').innerText()) !== '0/21 stars', 'the result is not kept'); await shot(page, 'game-menu-stars');
  await airborne(page); await gate(0); await passed(1); await page.waitForTimeout(1500); ok(await page.evaluate(() => window.espyro.sortie.scenery.group.children[1].visible), 'no ghost');
  await page.evaluate(() => { const m = window.espyro.sortie.mission; m.next = 11; m.time = 2; }); await gate(11); await opened(page, 'result'); ok((await page.locator('#result-text').innerText()).startsWith('Rekor baru.'), 'a better time is no record');
  // Survey: the shutter works by itself.
  const go = async (id) => { await page.locator('dialog[open]').getByRole('button', { name: 'Missions' }).click(); await opened(page, 'menu'); await choose(page, id); if (id === 'luncur') { await page.getByRole('button', { name: 'Air Start' }).click(); await closed(page); } else await airborne(page); };
  await go('survei'); await page.evaluate(() => { const { flight, views } = window.espyro; flight.toAir(flight.position.clone().set(-1000, 100, 1170), 0, 27, 0.5); views.wanted = 1.5; }); await page.waitForFunction(() => window.espyro.sortie.mission.count >= 3, null, { timeout: 14000 }); await shot(page, 'game-survey'); ok(/Photo [3-9]\/12/.test(await page.locator('#task').innerText()) && await page.locator('#drop').isHidden(), 'the survey does not count');
  // Search: listen, look, report.
  await page.keyboard.press('Escape'); await opened(page, 'paused'); await go('suar'); await page.waitForFunction(() => /Beacon \d+%/.test(document.getElementById('task').innerText)); await page.keyboard.press('v'); await page.evaluate(() => { const { flight, sortie } = window.espyro, p = sortie.mission.place; flight.toAir(flight.position.clone().set(p.x, 45, p.z + 190), 0, 22, 0.4); }); await page.waitForTimeout(500); await shot(page, 'game-search'); await page.keyboard.press('t'); await page.waitForFunction(() => document.getElementById('verdict').textContent.includes('FOUND')); await opened(page, 'result');
  // Glide: no throttle, no RTL, and the landing gives the stars.
  await go('luncur'); await page.keyboard.down('Shift'); await page.waitForTimeout(600); await page.keyboard.up('Shift'); ok((await state(page)).throttle === 0, 'the dead motor runs'); await page.keyboard.press('h'); await page.waitForFunction(() => document.getElementById('hint').textContent.includes('RTL tidak bisa')); ok((await page.evaluate(() => window.espyro.link.pilot)) === 'player', 'RTL flies without a motor');
  await page.evaluate(() => { const { flight } = window.espyro; flight.toAir(flight.position.clone().set(0.6, 16 + 150 * 0.105, 199), 0, 19, 0); }); await opened(page, 'result'); const glide = await page.locator('#result').innerText(); await shot(page, 'game-glide-result'); await fits(page, 'glide result'); ok(/PAPI Distance/.test(glide), `glide reads: ${glide}`);
  // Wiping asks first.
  await page.getByRole('button', { name: 'Missions' }).click(); await opened(page, 'menu'); await page.getByRole('button', { name: 'Settings' }).click(); await opened(page, 'settings'); await page.getByRole('button', { name: 'Reset Progress' }).click(); ok(await page.evaluate(() => window.espyro.progress.stars > 0), 'one press wipes everything'); await page.getByRole('button', { name: 'Ya, hapus' }).click(); ok((await page.locator('#sum').textContent()) === '0/21 stars' && !(await page.evaluate(() => localStorage.getItem('espyro-flight-progress'))), 'the progress stays');
}
async function batteryReturn(page) {
  await menu(page);
  await airborne(page);
  await page.evaluate(() => { window.espyro.flight.battery.remaining = 299; });
  await page.getByText('Baterai rendah. Segera mendarat.').waitFor();
  await page.locator('#pause').click();
  await opened(page, 'paused');
  const remaining = () => page.evaluate(() => window.espyro.flight.battery.remaining);
  const paused = await remaining();
  await page.waitForTimeout(200);
  ok(await remaining() === paused, 'battery drained during pause');
  await page.getByRole('button', { name: 'Resume' }).click();
  await closed(page);
  await page.evaluate(() => { window.espyro.flight.battery.remaining = 179; });
  await until(page, 'window.espyro.link.landing');
  await shot(page, 'game-battery-rtl');
  await page.locator('#gcs-btn').click();
  await page.locator('#gcs-tab-fly').click();
  await page.locator('#gcs-battery-alert').waitFor();
  await page.waitForTimeout(450);
  await shot(page, 'game-battery-gcs');
  ok((await page.locator('#gcs-telemetry').innerText()).includes('15%'), 'GCS battery mismatch');
  await page.locator('#gcs-close').click();
  await page.locator('#mode-select').click();
  await page.locator('#fbwa').click();
  await until(page, 'window.espyro.link.pilot === "player"');
  await page.evaluate(() => { window.espyro.flight.battery.remaining = 0; });
  await until(page, 'f.power === 0 && i.throttle === 0');
}

async function compactPhone(page) {
  await stand(page, (button) => button.tap());
  await page.getByRole('button', { name: 'Show Controls' }).tap();
  const gas = page.locator('#gas');
  const track = await gas.boundingBox();
  for (const percent of [50, 100, 0]) {
    await page.touchscreen.tap(track.x + track.width / 2, track.y + track.height - 22 - (track.height - 44) * percent / 100);
    await page.waitForFunction((value) => document.getElementById('gas').getAttribute('aria-valuenow') === String(value), percent);
    const handle = await gas.locator('i').boundingBox();
    const center = handle.y + handle.height / 2 - track.y;
    const expected = track.height - 21 - (track.height - 42) * percent / 100;
    ok(Math.abs(center - expected) < 2, `Hangar throttle stuck at ${center} for ${percent}%`);
  }
  await fits(page, 'compact hangar');
  await gas.press('End');
  await page.waitForFunction(() => document.getElementById('gas-value').textContent === '100');
  await shot(page, 'game-compact-hangar');
  await gas.press('Home');
  await page.waitForFunction(() => document.getElementById('gas-value').textContent === '0');
  await page.getByRole('button', { name: 'Back to menu' }).tap();
  await menu(page);
  await page.locator('#home-stage [data-do=launcher]').tap();
  await closed(page);
  await fits(page, 'compact launcher');
  await page.locator('#mode-select').tap();
  await fits(page, 'compact mode selector');
  await page.locator('#manual').tap();
  ok(!(await state(page)).assisted, 'mobile mode switch');
  await page.locator('#mode-select').tap();
  await page.locator('#fbwa').tap();
  await page.locator('#focus-view').tap();
  ok(await page.locator('#gcs-btn').isHidden(), 'focus view still shows secondary tools');
  await page.locator('#launch').tap();
  await page.locator('#to-gimbal').waitFor();
  for (const [width, height] of [[320, 568], [360, 640], [568, 320], [640, 360]]) {
    await page.setViewportSize({ width, height });
    await fits(page, `flight at ${width}`);
    await shot(page, `game-compact-${width}`);
  }
}

async function thumbs(page, name) {
  await menu(page); await page.waitForTimeout(200); await shot(page, `${name}-menu`); await fits(page, `${name} menu`);
  if (name === 'game-portrait') {
    const gap = await page.evaluate(() => document.querySelector('.home-launch').getBoundingClientRect().top - document.querySelector('.home-brief').getBoundingClientRect().bottom);
    ok(gap >= 420, `portrait middle 3D opening too small: ${gap.toFixed(0)} px`);
  }
  await page.locator('#open-missions').tap(); await page.waitForFunction(() => !document.getElementById('mission-picker').hidden); await page.waitForTimeout(150); await shot(page, `${name}-missions`); await fits(page, `${name} missions`);
  if (name === 'game-portrait') {
    const selected = () => page.locator('#missions input:checked').inputValue();
    await page.tap('#mission-prev');
    ok(await selected() === 'bebas', 'previous mission did not wrap');
    await page.tap('#mission-prev');
    ok(await selected() === 'luncur' && await page.locator('#brief .launch-btn').innerText() === 'Air Start', 'air start missing');
    await page.tap('#mission-next');
    await page.tap('#mission-next');
    ok(await selected() === 'dekat', 'next mission did not wrap');
  }
  await page.locator('#close-missions').tap(); await page.waitForFunction(() => document.getElementById('mission-picker').hidden);
  await stand(page, (b) => b.tap()); ok(await page.locator('#bench').isHidden() && await page.locator('#touch').isHidden(), 'initial clean view');
  await shot(page, `${name}-clean`);
  await page.getByRole('button', { name: 'Show Controls' }).tap();
  await page.getByRole('button', { name: 'Hide Controls' }).tap();
  await page.getByRole('button', { name: 'Show Controls' }).tap();
  await shot(page, `${name}-hangar`); await fits(page, `${name} hangar`); { const b = await page.locator('#stick').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2, t = await page.context().newCDPSession(page), send = (type, ...p) => t.send('Input.dispatchTouchEvent', { type, touchPoints: p }); await send('touchStart', { x, y }); await send('touchMove', { x: x + 60, y }); await surface(page, 1, '20° up'); await send('touchEnd'); await surface(page, 1, '0°'); } await page.getByRole('button', { name: 'Back to menu' }).tap(); await menu(page);
  await page.getByRole('button', { name: 'Launcher Start' }).tap(); await closed(page); await page.waitForTimeout(200); await shot(page, `${name}-rail`); await fits(page, name);
  const cameraButton = page.locator('#cam');
  const view = id => page.waitForFunction(id => window.espyro.views.id === id, id);
  await cameraButton.tap(); await cameraButton.tap(); await view('gimbal');
  await page.getByRole('button', { name: 'Chase Camera' }).tap(); await view('chase');
  await cameraButton.tap(); await cameraButton.tap(); await view('gimbal');
  await page.locator('#free-camera').tap(); await view('free');
  await cameraButton.tap(); await view('pilot');
  await shot(page, name + '-pilot');
  const wideFov = await page.evaluate(() => window.espyro.camera.fov);
  await page.locator('#binoculars').tap();
  await page.locator('#pilot-inset').waitFor();
  ok(await page.evaluate(() => window.espyro.camera.fov) === wideFov, 'touch optics changed main FOV');
  await shot(page, name + '-binoculars'); await fits(page, name + ' binoculars');
  await cameraButton.tap(); await view('chase');
  ok(!await page.evaluate(() => window.espyro.views.binoculars), 'binoculars stayed active after leaving pilot');
  { const b = await page.locator('#launch').boundingBox(); ok(Math.abs(b.x + b.width / 2 - page.viewportSize().width / 2) < 2, 'Launch is not in the middle'); }
  await page.getByRole('button', { name: 'Launch' }).tap(); await until(page, "f.phase === 'air' && f.position.y > 26");
  // Two thumbs at once: the stick held right and down, the throttle pulled to the bottom.
  const touch = await page.context().newCDPSession(page), middle = async (id) => { const b = await page.locator(id).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const stick = await middle('#stick'), gas = await middle('#gas'), send = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
  await send('touchStart', [stick.x, stick.y, 1]); await send('touchMove', [stick.x + 50, stick.y + 20, 1]);
  await until(page, 'f.bank > 0.4'); await send('touchStart', [stick.x + 50, stick.y + 20, 1], [gas.x, gas.y, 2]); await send('touchMove', [stick.x + 50, stick.y + 20, 1], [gas.x, gas.b.y + gas.b.height - 4, 2]);
  await until(page, 'i.throttle === 0 && f.bank > 0.4'); await shot(page, `${name}-turn`); await fits(page, `${name} flight`);
  await send('touchEnd'); await until(page, 'Math.abs(f.bank) < 0.06');
  // The gimbal: opened with the camera button, tilted by a drag on the right side.
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next camera' }).tap(); await page.waitForTimeout(500); const tilt = () => page.evaluate(() => window.espyro.views.tilt), level = await tilt(), { width, height } = page.viewportSize(), x = width * 0.6; await send('touchStart', [x, height * 0.55, 1]); await send('touchMove', [x, height * 0.45, 1]); await send('touchMove', [x, height * 0.35, 1]); await send('touchEnd'); await page.waitForTimeout(500); ok((await tilt()) > level + 0.1, `dragging does not tilt the gimbal: ${level}, ${await tilt()}`);
  await shot(page, `${name}-gimbal`); await fits(page, `${name} gimbal`); await page.getByRole('button', { name: 'Drop Payload' }).tap(); await page.waitForFunction(() => document.getElementById('verdict').classList.contains('on'), null, { timeout: 15000 }); await shot(page, `${name}-verdict`);
  const verdict = await page.locator('#verdict').boundingBox();
  ok(verdict.y + verdict.height < height / 2 - 18, 'verdict covers reticle'); await fits(page, `${name} verdict`);
  await page.getByRole('button', { name: 'Pause' }).tap(); await opened(page, 'paused'); await page.waitForTimeout(200); await shot(page, `${name}-paused`); await fits(page, `${name} pause`);
}

async function gcs(page) {
  const fitsGcs = async (p, where) => {
    const wide = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    ok(wide[0] <= wide[1], `${where}: wider than screen ${wide}`);
    const tiny = await p.evaluate(() => [...document.querySelectorAll('#gcs button, #gcs input[type=number], #gcs select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && (r.height < 44 || r.width < 44); }).map((e) => e.id || e.textContent || e.tagName));
    ok(!tiny.length, `${where}: touch target below 44 px: ${tiny}`);
    const bar = await p.evaluate(() => { const b = document.getElementById('gcs-bar').getBoundingClientRect(), panel = document.querySelector('#gcs [role=tabpanel]:not([hidden])').getBoundingClientRect(); return b.bottom <= panel.top + 1; });
    ok(bar, `${where}: header overlaps tabpanel`);
  };
  // Corrupted saved plan yields an empty plan cleanly instead of breaking the game.
  await page.evaluate(() => localStorage.setItem('espyro-flight-auto-plan', '{bad-json'));
  await page.reload();
  await menu(page);
  await page.getByRole('button', { name: /Ground Station|GCS/ }).click();
  await page.waitForFunction(() => !document.getElementById('gcs').hidden);
  await still(page);
  await fitsGcs(page, 'gcs plan desktop');
  ok(await page.evaluate(() => window.espyro.gcs.commands.length === 0), 'corrupted plan was not cleared');
  // Empty upload must fail validation with Indonesian message.
  await page.click('#gcs-upload');
  ok((await page.locator('#gcs-status').textContent()).includes('kosong'), 'empty plan upload was accepted');
  // Add waypoints by clicking on the interactive map, then load from mission and upload.
  const box = await page.locator('#gcs-plan-map').boundingBox();
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.35);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.4);
  ok(await page.evaluate(() => window.espyro.gcs.commands.length === 3), 'map click did not add takeoff + 2 waypoints');
  await page.click('#gcs-load');
  await page.waitForTimeout(150);
  await page.click('#gcs-upload');
  ok((await page.locator('#gcs-status').textContent()).includes('uploaded'), 'valid mission failed upload');
  await page.waitForTimeout(150);
  await shot(page, 'game-gcs-plan');
  const saved = await page.evaluate(() => localStorage.getItem('espyro-flight-auto-plan'));
  ok(saved && saved.includes('takeoff'), 'plan was not persisted to localStorage');
  // Switch to Fly Data and trigger Auto Takeoff -> camera must move to chase.
  await page.click('#gcs-tab-fly');
  await page.waitForTimeout(200);
  await page.click('#gcs-auto-takeoff');
  await until(page, "f.phase === 'air' && f.position.y > 24", 12000);
  await still(page);
  const afterLaunch = await page.evaluate(() => ({ pilot: window.espyro.link.pilot, view: window.espyro.views.id, calls: window.espyro.renderer.info.render.calls }));
  ok(afterLaunch.pilot === 'auto' && afterLaunch.view === 'chase', `auto takeoff state wrong: ${JSON.stringify(afterLaunch)}`);
  const flightCalls = afterLaunch.calls;
  // Measure frame time in normal flight.
  const flightMs = await page.evaluate(() => new Promise((res) => { const t0 = performance.now(); let n = 0; const tick = () => { if (++n >= 10) res((performance.now() - t0) / n); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }));
  // Press L to open Ground Station Fly Data while airborne; aircraft must keep moving.
  await page.keyboard.press('l');
  await page.waitForFunction(() => !document.getElementById('gcs').hidden && window.espyro.gcs.tab === 'fly');
  await still(page);
  await page.waitForTimeout(300);
  const p0 = await page.evaluate(() => window.espyro.flight.position.toArray());
  await page.waitForTimeout(600);
  const p1 = await page.evaluate(() => window.espyro.flight.position.toArray());
  const moved = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  ok(moved > 5, `aircraft did not move while GCS open: ${moved}`);
  await shot(page, 'game-gcs-fly');
  await fitsGcs(page, 'gcs fly desktop');
  const flyCalls = await page.evaluate(() => window.espyro.renderer.info.render.calls);
  const flyMs = await page.evaluate(() => new Promise((res) => { const t0 = performance.now(); let n = 0; const tick = () => { if (++n >= 10) res((performance.now() - t0) / n); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }));
  // Switch to Plan tab while airborne: typing in the table must not alter throttle, mode, or payload.
  await page.click('#gcs-tab-plan');
  await page.waitForTimeout(150);
  const beforeType = await page.evaluate(() => ({ thr: window.espyro.input.throttle, pilot: window.espyro.link.pilot, loaded: window.espyro.sortie.bay.loaded, calls: window.espyro.renderer.info.render.calls }));
  await page.evaluate(() => window.espyro.renderer.info.reset());
  await page.waitForTimeout(250);
  const planCalls = await page.evaluate(() => window.espyro.renderer.info.render.calls);
  // Close GCS with L, take over with FBWA, confirm mode changes.
  await page.keyboard.press('l');
  await page.waitForFunction(() => document.getElementById('gcs').hidden);
  await still(page);
  await page.keyboard.press('l');
  await page.waitForFunction(() => !document.getElementById('gcs').hidden);
  await still(page);
  await page.click('#gcs-tab-plan');
  await page.waitForTimeout(100);
  ok(await page.locator('#gcs-upload').isDisabled(), 'plan was not locked while AUTO active');
  await page.click('#gcs-tab-fly');
  await page.click('#gcs-view-btn');
  await page.waitForFunction(() => document.getElementById('gcs').hidden);
  await still(page);
  // Take over with FBWA while airborne.
  await page.click('#fbwa');
  await page.waitForFunction(() => window.espyro.link.pilot === 'player' && window.espyro.flight.assisted);
  // Typing in GCS table after unlocking must not alter throttle, payload, or flight mode.
  await page.keyboard.press('l');
  await page.waitForFunction(() => !document.getElementById('gcs').hidden);
  await still(page);
  await page.click('#gcs-tab-plan');
  const thrBefore = await page.evaluate(() => window.espyro.input.throttle);
  const altInput = page.locator('#gcs-table input[type=number]').first();
  await altInput.focus();
  await page.keyboard.type('12');
  await page.keyboard.press(' ');
  const afterType = await page.evaluate(() => ({ thr: window.espyro.input.throttle, loaded: window.espyro.sortie.bay.loaded, pilot: window.espyro.link.pilot }));
  ok(Math.abs(afterType.thr - thrBefore) < 0.05 && afterType.loaded && afterType.pilot === 'player', `typing affected flight: ${JSON.stringify({ thrBefore, afterType })}`);
  // Finish mission after AUTO was used: no stars and exact Indonesian notice must appear.
  await page.evaluate(() => { const { sortie, flight, input } = window.espyro; if (sortie.mission) sortie.mission.done = true; input.setThrottle(0); flight.toAir(flight.position.clone().set(0.6, 16 + 150 * 0.105, 199), 0, 19, 0); });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('gcs').hidden);
  await page.keyboard.down('z');
  await opened(page, 'result');
  await page.keyboard.up('z');
  const resultText = await page.locator('#result').innerText();
  ok(resultText.includes('Diterbangkan dengan AUTO, tanpa bintang dan rekor.'), `missing AUTO no-star notice: ${resultText}`);
  ok((await page.evaluate(() => window.espyro.progress.stars)) === 0, 'AUTO run awarded stars');
  await shot(page, 'game-gcs-result');
  // Responsive checks at portrait (390x844) and landscape (844x390).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.getElementById('result').close('menu'); });
  await opened(page, 'menu');
  await page.click('#open-gcs');
  await page.waitForFunction(() => !document.getElementById('gcs').hidden);
  await still(page);
  await page.click('#gcs-load');
  await page.click('#gcs-upload');
  await page.waitForTimeout(150);
  await fitsGcs(page, 'gcs plan portrait');
  await shot(page, 'game-gcs-portrait');
  await page.setViewportSize({ width: 320, height: 568 });
  await fitsGcs(page, 'compact GCS plan');
  const command = await page.locator('.gcs-row-head select').first().boundingBox();
  ok(command.width >= 150, 'compact GCS command label is clipped');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#gcs-tab-fly');
  await page.waitForTimeout(300);
  await fitsGcs(page, 'gcs fly portrait');
  await shot(page, 'game-gcs-fly-portrait');
  const tag = await page.evaluate(() => { const t = document.querySelector('#gcs-cam-frame .vf-tag').getBoundingClientRect(), f = document.getElementById('gcs-cam-frame').getBoundingClientRect(); return { height: t.height, left: t.left - f.left, bottom: f.bottom - t.bottom }; });
  ok(tag.height < 24 && tag.left < 20 && tag.bottom < 20, `camera tag is not small in the bottom left corner: ${JSON.stringify(tag)}`);
  await page.click('#gcs-tab-plan');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(200);
  await fitsGcs(page, 'gcs plan landscape');
  await shot(page, 'game-gcs-landscape');
  console.log(`gcs metrics: flightCalls=${flightCalls} (${flightMs.toFixed(1)} ms), flyDataCalls=${flyCalls} (${flyMs.toFixed(1)} ms), planCalls=${planCalls}`);
  ok(flightCalls <= 120 && flyCalls <= 120 && planCalls === 0, `draw call budget exceeded: flight=${flightCalls}, fly=${flyCalls}, plan=${planCalls}`);
  void beforeType;
}

const wide = { viewport: { width: 1440, height: 900 } }, phone = (width, height) => ({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
try {
  await run('game-preflight', phone(390, 844), async page => {
    await menu(page);
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    await page.route('**/map/ground.bin', async route => { await blocked; await route.continue(); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    try {
      await page.waitForSelector('#loading img');
      await page.evaluate(() => document.querySelector('#loading img').decode());
      const mark = await page.locator('.load-mark').evaluate(el => getComputedStyle(el).backgroundColor);
      ok(mark === 'rgba(0, 0, 0, 0)', 'logo still has a solid backing');
      await shot(page, 'game-loading');
      await page.setViewportSize({ width: 568, height: 320 });
      await shot(page, 'game-loading-wide');
    } finally { release(); }
    await menu(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.tap('#home-stage [data-open=settings]');
    await page.tap('#control-guide');
    await page.waitForSelector('#guide-panel');
    await shot(page, 'game-controls-small');
    await page.tap('#control-guide');
    await page.locator('#settings .columns').evaluate(el => { el.scrollTop = el.scrollHeight; });
    const done = await page.locator('#settings [data-close]').boundingBox();
    ok(done.y >= 0 && done.y + done.height <= 568, 'Done left the viewport');
    await page.tap('#control-guide');
    await page.setViewportSize({ width: 568, height: 320 });
    await page.waitForSelector('#settings .preferences');
    await page.waitForSelector('#guide-panel');
    await page.tap('#settings [data-close]');
    await menu(page);
  });
  await run('game-navigation', phone(390, 844), async page => {
    await menu(page);
    await page.tap('#open-gcs');
    await page.waitForSelector('#gcs-plan');
    await still(page);
    await page.tap('#gcs-expand-map');
    ok(await page.locator('#gcs-side').isHidden(), 'map did not expand');
    const touch = await page.context().newCDPSession(page);
    const send = (type, ...xs) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x, y: 340, id })) });
    const scale = () => page.evaluate(() => window.espyro.gcs.view.scale);
    const initial = await scale();
    await send('touchStart', 150, 240);
    await send('touchMove', 90, 300);
    await send('touchEnd');
    ok(await scale() > initial && await page.evaluate(() => !window.espyro.gcs.commands.length), 'pinch inserted a waypoint or did not zoom');
    await shot(page, 'game-map-expanded');
    await page.tap('#gcs-expand-map');
    await page.tap('#gcs-load');
    await page.tap('#gcs-clear');
    ok(await page.locator('#gcs-clear').innerText() === 'Confirm Clear', 'clear lacks confirmation');
    await page.tap('#gcs-upload');
    await page.tap('#gcs-review');
    await page.tap('#gcs-expand-camera');
    ok(await page.locator('#gcs-fly-side').isHidden(), 'camera did not expand');
    await shot(page, 'game-camera-expanded');
    await page.tap('#gcs-expand-camera');
    await page.tap('#gcs-tab-plan');
    await page.tap('#gcs-clear');
    await page.tap('#gcs-clear');
    ok(await page.evaluate(() => !window.espyro.gcs.commands.length), 'confirmed clear did not run');
  });
  await run('game-cinema', phone(844, 390), async (page) => {
    await menu(page);
    await page.keyboard.press('4');
    await opened(page, 'settings');
    const cinema = page.locator('[name=cinema]');
    if (await cinema.isHidden()) return;
    await cinema.check();
    await page.locator('[name=blur]').check();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.keyboard.press('2');
    await page.waitForSelector('#panel-toggle');
    await still(page);
    await shot(page, 'game-cinema-clean');
    await page.locator('#panel-toggle').tap();
    await page.waitForSelector('#bench');
    await shot(page, 'game-cinema-controls');
    await page.keyboard.press('Escape');
    await menu(page);
    await page.keyboard.press('1');
    await page.waitForSelector('#mission-picker');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#home-stage');
    await page.keyboard.press('3');
    await page.waitForSelector('#gcs');
  });
  await run('game-compact', phone(320, 568), compactPhone);
  await run('game-battery', phone(360, 640), batteryReturn);
  const standard = { viewport: { width: 1000, height: 700 } };
  await batch([['game-keyboard', wide, keyboard], ['game-landing', wide, landing], ['game-mission', wide, mission]]);
  await batch([['game-fpv', standard, fpv], ['game-trials', standard, trials], ['game-gcs', wide, gcs]]);
  await batch([
    ['game-link', standard, link],
    ['game-modes', standard, modes],
    ['game-hangar', wide, hangar],
    ['game-crafts', wide, crafts],
    ['game-crash', standard, crash],
    ['game-landscape', phone(844, 390), (page) => thumbs(page, 'game-landscape')],
    ['game-portrait', phone(390, 844), (page) => thumbs(page, 'game-portrait')],
    ['game-nowebgl', standard, (page) => page.getByText('tidak bisa menampilkan 3D').waitFor()],
  ]);
} finally { await browser.close(); await server.close(); }
process.exit(0);
