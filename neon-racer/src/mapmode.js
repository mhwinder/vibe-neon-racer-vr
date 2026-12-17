// Map mode: you hover SKY_HEIGHT above the real track with a tabletop model of
// it in your lap. Grip grabs the model (two hands rotate + scale), trigger uses
// the tool each hand holds, poking the palettes picks tools and actions.

import * as THREE from 'three';
import { C } from './config.js';
import { Colors } from './colors.js';
import { Store } from './storage.js';
import { LOW, MID, HIGH, N, HALF, tierHeight, tierAt, cellIndex, cellCenterX, cellCenterZ, insideMap, isSmooth } from './tiers.js';
import { toString, fromString, insertPoint, deletePoint, createDefaultTrack, LOW_STYLES, HIGH_STYLES } from './trackdata.js';
import { Palette, TOOL_NAME } from './palette.js';
import { CanvasPanel, text } from './ui3d.js';
import { vehicleOutline } from './hud.js';
import { clamp, headingFromDir, wrap01 } from './util.js';
import { M_OFF } from './mask.js';

const BRUSH_TOOLS = new Set(['high', 'low', 'mid', 'crystal', 'erase']);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const _o = new THREE.Object3D();
const _inv = new THREE.Matrix4();

function additive(role, k, opacity = 1) {
  return Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), role, k);
}

export class MapMode {
  constructor(game) {
    this.g = game;
    this.active = false;
    this.baseScale = C.DIORAMA_SIZE / C.MAP_SIZE;

    this.root = new THREE.Group();
    this.root.name = 'diorama';
    this.content = new THREE.Group();
    this.content.scale.setScalar(this.baseScale);
    this.root.add(this.content);
    this.content.add(game.world.mini);
    this.overlay = new THREE.Group();
    this.content.add(this.overlay);
    game.rig.add(this.root);
    this.root.visible = false;

    // Palettes.
    this.palettes = [new Palette(this, 'left'), new Palette(this, 'right')];
    const [pl, pr] = this.palettes;
    pl.mesh.position.set(-0.55, -0.32, -0.45);
    pl.mesh.rotation.set(-0.3, 0.85, 0, 'YXZ');
    pr.mesh.position.set(0.55, -0.32, -0.45);
    pr.mesh.rotation.set(-0.3, -0.85, 0, 'YXZ');
    for (const p of this.palettes) {
      game.rig.add(p.mesh, p.icon);
      p.icon.position.copy(p.mesh.position);
      p.icon.rotation.copy(p.mesh.rotation);
      p.mesh.visible = false; p.icon.visible = false;
    }
    this.openPal = null;

    // Overlay handles: three instanced meshes (3 draw calls for every handle).
    this.mPoint = additive('holo', 1.5);
    const instMat = () => new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.inst = {
      point: new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), instMat(), 256),
      handle: new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), instMat(), 512),
      width: new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), instMat(), 512),
    };
    for (const m of Object.values(this.inst)) {
      m.frustumCulled = false;
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.count = 0;
      m.renderOrder = 6;
      this.overlay.add(m);
    }
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), Colors.bindMat(new THREE.LineBasicMaterial({ transparent: true, opacity: 0.8 }), 'crystal', 1.2));
    this.lines.frustumCulled = false;
    this.overlay.add(this.lines);
    this.center = new THREE.Line(new THREE.BufferGeometry(), Colors.bindMat(new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 }), 'holo', 1.5));
    this.center.frustumCulled = false;
    this.overlay.add(this.center);
    this.centerVersion = -1;
    this.gateMark = new THREE.Mesh(new THREE.TorusGeometry(1, 0.15, 6, 24), this.mPoint);
    this.gateMark.rotation.x = Math.PI / 2;
    this.overlay.add(this.gateMark);
    this.youMark = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), additive('crystal', 1.6));
    this.overlay.add(this.youMark);
    this.youLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]), this.lines.material);
    this.youLine.frustumCulled = false;
    this.overlay.add(this.youLine);

    // Per-hand brush rings, drop lines and tool labels.
    this.handState = new Map();
    for (const h of [game.input.left, game.input.right, game.input.mouse]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2), additive('holo', 1.4, 0.9));
      ring.visible = false;
      this.overlay.add(ring);
      const drop = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), additive('crystal', 1.0, 0.6));
      drop.frustumCulled = false;
      drop.visible = false;
      this.overlay.add(drop);
      const label = new CanvasPanel(256, 64, 0.08, 0.02, { depthTest: false });
      label.mesh.position.set(0, 0.03, 0.02);
      label.mesh.rotation.x = -0.6;
      label.mesh.visible = false;
      this.handState.set(h, { ring, drop, label, labelTool: null, contact: [false, false], slider: null, drag: null, editing: false, lastSpray: 0, p: new THREE.Vector3(), over: false, hover: null });
    }

    // Holo-table scanner: a glowing frame + faint sheet sweeping up and down the model.
    this.scan = new THREE.Group();
    const sq = C.MAP_SIZE / 2 + 1.5;
    const frameGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-sq, 0, -sq), new THREE.Vector3(sq, 0, -sq), new THREE.Vector3(sq, 0, sq), new THREE.Vector3(-sq, 0, sq), new THREE.Vector3(-sq, 0, -sq)]);
    this.scanLine = new THREE.Line(frameGeo, Colors.bindMat(new THREE.LineBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'crystal', 1.6, 0.6));
    this.scanSheet = new THREE.Mesh(new THREE.PlaneGeometry(sq * 2, sq * 2).rotateX(-Math.PI / 2),
      Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 'crystal', 1.0));
    this.scan.add(this.scanLine, this.scanSheet);
    this.scan.renderOrder = 4;
    this.overlay.add(this.scan);

    // Drop-in car (rig space) + the beacon in the real world below.
    this.car = vehicleOutline(0.35, 0);
    this.car.scale.setScalar(0.016);
    this.carDock = new THREE.Vector3(0.2, -C.TABLE_DROP + 0.12, -0.2); // floats above the near edge
    this.car.position.copy(this.carDock);
    this.car.visible = false;
    game.rig.add(this.car);
    this.carHeld = null;
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 420, 12, 1, true), additive('holo', 1.2, 0.5));
    this.beacon.visible = false;
    game.scene.add(this.beacon);

    this.grabbers = [];
    this.grabInit = null;
    this.undoStack = [];
    this.redoStack = [];
    this.editDepth = 0;
    this.editSnap = null;
    this.paletteDirtyVersion = -1;
  }

  get world() { return this.g.world; }
  get track() { return this.g.track; }
  get k() { return 1 / (this.baseScale * this.root.scale.x); } // world units per real metre

  // ── Enter / exit ────────────────────────────────────────

  enter() {
    this.active = true;
    this.resetView();
    this.root.visible = true;
    for (const p of this.palettes) { p.page = 'main'; p.dirty = true; p.open = 0; p.target = 0; p.appear = 1; }
    this.openPal = null;
    this.car.visible = true;
    this.car.position.copy(this.carDock);
    this.car.rotation.set(0, 0, 0);
    this.carHeld = null;
    this.grabbers = [];
  }

  exit() {
    this.active = false;
    this.root.visible = false;
    for (const p of this.palettes) { p.mesh.visible = false; p.icon.visible = false; }
    this.car.visible = false;
    this.beacon.visible = false;
    for (const st of this.handState.values()) { st.ring.visible = false; st.drop.visible = false; st.label.mesh.visible = false; }
    if (this.editDepth > 0) { this.editDepth = 1; this.commitEdit(); }
  }

  resetView() {
    this.root.position.set(0, -C.TABLE_DROP, -C.TABLE_DIST);
    this.root.rotation.set(0, -this.g.rig.rotation.y, 0);
    this.root.scale.setScalar(1);
  }

  /** 0..1 appear animation used by the eject/dive transitions. */
  setAppear(a) {
    this.root.scale.setScalar(Math.max(0.001, a));
    for (const p of this.palettes) p.appear = a;
  }

  updateScan(t) {
    if (!this.active) return;
    const ph = (t * 0.35) % 1;
    const tri = ph < 0.5 ? ph * 2 : 2 - ph * 2;
    const e = tri * tri * (3 - 2 * tri);
    this.scan.position.y = C.LOW_Y - 4 + e * (C.HIGH_Y + 26 - (C.LOW_Y - 4));
  }

  // ── Undo / redo ─────────────────────────────────────────

  beginEdit() {
    if (this.editDepth++ === 0) this.editSnap = toString(this.track);
  }

  commitEdit() {
    if (this.editDepth <= 0) return;
    if (--this.editDepth > 0) return;
    const cur = toString(this.track);
    if (cur !== this.editSnap) {
      this.undoStack.push(this.editSnap);
      if (this.undoStack.length > C.UNDO_CAP) this.undoStack.shift();
      this.redoStack = [];
      Store.setCurrent(cur);
      this.dirtyPalettes();
    }
    this.editSnap = null;
  }

  undo() {
    if (!this.undoStack.length) return this.g.audio.error();
    this.redoStack.push(toString(this.track));
    this.applySnapshot(this.undoStack.pop());
  }

  redo() {
    if (!this.redoStack.length) return this.g.audio.error();
    this.undoStack.push(toString(this.track));
    this.applySnapshot(this.redoStack.pop());
  }

  applySnapshot(str) {
    this.g.setTrack(fromString(str));
    Store.setCurrent(str);
    this.dirtyPalettes();
  }

  replaceTrack(track) {
    this.undoStack.push(toString(this.track));
    if (this.undoStack.length > C.UNDO_CAP) this.undoStack.shift();
    this.redoStack = [];
    this.g.setTrack(track);
    Store.setCurrent(toString(track));
    this.dirtyPalettes();
  }

  dirtyPalettes() { for (const p of this.palettes) p.dirty = true; }

  toolHolders() {
    const out = {};
    const add = (h, b) => { (out[h.tool] = out[h.tool] || []).push(b); };
    if (this.g.xrActive) {
      if (this.g.input.left.connected) add(this.g.input.left, 'L');
      if (this.g.input.right.connected) add(this.g.input.right, 'R');
    } else add(this.g.input.mouse, 'M');
    return out;
  }

  // ── Palette actions ─────────────────────────────────────

  action(id, hand, pal) {
    const g = this.g, t = this.track;
    g.audio.ui();
    if (hand) hand.pulse(0.35, 30, true);
    pal.flash(id);
    if (id.startsWith('tool:')) { hand.tool = id.slice(5); this.dirtyPalettes(); return; }
    if (id.startsWith('save:')) {
      const n = +id.slice(5);
      if (pal.confirm && pal.confirm.id === id) {
        const copy = fromString(toString(t));
        copy.name = `TRACK ${n}`;
        Store.setSlot(n, toString(copy));
        pal.confirm = null;
        g.audio.lap();
      } else pal.confirm = { id, until: performance.now() + 2500 };
      this.dirtyPalettes();
      return;
    }
    if (id.startsWith('load:')) {
      const raw = Store.getSlot(+id.slice(5));
      if (!raw) return g.audio.error();
      try { this.replaceTrack(fromString(raw)); } catch (e) { g.audio.error(); }
      return;
    }
    const edit = (fn) => { this.beginEdit(); fn(); this.commitEdit(); this.dirtyPalettes(); };
    switch (id) {
      case 'race': g.dive({ mode: 'race' }); break;
      case 'next': g.nextTrack(1); break;
      case 'prev': g.nextTrack(-1); break;
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'slots': pal.page = 'slots'; pal.dirty = true; break;
      case 'colors': pal.page = 'colors'; pal.dirty = true; break;
      case 'back': pal.page = 'main'; pal.dirty = true; break;
      case 'laps-': edit(() => { t.laps = Math.max(1, t.laps - 1); }); break;
      case 'laps+': edit(() => { t.laps = Math.min(20, t.laps + 1); }); break;
      case 'lowstyle': edit(() => { t.lowStyle = LOW_STYLES[(LOW_STYLES.indexOf(t.lowStyle) + 1) % LOW_STYLES.length]; this.world.markDirty('style'); }); break;
      case 'highstyle': edit(() => { t.highStyle = HIGH_STYLES[(HIGH_STYLES.indexOf(t.highStyle) + 1) % HIGH_STYLES.length]; this.world.markDirty('style'); }); break;
      case 'view': this.resetView(); break;
      case 'sky': g.setSkyWorld(!g.skyWorld); this.dirtyPalettes(); break;
      case 'music': g.audio.musicOn = !g.audio.musicOn; g.audio.setMusic(true); g.saveSettings(); this.dirtyPalettes(); break;
      case 'calib': Store.clearCalibration(); g.audio.lap(); break;
      case 'fps': g.showFps = !g.showFps; this.dirtyPalettes(); break;
      case 'edges': g.setSmoothEdges(!isSmooth()); this.dirtyPalettes(); break;
      case 'default': this.replaceTrack(createDefaultTrack(Store.island)); break;
      case 'colreset': g.resetColors(); this.dirtyPalettes(); break;
      case 'laps': break;
      default: break;
    }
  }

  sliderSet(id, v) {
    const [, role, key] = id.split(':');
    Colors.set(role, key, v);
    // The palette belongs to this track: save it with it (shortly, not every slider tick).
    this.track.colors = Colors.snapshot();
    clearTimeout(this.colorSave);
    const t = this.track;
    this.colorSave = setTimeout(() => { if (this.g.track === t) Store.setCurrent(toString(t)); }, 300);
    this.dirtyPalettes();
  }

  // ── Per frame ───────────────────────────────────────────

  update(dt, t) {
    if (!this.active) return;
    const g = this.g, inp = g.input;
    this.root.updateMatrixWorld(true);
    const hands = g.xrActive ? inp.hands.filter((h) => h.connected) : [inp.mouse];

    // Keyboard shortcuts (desktop).
    if (inp.hit('Enter')) g.dive({ mode: 'race' });
    if (inp.hit('KeyN')) { g.nextTrack(1); return; }
    if (inp.hit('KeyB')) { g.nextTrack(-1); return; }
    if ((inp.key('ControlLeft') || inp.key('ControlRight') || inp.key('MetaLeft')) && inp.hit('KeyZ')) this.undo();
    if ((inp.key('ControlLeft') || inp.key('ControlRight') || inp.key('MetaLeft')) && inp.hit('KeyY')) this.redo();
    const keyTools = ['move', 'point', 'high', 'low', 'mid', 'crystal', 'boost', 'erase'];
    keyTools.forEach((tool, i) => { if (inp.hit('Digit' + (i + 1))) { inp.mouse.tool = tool; this.dirtyPalettes(); } });
    if (inp.hit('BracketLeft')) inp.mouse.brush = clamp(inp.mouse.brush / 1.25, C.BRUSH_MIN, C.BRUSH_MAX);
    if (inp.hit('BracketRight')) inp.mouse.brush = clamp(inp.mouse.brush * 1.25, C.BRUSH_MIN, C.BRUSH_MAX);

    this.updateGaze(hands);
    for (const p of this.palettes) p.animate(dt, t);
    for (const h of hands) this.updateHand(h, dt, t);
    // While a paint stroke is live, rebuild the world less often so painting stays smooth.
    this.painting = hands.some((h) => h.triggerDown && ['high', 'low', 'mid'].includes(h.tool) && this.handState.get(h).editing);
    if (g.xrActive) this.updateGrab(hands);
    else this.mouseView(inp);
    this.updateCar(hands);
    this.updateOverlay(t, hands);
    for (const p of this.palettes) p.update(dt);
    if (this.paletteDirtyVersion !== Colors.version) { this.paletteDirtyVersion = Colors.version; this.dirtyPalettes(); }
  }

  /**
   * Palettes stay folded up as icons until you look at one (mouse hover on
   * desktop). Only one is open at a time; it stays open while a hand is near it.
   */
  updateGaze(hands) {
    const g = this.g;
    const o = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Vector3();
    if (g.xrActive) { g.camera.getWorldPosition(o); g.camera.getWorldDirection(d); }
    else { o.copy(g.input.mouse.tipWorld); d.copy(g.input.mouse.dir); }
    let best = null;
    for (const p of this.palettes) {
      p.mesh.getWorldPosition(c);
      p.angle = Math.acos(clamp(c.clone().sub(o).normalize().dot(d), -1, 1));
      p.handNear = false;
      for (const h of hands) {
        const st = this.handState.get(h);
        if (st.slider && st.slider.pal === p) p.handNear = true;
        if (!h.isMouse && h.tipWorld.distanceTo(c) < 0.3) p.handNear = true;
      }
      if (!best || p.angle < best.angle) best = p;
    }
    const DEG = Math.PI / 180;
    const cur = this.openPal;
    if (g.xrActive) {
      if (!(cur && cur.handNear)) {
        if (best.angle < C.PALETTE_OPEN_ANGLE * DEG) this.openPal = best;
        else if (cur && cur.angle > C.PALETTE_CLOSE_ANGLE * DEG) this.openPal = null;
      }
    } else {
      // Desktop: hover the icon to open; stays open while the pointer is over the panel.
      const overPanel = (p) => {
        const inv = p.mesh.matrixWorld.clone().invert();
        const lo = o.clone().applyMatrix4(inv), ld = o.clone().add(d).applyMatrix4(inv).sub(lo);
        if (Math.abs(ld.z) < 1e-6) return false;
        const t = -lo.z / ld.z;
        if (t < 0) return false;
        const hx = lo.x + ld.x * t, hy = lo.y + ld.y * t;
        const sc = 1 / Math.max(p.mesh.scale.x, 1e-3);
        return Math.abs(hx) < (p.panel.mW / 2) * 1.12 * sc && Math.abs(hy) < (p.panel.mH / 2) * 1.12 * sc;
      };
      const keep = cur && (cur.handNear || (cur.open > 0.5 && overPanel(cur)));
      if (!keep) this.openPal = best.angle < 7 * DEG ? best : cur && cur.open <= 0.5 && cur.angle < 7 * DEG ? cur : null;
    }
    for (const p of this.palettes) p.target = p === this.openPal ? 1 : 0;
  }

  /** Content-local point for a hand: VR = its tip, mouse = ray hit on the model. */
  handPoint(h, out) {
    if (!h.isMouse) {
      out.copy(h.tipWorld);
      this.content.worldToLocal(out);
      return insideMap(out.x, out.z) && out.y < C.HIGH_Y + 0.3 * this.k && out.y > C.LOW_Y - 0.1 * this.k;
    }
    _inv.copy(this.content.matrixWorld).invert();
    const o = _v.copy(h.tipWorld).applyMatrix4(_inv);
    const d = _w.copy(h.tipWorld).add(h.dir).applyMatrix4(_inv).sub(o).normalize();
    if (Math.abs(d.y) < 1e-5) return false;
    let tt = (0 - o.y) / d.y;
    if (tt < 0) return false;
    out.copy(o).addScaledVector(d, tt);
    const y = tierHeight(tierAt(this.track.tiers, out.x, out.z));
    if (y !== 0) { tt = (y - o.y) / d.y; if (tt > 0) out.copy(o).addScaledVector(d, tt); }
    return insideMap(out.x, out.z);
  }

  updateHand(h, dt, t) {
    const st = this.handState.get(h);
    // Palettes first: touching a palette never also edits.
    let onPalette = false;
    if (h.isMouse) onPalette = this.mousePalette(h, st);
    else this.palettes.forEach((p, i) => { if (this.pokePalette(h, st, p, i)) onPalette = true; });
    // Brush size on the thumbstick (push up = bigger).
    if (!h.isMouse && Math.abs(h.thumbY) > 0.2) h.brush = clamp(h.brush * Math.exp(-h.thumbY * dt * 1.6), C.BRUSH_MIN, C.BRUSH_MAX);

    st.over = this.handPoint(h, st.p);
    if (onPalette || this.carHeld === h) { this.endDrag(h, st); return; }

    const tool = h.tool;
    if (h.triggerPressed && st.over) this.startTool(h, st, tool, t);
    if (h.triggerDown && st.over) this.continueTool(h, st, tool, t);
    if (h.triggerReleased || (!h.triggerDown && st.editing)) this.endDrag(h, st);
  }

  pokePalette(h, st, pal, i) {
    if (!pal.isOpen) {
      pal.cursors[h.side === 'left' ? 0 : 1].visible = false;
      st.contact[i] = false;
      if (st.slider && st.slider.pal === pal) st.slider = null;
      return false;
    }
    _v.copy(h.tipWorld);
    pal.mesh.worldToLocal(_v);
    const inside = Math.abs(_v.x) < pal.panel.mW / 2 && Math.abs(_v.y) < pal.panel.mH / 2;
    const cur = pal.cursors[h.side === 'left' ? 0 : 1];
    cur.visible = inside && _v.z < 0.08 && _v.z > -0.05 && pal.mesh.visible;
    if (cur.visible) { cur.position.set(_v.x, _v.y, 0.003); cur.scale.setScalar(1 + clamp(_v.z, 0, 0.08) * 25); }
    const touching = inside && _v.z < 0.012 && _v.z > -0.06;
    const [px, py] = pal.panel.toPx(_v.x, _v.y);
    if (touching && !st.contact[i]) {
      const r = pal.hit(px, py);
      if (r && r.kind === 'button') this.action(r.id, h, pal);
      if (r && r.kind === 'slider') st.slider = { r, pal };
    }
    if (touching && st.slider && st.slider.pal === pal) this.sliderSet(st.slider.r.id, pal.sliderValue(st.slider.r, px));
    if (!touching && st.contact[i]) st.slider = null;
    st.contact[i] = touching;
    return touching || (inside && _v.z < 0.03 && _v.z > -0.06);
  }

  mousePalette(h, st) {
    const ray = this.g.input.raycaster;
    const hits = ray.intersectObjects(this.palettes.filter((p) => p.isOpen).map((p) => p.mesh), false);
    for (const p of this.palettes) p.cursors[2].visible = false;
    if (!hits.length) { if (!h.triggerDown) st.slider = null; return !!st.slider; }
    const hit = hits[0], pal = hit.object.userData.palette;
    const px = hit.uv.x * pal.panel.w, py = (1 - hit.uv.y) * pal.panel.h;
    if (h.triggerPressed) {
      const r = pal.hit(px, py);
      if (r && r.kind === 'button') this.action(r.id, h, pal);
      if (r && r.kind === 'slider') st.slider = { r, pal };
    }
    if (h.triggerDown && st.slider) this.sliderSet(st.slider.r.id, st.slider.pal.sliderValue(st.slider.r, px));
    if (!h.triggerDown) st.slider = null;
    return true;
  }

  // ── Tools ───────────────────────────────────────────────

  surfaceY(x, z) { return tierHeight(tierAt(this.track.tiers, x, z)); }

  /** Everything MOVE can grab, in content-local coords. */
  grabbables() {
    const out = [], t = this.track, lift = C.HANDLE_SIZE * this.k * 1.2;
    const Y = (x, z) => this.surfaceY(x, z) + lift;
    t.points.forEach((p, i) => {
      out.push({ kind: 'point', i, x: p.x, y: Y(p.x, p.z), z: p.z, pri: 3 });
      for (const hk of ['hin', 'hout']) {
        const hx = p.x + p[hk][0], hz = p.z + p[hk][1];
        out.push({ kind: hk, i, x: hx, y: Y(hx, hz), z: hz, pri: 2 });
      }
      const n = this.pointNormal(p);
      for (const s of [1, -1]) {
        const wx = p.x + n[0] * (p.w / 2) * s, wz = p.z + n[1] * (p.w / 2) * s;
        out.push({ kind: 'width', i, side: s, x: wx, y: Y(wx, wz), z: wz, pri: 1 });
      }
    });
    const gp = this.gateHandlePos();
    out.push({ kind: 'gate', x: gp[0], y: Y(gp[0], gp[1]), z: gp[1], pri: 2 });
    t.boosts.forEach((b, i) => { const f = this.world.path.frameAt(b.s); out.push({ kind: 'boost', i, x: f.x, y: Y(f.x, f.z), z: f.z, pri: 1 }); });
    t.crystals.forEach((c, i) => out.push({ kind: 'crystal', i, x: c.x, y: c.scale * 2, z: c.z, pri: 0 }));
    return out;
  }

  /** The gate is grabbed by its left pillar so it never hides under a control point. */
  gateHandlePos() {
    const f = this.world.path.frameAt(this.track.gateS);
    const off = Math.max(f.we, 8) / 2 + 1.2;
    return [f.x + f.nx * off, f.z + f.nz * off];
  }

  pointNormal(p) {
    let tx = p.hout[0] - p.hin[0], tz = p.hout[1] - p.hin[1];
    let l = Math.hypot(tx, tz);
    if (l < 1e-4) { const nr = this.world.path.nearest(p.x, p.z); tx = nr.tx; tz = nr.tz; l = 1; }
    tx /= l; tz /= l;
    return [tz, -tx];
  }

  pick(h, st) {
    const cands = this.grabbables();
    let best = null, bestD = Infinity;
    if (h.isMouse) {
      const cam = this.g.camera, el = this.g.renderer.domElement;
      const ndc = this.g.input.mouseNDC;
      for (const c of cands) {
        _v.set(c.x, c.y, c.z);
        this.content.localToWorld(_v).project(cam);
        const dx = (_v.x - ndc.x) * el.clientWidth / 2, dy = (_v.y - ndc.y) * el.clientHeight / 2;
        const d = Math.hypot(dx, dy) - c.pri * 2;
        if (d < 16 && d < bestD) { bestD = d; best = c; }
      }
    } else {
      const R = C.PICK_RADIUS * this.k;
      for (const c of cands) {
        const d = Math.hypot(c.x - st.p.x, c.y - st.p.y, c.z - st.p.z) - c.pri * 0.002 * this.k;
        if (d < R && d < bestD) { bestD = d; best = c; }
      }
    }
    return best;
  }

  startTool(h, st, tool, t) {
    const tr = this.track, p = st.p, w = this.world;
    if (tool === 'move') {
      const c = this.pick(h, st);
      if (!c) return;
      this.beginEdit(); st.editing = true;
      st.drag = { ...c, ox: c.x - p.x, oz: c.z - p.z };
      h.pulse(0.4, 40, true);
    } else if (tool === 'point') {
      const c = this.pick(h, st);
      if (c && c.kind === 'point') {
        this.beginEdit();
        if (deletePoint(tr, c.i)) { w.markDirty('points'); h.pulse(0.6, 60, true); this.g.audio.ui(); } else this.g.audio.error();
        this.commitEdit();
        return;
      }
      const nr = w.path.nearest(p.x, p.z);
      if (nr.dist > nr.hw + 25) return this.g.audio.error();
      this.beginEdit();
      const sp = w.path.segParam(nr);
      insertPoint(tr, sp.seg, sp.t);
      w.markDirty('points');
      this.commitEdit();
      h.pulse(0.6, 60, true);
      this.g.audio.ui();
    } else if (tool === 'boost') {
      const nr = w.path.nearest(p.x, p.z);
      if (nr.dist > nr.hw + 15) return this.g.audio.error();
      if (tr.boosts.some((b) => Math.abs(((b.s - nr.s + 1.5) % 1) - 0.5) < 0.015)) return this.g.audio.error();
      this.beginEdit();
      tr.boosts.push({ s: nr.s });
      w.markDirty('boosts');
      this.commitEdit();
      h.pulse(0.6, 60, true);
      this.g.audio.boost();
    } else if (BRUSH_TOOLS.has(tool)) {
      this.beginEdit(); st.editing = true;
      st.lastSpray = 0;
    }
  }

  continueTool(h, st, tool, t) {
    const tr = this.track, p = st.p, w = this.world;
    if (tool === 'move' && st.drag) {
      const d = st.drag, x = clamp(p.x + d.ox, -HALF + 1, HALF - 1), z = clamp(p.z + d.oz, -HALF + 1, HALF - 1);
      if (d.kind === 'point') { tr.points[d.i].x = x; tr.points[d.i].z = z; w.markDirty('points'); }
      else if (d.kind === 'hin' || d.kind === 'hout') {
        const pt = tr.points[d.i], other = d.kind === 'hin' ? 'hout' : 'hin';
        const nx = x - pt.x, nz = z - pt.z;
        const lo = Math.hypot(pt[other][0], pt[other][1]);
        const ln = Math.hypot(nx, nz) || 1;
        pt[d.kind] = [nx, nz];
        pt[other] = [-nx / ln * lo, -nz / ln * lo];
        w.markDirty('points');
      } else if (d.kind === 'width') {
        const pt = tr.points[d.i], n = this.pointNormal(pt);
        pt.w = clamp(2 * Math.abs((x - pt.x) * n[0] + (z - pt.z) * n[1]), 0, C.TRACK_MAX_WIDTH);
        if (pt.w < 1) pt.w = 0;
        w.markDirty('points');
      } else if (d.kind === 'gate') { tr.gateS = w.path.nearest(x, z).s; w.markDirty('gate'); }
      else if (d.kind === 'boost') { tr.boosts[d.i].s = w.path.nearest(x, z).s; w.markDirty('boosts'); }
      else if (d.kind === 'crystal') { const c = tr.crystals[d.i]; if (c) { c.x = x; c.z = z; w.markDirty('crystals'); } }
      return;
    }
    if (!st.editing) return;
    const R = h.brush;
    if (tool === 'high' || tool === 'low' || tool === 'mid') {
      const tier = tool === 'high' ? HIGH : tool === 'low' ? LOW : MID;
      const cs = C.CELL_SIZE;
      let changed = false;
      const x0 = Math.floor((p.x - R + HALF) / cs), x1 = Math.floor((p.x + R + HALF) / cs);
      const z0 = Math.floor((p.z - R + HALF) / cs), z1 = Math.floor((p.z + R + HALF) / cs);
      for (let iz = Math.max(0, z0); iz <= Math.min(N - 1, z1); iz++) for (let ix = Math.max(0, x0); ix <= Math.min(N - 1, x1); ix++) {
        if (Math.hypot(cellCenterX(ix) - p.x, cellCenterZ(iz) - p.z) > R) continue;
        const i = iz * N + ix;
        if (tr.tiers[i] !== tier) { tr.tiers[i] = tier; changed = true; }
      }
      if (changed) {
        w.markDirty('tiers');
        if (tier !== MID) {
          const before = tr.crystals.length;
          tr.crystals = tr.crystals.filter((c) => tierAt(tr.tiers, c.x, c.z) === MID);
          if (tr.crystals.length !== before) w.markDirty('crystals');
        }
        h.pulse(0.15, 20);
      }
    } else if (tool === 'crystal') {
      if (t - st.lastSpray < 0.06 || tr.crystals.length >= C.MAX_CRYSTALS) return;
      st.lastSpray = t;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (tierAt(tr.tiers, x, z) !== MID) return;
      if (tr.crystals.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < 9)) return;
      tr.crystals.push({ x, z, yaw: Math.random() * 6.28, tilt: (Math.random() - 0.5) * 1.1, scale: 1.1 + Math.random() * 2.2 });
      w.markDirty('crystals');
      h.pulse(0.25, 15);
    } else if (tool === 'erase') {
      const R2 = R * R;
      const nc = tr.crystals.filter((c) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2 > R2);
      if (nc.length !== tr.crystals.length) { tr.crystals = nc; w.markDirty('crystals'); h.pulse(0.2, 20); }
      const nb = tr.boosts.filter((b) => { const f = w.path.frameAt(b.s); return (f.x - p.x) ** 2 + (f.z - p.z) ** 2 > R2; });
      if (nb.length !== tr.boosts.length) { tr.boosts = nb; w.markDirty('boosts'); }
    }
  }

  endDrag(h, st) {
    if (st.editing) { st.editing = false; this.commitEdit(); }
    st.drag = null;
  }

  // ── Grabbing the model ─────────────────────────────────

  updateGrab(hands) {
    for (const h of hands) {
      if (h.gripPressed && this.carHeld !== h && !this.nearCar(h)) this.grabbers.push(h);
      if (!h.gripDown) this.grabbers = this.grabbers.filter((x) => x !== h);
    }
    this.grabbers = this.grabbers.filter((h) => h.connected && h !== this.carHeld);
    const key = this.grabbers.map((h) => h.side).join(',');
    if (!this.grabbers.length) { this.grabInit = null; return; }
    if (!this.grabInit || this.grabInit.key !== key) {
      const a = this.grabbers[0].tip.clone(), b = (this.grabbers[1] || this.grabbers[0]).tip.clone();
      this.grabInit = {
        key, a, b, mid: a.clone().add(b).multiplyScalar(0.5), dist: Math.max(0.05, Math.hypot(b.x - a.x, b.z - a.z)),
        ang: Math.atan2(-(b.z - a.z), b.x - a.x), pos: this.root.position.clone(), rot: this.root.rotation.y, scale: this.root.scale.x,
      };
      return;
    }
    const G = this.grabInit;
    if (this.grabbers.length === 1) {
      const tip = this.grabbers[0].tip;
      this.root.position.copy(G.pos).add(tip.clone().sub(G.a));
    } else {
      const a = this.grabbers[0].tip, b = this.grabbers[1].tip;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dist = Math.max(0.05, Math.hypot(b.x - a.x, b.z - a.z));
      const ang = Math.atan2(-(b.z - a.z), b.x - a.x);
      const dAng = ang - G.ang;
      const s = clamp(dist / G.dist, 0.25 / G.scale, 14 / G.scale);
      const off = G.pos.clone().sub(G.mid).multiplyScalar(s).applyAxisAngle(new THREE.Vector3(0, 1, 0), dAng);
      this.root.position.copy(mid).add(off);
      this.root.rotation.y = G.rot + dAng;
      this.root.scale.setScalar(G.scale * s);
    }
  }

  mouseView(inp) {
    if (inp.mouse.rightDown) this.root.rotation.y += inp.drag.dx * 0.008;
    if (inp.mouseButtons & 4) {
      const yaw = this.g.rig.rotation.y;
      const dx = inp.drag.dx * 0.0015, dz = inp.drag.dy * 0.0015;
      this.root.position.x += dx * Math.cos(yaw) + dz * Math.sin(yaw);
      this.root.position.z += -dx * Math.sin(yaw) + dz * Math.cos(yaw);
    }
    if (inp.wheel) {
      if (inp.key('ShiftLeft') || inp.key('ShiftRight')) inp.mouse.brush = clamp(inp.mouse.brush * Math.pow(1.15, -inp.wheel), C.BRUSH_MIN, C.BRUSH_MAX);
      else {
        // Zoom toward the point under the cursor.
        const st = this.handState.get(inp.mouse);
        const f = Math.pow(1.12, -inp.wheel);
        const ns = clamp(this.root.scale.x * f, 0.25, 14);
        const real = f * 0 + ns / this.root.scale.x;
        if (st.over) {
          _v.copy(st.p); this.content.localToWorld(_v); this.g.rig.worldToLocal(_v);
          this.root.position.sub(_v).multiplyScalar(real).add(_v);
        }
        this.root.scale.setScalar(ns);
      }
    }
  }

  // ── Drop-in car ─────────────────────────────────────────

  nearCar(h) {
    this.car.getWorldPosition(_v);
    return h.tipWorld.distanceTo(_v) < 0.07;
  }

  updateCar(hands) {
    const g = this.g;
    if (!this.carHeld) {
      for (const h of hands) {
        const grabbing = h.isMouse ? h.triggerPressed && this.mouseOverCar() : h.gripPressed && this.nearCar(h);
        if (grabbing) { this.carHeld = h; h.pulse(0.6, 50, true); g.audio.ui(); break; }
      }
      if (!this.carHeld) {
        this.car.position.lerp(this.carDock, 0.2);
        this.car.rotation.set(0, Math.sin(g.time * 1.5) * 0.4, 0);
        this.beacon.visible = false;
        return;
      }
    }
    const h = this.carHeld, st = this.handState.get(h);
    const over = st.over;
    let x = st.p.x, z = st.p.z;
    // Heading in map space: snap to the track direction, otherwise follow the hand.
    const rigYaw = this.g.rig.rotation.y, cy = this.contentYaw();
    const nr = over ? this.world.path.nearest(x, z) : null;
    const onTrack = nr && nr.dist <= nr.hw + 2;
    const heading = onTrack ? headingFromDir(nr.tx, nr.tz) : (h.isMouse ? rigYaw : rigYaw + h.yaw) - cy;
    if (h.isMouse) {
      if (over) { _v.set(x, this.surfaceY(x, z), z); this.content.localToWorld(_v); this.g.rig.worldToLocal(_v); this.car.position.copy(_v); }
    } else this.car.position.copy(h.tip);
    this.car.rotation.set(0, heading + cy - rigYaw, 0);
    this.beacon.visible = over;
    if (over) this.beacon.position.set(x, 180, z);
    const released = h.isMouse ? h.triggerReleased : h.gripReleased || !h.connected;
    if (released) {
      this.carHeld = null;
      if (over && g.world.getMask().typeAt(x, z) >= M_OFF) {
        g.dive({ mode: 'practice', x, z, heading });
      } else {
        g.audio.error();
        h.pulse(0.8, 120, true);
      }
    }
  }

  contentYaw() {
    this.content.getWorldQuaternion(_q);
    return new THREE.Euler().setFromQuaternion(_q, 'YXZ').y;
  }

  mouseOverCar() {
    const hits = this.g.input.raycaster.intersectObject(this.car, true);
    if (hits.length) return true;
    this.car.getWorldPosition(_v);
    _v.project(this.g.camera);
    const ndc = this.g.input.mouseNDC, el = this.g.renderer.domElement;
    return Math.hypot((_v.x - ndc.x) * el.clientWidth / 2, (_v.y - ndc.y) * el.clientHeight / 2) < 22;
  }

  // ── Overlay ─────────────────────────────────────────────

  updateOverlay(t, hands) {
    const tr = this.track, k = this.k, S = C.HANDLE_SIZE * k;
    const lift = S * 1.2;
    const Y = (x, z) => this.surfaceY(x, z) + lift;
    const hover = new Set();
    for (const h of hands) {
      const st = this.handState.get(h);
      st.hover = null;
      if (h.tool === 'move' || h.tool === 'point') {
        const c = st.drag || (st.over && !h.isMouse ? this.pick(h, st) : h.isMouse && st.over ? this.pick(h, st) : null);
        if (c) hover.add(c.kind + ':' + (c.i ?? '') + ':' + (c.side ?? ''));
      }
    }
    const isHover = (kind, i, side = '') => hover.has(kind + ':' + i + ':' + side);
    const lp = [];
    const cols = {
      point: Colors.get('holo', 1.5), handle: Colors.get('crystal', 1.4), width: Colors.get('holo', 0.9), hover: Colors.get('crystal', 2.4),
    };
    const cnt = { point: 0, handle: 0, width: 0 };
    const put = (kind, x, y, z, sc, hov, ry = 0, rx = 0, rz = 0) => {
      const m = this.inst[kind], i = cnt[kind]++;
      if (i >= m.instanceMatrix.count) return;
      _o.position.set(x, y, z);
      _o.rotation.set(rx, ry, rz);
      _o.scale.setScalar(sc * (hov ? 1.8 : 1));
      _o.updateMatrix();
      m.setMatrixAt(i, _o.matrix);
      m.setColorAt(i, hov ? cols.hover : cols[kind]);
    };
    tr.points.forEach((p, i) => {
      put('point', p.x, Y(p.x, p.z), p.z, S, isHover('point', i));
      for (const hk of ['hin', 'hout']) {
        const hx = p.x + p[hk][0], hz = p.z + p[hk][1];
        put('handle', hx, Y(hx, hz), hz, S * 0.7, isHover(hk, i));
        lp.push(p.x, Y(p.x, p.z), p.z, hx, Y(hx, hz), hz);
      }
      const n = this.pointNormal(p);
      for (const s of [1, -1]) {
        const wx = p.x + n[0] * (p.w / 2) * s, wz = p.z + n[1] * (p.w / 2) * s;
        put('width', wx, Y(wx, wz), wz, S * 0.6, isHover('width', i, s), Math.atan2(n[0], n[1]), Math.PI / 4, Math.PI / 4);
      }
    });
    for (const [kind, m] of Object.entries(this.inst)) {
      m.count = Math.min(cnt[kind], m.instanceMatrix.count);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    this.lines.geometry.computeBoundingSphere();

    // Centreline preview (instant feedback while the full rebuild is debounced).
    if (this.centerVersion !== this.world.version) {
      this.centerVersion = this.world.version;
      const path = this.world.path, pts = [];
      for (let i = 0; i <= path.n; i++) { const s = path.samples[i % path.n]; pts.push(s.x, (s.center === HIGH ? C.HIGH_Y : 0) + 0.5, s.z); }
      this.center.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.center.geometry.computeBoundingSphere();
    }

    const gp = this.gateHandlePos();
    this.gateMark.position.set(gp[0], Y(gp[0], gp[1]), gp[1]);
    this.gateMark.scale.setScalar(S * (hover.has('gate::') ? 2.4 : 1.4));

    // You-are-here (you hover above this spot).
    const rx = this.g.rig.position.x, rz = this.g.rig.position.z;
    const yy = C.HIGH_Y + 0.06 * k;
    this.youMark.position.set(rx, yy + Math.sin(t * 3) * 0.004 * k, rz);
    this.youMark.scale.set(S * 0.8, S * 1.4, S * 0.8);
    this.youMark.rotation.y = t * 2;
    this.youLine.position.set(rx, yy, rz);
    this.youLine.scale.set(1, yy - this.surfaceY(rx, rz), 1);

    // Brush rings, drop lines, tool labels.
    for (const [h, st] of this.handState) {
      const live = hands.includes(h) && this.active;
      const showRing = live && st.over && BRUSH_TOOLS.has(h.tool) && this.carHeld !== h;
      st.ring.visible = showRing;
      if (showRing) {
        st.ring.position.set(st.p.x, this.surfaceY(st.p.x, st.p.z) + 0.004 * k, st.p.z);
        st.ring.scale.setScalar(h.brush);
        st.ring.material.color.copy(Colors.get(h.tool === 'high' ? 'fog' : h.tool === 'low' || h.tool === 'crystal' ? 'crystal' : 'holo', h.triggerDown ? 2 : 1.2));
      }
      const showDrop = live && !h.isMouse && st.over;
      st.drop.visible = showDrop;
      if (showDrop) {
        const a = st.drop.geometry.attributes.position;
        a.setXYZ(0, st.p.x, st.p.y, st.p.z);
        a.setXYZ(1, st.p.x, this.surfaceY(st.p.x, st.p.z), st.p.z);
        a.needsUpdate = true;
        st.drop.geometry.computeBoundingSphere();
      }
      if (!h.isMouse) {
        if (h.ctrl && st.label.mesh.parent !== h.ctrl) h.ctrl.add(st.label.mesh);
        st.label.mesh.visible = live && !!h.ctrl;
        if (st.labelTool !== h.tool + Colors.version) {
          st.labelTool = h.tool + Colors.version;
          st.label.draw((g, w, hh) => {
            g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, w, hh);
            text(g, TOOL_NAME[h.tool] || h.tool, w / 2, hh / 2, { size: 34, color: Colors.css('crystal', 1.3) });
          });
        }
      }
    }
  }
}
