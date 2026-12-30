// The River Mapping mission on the production build: photographs over the river, the orthophoto on the result screen, zoom, saving and the cost of a photograph.
// node tests/mapping-page.mjs, with ONLY=desktop|phone. Needs `vite build` first.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = process.env.PORT ?? 4328, URL = `http://localhost:${PORT}`; mkdirSync('tests/out', { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 150; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
const bad = [], ok = (is, what) => { if (!is) { bad.push(what); console.log('  FAIL', what); } };
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const [name, view, most] of [['desktop', { viewport: { width: 1280, height: 720 } }, [140, 650000]], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, [100, 300000]]]) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const page = await (await browser.newContext({ ...view, acceptDownloads: true })).newPage(); page.on('console', (m) => { if (m.type() === 'error') bad.push(`${name}: ${m.text()}`); }); page.on('pageerror', (e) => bad.push(`${name}: ${e.message}`));
    const shot = (what) => page.screenshot({ path: `tests/out/mapping-${name}-${what}.png` });
    await page.addInitScript(() => localStorage.setItem('espyro-flight', JSON.stringify({ mission: 'sungai' })));
    await page.goto(URL); await page.waitForFunction(() => document.getElementById('loading').hidden && document.getElementById('menu').open, null, { timeout: 90000 });
    await page.locator('[data-pick=open]').first().click(); await page.locator('#missions input[value=sungai]').evaluate((e) => e.click()); await page.waitForTimeout(500); await shot('brief');
    ok((await page.locator('#plan-name').innerText()) === 'River Mapping', `${name}: the brief reads ${await page.locator('#plan-name').innerText()}`);
    await page.locator('#mission-picker .launch-btn').click(); await page.waitForFunction(() => !document.getElementById('menu').open && !document.getElementById('sweep').matches(':popover-open')); await page.waitForTimeout(400);
    await page.keyboard.press('Space'); await page.waitForFunction(() => window.espyro.flight.phase === 'air');
    // A few seconds of real flight over the boats, seen from behind and through the gimbal.
    const river = await page.evaluate(() => window.espyro.sortie.mission.samples.filter((s) => Math.round(s.x) && true).map((s) => ({ x: s.x, y: s.y, z: s.z })));
    const over = (i, turn = 0) => page.evaluate(([a, b]) => { const { flight, input, views } = window.espyro; flight.toAir(flight.position.clone().set(a.x, a.y + 95, a.z), Math.atan2(b.x - a.x, a.z - b.z), 27, 0.5); input.throttle = 0.5; views.wanted = 1.5708; views.tilt = 1.5708; }, [river[i * 3 + 1], river[Math.min(river.length / 3 - 1, i + 4) * 3 + 1]]);
    await over(150); await page.waitForFunction(() => window.espyro.sortie.mission.photos >= 3, null, { timeout: 20000 }); await shot('chase');
    await page.evaluate(() => window.espyro.views.show('gimbal', window.espyro.flight.heading)); await page.waitForTimeout(400); await shot('gimbal');
    const spent = await page.evaluate(() => window.espyro.ortho.spent); console.log(name, 'photograph', JSON.stringify(spent)); ok(spent.calls <= most[0] && spent.triangles <= most[1], `${name}: a photograph costs ${JSON.stringify(spent)}`);
    // The rest of the river in jumps: every photograph is still taken by the mission itself.
    const jumps = await page.evaluate(async (gap) => { const { sortie, flight, views } = window.espyro, m = sortie.mission, slow = []; let last = performance.now(); const next = () => new Promise((r) => requestAnimationFrame(() => { const now = performance.now(); slow.push(now - last); last = now; r(); }));
      const line = m.samples.filter((_, i) => i % 3 === 1); for (let i = 0; i < line.length && !m.done; i += 3) { if (i >= gap[0] && i < gap[1]) continue; const a = line[i], b = line[Math.min(line.length - 1, i + 2)], c = line[Math.max(0, i - 2)]; flight.toAir(flight.position.clone().set(a.x, a.y + 100, a.z), Math.atan2(b.x - c.x, c.z - b.z), 27, 0.5); views.tilt = views.wanted = 1.5708; await next(); await next(); } return { count: m.count, photos: m.photos, slow: slow.sort((x, y) => x - y).at(-3) }; }, [40, 70]);
    console.log(name, 'with a gap', JSON.stringify(jumps)); ok(jumps.count >= 12 && jumps.count < 20, `${name}: ${jumps.count} cells`);
    await page.evaluate(() => { const { flight } = window.espyro; flight.toAir(flight.position.clone().set(0.6, 16 + 150 * 0.105, 199), 0, 19, 0); window.espyro.input.throttle = 0; }); await page.waitForFunction(() => document.getElementById('result').open, null, { timeout: 40000 }); await page.waitForTimeout(500); await shot('partial');
    ok(await page.locator('#ortho').isVisible() && /petak sungai terpetakan/.test(await page.locator('#result-text').innerText()), `${name}: no map after an unfinished mission`);
    await page.locator('#choices button').first().click(); await page.waitForFunction(() => !document.getElementById('result').open); await page.waitForTimeout(300); await page.keyboard.press('Space'); await page.waitForFunction(() => window.espyro.flight.phase === 'air');
    await page.evaluate(async () => { const { sortie, flight, views } = window.espyro, m = sortie.mission, line = m.samples.filter((_, i) => i % 3 === 1), next = () => new Promise((r) => requestAnimationFrame(r)); for (let turn = 0; turn < 3 && !m.done; turn++) for (let i = 0; i < line.length && !m.done; i += 3) { const a = line[i], b = line[Math.min(line.length - 1, i + 2)], c = line[Math.max(0, i - 2)]; flight.toAir(flight.position.clone().set(a.x, a.y + 100, a.z), Math.atan2(b.x - c.x, c.z - b.z), 27, 0.5); views.tilt = views.wanted = 1.5708; m.since = 9; await next(); await next(); } });
    await page.waitForFunction(() => document.getElementById('result').open, null, { timeout: 15000 }); await page.waitForTimeout(500); await shot('result'); const text = await page.locator('#result').innerText(); ok(/Coverage/.test(text) && /Photos/.test(text) && /20 petak/.test(text), `${name}: the result reads ${text}`);
    for (const id of ['#ortho-map', '#ortho-save', '#choices .primary']) { const b = await page.locator(id).boundingBox(), { width, height } = page.viewportSize(); ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height + 1, `${name}: ${id} is not on the screen ${JSON.stringify(b)}`); }
    const map = await page.locator('#ortho-map').boundingBox(); if (name === 'desktop') { await page.mouse.move(map.x + map.width * 0.45, map.y + map.height * 0.12); for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -120); } else { await page.evaluate(() => { const c = document.getElementById('ortho-map'); c.focus(); for (let i = 0; i < 4; i++) c.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); }); } await page.waitForTimeout(200); await shot('zoom');
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('#ortho-save').click()]); await file.saveAs(`tests/out/mapping-${name}-saved.png`);
    ok((await page.evaluate(() => window.espyro.progress.best.sungai?.stars)) >= 1, `${name}: no stars kept`); await page.context().close();
  }
} finally { await browser.close(); server.kill(); }
console.log(bad.length ? `\n${bad.length} problems\n${bad.join('\n')}` : 'mapping ok'); process.exit(bad.length ? 1 : 0);
