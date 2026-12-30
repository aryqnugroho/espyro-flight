import { PLANS, type Place, type Plan, type RiverPlan } from '../missions/missions';
import { riverPoint } from '../world/river';
import { FIELD, MAP, WIDE } from '../world/terrain';
import { STAR } from './board';

export const MAP_NAVY = '#0a1e33';
export const MAP_YELLOW = '#f2c900';
const star = new Path2D(STAR), dart = new Path2D('M0-10 7 9 0 5-7 9Z'), northArrow = new Path2D('M0-9 4 3-4 3Z');

export interface MapView { w: number; h: number; cx: number; cz: number; scale: number }

export const worldToCanvas = (v: MapView, p: Place) => [v.w / 2 + (p.x - v.cx) * v.scale, v.h / 2 + (p.z - v.cz) * v.scale] as const;
export const canvasToWorld = (v: MapView, px: number, py: number) => ({ x: v.cx + (px - v.w / 2) / v.scale, z: v.cz + (py - v.h / 2) / v.scale });

export function drawGroundBase(g: CanvasRenderingContext2D, picture: HTMLImageElement, v: MapView) {
  const k = picture.naturalWidth / WIDE;
  g.fillStyle = '#7b8762';
  g.fillRect(0, 0, v.w, v.h);
  g.filter = 'brightness(1.12) saturate(1.1)';
  g.drawImage(picture, (v.cx - MAP.x0 - v.w / 2 / v.scale) * k, (v.cz - MAP.z0 - v.h / 2 / v.scale) * k, (v.w / v.scale) * k, (v.h / v.scale) * k, 0, 0, v.w, v.h);
  g.filter = 'none';
}

export function drawMapLine(g: CanvasRenderingContext2D, points: (readonly [number, number])[], dash: number[] = [], color = '#ffffff') {
  for (const [colour, wide] of [[MAP_NAVY, 4.5], [color, 2]] as const) {
    g.strokeStyle = colour;
    g.lineWidth = wide;
    g.setLineDash(dash);
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
  g.setLineDash([]);
}

export function drawMapMark(g: CanvasRenderingContext2D, path: Path2D, x: number, y: number, colour: string, size = 1, turn = 0, off = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.scale(size, size);
  g.translate(-off, -off);
  g.fillStyle = colour;
  g.strokeStyle = MAP_NAVY;
  g.lineWidth = 3.4 / size;
  g.stroke(path);
  g.fill(path);
  g.restore();
}

export function drawMapWord(g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = 'left') {
  g.font = '600 12px Inter, sans-serif';
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.strokeStyle = MAP_NAVY;
  g.lineWidth = 3.5;
  g.strokeText(text, x, y);
  g.fillStyle = '#ffffff';
  g.fillText(text, x, y);
}

export function drawRunway(g: CanvasRenderingContext2D, v: MapView, label = true) {
  const home = worldToCanvas(v, FIELD), long = Math.max(14, FIELD.length * v.scale);
  g.fillStyle = MAP_NAVY;
  g.fillRect(home[0] - 4, home[1] - long / 2 - 1.5, 8, long + 3);
  g.fillStyle = '#ffffff';
  g.fillRect(home[0] - 2.5, home[1] - long / 2, 5, long);
  if (label) drawMapWord(g, 'Runway', home[0] + 9, home[1] + 1);
  return home;
}

export function drawScaleAndNorth(g: CanvasRenderingContext2D, v: MapView) {
  const step = [200, 500, 1000, 2000].find((m) => m * v.scale > 34) ?? 2000;
  drawMapLine(g, [[12, v.h - 14], [12 + step * v.scale, v.h - 14]]);
  drawMapWord(g, step < 1000 ? `${step} m` : `${step / 1000} km`, 20 + step * v.scale, v.h - 14);
  drawMapMark(g, northArrow, v.w - 18, 27, '#ffffff', 1, -0.19);
  drawMapWord(g, 'N', v.w - 18, 12, 'center');
}

export const drawDart = (g: CanvasRenderingContext2D, x: number, y: number, colour: string, size = 1, turn = 0) => drawMapMark(g, dart, x, y, colour, size, turn);

/** Both sides of the part of the river to map, wider than the water so that they stay apart on the small map. */
const banks = ({ from, to, cells }: RiverPlan) => [-60, 60].map((off) => Array.from({ length: cells * 4 + 1 }, (_, i) => riverPoint(from + ((to - from) * i) / (cells * 4), off)));

/** The mission on the picture of the ground, with the strip and a scale. `craft` adds the aircraft. The top is the direction of the strip, 11 degrees east of north. */
export function drawPlan(canvas: HTMLCanvasElement, picture: HTMLImageElement, plan: Plan | null, craft?: Place & { heading: number }) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dense = Math.min(2, devicePixelRatio), g = canvas.getContext('2d'); if (!w || !g) return;
  canvas.width = w * dense; canvas.height = h * dense; g.scale(dense, dense); g.lineJoin = g.lineCap = 'round';
  const spots: Place[] = !plan ? PLANS.flatMap((p) => p.star ?? []) : plan.kind === 'drop' ? plan.points.map(([x, z]) => ({ x, z })) : plan.kind === 'race' ? plan.gates.map(([x, z]) => ({ x, z })) : plan.kind === 'survey' ? [plan.area] : plan.kind === 'river' ? banks(plan).flat() : plan.kind === 'glide' ? [plan.start] : [];
  // What must be in the picture, with some air around it.
  const seen: Place[] = [...spots, FIELD, ...(craft ? [craft] : []), ...(plan?.kind === 'survey' ? [-1, 1].map((s) => ({ x: plan.area.x + s * 160, z: plan.area.z + s * 200 })) : plan?.kind === 'search' ? [{ x: -1330, z: -1330 }, { x: 1330, z: 1330 }] : [])];
  const xs = seen.map((p) => p.x), zs = seen.map((p) => p.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), scale = Math.min((w - 64) / Math.max(500, x1 - x0), (h - (plan?.kind === 'river' ? 20 : Math.min(72, h * 0.4))) / Math.max(500, z1 - z0)); // px per metre
  const v: MapView = { w, h, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, scale }, at = (p: Place) => worldToCanvas(v, p);
  drawGroundBase(g, picture, v);
  const home = at(FIELD);
  if (plan?.kind === 'race') drawMapLine(g, spots.map(at));
  if (plan?.kind === 'drop') drawMapLine(g, [home, ...spots.map(at)], [2, 6]);
  if (plan?.kind === 'glide') drawMapLine(g, [at(plan.start), home], [2, 6]);
  if (plan?.kind === 'survey') { const { across, along, cell } = plan, [x, y] = at(plan.area), s = cell * scale; for (let i = 0; i <= across; i++) drawMapLine(g, [[x + (i - across / 2) * s, y - (along / 2) * s], [x + (i - across / 2) * s, y + (along / 2) * s]]); for (let j = 0; j <= along; j++) drawMapLine(g, [[x - (across / 2) * s, y + (j - along / 2) * s], [x + (across / 2) * s, y + (j - along / 2) * s]]); }
  if (plan?.kind === 'river') { const [left, right] = banks(plan), step = (left.length - 1) / plan.cells; drawMapLine(g, left.map(at)); drawMapLine(g, right.map(at)); for (let i = 0; i <= plan.cells; i++) if (h > 300 || i % plan.cells === 0) drawMapLine(g, [at(left[i * step]), at(right[i * step])]); }
  if (plan?.kind === 'search') { const [x, y] = at(FIELD), ring = Array.from({ length: 73 }, (_, i) => [x + Math.cos(i / 11.46) * 1300 * scale, y + Math.sin(i / 11.46) * 1300 * scale] as const); drawMapLine(g, ring, [2, 7]); drawMapWord(g, 'Search area', x, y - 1300 * scale + 18, 'center'); }
  drawRunway(g, v, true);
  if (plan?.kind === 'glide') { const [x, y] = at(plan.start); drawMapMark(g, dart, x, y, '#ffffff', 0.8); drawMapWord(g, 'Engine out', x + 12, y); }
  else if (plan?.kind !== 'survey' && plan?.kind !== 'river') spots.forEach((p, i) => { if (plan?.kind === 'race' && i && i < spots.length - 1) return; const [x, y] = at(p); drawMapMark(g, star, x, y, MAP_YELLOW, 0.85, 0, 10); if (plan) drawMapWord(g, plan.kind === 'race' ? (i ? 'Finish' : 'Start') : String(i + 1), x + (plan.kind === 'race' && i ? -12 : 10), y + (plan.kind === 'race' && i ? 0 : -8), plan.kind === 'race' && i ? 'right' : 'left'); });
  if (craft) { const [x, y] = at(craft); drawMapMark(g, dart, x, y, MAP_YELLOW, 1, craft.heading); drawMapWord(g, 'UAV', x + 12, y); }
  drawScaleAndNorth(g, v);
}
