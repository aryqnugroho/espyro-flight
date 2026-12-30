import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const server = await preview({ preview: { port: 4398, strictPort: true } });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:4398');
  await page.getByRole('button', { name: 'Launcher Start' }).tap();
  await page.waitForSelector('#hud:not([hidden])');
  for (const id of ['cam', 'cam', 'free-camera', 'cam', 'binoculars']) await page.locator('#' + id).tap();
  await page.locator('#pilot-inset').waitFor();
  for (const flying of [false, true]) {
    if (flying) await page.evaluate(() => {
      const { flight, input } = window.espyro;
      flight.toAir(flight.position.clone().set(80, 65, -140), .75, 24, .5);
      input.throttle = .5;
    });
    for (const [width, height] of [[844,390],[390,844],[320,568],[568,320],[640,360],[360,640],[768,1024],[1024,768],[667,375],[812,375],[915,412],[800,600],[720,1280],[600,900],[1280,720]]) {
      await page.setViewportSize({ width, height });
      const result = await page.evaluate(async () => {
        const times = [];
        for (let i = 0; i <= 16; i++) times.push(await new Promise(requestAnimationFrame));
        const { camera, renderer, craft } = window.espyro;
        const pos = craft.root.position.clone().project(camera);
        const cx = innerWidth*(1+pos.x)/2, cy = innerHeight*(1-pos.y)/2;
        const boxes = [...document.querySelectorAll('#gauges,#bar,#tools button,#modes,#hint,#chips p,#legend,#launch,#actions button,#verdict.on,#stick,#gas,#gas span,#pilot-inset')]
          .map(e => [e.id || e.tagName, e.getBoundingClientRect()]).filter(([,b]) => b.width && b.height);
        boxes.push(['aircraft', {left:cx-20,right:cx+20,top:cy-12,bottom:cy+12}]);
        const overlaps = boxes.flatMap(([name,p],i) => boxes.slice(i+1)
          .filter(([,q]) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom)
          .map(([n]) => name+' / '+n));
        const { calls, triangles } = renderer.info.render;
        return { overlaps, calls, triangles, fps: Math.round(12000/(times[16]-times[4])) };
      });
      const name = (flying ? 'air' : 'rail') + width;
      console.log(name, result);
      if (result.calls > 100 || result.triangles > 300000) errors.push(name + ' mobile render budget');
      if (result.overlaps.length) errors.push(name + ' ' + result.overlaps.join(','));
      await page.screenshot({ path: 'tests/out/optics-' + name + '.png' });
    }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); await server.close(); }
