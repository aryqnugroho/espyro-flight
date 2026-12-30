import {
  ALT_DEFAULT, ALT_MAX, ALT_MIN, LOITER_RADIUS, MAX_COMMANDS,
  buildSurveyGrid, commandName, hasPosition, parseAutoPlan, planStats, validatePlan,
  type AutoCommand, type CommandKind, type PlanIssue,
} from '../flight/auto';
import { FIELD, MAP, groundHeight } from '../world/terrain';
import { clock, type Plan } from '../missions/missions';
import { riverTrack } from '../missions/mapping';
import { distance } from './hints';
import {
  MAP_NAVY, MAP_YELLOW, canvasToWorld, drawDart, drawGroundBase, drawMapLine, drawMapWord, drawRunway, drawScaleAndNorth, worldToCanvas, type MapView,
} from './plan-map';

const STORE = 'espyro-flight-auto-plan';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const write = (e: Element, text: string) => { if (e.textContent !== text) e.textContent = text; };

/** Relative distance and direction from runway, never lat/lon. */
export function formatOffset(x: number, z: number) {
  const ns = Math.round(FIELD.z - z), ew = Math.round(x - FIELD.x);
  const a = ns === 0 ? '0 m N' : `${Math.abs(ns)} m ${ns > 0 ? 'N' : 'S'}`;
  const b = ew === 0 ? '0 m E' : `${Math.abs(ew)} m ${ew > 0 ? 'E' : 'W'}`;
  return `${a}, ${b}`;
}

export type GcsTab = 'plan' | 'fly';
export type GcsCam = 'fpv' | 'gimbal';

export interface GcsTelemetry {
  phase: 'rail' | 'air' | 'slide' | 'stopped' | 'crashed';
  mode: string;
  asMs: number;
  gsMs: number;
  altM: number;
  vsMs: number;
  hdgDeg: number;
  pitchRad: number;
  rollRad: number;
  thrPct: number;
  batteryPct: number;
  batteryAlert: string;
  linkPct: number;
  linkWeak: boolean;
  noLink: boolean;
  runwayDist: number;
  flightTime: number;
  cmdLabel: string;
  cmdDist: number | null;
  payloadState: string;
  hasPlan: boolean;
  dead: boolean;
  subjectAvailable: boolean;
  canDrop: boolean;
  dropReady: boolean;
  autoActive: boolean;
  rtlActive: boolean;
  tiltRad: number;
  aimPx: { x: number; y: number } | null;
  craft: { x: number; z: number; heading: number };
  trail: { x: number; z: number }[];
  activeIndex: number;
}

export interface GcsCallbacks {
  getMission: () => Plan | null;
  onUpload: (plan: AutoCommand[]) => void;
  onClose: () => void;
  onTabChange: (tab: GcsTab) => void;
  onAutoTakeoff: () => void;
  onAuto: () => void;
  onRtl: () => void;
  onReport: () => void;
  onDrop: () => void;
  onTiltBy: (delta: number) => void;
}

/** Ground Station UI controller: Plan tab (interactive map, table, validation, persistence) and Fly Data hooks. */
export class Gcs {
  open = false;
  tab: GcsTab = 'plan';
  cam: GcsCam = 'gimbal';
  commands: AutoCommand[] = [];
  uploaded: AutoCommand[] | null = null;
  selected = -1;
  issues: PlanIssue[] = [];
  locked = false;

  private root = $('gcs');
  private mapCanvas = $<HTMLCanvasElement>('gcs-plan-map');
  private flyMapCanvas = $<HTMLCanvasElement>('gcs-fly-map');
  private hudCanvas = $<HTMLCanvasElement>('gcs-hud');
  private camFrame = $('gcs-cam-frame');
  private noiseEl = $('gcs-noise');
  private noLinkEl = $('gcs-nolink');
  private telemetryEl = $('gcs-telemetry');
  private tableEl = $('gcs-table');
  private statsEl = $('gcs-stats');
  private statusEl = $('gcs-status');
  private gridForm = $('gcs-grid-form');
  private lastData: GcsTelemetry | null = null;
  private view = { cx: 0, cz: -300, scale: 0.32 };
  private drag: { id: number; mode: 'pan' | 'move'; index: number; startX: number; startY: number; cx: number; cz: number; moved: boolean } | null = null;
  private saveKey = STORE;

  constructor(private picture: HTMLImageElement, private cb: GcsCallbacks) {
    this.commands = this.load();
    this.bindControls();
    this.bindMap();
    this.bindFlyControls();
    this.renderTable();
    this.updateStats();
  }

  private load(): AutoCommand[] {
    try { return parseAutoPlan(localStorage.getItem(this.saveKey)); } catch { return []; }
  }
  private save() {
    try { localStorage.setItem(this.saveKey, JSON.stringify(this.commands)); } catch { /* private mode or full */ }
  }

  private expand(full: boolean) {
    for (const [name, panel] of [['map', 'plan'], ['camera', 'fly']] as const) {
      const on = full && this.tab === panel, button = $('gcs-expand-' + name);
      button.setAttribute('aria-pressed', String(on));
      button.ariaLabel = (on ? 'Restore ' : 'Expand ') + name;
      button.title = button.ariaLabel;
      $('gcs-' + panel).classList.toggle('expanded', on);
    }
    if (this.open && this.tab === 'plan') this.drawPlanMap();
  }

  private showGrid(open: boolean) {
    this.gridForm.hidden = !open;
    $('gcs-grid-open').setAttribute('aria-expanded', String(open));
    if (open) this.gridForm.scrollIntoView({ block: 'nearest' });
  }

  private bindControls() {
    for (const id of ['gcs-expand-map', 'gcs-expand-camera']) {
      const button = $(id);
      button.onclick = () => this.expand(button.getAttribute('aria-pressed') !== 'true');
    }
    $('gcs-review').onclick = () => this.setTab('fly');
    $('gcs-tabs').onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const plan = event.key === 'Home' || (event.key !== 'End' && this.tab === 'fly');
      this.setTab(plan ? 'plan' : 'fly');
      $(plan ? 'gcs-tab-plan' : 'gcs-tab-fly').focus();
    };
    $('gcs-close').onclick = () => this.cb.onClose();
    $('gcs-tab-plan').onclick = () => this.setTab('plan');
    $('gcs-tab-fly').onclick = () => this.setTab('fly');
    $('gcs-zoom-in').onclick = () => { this.view.scale = clamp(this.view.scale * 1.35, 0.08, 2.2); this.drawPlanMap(); };
    $('gcs-zoom-out').onclick = () => { this.view.scale = clamp(this.view.scale / 1.35, 0.08, 2.2); this.drawPlanMap(); };
    $('gcs-zoom-fit').onclick = () => this.fitMap();

    $('gcs-add').onclick = () => {
      if (this.locked) return;
      this.addPoint(this.view.cx, this.view.cz - 120);
    };
    $('gcs-grid-open').onclick = () => {
      if (this.locked) return;
      this.showGrid(Boolean(this.gridForm.hidden));
    };
    $('gcs-grid-cancel').onclick = () => { this.showGrid(false); };
    $('gcs-grid-make').onclick = () => this.generateGrid();
    $('gcs-load').onclick = () => this.loadFromMission();
    const clear = $('gcs-clear');
    clear.onblur = () => write(clear, 'Clear');
    clear.onclick = () => {
      if (!this.commands.length) return;
      if (clear.textContent === 'Clear') {
        clear.focus({ preventScroll: true });
        write(clear, 'Confirm Clear');
      } else {
        write(clear, 'Clear');
        this.clear();
      }
    };
    $('gcs-upload').onclick = () => {
      this.upload();
      $('gcs-side').scrollTop = 0;
    };

    // Keyboard Delete removes the selected command when focus is inside the map wrapper.
    $('gcs-map-wrap').addEventListener('keydown', (e) => {
      if (this.locked || this.selected < 0) return;
      if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); this.removeAt(this.selected); }
    });
  }

  private bindFlyControls() {
    $('gcs-cam-fpv').onclick = () => this.setCam('fpv');
    $('gcs-cam-gimbal').onclick = () => this.setCam('gimbal');
    $('gcs-auto-takeoff').onclick = () => this.cb.onAutoTakeoff();
    $('gcs-auto-btn').onclick = () => this.cb.onAuto();
    $('gcs-rtl-btn').onclick = () => this.cb.onRtl();
    $('gcs-report-btn').onclick = () => this.cb.onReport();
    $('gcs-drop-btn').onclick = () => this.cb.onDrop();
    $('gcs-view-btn').onclick = () => this.cb.onClose();

    let fromY: number | null = null;
    this.camFrame.addEventListener('pointerdown', (e) => {
      if (this.cam !== 'gimbal') return;
      fromY = e.clientY;
      this.camFrame.setPointerCapture(e.pointerId);
    });
    this.camFrame.addEventListener('pointermove', (e) => {
      if (fromY === null || this.cam !== 'gimbal' || !this.camFrame.hasPointerCapture(e.pointerId)) return;
      this.cb.onTiltBy((fromY - e.clientY) * 0.004);
      fromY = e.clientY;
    });
    for (const type of ['pointerup', 'pointercancel'] as const) this.camFrame.addEventListener(type, () => { fromY = null; });
    this.camFrame.addEventListener('wheel', (e) => {
      if (this.cam !== 'gimbal') return;
      e.preventDefault();
      this.cb.onTiltBy(e.deltaY * 0.0009);
    }, { passive: false });
  }

  setCam(cam: GcsCam) {
    this.cam = cam;
    $('gcs-cam-fpv').setAttribute('aria-pressed', String(cam === 'fpv'));
    $('gcs-cam-gimbal').setAttribute('aria-pressed', String(cam === 'gimbal'));
  }

  setNoiseImage(url: string) {
    this.noiseEl.style.backgroundImage = `url(${url})`;
  }

  camRect() {
    const e = this.camFrame, o = e.getBoundingClientRect();
    return { left: o.left + e.clientLeft, top: o.top + e.clientTop, width: e.clientWidth, height: e.clientHeight };
  }

  private bindMap() {
    const c = this.mapCanvas;
    const fingers = new Map<number, { x: number; y: number }>();
    let pinch: { x: number; z: number; scale: number } | null = null;
    const gesture = () => {
      const [a, b] = [...fingers.values()];
      const rect = c.getBoundingClientRect();
      return { dx: (a.x + b.x - rect.width) / 2, dy: (a.y + b.y - rect.height) / 2,
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      const mv: MapView = { w: r.width, h: r.height, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
      if (fingers.size >= 2) return;
      fingers.set(e.pointerId, { x: px, y: py });
      c.setPointerCapture(e.pointerId);
      if (fingers.size === 2) {
        const { dx, dy, distance } = gesture();
        pinch = { x: mv.cx + dx / mv.scale, z: mv.cz + dy / mv.scale, scale: mv.scale / distance };
        if (this.drag?.mode === 'move' && this.drag.moved) { this.save(); this.renderTable(); }
        this.drag = null;
        return;
      }
      let hit = -1;
      for (let i = this.commands.length - 1; i >= 0; i--) {
        const cmd = this.commands[i];
        if (!hasPosition(cmd)) continue;
        const [mx, my] = worldToCanvas(mv, cmd);
        if (Math.hypot(px - mx, py - my) < 20) { hit = i; break; }
      }
      if (hit >= 0) {
        this.selected = hit;
        this.drag = { id: e.pointerId, mode: this.locked ? 'pan' : 'move', index: hit, startX: px, startY: py, cx: this.view.cx, cz: this.view.cz, moved: false };
        this.renderTable();
        this.drawPlanMap();
      } else {
        this.drag = { id: e.pointerId, mode: 'pan', index: -1, startX: px, startY: py, cx: this.view.cx, cz: this.view.cz, moved: false };
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      const box = c.getBoundingClientRect();
      fingers.set(e.pointerId, { x: e.clientX - box.left, y: e.clientY - box.top });
      if (pinch && fingers.size === 2) {
        const { dx, dy, distance } = gesture();
        const scale = clamp(pinch.scale * distance, 0.08, 2.2);
        this.view = { scale, cx: clamp(pinch.x - dx / scale, MAP.x0, MAP.x1), cz: clamp(pinch.z - dy / scale, MAP.z0, MAP.z1) };
        this.drawPlanMap();
        return;
      }
      const d = this.drag;
      if (!d || d.id !== e.pointerId || !c.hasPointerCapture(e.pointerId)) return;
      const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      if (Math.hypot(px - d.startX, py - d.startY) > 6) d.moved = true;
      if (!d.moved) return;
      if (d.mode === 'move' && !this.locked) {
        const mv: MapView = { w: r.width, h: r.height, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
        const wpt = canvasToWorld(mv, px, py);
        const cmd = this.commands[d.index];
        if (cmd && hasPosition(cmd)) {
          cmd.x = clamp(Math.round(wpt.x), MAP.x0 + 100, MAP.x1 - 100);
          cmd.z = clamp(Math.round(wpt.z), MAP.z0 + 100, MAP.z1 - 100);
          this.issues = [];
          this.drawPlanMap();
          this.updateStats();
        }
      } else {
        this.view.cx = clamp(d.cx - (px - d.startX) / this.view.scale, MAP.x0, MAP.x1);
        this.view.cz = clamp(d.cz - (py - d.startY) / this.view.scale, MAP.z0, MAP.z1);
        this.drawPlanMap();
      }
    });
    const end = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      pinch = null;
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (d.mode === 'move' && d.moved && !this.locked) {
        this.save();
        this.renderTable();
      } else if (e.type === 'pointerup' && !d.moved && d.index >= 0) {
        if (!$('gcs-plan').classList.contains('expanded'))
          this.tableEl.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
      } else if (e.type === 'pointerup' && d.mode === 'pan' && !d.moved && !this.locked) {
        const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
        const mv: MapView = { w: r.width, h: r.height, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
        const wpt = canvasToWorld(mv, px, py);
        this.addPoint(wpt.x, wpt.z);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('lostpointercapture', end);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.view.scale = clamp(this.view.scale * Math.exp(-e.deltaY * 0.0012), 0.08, 2.2);
      this.drawPlanMap();
    }, { passive: false });
  }

  show(tab: GcsTab) {
    this.open = true;
    this.root.hidden = false;
    $('gcs-side').scrollTop = 0;
    this.setTab(tab);
    this.fitMap();
    this.renderTable();
    this.updateStats();
  }

  hide() {
    this.open = false;
    this.expand(false);
    this.root.hidden = true;
    this.showGrid(false);
  }

  setTab(tab: GcsTab) {
    this.expand(false);
    this.tab = tab;
    const isPlan = tab === 'plan';
    $('gcs-plan').hidden = !isPlan;
    $('gcs-fly').hidden = isPlan;
    $('gcs-tab-plan').setAttribute('aria-selected', String(isPlan));
    $('gcs-tab-fly').setAttribute('aria-selected', String(!isPlan));
    $('gcs-tab-plan').classList.toggle('on', isPlan);
    $('gcs-tab-fly').classList.toggle('on', !isPlan);
    if (isPlan) this.drawPlanMap();
    else $('gcs-fly-side').scrollTop = 0;
    this.cb.onTabChange(tab);
  }

  setLocked(locked: boolean) {
    if (this.locked === locked) return;
    this.locked = locked;
    this.renderTable();
    this.updateStats();
  }

  private addPoint(x: number, z: number) {
    if (this.commands.length >= MAX_COMMANDS) {
      write(this.statusEl, `Maksimal ${MAX_COMMANDS} perintah tercapai.`);
      return;
    }
    if (!this.commands.length) this.commands.push({ kind: 'takeoff', alt: ALT_DEFAULT });
    const pt: AutoCommand = { kind: 'waypoint', x: clamp(Math.round(x), MAP.x0 + 100, MAP.x1 - 100), z: clamp(Math.round(z), MAP.z0 + 100, MAP.z1 - 100), alt: ALT_DEFAULT };
    const at = this.commands.at(-1)?.kind === 'land' ? this.commands.length - 1 : this.commands.length;
    this.commands.splice(at, 0, pt);
    this.selected = at;
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.drawPlanMap();
  }

  private removeAt(i: number) {
    if (i < 0 || i >= this.commands.length) return;
    this.commands.splice(i, 1);
    this.selected = Math.min(this.selected, this.commands.length - 1);
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.drawPlanMap();
  }

  private move(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= this.commands.length) return;
    [this.commands[i], this.commands[j]] = [this.commands[j], this.commands[i]];
    this.selected = j;
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.drawPlanMap();
  }

  private generateGrid() {
    if (this.locked) return;
    const num = (id: string, fallback: number) => { const v = Number($<HTMLInputElement>(id).value); return Number.isFinite(v) ? v : fallback; };
    const sel = this.commands[this.selected];
    const cx = sel && hasPosition(sel) ? sel.x : 0;
    const cz = sel && hasPosition(sel) ? sel.z : -600;
    const grid = buildSurveyGrid({
      cx, cz,
      width: num('gcs-grid-w', 240),
      length: num('gcs-grid-l', 320),
      spacing: num('gcs-grid-s', 80),
      headingDeg: num('gcs-grid-h', 0),
      alt: num('gcs-grid-a', ALT_DEFAULT),
    });
    if (!this.commands.length) this.commands.push({ kind: 'takeoff', alt: ALT_DEFAULT });
    const at = this.commands.at(-1)?.kind === 'land' ? this.commands.length - 1 : this.commands.length;
    if (this.commands.length + grid.length > MAX_COMMANDS) {
      write(this.statusEl, `Survey Grid terlalu banyak (${this.commands.length + grid.length}/${MAX_COMMANDS}). Perbesar jarak jalur.`);
      return;
    }
    this.commands.splice(at, 0, ...grid);
    this.showGrid(false);
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.fitMap();
    write(this.statusEl, `${grid.length} waypoint Survey Grid ditambahkan.`);
  }

  private loadFromMission() {
    if (this.locked) return;
    const plan = this.cb.getMission();
    if (!plan) { write(this.statusEl, 'Free Flight tidak memiliki daftar waypoint misi.'); return; }
    if (plan.kind === 'search') { write(this.statusEl, 'Search and Rescue memakai beacon acak tanpa daftar waypoint tetap.'); return; }
    if (plan.kind === 'glide') { write(this.statusEl, 'Engine-Out Landing tidak mendukung mode AUTO.'); return; }
    const next: AutoCommand[] = [{ kind: 'takeoff', alt: ALT_DEFAULT }];
    if (plan.kind === 'drop') {
      // Never auto-add Payload Drop because tarp colours are unknown beforehand (PRD G9).
      for (const [x, z] of plan.points) next.push({ kind: 'waypoint', x, z, alt: ALT_DEFAULT });
      write(this.statusEl, `${plan.points.length} titik dari ${plan.name} dimuat sebagai Waypoint. Ubah ke Payload Drop jika warna terpal sudah diketahui.`);
    } else if (plan.kind === 'race') {
      for (const [x, z, high] of plan.gates) next.push({ kind: 'waypoint', x, z, alt: clamp(Math.round(high), ALT_MIN, ALT_MAX) });
      write(this.statusEl, `${plan.gates.length} gate dari ${plan.name} dimuat sebagai Waypoint.`);
    } else if (plan.kind === 'survey') {
      const grid = buildSurveyGrid({ cx: plan.area.x, cz: plan.area.z, width: (plan.across - 1) * plan.cell, length: plan.along * plan.cell, headingDeg: 0, spacing: plan.cell, alt: ALT_DEFAULT });
      next.push(...grid);
      write(this.statusEl, `${grid.length} waypoint Survey Grid dari ${plan.name} dimuat.`);
    }
    if (plan.kind === 'river') {
      const track = riverTrack(plan); next.push(...track.map(({ x, z }): AutoCommand => ({ kind: 'waypoint', x, z, alt: ALT_DEFAULT })));
      write(this.statusEl, `${track.length} waypoint di sepanjang Sungai Welang dimuat. Arahkan gimbal lurus ke bawah.`);
    }
    next.push({ kind: 'land' });
    this.commands = next;
    this.selected = 1;
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.fitMap();
  }

  private clear() {
    if (this.locked) return;
    this.commands = [];
    this.selected = -1;
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.drawPlanMap();
    write(this.statusEl, 'Rencana dikosongkan.');
  }

  upload() {
    if (this.locked) { write(this.statusEl, 'AUTO sedang berjalan. Pilih mode lain untuk mengganti rencana.'); return false; }
    this.issues = validatePlan(this.commands, FIELD, groundHeight);
    this.renderTable();
    this.drawPlanMap();
    if (this.issues.length) {
      const general = this.issues.find((i) => i.index < 0);
      write(this.statusEl, general ? `! ${general.message}` : `! Ditemukan ${this.issues.length} masalah pada rencana. Perbaiki baris yang ditandai.`);
      return false;
    }
    this.uploaded = this.commands.map((c) => ({ ...c }));
    this.save();
    this.cb.onUpload(this.uploaded);
    this.updateStats();
    write(this.statusEl, `Mission uploaded (${this.uploaded.length} perintah). Siap untuk Auto Takeoff.`);
    return true;
  }

  fitMap() {
    const w = this.mapCanvas.clientWidth || 640, h = this.mapCanvas.clientHeight || 420;
    const pts = this.commands.filter(hasPosition);
    const xs = [FIELD.x, ...pts.map((p) => p.x)], zs = [FIELD.z, ...pts.map((p) => p.z)];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const scale = clamp(Math.min((w - 84) / Math.max(800, x1 - x0), (h - 130) / Math.max(800, z1 - z0)), 0.08, 1.5);
    this.view.cx = (x0 + x1) / 2;
    this.view.cz = (z0 + z1) / 2 - 20 / scale; // nudge map slightly down so top marker clears zoom buttons
    this.view.scale = scale;
    this.drawPlanMap();
  }

  private updateStats() {
    const { distance: dist, time } = planStats(this.commands, FIELD);
    write(this.statsEl, `${this.commands.length}/${MAX_COMMANDS} cmd · ${distance(dist)} · Est. ${clock(time)}`);
    const synced = this.uploaded !== null && JSON.stringify(this.commands) === JSON.stringify(this.uploaded);
    write($('gcs-state'), this.locked ? 'AUTO' : synced ? 'Uploaded' : this.commands.length ? 'Draft' : 'Empty');
    $('gcs-review').hidden = !synced || this.locked;
    if (!synced && this.statusEl.textContent?.startsWith('Mission uploaded'))
      write(this.statusEl, 'Ada perubahan. Pilih Upload Mission untuk memperbarui rencana.');
    const lockMsg = 'Rencana terkunci selama AUTO aktif. Pilih mode lain untuk mengedit.';
    if (this.locked) write(this.statusEl, lockMsg);
    else if (this.statusEl.textContent === lockMsg) write(this.statusEl, synced && this.uploaded ? `Mission uploaded (${this.uploaded.length} perintah). Siap untuk Auto Takeoff.` : '');
    for (const id of ['gcs-add', 'gcs-grid-open', 'gcs-load', 'gcs-clear', 'gcs-upload']) {
      $<HTMLButtonElement>(id).disabled = this.locked || (id === 'gcs-clear' && !this.commands.length);
    }
  }

  private changeKind(i: number, kind: CommandKind) {
    const prev = this.commands[i];
    if (!prev || prev.kind === kind) return;
    const pos = hasPosition(prev) ? { x: prev.x, z: prev.z } : { x: Math.round(this.view.cx), z: Math.round(this.view.cz) };
    const alt = prev.kind !== 'land' ? prev.alt : ALT_DEFAULT;
    if (kind === 'takeoff') this.commands[i] = { kind: 'takeoff', alt };
    else if (kind === 'land') this.commands[i] = { kind: 'land' };
    else if (kind === 'loiter') this.commands[i] = { kind: 'loiter', x: pos.x, z: pos.z, alt, turns: 1 };
    else this.commands[i] = { kind, x: pos.x, z: pos.z, alt };
    this.issues = [];
    this.save();
    this.renderTable();
    this.updateStats();
    this.drawPlanMap();
  }

  renderTable() {
    const frag = document.createDocumentFragment();
    if (!this.commands.length) {
      const empty = document.createElement('p');
      empty.className = 'gcs-empty';
      empty.textContent = 'Ketuk peta untuk menambah waypoint. Seret titik untuk memindahkannya atau gunakan dua jari untuk memperbesar peta.';
      frag.append(empty);
    }
    this.commands.forEach((cmd, i) => {
      const row = document.createElement('div');
      const rowIssues = this.issues.filter((e) => e.index === i);
      row.className = `gcs-row${i === this.selected ? ' sel' : ''}${rowIssues.length ? ' err' : ''}`;
      row.dataset.index = String(i);
      row.onclick = (e) => {
        if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
        this.selected = i;
        this.renderTable();
        this.drawPlanMap();
      };

      const head = document.createElement('div');
      head.className = 'gcs-row-head';
      const num = document.createElement('span');
      num.className = 'gcs-num';
      num.textContent = String(i + 1);

      const sel = document.createElement('select');
      sel.ariaLabel = `Perintah ${i + 1}`;
      sel.disabled = this.locked;
      for (const k of ['takeoff', 'waypoint', 'loiter', 'drop', 'land'] as CommandKind[]) {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = commandName(k);
        opt.selected = cmd.kind === k;
        sel.append(opt);
      }
      sel.onchange = () => this.changeKind(i, sel.value as CommandKind);

      const up = document.createElement('button');
      up.type = 'button'; up.textContent = '↑'; up.ariaLabel = `Naikkan baris ${i + 1}`; up.disabled = this.locked || i === 0;
      up.onclick = () => this.move(i, -1);
      const dn = document.createElement('button');
      dn.type = 'button'; dn.textContent = '↓'; dn.ariaLabel = `Turunkan baris ${i + 1}`; dn.disabled = this.locked || i === this.commands.length - 1;
      dn.onclick = () => this.move(i, 1);
      const del = document.createElement('button');
      del.type = 'button'; del.textContent = 'Delete'; del.ariaLabel = `Hapus baris ${i + 1}`; del.disabled = this.locked;
      del.onclick = () => this.removeAt(i);

      head.append(num, sel, up, dn, del);
      row.append(head);

      const fields = document.createElement('div');
      fields.className = 'gcs-row-fields';
      if (cmd.kind !== 'land') {
        const altWrap = document.createElement('label');
        altWrap.textContent = 'ALT (m)';
        const altIn = document.createElement('input');
        altIn.type = 'number'; altIn.min = String(ALT_MIN); altIn.max = String(ALT_MAX); altIn.step = '5'; altIn.value = String(cmd.alt);
        altIn.disabled = this.locked;
        altIn.ariaLabel = `Ketinggian baris ${i + 1}`;
        altIn.onchange = () => { cmd.alt = Math.round(Number(altIn.value)); this.issues = []; this.save(); this.updateStats(); };
        altWrap.append(altIn);
        fields.append(altWrap);
      }
      if (cmd.kind === 'loiter') {
        const tWrap = document.createElement('label');
        tWrap.textContent = 'Turns';
        const tIn = document.createElement('input');
        tIn.type = 'number'; tIn.min = '1'; tIn.max = '20'; tIn.step = '1'; tIn.value = String(cmd.turns);
        tIn.disabled = this.locked;
        tIn.ariaLabel = `Putaran loiter baris ${i + 1}`;
        tIn.onchange = () => { cmd.turns = Number(tIn.value); this.issues = []; this.save(); this.updateStats(); };
        tWrap.append(tIn);
        fields.append(tWrap);
      }
      if (hasPosition(cmd)) {
        const nsWrap = document.createElement('label');
        nsWrap.textContent = 'N/S (m)';
        const nsIn = document.createElement('input');
        nsIn.type = 'number'; nsIn.step = '10'; nsIn.value = String(Math.round(FIELD.z - cmd.z));
        nsIn.disabled = this.locked;
        nsIn.ariaLabel = `Jarak utara selatan baris ${i + 1}`;
        nsIn.onchange = () => { cmd.z = Math.round(FIELD.z - Number(nsIn.value)); this.issues = []; this.save(); this.updateStats(); this.drawPlanMap(); };
        nsWrap.append(nsIn);

        const ewWrap = document.createElement('label');
        ewWrap.textContent = 'E/W (m)';
        const ewIn = document.createElement('input');
        ewIn.type = 'number'; ewIn.step = '10'; ewIn.value = String(Math.round(cmd.x - FIELD.x));
        ewIn.disabled = this.locked;
        ewIn.ariaLabel = `Jarak timur barat baris ${i + 1}`;
        ewIn.onchange = () => { cmd.x = Math.round(FIELD.x + Number(ewIn.value)); this.issues = []; this.save(); this.updateStats(); this.drawPlanMap(); };
        ewWrap.append(ewIn);

        const info = document.createElement('span');
        info.className = 'gcs-offset';
        info.textContent = formatOffset(cmd.x, cmd.z);
        fields.append(nsWrap, ewWrap, info);
      }
      if (fields.childElementCount) row.append(fields);

      for (const iss of rowIssues) {
        const msg = document.createElement('p');
        msg.className = 'gcs-issue';
        msg.textContent = `! ${iss.message}`;
        row.append(msg);
      }
      frag.append(row);
    });
    this.tableEl.replaceChildren(frag);
  }

  drawPlanMap() {
    if (!this.open || this.tab !== 'plan') return;
    const c = this.mapCanvas, w = c.clientWidth, h = c.clientHeight, dense = Math.min(2, devicePixelRatio), g = c.getContext('2d');
    if (!w || !h || !g) return;
    c.width = w * dense; c.height = h * dense; g.scale(dense, dense); g.lineJoin = g.lineCap = 'round';
    const v: MapView = { w, h, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
    drawGroundBase(g, this.picture, v);
    drawRunway(g, v, true);

    const pts: (readonly [number, number])[] = [];
    this.commands.forEach((cmd) => {
      if (hasPosition(cmd)) pts.push(worldToCanvas(v, cmd));
      else if (cmd.kind === 'land') pts.push(worldToCanvas(v, FIELD));
    });
    if (pts.length > 1) drawMapLine(g, pts, [], '#ffffff');

    // Draw loiter circles and command markers.
    this.commands.forEach((cmd, i) => {
      if (!hasPosition(cmd)) return;
      const [x, y] = worldToCanvas(v, cmd);
      const isSel = i === this.selected;
      const hasErr = this.issues.some((e) => e.index === i);
      if (cmd.kind === 'loiter') {
        g.strokeStyle = isSel ? MAP_YELLOW : '#ffffff';
        g.lineWidth = 2;
        g.setLineDash([5, 5]);
        g.beginPath();
        g.arc(x, y, LOITER_RADIUS * v.scale, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      g.beginPath();
      g.arc(x, y, isSel ? 11 : 9, 0, Math.PI * 2);
      g.fillStyle = isSel ? MAP_YELLOW : MAP_NAVY;
      g.fill();
      g.lineWidth = hasErr ? 3 : 2;
      g.strokeStyle = hasErr ? MAP_YELLOW : '#ffffff';
      g.stroke();
      g.font = '600 11px Sora, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = isSel ? MAP_NAVY : '#ffffff';
      g.fillText(String(i + 1), x, y + 0.5);
      if (cmd.kind === 'drop') drawMapWord(g, 'DROP', x + 13, y);
      if (cmd.kind === 'loiter') drawMapWord(g, `${cmd.turns}T`, x + 13, y);
    });
    drawScaleAndNorth(g, v);
  }

  /** Updates Fly Data HUD, telemetry, action buttons, and mini-map. Freezes data during NO LINK (PRD G18). */
  updateFly(live: GcsTelemetry, calm: boolean) {
    const d = live.noLink && this.lastData ? { ...this.lastData, noLink: true, linkPct: live.linkPct } : live;
    if (!live.noLink) this.lastData = live;

    this.noLinkEl.hidden = !d.noLink;
    this.noiseEl.style.opacity = d.noLink ? '0' : String(clamp((0.55 - d.linkPct / 100) * 1.1, 0, 0.5));
    if (!calm && !d.noLink && d.linkWeak) {
      this.noiseEl.style.backgroundPosition = `${Math.floor(Math.random() * 128) * 3}px ${Math.floor(Math.random() * 128) * 3}px`;
    }
    write($('gcs-cam-tilt'), this.cam === 'gimbal' ? `−${Math.round(d.tiltRad * 57.3)}°` : 'FPV');

    const flying = live.phase === 'air';
    const takeoffBtn = $<HTMLButtonElement>('gcs-auto-takeoff');
    takeoffBtn.hidden = flying;
    takeoffBtn.disabled = !live.hasPlan || live.dead;
    const autoBtn = $<HTMLButtonElement>('gcs-auto-btn');
    autoBtn.hidden = !flying;
    autoBtn.disabled = !live.hasPlan || live.dead || live.noLink;
    autoBtn.setAttribute('aria-pressed', String(live.autoActive));
    const rtlBtn = $<HTMLButtonElement>('gcs-rtl-btn');
    rtlBtn.hidden = !flying;
    rtlBtn.disabled = live.dead || live.noLink;
    rtlBtn.setAttribute('aria-pressed', String(live.rtlActive));
    const repBtn = $<HTMLButtonElement>('gcs-report-btn');
    repBtn.hidden = !flying || !live.subjectAvailable;
    const dropBtn = $<HTMLButtonElement>('gcs-drop-btn');
    dropBtn.hidden = !flying || !live.canDrop;
    dropBtn.disabled = !live.dropReady;

    write($('gcs-battery-alert'), d.noLink ? '' : d.batteryAlert);
    this.drawHud(d);
    if ($('gcs-fly').classList.contains('expanded')) return;
    const rows: [string, string][] = [
      ['Command', d.cmdLabel],
      ['To Cmd', d.cmdDist === null ? '-' : distance(d.cmdDist)],
      ['BAT', `${d.batteryPct}%`],
      ['GS', `${Math.round(d.gsMs)} m/s`],
      ['VS', `${d.vsMs >= 0 ? '+' : ''}${d.vsMs.toFixed(1).replace('.', ',')} m/s`],
      ['THR', `${Math.round(d.thrPct)}%`],
      ['LINK', d.noLink ? 'NO LINK' : `${Math.round(d.linkPct)}%`],
      ['Runway', distance(d.runwayDist)],
      ['Time', clock(d.flightTime)],
      ['Payload', d.payloadState],
    ];
    this.telemetryEl.replaceChildren(...rows.flatMap(([k, val]) => {
      const box = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = val; box.append(dt, dd); return [box];
    }));

    this.drawFlyMap(d.craft, d.trail, d.activeIndex);
  }

  /** Draws white-with-dark-edge artificial horizon, pitch ladder, and flight data over live cam (no blue/brown fields). */
  private drawHud(d: GcsTelemetry) {
    const c = this.hudCanvas, w = c.clientWidth, h = c.clientHeight, dense = Math.min(2, devicePixelRatio), g = c.getContext('2d');
    if (!w || !h || !g) return;
    c.width = w * dense; c.height = h * dense; g.scale(dense, dense); g.lineCap = 'round';
    const mx = w / 2, my = h / 2, pxPerDeg = Math.max(2.5, h / 72);

    const strokeWhite = (draw: () => void, width = 2) => {
      g.strokeStyle = MAP_NAVY; g.lineWidth = width + 2.5; g.beginPath(); draw(); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = width; g.beginPath(); draw(); g.stroke();
    };

    // Horizon line & pitch ladder rotate by roll when in FPV mode, or pitch only when stabilised.
    const roll = this.cam === 'fpv' ? d.rollRad : 0;
    const pitchDeg = d.pitchRad * 57.296;
    g.save();
    g.translate(mx, my);
    g.rotate(roll);
    // Horizon line (pitch = 0)
    const hy = pitchDeg * pxPerDeg;
    if (Math.abs(hy) < h * 0.65) {
      strokeWhite(() => { g.moveTo(-110, hy); g.lineTo(-26, hy); g.moveTo(26, hy); g.lineTo(110, hy); }, 2);
    }
    // Pitch ladder every 10 degrees
    for (const deg of [-30, -20, -10, 10, 20, 30]) {
      const ly = (pitchDeg - deg) * pxPerDeg;
      if (Math.abs(ly) > h * 0.36) continue;
      strokeWhite(() => {
        if (deg < 0) {
          g.setLineDash([6, 4]);
        }
        g.moveTo(-36, ly); g.lineTo(-14, ly);
        g.moveTo(14, ly); g.lineTo(36, ly);
      }, 1.5);
      g.setLineDash([]);
    }
    g.restore();

    // Fixed centre reticle
    strokeWhite(() => { g.moveTo(mx - 14, my); g.lineTo(mx - 5, my); g.moveTo(mx + 5, my); g.lineTo(mx + 14, my); g.moveTo(mx, my - 5); g.lineTo(mx, my + 5); }, 2);

    // Impact Point marker when applicable
    if (d.aimPx && !d.noLink) {
      g.strokeStyle = MAP_NAVY; g.lineWidth = 5; g.beginPath(); g.arc(d.aimPx.x, d.aimPx.y, 12, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = MAP_YELLOW; g.lineWidth = 2.5; g.beginPath(); g.arc(d.aimPx.x, d.aimPx.y, 12, 0, Math.PI * 2); g.stroke();
    }

    // Readout labels: white with dark edge (no boxes).
    const hdg = ((Math.round(d.hdgDeg) % 360) + 360) % 360;
    const label = (txt: string, x: number, y: number, align: CanvasTextAlign) => {
      g.font = '600 13px Sora, sans-serif'; g.textAlign = align; g.textBaseline = 'middle';
      g.strokeStyle = MAP_NAVY; g.lineWidth = 3.5; g.strokeText(txt, x, y);
      g.fillStyle = '#ffffff'; g.fillText(txt, x, y);
    };
    label(`AS ${Math.round(d.asMs)} m/s`, 14, my, 'left');
    label(`ALT ${Math.round(d.altM)} m`, w - 14, my, 'right');
    label(`HDG ${String(hdg).padStart(3, '0')}°`, mx, 18, 'center');
    label(`BAT ${d.batteryPct}%`, w - 14, h - 18, 'right');
    label(d.mode, 14, 18, 'left');
    label(d.noLink ? 'NO LINK' : `LINK ${Math.round(d.linkPct)}%`, w - 14, 18, 'right');
  }

  /** Draws live route, active waypoint, aircraft position, and flight trail on the Fly Data mini-map. */
  drawFlyMap(craft: { x: number; z: number; heading: number }, trail: { x: number; z: number }[], activeIndex: number) {
    const c = this.flyMapCanvas, w = c.clientWidth, h = c.clientHeight, dense = Math.min(2, devicePixelRatio), g = c.getContext('2d');
    if (!w || !h || !g) return;
    c.width = w * dense; c.height = h * dense; g.scale(dense, dense); g.lineJoin = g.lineCap = 'round';
    const route = this.uploaded?.length ? this.uploaded : this.commands;
    const pts = route.filter(hasPosition);
    const xs = [FIELD.x, craft.x, ...pts.map((p) => p.x)];
    const zs = [FIELD.z, craft.z, ...pts.map((p) => p.z)];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const v: MapView = { w, h, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, scale: clamp(Math.min((w - 50) / Math.max(600, x1 - x0), (h - 50) / Math.max(600, z1 - z0)), 0.06, 1.2) };
    drawGroundBase(g, this.picture, v);
    drawRunway(g, v, false);

    if (route.length) {
      const rp: (readonly [number, number])[] = [];
      route.forEach((cmd) => {
        if (hasPosition(cmd)) rp.push(worldToCanvas(v, cmd));
        else if (cmd.kind === 'land') rp.push(worldToCanvas(v, FIELD));
      });
      if (rp.length > 1) drawMapLine(g, rp, [4, 4], '#d6e3ef');
      route.forEach((cmd, i) => {
        if (!hasPosition(cmd)) return;
        const [x, y] = worldToCanvas(v, cmd);
        g.beginPath(); g.arc(x, y, i === activeIndex ? 6.5 : 4.5, 0, Math.PI * 2);
        g.fillStyle = i === activeIndex ? MAP_YELLOW : MAP_NAVY; g.fill();
        g.lineWidth = 1.5; g.strokeStyle = '#ffffff'; g.stroke();
      });
    }
    if (trail.length > 1) {
      drawMapLine(g, trail.map((p) => worldToCanvas(v, p)), [], MAP_YELLOW);
    }
    const [cx, cy] = worldToCanvas(v, craft);
    drawDart(g, cx, cy, MAP_YELLOW, 0.9, craft.heading);
    drawScaleAndNorth(g, v);
  }
}
