import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const server = await preview({ preview: { port: 4395, strictPort: true } });
const browser = await chromium.launch({ args: ['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'] });
try {
  for (const mobile of [false, true]) {
    const viewport = mobile ? { width: 844, height: 390 } : { width: 1366, height: 768 };
    const page = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://localhost:4395');
    await page.getByRole('button', { name: 'Launcher Start' }).click();
    await page.waitForSelector('#hud:not([hidden])');
    await page.waitForTimeout(850);
    const result = await page.evaluate(async () => {
      const { flight, input, views, renderer } = window.espyro;
      const stats = [];
      const frame = () => new Promise(requestAnimationFrame);
      let before = await frame();
      const sample = async (name, count) => {
        const times = [];
        let triangles = 0, calls = 0;
        for (let i = 0; i < count; i++) {
          const now = await frame();
          times.push(now - before);
          before = now;
          triangles = Math.max(triangles, renderer.info.render.triangles);
          calls = Math.max(calls, renderer.info.render.calls);
        }
        const fps = Math.round(count * 1000 / times.reduce((a,b) => a+b));
        times.sort((a,b) => a-b);
        stats.push({ name, fps, worst: Math.round(times.at(-1)), slow: times.filter(t => t > 24).length, triangles, calls });
      };
      flight.toAir(flight.position.clone().set(-130, 37, -298), 0, 24, .5);
      input.throttle = .5;
      await sample('road', 90);
      for (const id of ['fpv','gimbal','chase','pilot','chase','free','pilot','chase']) {
        views.show(id, flight.heading);
        await sample(id, 20);
      }
      await sample('town', 80);
      return stats;
    });
    console.log(mobile ? 'mobile' : 'desktop', JSON.stringify(result));
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
