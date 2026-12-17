// The two floating palettes either side of the table. Identical powers: poke a
// tool with a hand and that hand holds it. Pages: MAIN, SLOTS, COLORS.

import * as THREE from 'three';
import { BUILD } from './config.js';
import { Colors, ROLES } from './colors.js';
import { Store } from './storage.js';
import { CanvasPanel, text, frame, MONO, FONT } from './ui3d.js';
import { LOW, HIGH, isSmooth } from './tiers.js';
import { b64ToBytes } from './util.js';

export const TOOLS = [
  ['move', 'MOVE'], ['point', 'POINT'],
  ['high', 'PAINT HIGH'], ['low', 'PAINT LOW'],
  ['mid', 'PAINT MID'], ['crystal', 'CRYSTAL'],
  ['boost', 'BOOST'], ['erase', 'ERASE'],
];
export const TOOL_NAME = Object.fromEntries(TOOLS);

const W = 512, H = 768;

export class Palette {
  constructor(mm, side) {
    this.mm = mm;
    this.side = side;
    this.page = 'main';
    this.panel = new CanvasPanel(W, H, 0.3, 0.45);
    this.panel.mesh.userData.palette = this;
    this.rects = [];
    this.dirty = true;
    this.confirm = null;
    this.flashId = null;
    this.flashT = 0;
    const curMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'crystal', 1.5);
    // Collapsed state: a small hex icon. Opens when you look at it.
    this.open = 0;
    this.target = 0;
    this.appear = 1;
    this.angle = Math.PI;
    this.handNear = false;
    this.icon = new THREE.Group();
    const ringMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'holo', 1.5);
    const fillMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }), 'holo', 0.5);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.004, 4, 6), ringMat);
    ring.rotation.z = Math.PI / 6;
    const fill = new THREE.Mesh(new THREE.CircleGeometry(0.038, 6), fillMat);
    fill.rotation.z = Math.PI / 6;
    this.iconLabel = new CanvasPanel(256, 128, 0.07, 0.035);
    this.iconLabel.mesh.position.z = 0.002;
    this.icon.add(fill, ring, this.iconLabel.mesh);
    this.iconRing = ring;
    this.iconVersion = -1;
    this.cursors = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.007, 16), curMat);
      m.visible = false;
      m.renderOrder = 25;
      this.panel.mesh.add(m);
      return m;
    });
  }

  get mesh() { return this.panel.mesh; }
  get isOpen() { return this.open > 0.9; }

  /** Animate between icon and full panel. */
  animate(dt, t) {
    this.open += (this.target - this.open) * (1 - Math.exp(-dt * 12));
    if (Math.abs(this.target - this.open) < 0.002) this.open = this.target;
    const k = this.open;
    const s = this.appear * (k < 1 ? 1 - Math.pow(1 - k, 3) : 1);
    this.mesh.scale.setScalar(Math.max(0.001, s));
    this.mesh.visible = this.appear > 0.01 && k > 0.02;
    const is = this.appear * (1 - k) * (1 + Math.sin(t * 3) * 0.04);
    this.icon.scale.setScalar(Math.max(0.001, is));
    this.icon.visible = this.appear > 0.01 && k < 0.98;
    this.iconRing.rotation.z = Math.PI / 6 + Math.sin(t * 1.5) * 0.15;
    if (this.iconVersion !== Colors.version) {
      this.iconVersion = Colors.version;
      this.iconLabel.draw((g, w, h) => {
        text(g, 'TOOLS', w / 2, h / 2, { size: 44, color: Colors.css('holo', 1.4), spacing: 4 });
      });
    }
  }

  btn(id, x, y, w, h, label, opts = {}) {
    this.rects.push({ id, x, y, w, h, kind: 'button' });
    const g = this.panel.ctx;
    const on = opts.on, role = opts.role || 'holo';
    const flash = this.flashId === id && this.flashT > 0;
    const col = Colors.css(role, on ? 1.4 : 1.0);
    g.fillStyle = flash ? Colors.css(role, 0.8, 0.7) : on ? Colors.css(role, 0.5, 0.45) : 'rgba(0,0,0,0.5)';
    g.fillRect(x, y, w, h);
    g.strokeStyle = col; g.lineWidth = on ? 3 : 1.5;
    g.shadowColor = col; g.shadowBlur = on ? 10 : 0;
    g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    g.shadowBlur = 0;
    text(g, label, x + w / 2, y + h / 2 + 1, { size: opts.size || 22, color: on ? '#fff' : col, glow: on ? 8 : 4, spacing: 1 });
    if (opts.badges) {
      opts.badges.forEach((b, i) => {
        const bx = x + w - 18 - i * 22, by = y + 14;
        g.fillStyle = Colors.css('crystal', 1.2);
        g.beginPath(); g.arc(bx, by, 9, 0, Math.PI * 2); g.fill();
        text(g, b, bx, by + 1, { size: 13, color: '#000', glow: 0, font: MONO });
      });
    }
  }

  slider(id, x, y, w, h, value, gradient) {
    this.rects.push({ id, x, y, w, h, kind: 'slider' });
    const g = this.panel.ctx;
    const grd = g.createLinearGradient(x, 0, x + w, 0);
    gradient.forEach(([s, c]) => grd.addColorStop(s, c));
    g.fillStyle = grd;
    g.fillRect(x, y + h * 0.3, w, h * 0.4);
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1;
    g.strokeRect(x, y + h * 0.3, w, h * 0.4);
    const kx = x + value * w;
    g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 8;
    g.fillRect(kx - 4, y + 2, 8, h - 4);
    g.shadowBlur = 0;
  }

  redraw() {
    this.dirty = false;
    this.rects = [];
    const mm = this.mm;
    this.panel.draw((g, w, h) => {
      const holo = Colors.css('holo', 1.2);
      frame(g, 4, 4, w - 8, h - 8, holo, { fill: 'rgba(4,2,10,0.72)' });
      if (this.page === 'main') this.drawMain(g, w, h, mm);
      else if (this.page === 'slots') this.drawSlots(g, w, h, mm);
      else this.drawColors(g, w, h, mm);
    });
  }

  drawMain(g, w, h, mm) {
    const holo = Colors.css('holo', 1.2), dim = Colors.css('holo', 0.6);
    text(g, 'NEON RACER', w / 2, 36, { size: 34, color: holo, glow: 14, spacing: 4 });
    text(g, `${mm.g.track.name} · ${Store.island + 1}/${mm.g.horizon.count} · ${BUILD}`, w / 2, 66, { size: 14, color: dim, glow: 0, font: MONO });
    const holders = mm.toolHolders();
    const pad = 16, gw = (w - pad * 3) / 2, bh = 48;
    TOOLS.forEach(([id, label], i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const badges = holders[id] || [];
      this.btn('tool:' + id, pad + col * (gw + pad), 86 + row * (bh + 8), gw, bh, label, { on: badges.length > 0, badges });
    });
    let y = 86 + 4 * (bh + 8) + 6;
    const rw = 200, sw = (w - pad * 4 - rw) / 2;
    this.btn('prev', pad, y, sw, 60, '◀ PREV', { size: 20 });
    this.btn('race', pad * 2 + sw, y, rw, 60, '▶  RACE', { role: 'crystal', size: 30, on: true });
    this.btn('next', pad * 3 + sw + rw, y, sw, 60, 'NEXT ▶', { size: 20 });
    y += 72;
    const row = (items, hh = 44) => {
      const n = items.length, bw = (w - pad * (n + 1)) / n;
      items.forEach(([id, label, opts], i) => this.btn(id, pad + i * (bw + pad), y, bw, hh, label, opts || {}));
      y += hh + 8;
    };
    const t = mm.g.track;
    row([['undo', `UNDO ${mm.undoStack.length || ''}`], ['redo', `REDO ${mm.redoStack.length || ''}`], ['slots', 'SLOTS']]);
    row([['laps-', '−'], ['laps', `${t.laps} LAPS`, { on: false }], ['laps+', '+']]);
    row([['lowstyle', `LOW: ${t.lowStyle.toUpperCase()}`, { size: 18 }], ['highstyle', `HIGH: ${t.highStyle.toUpperCase()}`, { size: 18 }]]);
    row([['colors', 'COLORS'], ['view', 'RESET VIEW', { size: 18 }], ['sky', `SKY ${mm.g.skyWorld ? 'ON' : 'OFF'}`, { on: mm.g.skyWorld }]]);
    row([['edges', `EDGES: ${isSmooth() ? 'SMOOTH' : 'BLOCKY'}`, { size: 18, on: isSmooth() }],
      ['music', `MUSIC ${mm.g.audio.musicOn ? 'ON' : 'OFF'}`, { on: mm.g.audio.musicOn, size: 18 }]]);
    row([['calib', 'CLEAR CALIB', { size: 16 }], ['fps', 'FPS', { on: mm.g.showFps }]]);
    text(g, 'TRIGGER: USE TOOL · GRIP: GRAB MAP / CAR · STICK: BRUSH', w / 2, h - 22, { size: 13, color: dim, glow: 0, font: MONO });
  }

  drawSlots(g, w, h, mm) {
    const holo = Colors.css('holo', 1.2), dim = Colors.css('holo', 0.6);
    text(g, 'TRACK SLOTS', w / 2, 40, { size: 32, color: holo, glow: 12, spacing: 4 });
    const pad = 16, rh = 92;
    for (let i = 1; i <= Store.SLOTS; i++) {
      const y = 70 + (i - 1) * (rh + 8);
      g.strokeStyle = dim; g.lineWidth = 1;
      g.strokeRect(pad, y, w - pad * 2, rh);
      const raw = Store.getSlot(i);
      this.thumb(g, raw, pad + 6, y + 6, rh - 12);
      let info = 'EMPTY';
      try { if (raw) info = JSON.parse(raw).name || 'TRACK'; } catch (e) { info = '??'; }
      text(g, `SLOT ${i}`, pad + rh + 6, y + 24, { size: 20, color: holo, align: 'left', glow: 4 });
      text(g, info, pad + rh + 6, y + 52, { size: 14, color: dim, align: 'left', glow: 0, font: MONO });
      const conf = this.confirm && this.confirm.id === 'save:' + i;
      this.btn('save:' + i, w - pad - 190, y + 18, 90, 56, conf ? 'SURE?' : 'SAVE', { role: conf ? 'crystal' : 'holo', on: conf, size: 20 });
      this.btn('load:' + i, w - pad - 92, y + 18, 84, 56, 'LOAD', { size: 20 });
    }
    const y = 70 + Store.SLOTS * (rh + 8) + 4;
    const bw = (w - pad * 3) / 2;
    this.btn('default', pad, y, bw, 50, 'DEFAULT TRACK', { size: 18 });
    this.btn('back', pad * 2 + bw, y, bw, 50, '◀ BACK', { role: 'crystal' });
  }

  thumb(g, raw, x, y, s) {
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(x, y, s, s);
    if (!raw) return;
    try {
      const o = JSON.parse(raw);
      const tiers = b64ToBytes(o.tiers);
      const n = Math.round(Math.sqrt(tiers.length)), step = Math.max(1, Math.round(n / 48));
      const c = s / n;
      for (let iz = 0; iz < n; iz += step) for (let ix = 0; ix < n; ix += step) {
        const t = tiers[iz * n + ix];
        g.fillStyle = t === HIGH ? Colors.css('fog', 0.7) : t === LOW ? 'rgba(0,0,0,0.9)' : Colors.css('crystal', 0.25);
        g.fillRect(x + ix * c, y + iz * c, c * step, c * step);
      }
      g.strokeStyle = Colors.css('holo', 1.3); g.lineWidth = 2;
      g.beginPath();
      const pts = o.track.points, half = o.mapSize / 2;
      const P = (p) => [x + ((p[0] + half) / o.mapSize) * s, y + ((p[1] + half) / o.mapSize) * s];
      for (let i = 0; i <= pts.length; i++) {
        const a = pts[i % pts.length], b = pts[(i + 1) % pts.length];
        const p0 = P(a.p);
        if (i === 0) g.moveTo(...p0);
        if (i === pts.length) break;
        const c1 = P([a.p[0] + a.hOut[0], a.p[1] + a.hOut[1]]), c2 = P([b.p[0] + b.hIn[0], b.p[1] + b.hIn[1]]), p3 = P(b.p);
        g.bezierCurveTo(...c1, ...c2, ...p3);
      }
      g.stroke();
    } catch (e) { /* ignore */ }
  }

  drawColors(g, w, h, mm) {
    const holo = Colors.css('holo', 1.2);
    text(g, 'COLORS', w / 2, 40, { size: 32, color: holo, glow: 12, spacing: 6 });
    const pad = 24, sw = w - pad * 2 - 40;
    let y = 74;
    for (const role of ROLES) {
      const hsl = Colors.hsl[role];
      g.fillStyle = Colors.css(role, 1);
      g.fillRect(pad, y, 28, 28);
      text(g, role.toUpperCase(), pad + 40, y + 15, { size: 22, color: Colors.css(role, 1.2), align: 'left' });
      y += 38;
      const hue = Array.from({ length: 7 }, (_, i) => [i / 6, `hsl(${i * 60},${Math.round(hsl.s * 100)}%,${Math.round(hsl.l * 100)}%)`]);
      const sat = [[0, `hsl(${hsl.h * 360},0%,${hsl.l * 100}%)`], [1, `hsl(${hsl.h * 360},100%,${hsl.l * 100}%)`]];
      const lig = [[0, '#000'], [0.5, `hsl(${hsl.h * 360},${hsl.s * 100}%,50%)`], [1, '#fff']];
      for (const [k, grad, lab] of [['h', hue, 'H'], ['s', sat, 'S'], ['l', lig, 'L']]) {
        text(g, lab, pad + 10, y + 18, { size: 16, color: '#fff', glow: 0, font: MONO });
        this.slider(`col:${role}:${k}`, pad + 40, y, sw, 36, hsl[k], grad);
        y += 44;
      }
      y += 12;
    }
    const bw = (w - pad * 3) / 2;
    this.btn('colreset', pad, h - 80, bw, 52, 'RESET', { size: 20 });
    this.btn('back', pad * 2 + bw, h - 80, bw, 52, '◀ BACK', { role: 'crystal' });
  }

  hit(px, py) {
    for (const r of this.rects) if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r;
    return null;
  }

  flash(id) { this.flashId = id; this.flashT = 0.2; this.dirty = true; }

  update(dt) {
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.dirty = true; }
    if (this.confirm && performance.now() > this.confirm.until) { this.confirm = null; this.dirty = true; }
    if (this.dirty) this.redraw();
  }

  /** Slider value from a canvas x. */
  sliderValue(r, px) { return Math.max(0, Math.min(1, (px - r.x) / r.w)); }
}
