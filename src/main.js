// NEON RACER — bootstrap, mode state machine (map ⇄ race/practice) and the
// eject / dive transitions.

import * as THREE from 'three';
import { C, BUILD } from './config.js';
import { Colors } from './colors.js';
import { Store } from './storage.js';
import { Shared, setAnisotropy, FX, ripple, Tex, Mats } from './materials.js';
import { Beat, updateBeat } from './beat.js';
import { World } from './world.js';
import { Sky, Lasers } from './sky.js';
import { Horizon } from './horizon.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Sparks, Barriers, Dust, Fader, Rings, Beams } from './fx.js';
import { HUD } from './hud.js';
import { Race } from './race.js';
import { MapMode } from './mapmode.js';
import { CanvasPanel, text, MONO } from './ui3d.js';
import { createDefaultTrack, fromString, toString, DEFAULT_TRACKS, defaultPalette } from './trackdata.js';
import { setSmooth, isSmooth } from './tiers.js';
import { lerp, angleDiff, easeInOutCubic, easeInCubic, easeOutBack, smoothstep, headingFromDir, clamp } from './util.js';

class Game {
  constructor() {
    const canvas = document.getElementById('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local');
    this.renderer.xr.setFoveation(1);
    setAnisotropy(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x000000, C.MAP_FOG_DENSITY);
    Colors.bind(this.scene.fog.color, 'fog', 1.0);
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 3200);
    this.rig = new THREE.Group();
    this.rig.name = 'rig';
    this.rig.add(this.camera);
    this.scene.add(this.rig);
    this.time = 0;
    this.lastNow = performance.now();

    const settings = Store.getSettings();
    Store.island = clamp(settings.island | 0, 0, DEFAULT_TRACKS.length - 1);
    this.skyWorld = settings.skyWorld ?? C.SKY_WORLD;
    setSmooth(settings.smoothEdges ?? C.SMOOTH_EDGES);
    this.showFps = false;
    this.debug = false;

    this.sky = new Sky(Shared.time);
    this.scene.add(this.sky.group);

    this.world = new World();
    this.scene.add(this.world.full);
    this.horizon = new Horizon(DEFAULT_TRACKS.length, Store.island);
    this.scene.add(this.horizon.group);
    this.track = this.loadTrack();
    Colors.setPalette(this.track.colors);
    this.world.setTrack(this.track);
    this.horizon.setIslands(this.islandInfo());

    this.input = new Input(this.renderer, this.rig, canvas);
    this.audio = new Audio();
    this.audio.musicOn = settings.music ?? true;
    this.fx = { sparks: new Sparks(), barriers: new Barriers(), dust: new Dust(), fader: new Fader(Shared.time), rings: new Rings(), beams: new Beams() };
    this.scene.add(this.fx.sparks.points, this.fx.barriers.group, this.fx.dust.points, this.fx.rings.group, this.fx.beams.group);
    this.lasers = new Lasers();
    this.lasers.group.visible = C.FX_HEAVY;
    this.scene.add(this.lasers.group);
    // Every bar, a shockwave rolls out across the grid from wherever you are.
    Beat.on((n) => {
      if (n % 4 !== 0) return;
      if (this.race.active) ripple(this.race.veh.x, this.race.veh.z, 0.55, 'crystal');
      else if (this.mode === 'map') ripple(this.rig.position.x, this.rig.position.z, 0.7, 'holo');
    });
    this.camera.add(this.fx.fader.mesh);

    this.hud = new HUD(this.rig);
    this.hud.setVisible(false);
    this.race = new Race(this);
    this.map = new MapMode(this);

    // Head-locked stats readout (FPS / debug).
    this.stats = new CanvasPanel(512, 128, 0.2, 0.05, { depthTest: false });
    this.stats.mesh.position.set(0, -0.11, -0.45);
    this.stats.mesh.renderOrder = 999;
    this.stats.mesh.visible = false;
    this.camera.add(this.stats.mesh);
    this.fpsAcc = 0; this.fpsFrames = 0; this.fps = 0;

    // Start hovering above the gate in map mode.
    const f = this.world.path.frameAt(this.track.gateS);
    this.rig.position.set(f.x, C.SKY_HEIGHT, f.z);
    this.rig.rotation.y = headingFromDir(f.tx, f.tz);
    this.mode = 'map';
    this.trans = null;
    this.popIn = 1;
    this.map.enter();
    this.applyWorldVisibility();

    this.setupDom();
    window.addEventListener('resize', () => this.onResize());
    this.renderer.setAnimationLoop((t, frame) => this.frame(frame));
  }

  get xrActive() { return this.renderer.xr.isPresenting; }

  /** Island `k`'s saved track (or its default), always with a palette. */
  loadTrack(k = Store.island) {
    let t = null;
    const raw = Store.getIsland(k);
    if (raw) {
      try { t = fromString(raw); } catch (e) { console.warn('Saved track unreadable, using default', e); }
    }
    if (!t) t = createDefaultTrack(k);
    return this.withPalette(t, k);
  }

  /** Tracks saved before palettes get their island's (island 0 keeps any old global colours). */
  withPalette(t, k = Store.island) {
    if (!t.colors) t.colors = (k === 0 && Colors.legacy()) || defaultPalette(k);
    return t;
  }

  /** Each island's name + palette, for the cubes and labels. */
  islandInfo() {
    return DEFAULT_TRACKS.map((def, k) => {
      const t = k === Store.island && this.track ? this.track : this.loadTrack(k);
      return { name: t.name || def.name, colors: t.colors };
    });
  }

  setTrack(t) {
    this.track = this.withPalette(t);
    Colors.setPalette(this.track.colors);
    this.world.setTrack(this.track);
    this.horizon.setIslands(this.islandInfo());
  }

  /** COLORS page RESET: back to this island's own palette. */
  resetColors() {
    this.track.colors = defaultPalette(Store.island);
    Colors.setPalette(this.track.colors);
    Store.setCurrent(toString(this.track));
    this.horizon.setIslands(this.islandInfo());
  }

  saveSettings() {
    const s = Store.getSettings();
    s.skyWorld = this.skyWorld;
    s.music = this.audio.musicOn;
    s.smoothEdges = isSmooth();
    s.island = Store.island;
    Store.setSettings(s);
  }

  setSmoothEdges(v) {
    setSmooth(v);
    this.saveSettings();
    this.world.markDirty('tiers');
    this.world.rebuild();
  }

  setSkyWorld(v) {
    this.skyWorld = v;
    this.saveSettings();
    this.applyWorldVisibility();
  }

  applyWorldVisibility() {
    this.world.full.visible = this.mode !== 'map' || this.skyWorld;
    this.horizon.group.visible = this.world.full.visible;
    this.horizon.showLabels(this.mode === 'map');
    this.fx.dust.points.visible = this.mode === 'race' || this.mode === 'practice';
  }

  // ── Mode changes ────────────────────────────────────────

  eject() {
    if (this.mode !== 'race' && this.mode !== 'practice') return;
    const p0 = this.rig.position;
    this.race.stop();
    this.hud.setVisible(false);
    this.audio.eject();
    this.audio.setMuffle(1600, 0.6);
    for (const h of this.input.hands) h.pulse(1, 250, true);
    this.fx.rings.spawn(p0.x, 0.2, p0.z, 2, 34, 0.9, 'holo');
    this.fx.rings.spawn(p0.x, 0.25, p0.z, 1, 18, 0.6, 'crystal');
    this.fx.sparks.burst(p0.x, 0.5, p0.z, 80, 'holo', 14, 1.3, 4);
    ripple(p0.x, p0.z, 2, 'holo');
    this.trans = { kind: 'eject', t: 0, from: this.rig.position.clone() };
    this.mode = 'eject';
    this.map.enter();
    this.map.setAppear(0);
    this.applyWorldVisibility();
  }

  dive({ mode, x, z, heading }) {
    if (this.mode !== 'map') return;
    if (mode === 'race') {
      const f = this.world.path.frameAt(this.track.gateS - 6 / this.world.path.length);
      x = f.x; z = f.z; heading = headingFromDir(f.tx, f.tz);
    }
    this.world.rebuild();
    this.world.getMask();
    this.audio.dive();
    this.trans = { kind: 'dive', t: 0, next: mode, from: this.rig.position.clone(), fromYaw: this.rig.rotation.y, x, z, heading };
    this.mode = 'dive';
    this.applyWorldVisibility();
  }

  /**
   * NEXT / PREV TRACK (dir +1 / -1): skim the ocean to the neighbouring island. Its black cube is swapped
   * for the real thing mid-flight, inside the haze, a section per frame.
   */
  nextTrack(dir = 1) {
    if (this.mode !== 'map' || this.horizon.count < 2) return;
    this.map.exit();
    Store.setCurrent(toString(this.track));
    const n = this.horizon.count;
    const to = (Store.island + dir + n) % n;
    const d = this.horizon.offsetTo(to);
    const p0 = this.rig.position;
    this.audio.eject();
    for (const h of this.input.hands) h.pulse(0.9, 200, true);
    this.fx.sparks.burst(p0.x, p0.y - 1, p0.z, 60, 'crystal', 12, 1.2, 3);
    const next = this.loadTrack(to);
    this.trans = {
      kind: 'travel', t: 0, to, d, from: p0.clone(), fromYaw: this.rig.rotation.y,
      yaw: headingFromDir(d.x / d.length(), d.z / d.length()), swapped: false, revealed: false,
      next, palFrom: Colors.snapshot(), palTo: next.colors,
    };
    this.mode = 'travel';
    this.applyWorldVisibility();
  }

  updateTravel(T) {
    const k = clamp(T.t / C.TRAVEL_DURATION, 0, 1), e = easeInOutCubic(k);
    const mid = smoothstep(0, 1, 1 - Math.abs(2 * k - 1)); // 0 → 1 at halfway → 0
    const y = lerp(lerp(T.from.y, C.SKY_HEIGHT, k), C.TRAVEL_HEIGHT, Math.pow(mid, 0.6));
    this.rig.position.set(T.from.x + T.d.x * e, y, T.from.z + T.d.z * e);
    this.rig.rotation.y = T.fromYaw + angleDiff(T.fromYaw, T.yaw) * smoothstep(0, 0.35, k);
    this.scene.fog.density = lerp(C.MAP_FOG_DENSITY, C.TRAVEL_FOG_DENSITY, smoothstep(0.35, 1, mid));
    this.lasersFade = 1 - smoothstep(0, 0.3, mid);
    // The whole world's colours (sky, ocean, haze, pillars, track) drift to the next island's.
    Colors.blend(T.palFrom, T.palTo, smoothstep(0.1, 0.9, k));
    if (k >= 0.5 && !T.swapped) {
      // Deep in the haze: the island behind becomes a cube, the one ahead starts building.
      T.swapped = true;
      Store.island = T.to;
      this.track = T.next;
      this.world.track = this.track;
      this.world.markDirty('all');
      this.world.full.visible = false;
      this.world.full.position.copy(T.d);
      this.lasers.group.position.copy(T.d);
      this.horizon.swap(T.to, T.d);
      this.saveSettings();
      this.audio.whoosh(0);
    } else if (T.swapped && !T.revealed) {
      this.world.rebuild(1);
      if (!this.world.dirty.size) { T.revealed = true; this.world.full.visible = true; this.horizon.reveal(); }
    }
    if (k >= 1 && T.revealed) {
      // Recentre so the new island sits at the origin like every other.
      this.rig.position.sub(T.d);
      this.world.full.position.set(0, 0, 0);
      this.lasers.group.position.set(0, 0, 0);
      this.horizon.recenter();
      this.lasersFade = 1;
      this.trans = null;
      this.mode = 'map';
      this.map.undoStack = []; this.map.redoStack = [];
      this.map.enter();
      this.map.setAppear(0);
      this.popIn = 0;
      Colors.setPalette(this.track.colors);
      this.horizon.setIslands(this.islandInfo());
      this.applyWorldVisibility();
      this.audio.dive();
      for (const h of this.input.hands) h.pulse(0.6, 120, true);
    }
  }

  restartRace() {
    this.race.stop();
    const f = this.world.path.frameAt(this.track.gateS - 6 / this.world.path.length);
    this.race.start('race', f.x, f.z, headingFromDir(f.tx, f.tz));
    this.race.fadeIn = C.FADE_IN;
  }

  updateTransition(dt) {
    const T = this.trans;
    T.t += dt;
    if (T.kind === 'travel') this.updateTravel(T);
    else if (T.kind === 'eject') {
      const k = clamp(T.t / C.EJECT_DURATION, 0, 1);
      this.rig.position.set(T.from.x, lerp(C.EYE_HEIGHT, C.SKY_HEIGHT, easeInOutCubic(k)), T.from.z);
      const a = smoothstep(0.45, 1, k);
      this.map.setAppear(a > 0 ? easeOutBack(a) : 0);
      this.scene.fog.density = lerp(C.RACE_FOG_DENSITY, C.MAP_FOG_DENSITY, k);
      if (k >= 1) { this.trans = null; this.mode = 'map'; this.map.setAppear(1); this.applyWorldVisibility(); }
    } else {
      const k = clamp(T.t / C.DIVE_DURATION, 0, 1);
      this.map.setAppear(1 - smoothstep(0, 0.25, k));
      if (k > 0.25 && this.map.active) this.map.exit();
      const e = easeInOutCubic(k);
      this.rig.position.set(lerp(T.from.x, T.x, e), lerp(T.from.y, C.EYE_HEIGHT, easeInCubic(k)), lerp(T.from.z, T.z, e));
      this.rig.rotation.y = T.fromYaw + angleDiff(T.fromYaw, T.heading) * e;
      this.scene.fog.density = lerp(C.MAP_FOG_DENSITY, C.RACE_FOG_DENSITY, k);
      if (k >= 1) {
        this.trans = null;
        this.mode = T.next;
        if (this.map.active) this.map.exit();
        this.applyWorldVisibility();
        this.race.start(T.next, T.x, T.z, T.heading);
        for (const h of this.input.hands) h.pulse(0.8, 150, true);
      }
    }
  }

  // ── Desktop camera ──────────────────────────────────────

  updateDesktopCamera(dt) {
    let target;
    if (this.mode === 'map') target = { y: 0.15, z: 0.5, pitch: -0.55 };
    else if (this.mode === 'eject') target = { y: 0.15, z: 0.5, pitch: -0.55 };
    else target = { y: 0, z: 0, pitch: -0.12 };
    const k = 1 - Math.exp(-dt * 6);
    const c = this.camera;
    c.position.x = 0;
    c.position.y = lerp(c.position.y, target.y, k);
    c.position.z = lerp(c.position.z, target.z, k);
    c.rotation.set(lerp(c.rotation.x, target.pitch, k), 0, 0);
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  // ── Frame ───────────────────────────────────────────────

  frame() {
    const now = performance.now();
    const dt = Math.min((now - this.lastNow) / 1000, 0.05);
    this.lastNow = now;
    this.time += dt;
    Shared.time.value = this.time;
    const xr = this.xrActive;
    this.input.update(dt, this.camera, xr);
    if (!xr) this.updateDesktopCamera(dt);

    if (this.input.hit('KeyF')) { this.showFps = !this.showFps; this.map.dirtyPalettes(); }
    if (this.input.hit('Backquote')) this.debug = !this.debug;
    if (this.input.hit('KeyM')) { this.audio.musicOn = !this.audio.musicOn; this.audio.setMusic(true); this.saveSettings(); this.map.dirtyPalettes(); }
    if (this.input.hit('KeyH')) document.body.classList.toggle('nohelp');

    if (this.mode === 'race' || this.mode === 'practice') this.race.update(dt, this.time);
    else if (this.mode === 'map') this.map.update(dt, this.time);
    else this.updateTransition(dt);

    if (this.mode === 'map') this.world.update(this.time, this.map.painting ? 0.3 : 0.09);
    this.updateJuice(dt);
    this.world.animate(this.time);
    this.fx.sparks.update(dt);
    this.fx.barriers.update(dt);
    if (this.fx.dust.points.visible) {
      const v = this.race.veh;
      this.fx.dust.update(this.rig.position.x, this.rig.position.y, this.rig.position.z, v.vx, v.vz, v.boost > 0 ? 1 : 0);
    }
    this.fx.rings.update(dt);
    this.fx.beams.update(dt);
    this.lasers.update(this.time);
    this.lasers.setDim(this.mode === 'map' || this.mode === 'eject' || this.mode === 'travel', this.lasersFade ?? 1);
    if (this.mode === 'map' && this.popIn < 1) {
      this.popIn = Math.min(1, this.popIn + dt / 0.6);
      this.map.setAppear(easeOutBack(this.popIn));
    }
    this.map.updateScan(this.time);
    this.sky.follow(this.rig.position);
    this.horizon.update(this.scene.fog.density);
    if (this.audio.ok) {
      this.audio.tickMusic();
      if (this.mode === 'map') { this.audio.setMusic(true, 0.12); this.audio.silenceEngines(); }
    }
    this.updateStats(dt);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }

  /** Beat-driven shimmer, flowing light strips, gate flashes. */
  updateJuice(dt) {
    updateBeat(dt, this.audio, this.time);
    FX.beat.value = Beat.level;
    Colors.pulse(Beat.level);
    const flow = this.race.active ? 1.5 + this.race.veh.speed * 0.04 : 1.2;
    Tex.edge.offset.y -= dt * flow;
    Tex.dash.offset.y -= dt * flow * 2.5;
    this.gateFlash = Math.max(0, (this.gateFlash || 0) - dt * 2.5);
    Mats.gateGlow.opacity = 0.16 + this.gateFlash * 0.6 + Beat.level * 0.08;
  }

  updateStats(dt) {
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc < 0.5) return;
    this.fps = this.fpsFrames / this.fpsAcc;
    this.fpsAcc = 0; this.fpsFrames = 0;
    const show = this.showFps || this.debug;
    this.stats.mesh.visible = show && this.xrActive;
    const dom = document.getElementById('fps');
    if (dom) dom.style.display = show ? 'block' : 'none';
    if (!show) return;
    const info = this.renderer.info.render;
    let line2 = `${info.calls} draws · ${Math.round(info.triangles / 1000)}k tris`;
    if (this.debug && this.race.active) {
      const p = this.race.prog;
      line2 = `s ${p.s.toFixed(3)} r ${p.r.toFixed(2)} lat ${p.lat.toFixed(1)}/${p.hw.toFixed(1)} cp ${this.race.cp.map(Number).join('')}`;
    }
    const line1 = `${this.fps.toFixed(0)} FPS · ${this.mode.toUpperCase()}`;
    this.stats.draw((g, w, h) => {
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, w, h);
      text(g, line1, 12, 36, { size: 30, color: Colors.css('crystal', 1.3), align: 'left', font: MONO, glow: 0 });
      text(g, line2, 12, 92, { size: 24, color: Colors.css('holo', 1.1), align: 'left', font: MONO, glow: 0 });
    });
    if (dom) dom.textContent = `${line1}\n${line2}`;
  }

  // ── DOM entry overlay ───────────────────────────────────

  setupDom() {
    const overlay = document.getElementById('overlay');
    const vrBtn = document.getElementById('enter-vr');
    const deskBtn = document.getElementById('enter-desktop');
    const status = document.getElementById('xr-status');
    document.getElementById('build').textContent = BUILD;

    const show = (v) => overlay.classList.toggle('hidden', !v);
    deskBtn.addEventListener('click', () => {
      this.audio.init();
      this.audio.setMusic(true, 0.12);
      this.audio.setMuffle(1600, 0.01);
      show(false);
      document.body.classList.add('playing');
    });

    if (!navigator.xr) {
      vrBtn.disabled = true;
      status.textContent = 'WebXR not available here. Open this page in the Meta Quest browser (HTTPS or localhost).';
      return;
    }
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
      vrBtn.disabled = !ok;
      status.textContent = ok ? 'Headset ready. Sit down, then hit ENTER VR.' : 'This browser can’t do immersive VR. Try the Quest browser.';
    }).catch(() => { vrBtn.disabled = true; });

    vrBtn.addEventListener('click', async () => {
      this.audio.init();
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
        await this.renderer.xr.setSession(session);
        if (session.updateTargetFrameRate && session.supportedFrameRates) {
          const want = C.TARGET_FRAMERATE;
          if ([...session.supportedFrameRates].includes(want)) session.updateTargetFrameRate(want).catch(() => {});
        }
        show(false);
        document.body.classList.add('playing');
        this.audio.setMusic(true, 0.12);
        if (this.mode === 'map') this.audio.setMuffle(1600, 0.01);
        this.map.dirtyPalettes();
        session.addEventListener('end', () => {
          show(true);
          this.camera.position.set(0, 0, 0);
          this.camera.rotation.set(0, 0, 0);
          this.map.dirtyPalettes();
        });
      } catch (e) {
        console.error(e);
        status.textContent = 'Could not start VR: ' + e.message;
      }
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.game = new Game();
  } catch (e) {
    console.error(e);
    const s = document.getElementById('xr-status');
    if (s) s.textContent = 'Startup error: ' + e.message;
  }
});
