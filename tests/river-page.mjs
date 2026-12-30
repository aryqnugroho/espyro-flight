// Pictures of the river from the built game, with the cost of each view. `node tests/river-page.mjs [view]`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const OUT = 'tests/out', PORT = Number(process.env.PORT ?? 4327); mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
/** A place on the river: metres along the flow, metres to the side (east is positive) and height over the water. */
const line = JSON.parse(readFileSync('public/map/features.json', 'utf8')).river;
const on = (along, side = 0, high = 0) => { let s = 0; for (let i = 1; i < line.length; i++) { const [ax, az, , level] = line[i - 1], [bx, bz] = line[i], l = Math.hypot(bx - ax, bz - az); if (s + l >= along) { const t = (along - s) / l, dx = (bx - ax) / l, dz = (bz - az) / l; return [ax + (bx - ax) * t - dz * side, level + high, az + (bz - az) * t + dx * side]; } s += l; } };
/** Eye and the place it looks at. */
const VIEWS = {
  harbour: [on(6080, 2, 9), on(6300, 0, 0)], boats: [on(6190, 0, 2.2), on(6235, 9, 0.6)], pantura: [on(5930, 3, 6), on(6000, 0, 2)], rail: [on(6640, -4, 5), on(6525, 0, 3)], current: [on(5890, -4, 3.5), on(5840, 0, 0)],
  bend: [on(4900, 0, 60), on(5300, 0, 0)], low: [on(3900, 0, 5), on(3780, 0, 2)], north: [on(5200, 0, 7), on(5330, 0, 1)], above: [on(5880, 20, 95), on(6250, 0, 0)], down: [on(6250, 0, 85), on(6252, 0, 0)],
  south: [on(3100, 60, 100), on(3900, 0, 0)], mouth: [on(10700, 0, 90), on(12000, 0, 0)], far: [[1500, 120, 300], [3300, 5, 300]], field: [[0, 45, 260], [0, 16, -60]], sky: [[0, 60, 200], [-300, 160, 60]],
};
let failed = false;
const only = process.argv[2]?.split(',');
await Promise.all([['desktop', { viewport: { width: 1280, height: 720 } }, 140, 650_000], ['phone', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 100, 300_000]].filter(([n]) => !process.env.ONLY || process.env.ONLY === n).map(async ([name, options, calls, triangles]) => {
  const context = await browser.newContext(options), page = await context.newPage(), errors = []; page.setDefaultTimeout(60000);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 1500)); }); page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/`);
  try { await page.waitForFunction(() => window.espyro && document.getElementById('loading').hidden); } catch (e) { console.log(name, 'did not start', errors.join('\n')); failed = true; return; }
  for (const [view, [eye, to]] of Object.entries(VIEWS)) {
    if (only && !only.includes(view)) continue;
    // Draw by hand from a free camera into the same canvas, twice: the first frame hands the plants over.
    const cost = await page.evaluate(async ([eye, to]) => {
      const { renderer, scene, camera, world, craft } = window.espyro, own = camera.clone(); own.clearViewOffset(); own.fov = 56; own.aspect = innerWidth / innerHeight; own.position.set(...eye); own.lookAt(...to); own.updateProjectionMatrix(); own.updateMatrixWorld();
      for (let i = 0; i < 3; i++) world.update(0.016, own.position, craft.root.position, { x: 0.6, z: 3 }, 0, 1);
      renderer.info.reset(); renderer.setRenderTarget(null); renderer.render(scene, own); const { calls, triangles } = renderer.info.render, flat = document.createElement('canvas'), g = flat.getContext('2d'); flat.width = renderer.domElement.width; flat.height = renderer.domElement.height; g.fillRect(0, 0, flat.width, flat.height); g.drawImage(renderer.domElement, 0, 0); const url = flat.toDataURL('image/png'); return { calls, triangles, url };
    }, [eye, to]);
    writeFileSync(`${OUT}/river-${name}-${view}.png`, Buffer.from(cost.url.split(',')[1], 'base64'));
    const over = cost.calls > calls || cost.triangles > triangles; if (over) failed = true;
    console.log(name, view, cost.calls, 'draws,', Math.round(cost.triangles / 1000), 'k triangles', over ? 'OVER BUDGET' : '');
  }
  if (errors.length) { failed = true; console.log(name, 'console:', errors.slice(0, 3).join('\n')); }
  await context.close();
}));
await browser.close(); await server.close(); process.exit(failed ? 1 : 0);
