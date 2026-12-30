// Capture the same canopy silhouettes with the ordinary world update and culling.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const views = [
  ['pit', [29,20,28], [47,22,6]],
  ['under', [39,18.5,12], [44,22.5,10]],
  ['crown', [38,23,16], [44,23,11]],
  ['above', [40,34,19], [46,21,12]],
  ['village', [-130,30,-302], [-119,20,-410]],
];
const out = 'tests/out/' + (process.argv[2] ?? 'trees');
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port: 4392, strictPort: true } });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const small of [false, true]) {
    const viewport = small ? { width: 844, height: 390 } : { width: 1309, height: 641 };
    const page = await browser.newPage({ viewport, hasTouch: small, isMobile: small });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto('http://localhost:4392');
    await page.getByRole('button', { name: 'Launcher Start' }).click();
    await page.waitForSelector('#hud:not([hidden])');
    await page.addStyleTag({ content: '#hud, #touch {display:none!important}' });
    for (const [name, eye, at] of views) {
      const stats = await page.evaluate(async ([eye, at]) => {
        const { views, camera, renderer } = window.espyro;
        views.update = () => {
          camera.clearViewOffset();
          camera.position.set(...eye);
          camera.lookAt(...at);
          camera.fov = 53;
          camera.updateProjectionMatrix();
        };
        const times = [];
        for (let i = 0; i <= 40; i++) times.push(await new Promise(requestAnimationFrame));
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles, fps: Math.round(30000 / (times[40] - times[10])) };
      }, [eye, at]);
      const tag = (small ? 'mobile-' : 'desktop-') + name;
      console.log(tag, stats);
      await page.screenshot({ path: out + '/' + tag + '.png' });
      assert.ok(stats.calls > 0 && stats.calls <= (small ? 100 : 140), tag + ' draw calls');
      assert.ok(stats.triangles > 0 && stats.triangles <= (small ? 300000 : 650000), tag + ' triangles');
    }
    await page.close();
    if (errors.length) throw new Error(errors.join('\n'));
  }
} finally { await browser.close(); await server.close(); }
