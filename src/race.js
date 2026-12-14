// Race + practice: calibration/countdown, the twin-jet sim, collisions with
// glancing bounces vs quantum tunnelling, Lakitu retracking, progress, laps,
// checkpoints, records keyed by course hash, the best-lap ghost, boosts,
// haptics and audio.

import * as THREE from 'three';
import { C } from './config.js';
import { Vehicle } from './vehicle.js';
import { M_DROP, M_TRACK, M_OFF, M_WALL } from './mask.js';
import { Store } from './storage.js';
import { courseHash } from './trackdata.js';
import { vehicleOutline } from './hud.js';
import { Trail } from './fx.js';
import { ripple, Tex } from './materials.js';
import { Beat } from './beat.js';
import { Colors } from './colors.js';
import { clamp, wrapHalf, headingFromDir, formatTime, smoothstep, DEG } from './util.js';

const CHECKS = [0.25, 0.5, 0.75];
const RING = Array.from({ length: 16 }, (_, k) => [Math.cos((k / 16) * Math.PI * 2), Math.sin((k / 16) * Math.PI * 2)]);

export function thrustFromDelta(d) {
  const a = Math.abs(d);
  if (a <= C.DEADZONE) return 0;
  const t = Math.pow(clamp((a - C.DEADZONE) / (C.MAX_TILT - C.DEADZONE), 0, 1), C.THRUST_CURVE);
  return Math.sign(d) * t;
}

export class Race {
  constructor(game) {
    this.g = game;
    this.veh = new Vehicle();
    this.active = false;
    this.mode = 'practice';
    this.phase = 'run';
    this.acc = 0;
    this.prog = { i: 0, s: 0, r: 0, lat: 0, hw: 0, lx: 0, lz: 0 };
    this.tunnel = null;
    this.fadeIn = 0;
    this.fxCool = 0;
    this.near = new Set();
    this.ghostMesh = vehicleOutline(0.12, 0.6, 'crystal');
    this.ghostMesh.visible = false;
    const gg = new THREE.Mesh(new THREE.PlaneGeometry(6, 8).rotateX(-Math.PI / 2),
      Colors.bindMat(new THREE.MeshBasicMaterial({ map: Tex.dot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'crystal', 0.8, 0.5));
    gg.position.y = 0.14;
    this.ghostMesh.add(gg);
    game.scene.add(this.ghostMesh);
    // Tron light trails off the two rear jets, plus one for the ghost.
    this.trails = [new Trail('holo'), new Trail('holo')];
    this.ghostTrail = new Trail('crystal', 48, 1.2);
    for (const t of [...this.trails, this.ghostTrail]) game.scene.add(t.mesh);
    this.goFlash = 0;
    this.splitStart = null;

    const hud = game.hud;
    for (const b of hud.ejects) b.onPress = () => this.g.eject();
    hud.action.onPress = () => this.onAction();
  }

  get world() { return this.g.world; }
  get track() { return this.g.track; }

  // ── Lifecycle ───────────────────────────────────────────

  start(mode, x, z, heading) {
    const g = this.g;
    this.active = true;
    this.mode = mode;
    this.mask = this.world.getMask();
    this.path = this.world.path;
    this.veh.reset(x, z, heading);
    this.acc = 0;
    this.tunnel = null;
    this.fadeIn = 0;
    this.near.clear();
    this.jumpHeld = false;
    this.landed = null;
    const nr = this.path.nearest(x, z);
    this.prog = { i: nr.i, s: nr.s, r: wrapHalf(nr.s - this.track.gateS), lat: nr.dist, hw: nr.hw, lx: x, lz: z };
    this.hash = courseHash(this.track);
    this.best = Store.getBest(this.hash);
    if (this.best.laps !== this.track.laps) this.best.bestRace = undefined;
    this.calib = Store.getCalibration();
    this.raceTime = 0; this.lapStart = 0; this.lapTimes = [];
    this.lapsDone = 0;
    this.cp = [false, false, false];
    this.splitStart = null;
    this.ghost = mode === 'race' ? Store.getGhost(this.hash) : null;
    this.ghostIdx = 0;
    this.rec = [];
    this.recT = 0;
    this.samples = { left: [], right: [] };
    this.countT = 0;
    this.lastBeep = 99;

    const xr = g.xrActive;
    if (mode === 'race') this.phase = xr ? 'calib-wait' : 'countdown';
    else this.phase = xr && !this.calib ? 'calib-wait' : 'run';
    if (this.phase === 'countdown') this.countT = C.CALIBRATE_SECONDS;
    if (this.phase === 'run') this.goFlash = 0;

    g.hud.setVisible(true);
    g.hud.setPrompt('', '');
    this.updateActionButton();
    g.audio.setMusic(true);
    g.audio.setMuffle(18000, 0.4);
    for (const t of [...this.trails, this.ghostTrail]) t.clear();
    // Arrival: materialize beam + shockwave.
    g.fx.beams.spawn(x, z, 'crystal', 0.8);
    g.fx.rings.spawn(x, 0.2, z, 1, 14, 0.7, 'crystal');
    ripple(x, z, 1.2, 'crystal');
    if (this.phase === 'countdown') g.audio.riser(C.CALIBRATE_SECONDS);
    this.placeRig();
  }

  stop() {
    this.active = false;
    this.tunnel = null;
    this.ghostMesh.visible = false;
    for (const t of [...this.trails, this.ghostTrail]) { t.clear(); t.update(0); }
    this.g.fx.fader.set(0, 0);
    this.g.hud.setPrompt('', '');
    this.g.hud.action.setVisible(false);
    this.g.audio.silenceEngines();
  }

  updateActionButton() {
    const a = this.g.hud.action;
    if (this.phase === 'calib-wait' && this.calib && this.g.xrActive) { a.setLabel('SKIP', 'SAVED CALIBRATION'); a.setVisible(true); }
    else if (this.phase === 'results') { a.setLabel('RESTART', 'SMASH'); a.setVisible(true); }
    else a.setVisible(false);
  }

  onAction() {
    if (this.phase === 'calib-wait' && this.calib) this.beginRun();
    else if (this.phase === 'countdown' && !this.g.xrActive) this.beginRun();
    else if (this.phase === 'results') this.g.restartRace();
  }

  beginRun() {
    const g = this.g, v = this.veh;
    this.phase = 'run';
    this.raceTime = 0; this.lapStart = 0;
    this.goFlash = 0.9;
    g.audio.beep(true);
    g.audio.drop();
    g.gateFlash = 1.5;
    ripple(v.x, v.z, 2, 'crystal');
    g.fx.rings.spawn(v.x, 0.2, v.z, 2, 40, 1.1, 'crystal');
    g.fx.rings.spawn(v.x, 0.25, v.z, 1, 22, 0.7, 'holo');
    g.fx.sparks.burst(v.x, 0.5, v.z, 60, 'crystal', 14, 1.4);
    this.updateActionButton();
    for (const h of this.g.input.hands) h.pulse(0.8, 120, true);
  }

  // ── Per frame ───────────────────────────────────────────

  update(dt, t) {
    if (!this.active) return;
    const g = this.g, inp = g.input, hud = g.hud;
    if (inp.hit('Space')) this.onAction();
    if (inp.hit('KeyR') && this.phase !== 'calib-wait') this.retrack();

    // Calibration / countdown phases.
    if (this.phase === 'calib-wait') {
      const both = inp.left.triggerDown && inp.right.triggerDown;
      hud.setPrompt('READY', this.calib
        ? 'HANDS RELAXED · HOLD BOTH TRIGGERS\nOR SMASH SKIP TO USE SAVED CALIBRATION'
        : 'HANDS RELAXED · HOLD BOTH TRIGGERS\nTO CALIBRATE', 'holo');
      if (both) {
        this.phase = this.mode === 'race' ? 'countdown' : 'calib';
        this.countT = this.mode === 'race' ? C.CALIBRATE_SECONDS : 1.5;
        this.samples = { left: [], right: [] };
        this.lastBeep = 99;
        this.updateActionButton();
        if (this.phase === 'countdown') g.audio.riser(C.CALIBRATE_SECONDS);
      }
    } else if (this.phase === 'countdown' || this.phase === 'calib') {
      this.countT -= dt;
      for (const h of inp.hands) if (h.connected && h.triggerDown) this.samples[h.side].push(h.elevation);
      if (this.phase === 'countdown') {
        const n = Math.ceil(this.countT);
        if (n !== this.lastBeep && n > 0) {
          this.lastBeep = n; g.audio.beep(false);
          for (const h of inp.hands) h.pulse(0.4, 60, true);
          g.gateFlash = 1;
          const gf = this.path.frameAt(this.track.gateS);
          ripple(gf.x, gf.z, 0.6, 'holo');
        }
        hud.setPrompt(String(Math.max(1, n)), g.xrActive ? 'CALIBRATING · HOLD STILL' : 'GET READY', 'holo');
      } else {
        hud.setPrompt('', 'CALIBRATING · HOLD STILL', 'holo');
      }
      if (this.countT <= 0) {
        if (g.xrActive && this.samples.left.length > 5 && this.samples.right.length > 5) {
          const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
          this.calib = { left: avg(this.samples.left), right: avg(this.samples.right) };
          Store.setCalibration(this.calib);
        }
        this.beginRun();
      }
    } else if (this.goFlash > 0) {
      this.goFlash -= dt;
      hud.setPrompt(this.goFlash > 0 ? 'GO!' : '', '', 'crystal');
    }

    // Thrust.
    let tL = 0, tR = 0;
    const running = this.phase === 'run' || this.phase === 'results';
    const leverD = { left: 0, right: 0 };
    if (g.xrActive) {
      for (const h of inp.hands) {
        if (!h.connected) continue;
        const d = this.calib ? this.calib[h.side] - h.elevation : 0;
        leverD[h.side] = d;
        const th = h.triggerDown && this.calib ? thrustFromDelta(d) : 0;
        if (h.side === 'left') tL = th; else tR = th;
      }
    } else {
      const k = inp.keyboardThrust();
      tL = k.l; tR = k.r;
      leverD.left = tL * C.MAX_TILT; leverD.right = tR * C.MAX_TILT;
    }
    if (!running || this.tunnel) { tL = 0; tR = 0; }

    // Jump: A / X (either hand) or Space. Holding it runs the downward hover jet.
    const v = this.veh;
    const jumpHit = g.xrActive ? inp.hands.some((hd) => hd.connected && hd.btnAPressed) : inp.hit('Space');
    this.jumpHeld = running && !this.tunnel && (g.xrActive ? inp.hands.some((hd) => hd.connected && hd.btnA) : inp.key('Space'));
    if (running && !this.tunnel && jumpHit && this.phase === 'run' && v.jump()) this.onJump();

    // Fixed-step simulation.
    const h = 1 / C.SIM_HZ;
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= h) {
      this.acc -= h;
      this.simStep(h, tL, tR);
    }
    this.fxCool = Math.max(0, this.fxCool - dt);
    if (this.landed) { this.onLand(this.landed.impact); this.landed = null; }
    if (v.falling && !this.tunnel && v.y < -C.FALL_CRASH_DEPTH) this.fallOut();

    if (this.tunnel) this.updateTunnel(dt);
    else this.updateProgress(dt);
    if (this.fadeIn > 0) {
      this.fadeIn = Math.max(0, this.fadeIn - dt);
      const k = this.fadeIn / C.FADE_IN;
      g.fx.fader.set(k, k * 0.5);
    }

    if (this.mode === 'race' && this.phase === 'run') {
      this.raceTime += dt;
      this.record(dt);
    }
    this.updateGhost();
    this.placeRig();
    this.updateTrails(t);
    g.hud.setGlow(Math.min(1, this.veh.speed / 45), this.veh.boost > 0 ? 1 : 0, Beat.level, t);

    // Feedback.
    const surf = this.mask.typeAt(this.veh.x, this.veh.z);
    const off = surf === M_OFF;
    if (running && !this.tunnel) {
      [[inp.left, tL], [inp.right, tR]].forEach(([hand, th]) => {
        const rumble = (Math.abs(th) > 0.02 ? 0.05 + 0.3 * Math.abs(th) : 0) + (off && !this.veh.air && this.veh.speed > 3 ? 0.2 : 0)
          + (this.veh.boost > 0 ? 0.3 : 0) + (this.veh.hovering ? 0.35 : 0);
        if (rumble > 0) hand.pulse(rumble, 50);
      });
    }
    g.audio.setEngines(tL, tR, this.veh.speed, running);
    hud.setFlames(tL, tR, t);
    hud.levers.left.set(leverD.left, tL, g.xrActive ? inp.left.triggerDown : tL !== 0, !g.xrActive || inp.left.connected);
    hud.levers.right.set(leverD.right, tR, g.xrActive ? inp.right.triggerDown : tR !== 0, !g.xrActive || inp.right.connected);
    for (const b of hud.buttons) b.update(dt, inp.hands, g.rig, t);
    if (inp.hit('KeyE')) g.eject();
    if (running && !this.tunnel) this.crystalWhoosh();

    if (this.phase === 'results') {
      // keep the results prompt up
    }
    hud.draw({
      modeLabel: this.mode === 'race' ? (this.phase === 'results' ? 'FINISHED' : 'RACE') : 'PRACTICE',
      lapLabel: this.mode === 'race' ? `LAP ${Math.min(this.lapsDone + 1, this.track.laps)}/${this.track.laps}` : '',
      speed: this.veh.speed,
      showClock: this.mode === 'race',
      total: this.raceTime,
      lap: this.phase === 'results' ? this.lapTimes[this.lapTimes.length - 1] : this.raceTime - this.lapStart,
      bestLap: this.best.bestLap, bestRace: this.best.bestRace, laps: this.track.laps,
      boost: Math.max(0, this.veh.boost / C.BOOST_TIME), beat: Beat.level,
    }, t);
  }

  simStep(h, tL, tR) {
    const v = this.veh;
    const surf = this.mask.typeAt(v.x, v.z);
    const land = v.step(h, tL, tR, surf === M_TRACK ? 'track' : surf === M_DROP ? 'drop' : 'off', this.jumpHeld);
    if (land && (!this.landed || land.impact > this.landed.impact)) this.landed = land;
    if (this.tunnel) {
      const k = Math.exp(-h / C.TUNNEL_DECAY_TAU);
      v.vx *= k; v.vz *= k; v.yawRate *= k;
      return;
    }
    this.collide();
  }

  // ── Collisions ──────────────────────────────────────────

  collide() {
    const v = this.veh, R = C.VEHICLE_RADIUS;
    if (v.falling) return; // over the edge: nothing left to hit
    // Crystals (circles at the base). A big enough hop clears the small ones.
    for (const c of this.track.crystals) {
      if (v.y > c.scale * 2.4) continue;
      const rr = R + c.scale * 0.9;
      const dx = v.x - c.x, dz = v.z - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 1e-3;
        const nx = dx / d, nz = dz / d;
        const preX = v.x, preZ = v.z;
        v.x = c.x + nx * rr; v.z = c.z + nz * rr;
        this.impact('crystal', nx, nz, preX, preZ);
        return;
      }
    }
    // Walls from the mask. Drops don't block any more: drive (or land) over one and you fall.
    let sx = 0, sz = 0, cnt = 0;
    for (const [cx, cz] of RING) {
      if (this.mask.typeAt(v.x + cx * R, v.z + cz * R) === M_WALL) { sx += cx; sz += cz; cnt++; }
    }
    if (!cnt) return;
    let nx = -sx, nz = -sz;
    let l = Math.hypot(nx, nz);
    if (l < 1e-3) { nx = -v.vx; nz = -v.vz; l = Math.hypot(nx, nz) || 1; }
    nx /= l; nz /= l;
    const preX = v.x, preZ = v.z;
    for (let k = 0; k < 60; k++) {
      let blocked = false;
      for (const [cx, cz] of RING) if (this.mask.typeAt(v.x + cx * R, v.z + cz * R) === M_WALL) { blocked = true; break; }
      if (!blocked) break;
      v.x += nx * 0.05; v.z += nz * 0.05;
    }
    this.impact('wall', nx, nz, preX, preZ);
  }

  impact(type, nx, nz, preX, preZ) {
    const v = this.veh, g = this.g;
    const vn = v.vx * nx + v.vz * nz;
    if (vn >= 0) return;
    const speed = v.speed;
    const inc = Math.asin(clamp(-vn / Math.max(speed, 1e-3), 0, 1)) / DEG;
    const R = C.VEHICLE_RADIUS;
    const cx = v.x - nx * R, cz = v.z - nz * R;
    const side = -(nx * v.rx + nz * v.rz) > 0 ? 'right' : 'left';
    const pan = side === 'right' ? 0.7 : -0.7;
    if (inc < C.GLANCE_ANGLE || speed < C.HEADON_MIN_SPEED) {
      const tx = v.vx - vn * nx, tz = v.vz - vn * nz;
      v.vx = tx * C.GLANCE_KEEP - nx * vn * C.RESTITUTION;
      v.vz = tz * C.GLANCE_KEEP - nz * vn * C.RESTITUTION;
      v.yawRate += (side === 'right' ? 1 : -1) * 0.5 * Math.min(1, speed / 30);
      if (this.fxCool <= 0 && -vn > 0.8) {
        this.fxCool = 0.15;
        const s = Math.min(1, -vn / 15 + 0.2);
        g.fx.sparks.burst(cx, 0.6, cz, 8 + Math.round(s * 20), type === 'crystal' ? 'crystal' : 'holo', 6 + s * 6);
        if (s > 0.35) { ripple(cx, cz, 0.5 * s, type === 'crystal' ? 'crystal' : 'holo'); g.fx.rings.spawn(cx, 0.3, cz, 0.5, 5 + s * 6, 0.4, 'holo'); }
        g.audio.impact(s, pan);
        const hand = side === 'right' ? g.input.right : g.input.left;
        const other = side === 'right' ? g.input.left : g.input.right;
        hand.pulse(0.5 + s * 0.5, 80, true);
        other.pulse(0.2 * s, 60, true);
      }
    } else {
      // Head-on: quantum tunnelling. Slide on into the obstacle while the world fades.
      v.x = preX; v.z = preZ;
      this.tunnel = { t: 0, crashS: this.prog.s };
      g.fx.sparks.burst(cx, 0.8, cz, 40, 'crystal', 12);
      g.audio.tunnel();
      g.audio.muffleSweep();
      ripple(cx, cz, 1.4, 'crystal');
      g.fx.rings.spawn(cx, 0.4, cz, 1, 18, 0.6, 'crystal');
      for (const hnd of g.input.hands) hnd.pulse(1, 300, true);
      g.hud.message('QUANTUM TUNNELLING', 1.2, g.time);
    }
  }

  onJump() {
    const v = this.veh, g = this.g;
    g.audio.whoosh(0);
    g.audio.retrack();
    g.fx.rings.spawn(v.x, 0.15, v.z, 1, 10, 0.4, 'holo');
    g.fx.sparks.burst(v.x, 0.2, v.z, 24, 'holo', 6, 0.6, 3);
    ripple(v.x, v.z, 0.6, 'holo');
    for (const h of g.input.hands) h.pulse(0.6, 70, true);
  }

  onLand(impact) {
    const v = this.veh, g = this.g;
    const s = Math.min(1, impact / 12);
    g.audio.impact(0.25 + s * 0.6, 0);
    g.fx.rings.spawn(v.x, 0.15, v.z, 1, 8 + s * 10, 0.45, 'crystal');
    g.fx.sparks.burst(v.x, 0.3, v.z, 12 + Math.round(s * 30), 'crystal', 6 + s * 6, 0.7, 3);
    if (s > 0.3) ripple(v.x, v.z, 0.5 + s, 'crystal');
    for (const h of g.input.hands) h.pulse(0.4 + s * 0.6, 90, true);
  }

  /** Fell FALL_CRASH_DEPTH below the ledge: crash out like a head-on hit. */
  fallOut() {
    const g = this.g, v = this.veh;
    this.tunnel = { t: 0, crashS: this.prog.s };
    g.audio.tunnel();
    g.audio.muffleSweep();
    g.fx.sparks.burst(v.x, v.y, v.z, 40, 'fog', 10);
    for (const h of g.input.hands) h.pulse(1, 300, true);
    g.hud.message('LOST TO THE ABYSS', 1.2, g.time);
  }

  updateTunnel(dt) {
    const T = this.tunnel;
    T.t += dt;
    const k = T.t / C.FADE_OUT;
    this.g.fx.fader.set(Math.pow(smoothstep(0, 1, k), 1.3), Math.min(1, k * 2) * (1 - k * 0.6));
    if (T.t >= C.FADE_OUT) this.retrack(T.crashS);
  }

  retrack(fromS = this.prog.s) {
    const path = this.path;
    let s = fromS - C.RETRACK_BACKOFF / path.length;
    let f = path.frameAt(s);
    for (let k = 0; k < 15; k++) {
      f = path.frameAt(s);
      let clear = true;
      for (const c of this.track.crystals) {
        const rr = C.VEHICLE_RADIUS + c.scale * 0.9 + 0.5;
        if ((f.x - c.x) ** 2 + (f.z - c.z) ** 2 < rr * rr) { clear = false; break; }
      }
      if (clear) break;
      s -= 4 / path.length;
    }
    this.veh.reset(f.x, f.z, headingFromDir(f.tx, f.tz));
    this.prog.r += wrapHalf(s - this.prog.s);
    this.prog.s = ((s % 1) + 1) % 1;
    this.prog.i = f.i;
    this.prog.lx = f.x; this.prog.lz = f.z;
    this.tunnel = null;
    this.fadeIn = C.FADE_IN;
    this.g.audio.retrack();
    this.near.clear();
    for (const t of this.trails) t.clear();
    this.g.fx.beams.spawn(f.x, f.z, 'crystal', 0.9);
    this.g.fx.rings.spawn(f.x, 0.2, f.z, 1, 12, 0.6, 'crystal');
    this.g.fx.sparks.burst(f.x, 0.3, f.z, 30, 'crystal', 5, 0.6, 6);
    ripple(f.x, f.z, 1, 'crystal');
  }

  // ── Progress + laps ─────────────────────────────────────

  updateProgress() {
    const v = this.veh, P = this.prog;
    const moved = Math.hypot(v.x - P.lx, v.z - P.lz);
    P.lx = v.x; P.lz = v.z;
    const nr = this.path.nearest(v.x, v.z, P.i, moved * 2.5 + 10);
    const prevS = P.s, prevR = P.r;
    P.r += wrapHalf(nr.s - P.s);
    P.s = nr.s; P.i = nr.i; P.lat = nr.dist; P.hw = nr.hw;
    const okLat = P.lat <= P.hw + C.CHECKPOINT_SLACK;

    if (this.mode === 'race' && this.phase === 'run') {
      const L = this.lapsDone;
      CHECKS.forEach((c, ci) => {
        const th = L + c;
        if (prevR < th && P.r >= th) {
          if (okLat) this.cp[ci] = true;
          else this.g.hud.message('CHECKPOINT MISSED', 1.6, this.g.time);
        }
      });
      if (prevR < L + 1 && P.r >= L + 1) {
        if (this.cp.every(Boolean) && okLat) this.completeLap();
        else {
          this.g.hud.message('LAP INVALID · MISSED CHECKPOINT', 2, this.g.time);
          this.g.audio.error();
          P.r -= 1;
          this.cp = [false, false, false];
        }
      }
    } else if (this.mode === 'practice' && this.phase === 'run') {
      if (Math.floor(prevR) < Math.floor(P.r) && okLat) {
        const now = this.g.time;
        if (this.splitStart != null) this.g.hud.message(`LAP ${formatTime(now - this.splitStart)} · UNOFFICIAL`, 2.5, now);
        this.splitStart = now;
      }
    }

    // Boost pads.
    for (const b of this.track.boosts) {
      const d1 = wrapHalf(prevS - b.s), d2 = wrapHalf(P.s - b.s);
      if (d1 < 0 && d2 >= 0 && d2 - d1 < 0.05 && P.lat < P.hw + 2) this.hitBoost();
    }
  }

  hitBoost() {
    const v = this.veh, g = this.g;
    v.boost = C.BOOST_TIME;
    v.vx += v.fx * C.BOOST_KICK; v.vz += v.fz * C.BOOST_KICK;
    g.audio.boost();
    g.fx.sparks.burst(v.x, 0.4, v.z, 40, 'holo', 12);
    g.fx.rings.spawn(v.x, 0.2, v.z, 2, 26, 0.6, 'holo');
    g.fx.rings.spawn(v.x, 0.25, v.z, 1, 14, 0.45, 'crystal');
    ripple(v.x, v.z, 1.3, 'holo');
    for (const h of g.input.hands) h.pulse(0.9, 200, true);
  }

  completeLap() {
    const g = this.g;
    const lapTime = this.raceTime - this.lapStart;
    this.lapStart = this.raceTime;
    this.lapTimes.push(lapTime);
    this.lapsDone++;
    this.cp = [false, false, false];
    let msg = `LAP ${formatTime(lapTime)}`;
    if (this.best.bestLap == null || lapTime < this.best.bestLap) {
      this.best.bestLap = lapTime;
      Store.setBest(this.hash, { ...this.best, laps: this.track.laps });
      this.rec.push([lapTime, this.veh.x, this.veh.z, this.veh.heading]);
      Store.setGhost(this.hash, { lap: lapTime, pts: this.rec.map((p) => p.map((x) => Math.round(x * 100) / 100)) });
      this.ghost = Store.getGhost(this.hash);
      msg = `BEST LAP ${formatTime(lapTime)}`;
    }
    this.rec = []; this.recT = 0; this.ghostIdx = 0;
    g.hud.message(msg, 2.2, g.time);
    g.audio.lap();
    this.fireworks(1);
    for (const h of g.input.hands) h.pulse(0.7, 100, true);
    if (this.lapsDone >= this.track.laps) this.finish();
  }

  finish() {
    const g = this.g;
    this.phase = 'results';
    const total = this.raceTime;
    let record = false;
    if (this.best.bestRace == null || total < this.best.bestRace) { this.best.bestRace = total; record = true; }
    Store.setBest(this.hash, { ...this.best, laps: this.track.laps });
    const fastest = Math.min(...this.lapTimes);
    g.hud.setPrompt('FINISH',
      `TIME ${formatTime(total)} · FASTEST LAP ${formatTime(fastest)}\n` +
      (record ? `NEW ${this.track.laps}-LAP RECORD!` : `RECORD ${formatTime(this.best.bestRace)}`) + ' · SMASH RESTART OR EJECT', 'crystal');
    record ? g.audio.record() : g.audio.lap();
    if (record) { g.audio.drop(); this.fireworks(3); setTimeout(() => this.fireworks(2), 500); }
    else this.fireworks(2);
    this.updateActionButton();
  }

  /** Fireworks off the gate pillars + a gate flash + a shockwave from the line. */
  fireworks(power = 1) {
    const g = this.g;
    const f = this.path.frameAt(this.track.gateS);
    const off = Math.max(f.we, 8) / 2 + 1.2;
    const roles = ['holo', 'crystal', 'fog'];
    for (const s of [-1, 1]) {
      const x = f.x + f.nx * off * s, z = f.z + f.nz * off * s;
      for (let k = 0; k < power + 1; k++) g.fx.sparks.burst(x, 7.5, z, 40 + power * 15, roles[(k + (s > 0 ? 1 : 0)) % 3], 10 + power * 3, 1.1, 8 + power * 2);
    }
    g.gateFlash = 1.5;
    ripple(f.x, f.z, 1.2 + power * 0.3, 'holo');
    g.fx.rings.spawn(f.x, 0.3, f.z, 2, 30 + power * 10, 0.9, 'holo');
    g.audio.sparkle();
  }

  // ── Ghost ───────────────────────────────────────────────

  record(dt) {
    this.recT -= dt;
    if (this.recT > 0) return;
    this.recT = 0.05;
    this.rec.push([this.raceTime - this.lapStart, this.veh.x, this.veh.z, this.veh.heading, Math.round(this.veh.y * 10) / 10]);
  }

  updateGhost() {
    const gh = this.ghost, m = this.ghostMesh;
    if (!gh || this.mode !== 'race' || this.phase !== 'run' || !gh.pts || gh.pts.length < 2) { m.visible = false; return; }
    const gt = this.raceTime - this.lapStart;
    const P = gh.pts;
    if (gt > gh.lap) { m.visible = false; return; }
    while (this.ghostIdx < P.length - 2 && P[this.ghostIdx + 1][0] < gt) this.ghostIdx++;
    while (this.ghostIdx > 0 && P[this.ghostIdx][0] > gt) this.ghostIdx--;
    const a = P[this.ghostIdx], b = P[this.ghostIdx + 1];
    const f = clamp((gt - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1);
    let dh = b[3] - a[3];
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    const ay = a[4] || 0, by = b[4] || 0; // older ghosts have no height
    m.position.set(a[1] + (b[1] - a[1]) * f, ay + (by - ay) * f, a[2] + (b[2] - a[2]) * f);
    m.rotation.y = a[3] + dh * f;
    m.visible = true;
  }

  updateTrails(t) {
    const v = this.veh;
    const k = this.tunnel ? 0 : Math.min(1.3, 0.15 + v.speed / 40 + (v.boost > 0 ? 0.4 : 0));
    const hgt = 0.35 + Math.min(1, v.speed / 45) * 0.9;
    [-1, 1].forEach((side, i) => {
      const x = v.x + v.rx * side * 1.05 - v.fx * 1.8, z = v.z + v.rz * side * 1.05 - v.fz * 1.8;
      this.trails[i].push(x, z, 0.12 + v.y, 0.12 + v.y + hgt, k, t);
      this.trails[i].update(t);
    });
    if (this.ghostMesh.visible) this.ghostTrail.push(this.ghostMesh.position.x, this.ghostMesh.position.z, 0.3, 1.4, 0.8, t);
    this.ghostTrail.update(t);
  }

  // ── Misc ────────────────────────────────────────────────

  crystalWhoosh() {
    const v = this.veh;
    if (v.speed < 12) { this.near.clear(); return; }
    const cr = this.track.crystals;
    for (let i = 0; i < cr.length; i++) {
      const c = cr[i];
      const dx = c.x - v.x, dz = c.z - v.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 81) {
        if (!this.near.has(i)) {
          this.near.add(i);
          this.g.audio.whoosh(Math.sign(dx * v.rx + dz * v.rz) * 0.8);
        }
      } else if (d2 > 196) this.near.delete(i);
    }
  }

  placeRig() {
    const r = this.g.rig;
    r.position.set(this.veh.x, C.EYE_HEIGHT + this.veh.y, this.veh.z);
    r.rotation.set(0, this.veh.heading, 0);
  }
}
