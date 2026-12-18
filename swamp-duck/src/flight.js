// Duck flight: an arcade glider with flapping.
//
//   - Lift holds you up in proportion to airspeed² (full at FLY.cruise with wings spread),
//     so slow down and you sink; dive and you speed up; pull up and you trade speed for height.
//   - Your velocity swings round toward where the duck points (pitch from your wrists or the
//     stick, heading from banking), which is what makes it steer like a bird, not a balloon.
//   - Flaps (fast downstrokes of your hands) push forward and up.
//   - Tucked wings (hands close together) cut lift and drag: a fast dive.
//   - The water is a floor you float on: buoyancy, drag and stick paddling. Flap to take off.
//
// The horizon never rolls (that's the quickest way to feel sick in VR): banking turns you.
import * as THREE from 'three';
import { FLY } from './config.js';
import { clamp, smoothstep } from './noise.js';

const UP = new THREE.Vector3(0, 1, 0);
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3();

export class Duck {
  constructor() {
    this.pos = new THREE.Vector3(0, FLY.startHeight, 0);
    this.vel = new THREE.Vector3(0, 0, -FLY.startSpeed);
    this.yaw = 0;          // heading; 0 = looking down -z
    this.pitch = 0;        // nose angle
    this.bank = 0;         // for the chase-view duck only
    this.onWater = false;
    this.events = [];      // 'splash', 'takeoff'
    this.canopy = 0;
    this.airTime = 0;
  }

  forward(out = _f) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  speed() { return this.vel.length(); }

  /**
   * ctl: { bank -1..1 (+ = turn right), pitch -1..1 (+ = up), spread 0..1, flap (m/s of
   * downstroke beyond the threshold), paddle -1..1 }
   */
  step(dt, ctl, world) {
    const g = FLY.g, v = this.vel;
    const water = this.pos.y < FLY.eye + 0.2;
    const V = v.length();

    // attitude
    let pt = clamp(ctl.pitch, -1, 1) * FLY.pitchMax;
    if (water) pt = Math.max(0, pt);
    this.pitch += (pt - this.pitch) * Math.min(1, FLY.pitchRate * dt);
    const turnK = water ? 0.9 : clamp(V / 8, 0.35, 1);
    const yawRate = -clamp(ctl.bank, -1, 1) * FLY.turnRate * turnK;
    this.yaw += yawRate * dt;
    this.bank += (clamp(ctl.bank, -1, 1) * 0.7 - this.bank) * Math.min(1, 4 * dt);
    this.yawRate = yawRate;
    const f = this.forward();
    const spread = clamp(ctl.spread, 0, 1);

    // velocity swings toward the nose (needs airflow)
    if (V > 0.5) {
      const k = FLY.align * clamp(V / 6, 0, 1) * (0.4 + 0.6 * spread);
      _d.copy(v).multiplyScalar(1 / V).lerp(f, 1 - Math.exp(-k * dt)).normalize();
      if (water && _d.y < 0) { _d.y = 0; _d.normalize(); }
      v.copy(_d).multiplyScalar(V);
    }
    v.y -= g * dt;
    if (V > 0.5) {
      const vh = _t.copy(v).normalize();
      // lift, at right angles to the velocity, in the vertical plane (from full airspeed, so a
      // banked turn doesn't cost much height)
      const Vf = v.length();
      _u.copy(UP).addScaledVector(vh, -vh.y);
      if (_u.lengthSq() > 1e-6) {
        _u.normalize();
        const ceil = smoothstep(FLY.ceiling + 120, FLY.ceiling, this.pos.y);
        const lift = Math.min(FLY.maxLift * g, g * (Vf / FLY.cruise) ** 2 * (0.35 + 0.65 * spread)) * ceil;
        v.addScaledVector(_u, lift * dt);
      }
      // drag
      const Vn = v.length();
      v.addScaledVector(vh, -(FLY.dragBase + FLY.dragSpread * spread) * Vn * Vn * dt);
    }
    // flapping
    // flapping: stronger at low airspeed (a bird's power stroke), and off the water a flap is
    // mostly a jump straight up, the way dabbling ducks spring into the air
    if (ctl.flap > 0) {
      const slow = 1 + FLY.flapSlowBoost * (1 - clamp(V / FLY.cruise, 0, 1));
      const up = water ? FLY.flapUpWater : FLY.flapUp;
      _d.set(f.x, 0, f.z).normalize().multiplyScalar(1 - up).addScaledVector(UP, up);
      v.addScaledVector(_d, FLY.flapThrust * slow * (water ? FLY.flapWaterBoost : 1) * ctl.flap * dt);
    }
    // brushing through a treetop slows you down
    this.canopy = world ? world.canopyDepth(this.pos) : 0;
    if (this.canopy > 0) v.multiplyScalar(Math.exp(-2.5 * this.canopy * dt));

    // the water
    const wasWater = this.onWater;
    if (this.pos.y < FLY.eye + 0.05) {
      const depth = FLY.eye - this.pos.y;
      if (depth > 0) v.y += (depth * 60 - v.y * 8) * dt;
      const k = Math.exp(-FLY.waterDrag * dt);
      v.x *= k; v.z *= k;
      if (ctl.paddle) {
        _d.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const along = v.x * _d.x + v.z * _d.z;
        if (along * Math.sign(ctl.paddle) < FLY.paddleMax) v.addScaledVector(_d, FLY.paddle * ctl.paddle * dt);
      }
    }
    if (V > 60) v.multiplyScalar(60 / V);
    this.pos.addScaledVector(v, dt);
    if (this.pos.y < 0.08) { this.pos.y = 0.08; if (v.y < 0) v.y = 0; }

    this.onWater = this.pos.y < FLY.eye + 0.15 && Math.abs(v.y) < 3;
    if (!wasWater && this.pos.y < FLY.eye + 0.1 && this.airTime > 0.3) {
      this.events.push({ type: 'splash', strength: clamp(V / 20, 0.15, 1) });
      this.airTime = 0;
    }
    if (this.pos.y > FLY.eye + 0.6) {
      if (wasWater && this.airTime === 0) this.events.push({ type: 'takeoff' });
      this.airTime += dt;
    }
  }
}

// ── Pilot: turns your arms (or keys) into flight intent ─────────────────────────
// Everything is measured in the body frame: rig-local, rotated so -z is the way you faced when
// you last recentred, relative to your head.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _h = new THREE.Vector3(), _q = new THREE.Quaternion();

export class Pilot {
  constructor() {
    this.bodyYaw = 0;
    this.prev = { left: null, right: null };
    this.vy = { left: 0, right: 0 };
    this.pitchS = 0;
    this.flap = 0;
    this.stroke = false;      // true during a flap stroke (for sounds and haptics)
    this.strokeStart = false;
    this.armsSeen = 0;
    this.keyFlap = 0;
    this.peak = 0;          // strongest flap since the last stroke (for the stats readout)
    this.lastStroke = 0;
    this.out = { bank: 0, pitch: 0, spread: 1, flap: 0, paddle: 0, tuck: 0, armsActive: false };
    this.handsBody = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  }

  toBody(v, head) {
    v.sub(head);
    const c = Math.cos(-this.bodyYaw), s = Math.sin(-this.bodyYaw);
    const x = v.x * c + v.z * s, z = -v.x * s + v.z * c;
    v.x = x; v.z = z;
    return v;
  }

  update(dt, input, head, xr) {
    const o = this.out;
    o.bank = 0; o.pitch = 0; o.spread = 1; o.flap = 0; o.paddle = 0; o.tuck = 0; o.armsActive = false;
    const L = input.left, R = input.right;
    let flap = 0;
    if (xr && L.connected && R.connected) {
      const lp = this.toBody(_a.copy(L.pos), head), rp = this.toBody(_b.copy(R.pos), head);
      this.handsBody.left.copy(lp); this.handsBody.right.copy(rp);
      const width = Math.abs(lp.x - rp.x);
      // banking: the lower wing turns you that way
      const bank = clamp((lp.y - rp.y) / 0.45, -1, 1);
      // spread: hands 1.2 m apart = full spread, together = tucked
      o.spread = clamp((width - 0.35) / 0.8, 0, 1);
      o.armsActive = width > 0.5;
      o.bank = o.armsActive ? Math.sign(bank) * Math.max(0, Math.abs(bank) - 0.08) / 0.92 : 0;
      // pitch: tilt both controllers' noses up or down (like the leading edge of a wing)
      const el = side => {
        const h = side === 'left' ? L : R;
        _h.copy(h.dir);
        return Math.asin(clamp(_h.y, -1, 1));
      };
      const elev = (el('left') + el('right')) / 2;
      const deg = elev * 180 / Math.PI;
      const pitchIn = Math.sign(deg) * Math.max(0, Math.abs(deg) - 8) / 32;
      this.pitchS += (clamp(pitchIn, -1, 1) - this.pitchS) * Math.min(1, dt / 0.25);
      o.pitch = this.pitchS;
      // flapping: downward hand speed in the room (not relative to the head: people dip their
      // head and body as they flap, and that's part of the stroke), both hands. Measured over
      // real elapsed time (the frame dt is clamped), and capped so a tracking glitch can't
      // launch you. FLY.armGain makes a comfortable flap worth about one trigger stroke.
      const now = performance.now(), rdt = this.lastT ? (now - this.lastT) / 1000 : 0;
      this.lastT = now;
      for (const [side, p] of [['left', L.pos], ['right', R.pos]]) {
        const prev = this.prev[side];
        if (prev && rdt > 0.001 && rdt < 0.25) {
          const vy = (p.y - prev.y) / rdt;
          this.vy[side] += (vy - this.vy[side]) * Math.min(1, rdt / 0.04);
        }
        this.prev[side] = (this.prev[side] || new THREE.Vector3()).copy(p);
      }
      const dl = clamp(-this.vy.left - FLY.flapMin, 0, 4.5), dr = clamp(-this.vy.right - FLY.flapMin, 0, 4.5);
      flap = (dl + dr) / 2 * FLY.armGain;
      // one-armed flapping helps a little and slews you round
      o.bank += clamp((dr - dl) * 0.15, -0.3, 0.3);
      if (flap > this.peak) this.peak = flap;
    } else {
      this.prev.left = this.prev.right = null;
      this.lastT = 0;
    }
    // thumbsticks (VR) or keys (desktop) add to (or stand in for) the arms
    const sx = L.thumbX + R.thumbX, sy = L.thumbY;
    let kb = 0, kp = 0;
    if (input.key('KeyA') || input.key('ArrowLeft')) kb -= 1;
    if (input.key('KeyD') || input.key('ArrowRight')) kb += 1;
    if (input.key('KeyW') || input.key('ArrowUp')) kp -= 1;
    if (input.key('KeyS') || input.key('ArrowDown')) kp += 1;
    o.bank = clamp(o.bank + sx + kb, -1, 1);
    // stick / W-S: aircraft style, push forward to dive
    if (sy || kp) o.pitch = clamp(o.pitch - sy - kp, -1, 1);
    o.paddle = clamp(-R.thumbY + (input.key('KeyW') ? 1 : 0) - (input.key('KeyS') ? 0.5 : 0), -1, 1);
    // triggers or Space: a canned flap stroke
    if (input.keyPressed('Space') || L.triggerPressed || R.triggerPressed) this.keyFlap = 0.25;
    if (this.keyFlap > 0) {
      this.keyFlap -= dt;
      flap = Math.max(flap, 2.4);
      if (this.keyFlap <= 0 && (input.key('Space') || L.trigger > 0.6 || R.trigger > 0.6)) this.keyFlap = -0.35; // rest, then repeat
    } else if (this.keyFlap < 0) {
      this.keyFlap += dt;
      if (this.keyFlap >= 0) this.keyFlap = (input.key('Space') || L.trigger > 0.6 || R.trigger > 0.6) ? 0.25 : 0;
    }
    // grips or Shift: tuck the wings
    const tuck = Math.max(L.squeeze, R.squeeze, input.key('ShiftLeft') || input.key('ShiftRight') ? 1 : 0);
    if (tuck > 0.5) o.spread = Math.min(o.spread, 0.05);
    o.tuck = tuck;
    o.flap = flap;
    // a stroke starts on a strong downstroke and ends once the hands come back up (or the key
    // stroke ends), so each flap makes one whump
    this.strokeStart = flap > 0.6 && !this.stroke;
    if (this.strokeStart) { this.lastStroke = this.peak; this.peak = 0; }
    if (flap > 0.6) this.stroke = true;
    else if (this.stroke && flap < 0.15 && (this.keyFlap < 0 || (this.vy.left > 0.2 && this.vy.right > 0.2) || !(xr && L.connected))) this.stroke = false;
    this.flap = flap;
    return o;
  }
}
