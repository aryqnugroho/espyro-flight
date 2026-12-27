import {
  ALT_DEFAULT, ALT_MAX, ALT_MIN, LOITER_RADIUS, MAX_COMMANDS,
  buildSurveyGrid, commandName, hasPosition, parseAutoPlan, planStats, validatePlan,
  type AutoCommand, type CommandKind, type PlanIssue,
} from '../flight/auto';
import { FIELD, HALF, groundHeight } from '../world/terrain';
import { clock, type Plan } from '../missions/missions';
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
}

/** Ground Station UI controller: Plan tab (interactive map, table, validation, persistence) and Fly Data hooks. */
export class Gcs {
  open = false;
  tab: GcsTab = 'plan';
  commands: AutoCommand[] = [];
  uploaded: AutoCommand[] | null = null;
  selected = -1;
  issues: PlanIssue[] = [];
  locked = false;

  private root = $('gcs');
  private mapCanvas = $<HTMLCanvasElement>('gcs-plan-map');
  private tableEl = $('gcs-table');
  private statsEl = $('gcs-stats');
  private statusEl = $('gcs-status');
  private gridForm = $('gcs-grid-form');
  private view = { cx: 0, cz: -300, scale: 0.32 };
  private drag: { id: number; mode: 'pan' | 'move'; index: number; startX: number; startY: number; cx: number; cz: number; moved: boolean } | null = null;
  private saveKey = STORE;

  constructor(private picture: HTMLImageElement, private cb: GcsCallbacks) {
    this.commands = this.load();
    this.bindControls();
    this.bindMap();
    this.renderTable();
    this.updateStats();
  }

  private load(): AutoCommand[] {
    try { return parseAutoPlan(localStorage.getItem(this.saveKey)); } catch { return []; }
  }
  private save() {
    try { localStorage.setItem(this.saveKey, JSON.stringify(this.commands)); } catch { /* private mode or full */ }
  }

  private bindControls() {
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
      this.gridForm.hidden = !this.gridForm.hidden;
    };
    $('gcs-grid-cancel').onclick = () => { this.gridForm.hidden = true; };
    $('gcs-grid-make').onclick = () => this.generateGrid();
    $('gcs-load').onclick = () => this.loadFromMission();
    $('gcs-clear').onclick = () => this.clear();
    $('gcs-upload').onclick = () => this.upload();

    // Keyboard Delete removes the selected command when focus is inside the map wrapper.
    $('gcs-map-wrap').addEventListener('keydown', (e) => {
      if (this.locked || this.selected < 0) return;
      if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); this.removeAt(this.selected); }
    });
  }

  private bindMap() {
    const c = this.mapCanvas;
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      const mv: MapView = { w: r.width, h: r.height, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
      let hit = -1;
      for (let i = this.commands.length - 1; i >= 0; i--) {
        const cmd = this.commands[i];
        if (!hasPosition(cmd)) continue;
        const [mx, my] = worldToCanvas(mv, cmd);
        if (Math.hypot(px - mx, py - my) < 20) { hit = i; break; }
      }
      c.setPointerCapture(e.pointerId);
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
      const d = this.drag;
      if (!d || d.id !== e.pointerId || !c.hasPointerCapture(e.pointerId)) return;
      const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      if (Math.hypot(px - d.startX, py - d.startY) > 6) d.moved = true;
      if (d.mode === 'move' && !this.locked) {
        const mv: MapView = { w: r.width, h: r.height, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
        const wpt = canvasToWorld(mv, px, py);
        const cmd = this.commands[d.index];
        if (cmd && hasPosition(cmd)) {
          cmd.x = clamp(Math.round(wpt.x), -HALF + 100, HALF - 100);
          cmd.z = clamp(Math.round(wpt.z), -HALF + 100, HALF - 100);
          this.issues = [];
          this.drawPlanMap();
          this.updateStats();
        }
      } else {
        this.view.cx = clamp(d.cx - (px - d.startX) / this.view.scale, -HALF, HALF);
        this.view.cz = clamp(d.cz - (py - d.startY) / this.view.scale, -HALF, HALF);
        this.drawPlanMap();
      }
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (d.mode === 'move' && d.moved && !this.locked) {
        this.save();
        this.renderTable();
      } else if (d.mode === 'pan' && !d.moved && !this.locked) {
        const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
        const mv: MapView = { w: r.width, h: r.height, cx: this.view.cx, cz: this.view.cz, scale: this.view.scale };
        const wpt = canvasToWorld(mv, px, py);
        this.addPoint(wpt.x, wpt.z);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.view.scale = clamp(this.view.scale * Math.exp(-e.deltaY * 0.0012), 0.08, 2.2);
      this.drawPlanMap();
    }, { passive: false });
  }

  show(tab: GcsTab) {
    this.open = true;
    this.root.hidden = false;
    this.setTab(tab);
    this.fitMap();
    this.renderTable();
    this.updateStats();
  }

  hide() {
    this.open = false;
    this.root.hidden = true;
    this.gridForm.hidden = true;
  }

  setTab(tab: GcsTab) {
    this.tab = tab;
    const isPlan = tab === 'plan';
    $('gcs-plan').hidden = !isPlan;
    $('gcs-fly').hidden = isPlan;
    $('gcs-tab-plan').setAttribute('aria-selected', String(isPlan));
    $('gcs-tab-fly').setAttribute('aria-selected', String(!isPlan));
    $('gcs-tab-plan').classList.toggle('on', isPlan);
    $('gcs-tab-fly').classList.toggle('on', !isPlan);
    if (isPlan) this.drawPlanMap();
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
    const pt: AutoCommand = { kind: 'waypoint', x: clamp(Math.round(x), -HALF + 100, HALF - 100), z: clamp(Math.round(z), -HALF + 100, HALF - 100), alt: ALT_DEFAULT };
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
    this.gridForm.hidden = true;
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
    write(this.statusEl, `Mission uploaded (${this.uploaded.length} perintah). Siap untuk Auto Takeoff.`);
    return true;
  }

  fitMap() {
    const w = this.mapCanvas.clientWidth || 640, h = this.mapCanvas.clientHeight || 420;
    const pts = this.commands.filter(hasPosition);
    const xs = [FIELD.x, ...pts.map((p) => p.x)], zs = [FIELD.z, ...pts.map((p) => p.z)];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    this.view.cx = (x0 + x1) / 2;
    this.view.cz = (z0 + z1) / 2;
    this.view.scale = clamp(Math.min((w - 80) / Math.max(800, x1 - x0), (h - 90) / Math.max(800, z1 - z0)), 0.08, 1.5);
    this.drawPlanMap();
  }

  private updateStats() {
    const { distance: dist, time } = planStats(this.commands, FIELD);
    write(this.statsEl, `${this.commands.length}/${MAX_COMMANDS} cmd · ${distance(dist)} · Est. ${clock(time)}`);
    if (this.locked) write(this.statusEl, 'Rencana terkunci selama AUTO aktif. Pilih mode lain untuk mengedit.');
    for (const id of ['gcs-add', 'gcs-grid-open', 'gcs-load', 'gcs-clear', 'gcs-upload']) {
      $<HTMLButtonElement>(id).disabled = this.locked;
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
      empty.textContent = 'Klik peta atau tekan Add Waypoint untuk menyusun rencana.';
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

  /** Placeholder kept for package 4 Fly Data map rendering. */
  drawFlyMap(_craft: { x: number; z: number; heading: number }, _trail: { x: number; z: number }[], _activeIndex: number) {
    void drawDart;
  }
}
