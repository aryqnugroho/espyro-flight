// Run after pnpm build. Capture the same four views and sample render counters
// without running other browser tests concurrently on the GPU.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

mkdirSync('tests/out', { recursive: true });
const server = await preview({ preview: { port: 4389, strictPort: true } });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const views = [['rail', 0, 0, 0], ['road', -130, 43, -298], ['town', 750, 85, 100], ['final', 0, 38, 220]];
try {
  for (const small of [false, true]) {
    const viewport = small ? { width: 844, height: 390 } : { width: 1366, height: 768 };
    const page = await browser.newPage({ viewport, hasTouch: small, isMobile: small });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto('http://localhost:4389');
    await page.getByRole('button', { name: 'Launcher Start' }).click();
    await page.waitForTimeout(900);
    for (const [name, x, y, z] of views) {
      if (y) await page.evaluate(([x, y, z]) => {
        const { flight, input } = window.espyro;
        flight.toAir(flight.position.clone().set(x, y, z), 0, 24, .5);
        input.throttle = .5;
      }, [x, y, z]);
      const stats = await page.evaluate(async () => {
        const t = [];
        for (let i = 0; i < 36; i++) t.push(await new Promise(requestAnimationFrame));
        const { render, memory } = window.espyro.renderer.info;
        return { calls: render.calls, triangles: render.triangles, textures: memory.textures, fps: Math.round(25000 / (t[35] - t[10])) };
      });
      const tag = `${small ? 'mobile' : 'desktop'}-${name}`;
      console.log(tag, stats);
      await page.screenshot({ path: `tests/out/${tag}.png` });
    }
    await page.close();
    if (errors.length) throw new Error(errors.join('\n'));
  }
} finally {
  await browser.close();
  await server.close();
}
