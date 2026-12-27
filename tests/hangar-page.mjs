// Drives the built hangar page in a real browser: desktop, both phone directions, and a browser without WebGL.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const OUT = 'tests/out'; mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: 4317, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ok = (value, text) => { if (!value) throw new Error(text); };

async function run(name, options, work) {
  const context = await browser.newContext(options), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(10000);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  if (name === 'nowebgl') await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type.startsWith('webgl') ? null : get.call(this, type, ...rest); }; });
  await page.goto('http://localhost:4317/hangar.html');
  try { await work(page); } catch (e) { await page.screenshot({ path: `${OUT}/${name}-failed.png` }); throw new Error(`${name}: ${e.message}\n${errors.join('\n')}`); }
  if (name !== 'nowebgl') {
    ok(!errors.length, `${name}: console: ${errors.join(' | ')}`);
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.getElementById('panel').scrollWidth - document.getElementById('panel').clientWidth]);
    ok(wide[0] <= wide[1] && wide[2] <= 0, `${name}: content is wider than the screen ${wide}`);
    const tiny = await page.evaluate(() => [...document.querySelectorAll('button, input, a, #pad')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.id || e.textContent));
    ok(!tiny.length, `${name}: touch target below 44 px: ${tiny}`);
  }
  await context.close(); console.log(`${name} ok`);
}

const ready = (page) => page.waitForFunction(() => {
  const status = document.getElementById('status'); if (status.classList.contains('failed')) throw new Error(status.textContent);
  return status.hidden;
}, null, { timeout: 25000 });
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const view = async (page, name) => { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(900); };
/** Waits until surface `i` of the list (left and right aileron, left and right ruddervator) shows `text`. */
const angle = (page, i, text) => page.waitForFunction(([n, t]) => document.querySelectorAll('#angles dd')[n].textContent === t, [i, text], { timeout: 4000 })
  .catch(async () => { throw new Error(`surface ${i} should be "${text}" but is "${await page.locator('#angles dd').nth(i).textContent()}"`); });
const reloaded = (page) => page.waitForFunction(() => !document.getElementById('drop').disabled, null, { timeout: 8000 });

async function phone(page, name) {
  await ready(page); await page.waitForTimeout(200); await shot(page, name);
  const pad = await page.locator('#pad').boundingBox(), x = pad.x + pad.width / 2, y = pad.y + pad.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y);
  await angle(page, 1, '20° naik'); await angle(page, 0, '20° turun');
  await page.mouse.up(); await angle(page, 1, '0°');
  await page.locator('#drop').tap(); await page.waitForFunction(() => document.getElementById('drop').disabled); await reloaded(page);
}

const desktop = { viewport: { width: 1440, height: 900 } };
try {
  // The long one has the GPU to itself, the short ones share it.
  await run('desktop', desktop, async (page) => {
    await ready(page); await page.waitForTimeout(200); await shot(page, 'desktop-side');
    await page.keyboard.down('d'); await page.keyboard.down('s');
    await angle(page, 1, '20° naik'); await angle(page, 2, '23° naik'); await angle(page, 3, '23° naik');
    await view(page, 'Ekor'); await shot(page, 'desktop-tail'); await page.keyboard.up('d'); await page.keyboard.up('s');
    await page.keyboard.down('e'); await angle(page, 2, '23° naik'); await angle(page, 3, '23° turun'); await page.keyboard.up('e');
    await page.locator('#pad').focus(); await page.keyboard.down('ArrowLeft'); await angle(page, 0, '20° naik'); await page.keyboard.up('ArrowLeft');
    await view(page, 'Hidung'); await shot(page, 'desktop-nose');
    await page.locator('#tilt').focus(); await page.keyboard.press('End');
    await page.waitForFunction(() => document.getElementById('tilt-now').textContent === '−90°'); await shot(page, 'desktop-nose-down');
    await page.locator('#throttle').focus(); await page.keyboard.press('End');
    await view(page, 'Perut'); await page.getByRole('button', { name: 'Buka pintu' }).click(); await page.waitForTimeout(600); await shot(page, 'desktop-belly-open');
    ok(await page.getByRole('button', { name: 'Tutup pintu' }).isVisible(), 'door button does not change');
    await page.locator('#drop').click(); await page.waitForTimeout(150); await shot(page, 'desktop-drop'); await reloaded(page);
    ok(await page.getByRole('button', { name: 'Buka pintu' }).isVisible(), 'doors stay open after a drop');
  });
  await Promise.all([
    run('portrait', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, (page) => phone(page, 'portrait')),
    run('landscape', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, (page) => phone(page, 'landscape')),
    run('nowebgl', { viewport: { width: 1000, height: 700 } }, (page) => page.getByText('tidak bisa menampilkan 3D').waitFor()),
  ]);
} finally { await browser.close(); await server.close(); }
process.exit(0);
