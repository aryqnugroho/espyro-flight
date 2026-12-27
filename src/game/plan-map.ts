import { PLANS, type Place, type Plan } from '../missions/missions';
import { FIELD, HALF } from '../world/terrain';
import { STAR } from './board';

const NAVY = '#0a1e33', YELLOW = '#f2c900', star = new Path2D(STAR), dart = new Path2D('M0-10 7 9 0 5-7 9Z');

/** The mission on the picture of the ground, with the strip and a scale. `craft` adds the aircraft. The top is the direction of the strip, 11 degrees east of north. */
export function drawPlan(canvas: HTMLCanvasElement, picture: HTMLImageElement, plan: Plan | null, craft?: Place & { heading: number }) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dense = Math.min(2, devicePixelRatio), g = canvas.getContext('2d'); if (!w || !g) return;
  canvas.width = w * dense; canvas.height = h * dense; g.scale(dense, dense); g.lineJoin = g.lineCap = 'round';
  const spots: Place[] = !plan ? PLANS.flatMap((p) => p.star ?? []) : plan.kind === 'drop' ? plan.points.map(([x, z]) => ({ x, z })) : plan.kind === 'race' ? plan.gates.map(([x, z]) => ({ x, z })) : plan.kind === 'survey' ? [plan.area] : plan.kind === 'glide' ? [plan.start] : [];
  // What must be in the picture, with some air around it.
  const seen: Place[] = [...spots, FIELD, ...(craft ? [craft] : []), ...(plan?.kind === 'survey' ? [-1, 1].map((s) => ({ x: plan.area.x + s * 160, z: plan.area.z + s * 200 })) : plan?.kind === 'search' ? [{ x: -1330, z: -1330 }, { x: 1330, z: 1330 }] : [])];
  const xs = seen.map((p) => p.x), zs = seen.map((p) => p.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), scale = Math.min((w - 64) / Math.max(500, x1 - x0), (h - Math.min(72, h * 0.4)) / Math.max(500, z1 - z0)); // px per metre
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, at = (p: Place) => [w / 2 + (p.x - cx) * scale, h / 2 + (p.z - cz) * scale] as const, k = picture.naturalWidth / (2 * HALF);
  g.fillStyle = '#7b8762'; g.fillRect(0, 0, w, h); g.filter = 'brightness(1.12) saturate(1.1)'; g.drawImage(picture, (cx + HALF - w / 2 / scale) * k, (cz + HALF - h / 2 / scale) * k, (w / scale) * k, (h / scale) * k, 0, 0, w, h); g.filter = 'none';
  const line = (points: (readonly [number, number])[], dash: number[] = []) => { for (const [colour, wide] of [[NAVY, 4.5], ['#ffffff', 2]] as const) { g.strokeStyle = colour; g.lineWidth = wide; g.setLineDash(dash); g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); } g.setLineDash([]); };
  const mark = (path: Path2D, x: number, y: number, colour: string, size = 1, turn = 0, off = 0) => { g.save(); g.translate(x, y); g.rotate(turn); g.scale(size, size); g.translate(-off, -off); g.fillStyle = colour; g.strokeStyle = NAVY; g.lineWidth = 3.4 / size; g.stroke(path); g.fill(path); g.restore(); };
  const word = (text: string, x: number, y: number, align: CanvasTextAlign = 'left') => { g.font = '600 12px Inter, sans-serif'; g.textAlign = align; g.textBaseline = 'middle'; g.strokeStyle = NAVY; g.lineWidth = 3.5; g.strokeText(text, x, y); g.fillStyle = '#ffffff'; g.fillText(text, x, y); };

  const home = at(FIELD), long = Math.max(14, FIELD.length * scale);
  if (plan?.kind === 'race') line(spots.map(at)); if (plan?.kind === 'drop') line([home, ...spots.map(at)], [2, 6]); if (plan?.kind === 'glide') line([at(plan.start), home], [2, 6]);
  if (plan?.kind === 'survey') { const { across, along, cell } = plan, [x, y] = at(plan.area), s = cell * scale; for (let i = 0; i <= across; i++) line([[x + (i - across / 2) * s, y - (along / 2) * s], [x + (i - across / 2) * s, y + (along / 2) * s]]); for (let j = 0; j <= along; j++) line([[x - (across / 2) * s, y + (j - along / 2) * s], [x + (across / 2) * s, y + (j - along / 2) * s]]); }
  if (plan?.kind === 'search') { const [x, y] = at(FIELD), ring = Array.from({ length: 73 }, (_, i) => [x + Math.cos(i / 11.46) * 1300 * scale, y + Math.sin(i / 11.46) * 1300 * scale] as const); line(ring, [2, 7]); word('Di suatu tempat di sekitar garis ini', x, y - 1300 * scale + 18, 'center'); }
  g.fillStyle = NAVY; g.fillRect(home[0] - 4, home[1] - long / 2 - 1.5, 8, long + 3); g.fillStyle = '#ffffff'; g.fillRect(home[0] - 2.5, home[1] - long / 2, 5, long); word('Landasan', home[0] + 9, home[1] + 1);
  if (plan?.kind === 'glide') { const [x, y] = at(plan.start); mark(dart, x, y, '#ffffff', 0.8); word('Motor mati di sini', x + 12, y); }
  else if (plan?.kind !== 'survey') spots.forEach((p, i) => { if (plan?.kind === 'race' && i && i < spots.length - 1) return; const [x, y] = at(p); mark(star, x, y, YELLOW, 0.85, 0, 10); if (plan) word(plan.kind === 'race' ? (i ? 'Akhir' : 'Mulai') : String(i + 1), x + (plan.kind === 'race' && i ? -12 : 10), y + (plan.kind === 'race' && i ? 0 : -8), plan.kind === 'race' && i ? 'right' : 'left'); });
  if (craft) { const [x, y] = at(craft); mark(dart, x, y, YELLOW, 1, craft.heading); word('Anda', x + 12, y); }

  const step = [200, 500, 1000, 2000].find((m) => m * scale > 34) ?? 2000; line([[12, h - 14], [12 + step * scale, h - 14]]); word(step < 1000 ? `${step} m` : `${step / 1000} km`, 20 + step * scale, h - 14);
  mark(new Path2D('M0-9 4 3-4 3Z'), w - 18, 27, '#ffffff', 1, -0.19); word('U', w - 18, 12, 'center');
}
