// Twin-jet hovercraft. Steering is 2D on (x, z); forward is -Z at heading 0.
// Each jet pushes along its own thrust direction (a vector, so v2 can angle
// them down/sideways). Differential thrust = yaw torque.
// Height (y, vy) only matters for jumps, the hover jet and falling off ledges.
// In the air there's almost no grip, so momentum carries on while you turn;
// on landing the velocity snaps to wherever the nose points.

import { C } from './config.js';
import { smoothstep } from './util.js';

export class Vehicle {
  constructor() {
    this.jets = [
      { side: -1, dir: [0, 0, -1] }, // left
      { side: 1, dir: [0, 0, -1] },  // right
    ];
    this.reset(0, 0, 0);
  }

  reset(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading;
    this.vx = 0; this.vz = 0; this.yawRate = 0;
    this.boost = 0;
    this.tL = 0; this.tR = 0;
    this.y = 0; this.vy = 0;
    this.air = false;      // off the ground (jumping, hovering or falling)
    this.falling = false;  // committed: below the ledge, crash pending
    this.hover = C.HOVER_TIME; // seconds of hover jet left
    this.hovering = false;
  }

  /** Pop off the ground. Returns false if already airborne. */
  jump() {
    if (this.air) return false;
    this.air = true;
    this.vy = C.JUMP_SPEED;
    return true;
  }

  get fx() { return -Math.sin(this.heading); }
  get fz() { return -Math.cos(this.heading); }
  get rx() { return Math.cos(this.heading); }
  get rz() { return -Math.sin(this.heading); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get forwardSpeed() { return this.vx * this.fx + this.vz * this.fz; }

  /**
   * One fixed step. surface (what's under the centre): 'track' | 'off' | 'drop'.
   * hold: jump button held (runs the hover jet). Returns { impact } (downward
   * speed, m/s) on touchdown, else null.
   */
  step(dt, tL, tR, surface, hold = false) {
    this.tL = tL; this.tR = tR;
    const air = this.air;
    const off = surface === 'off' && !air;
    let force = C.JET_FORCE * (off ? C.JET_OFFROAD_MULT : 1) * (air ? C.AIR_THRUST_MULT : 1);
    if (this.boost > 0) { force *= C.BOOST_MULT; this.boost -= dt; }
    const fx = this.fx, fz = this.fz, rx = this.rx, rz = this.rz;

    // Thrust (v1 jets point straight along forward; the dir vector keeps v2 open).
    let ax = 0, az = 0;
    for (const [jet, t] of [[this.jets[0], tL], [this.jets[1], tR]]) {
      const df = -jet.dir[2], dr = jet.dir[0];
      ax += (fx * df + rx * dr) * t * force;
      az += (fz * df + rz * dr) * t * force;
    }
    this.vx += ax * dt; this.vz += az * dt;

    // Torque: right jet forward + left idle → turn left (positive heading).
    this.yawRate += (tR - tL) * C.YAW_TORQUE * dt;
    this.yawRate *= Math.exp(-C.ANG_DRAG * dt);
    this.heading += this.yawRate * dt;

    // Grip + drag in the vehicle frame.
    let vf = this.vx * fx + this.vz * fz;
    let vs = this.vx * rx + this.vz * rz;
    vs *= Math.exp(-(air ? C.GRIP_AIR : off ? C.GRIP_OFFROAD : C.GRIP_TRACK) * dt);
    const dm = air ? C.AIR_DRAG_MULT : off ? C.DRAG_OFFROAD_MULT : 1;
    vf -= (C.LIN_DRAG * vf + C.QUAD_DRAG * vf * Math.abs(vf)) * dm * dt;
    vs -= (C.LIN_DRAG * vs + C.QUAD_DRAG * vs * Math.abs(vs)) * dm * dt;
    this.vx = fx * vf + rx * vs;
    this.vz = fz * vf + rz * vs;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    return this.stepVertical(dt, surface, hold);
  }

  stepVertical(dt, surface, hold) {
    this.hovering = false;
    if (!this.air) {
      this.hover = Math.min(C.HOVER_TIME, this.hover + dt * C.HOVER_RECHARGE);
      if (surface === 'drop') { this.air = true; this.falling = true; this.vy = 0; } // drove off the ledge
      return null;
    }
    let ay = -C.GRAVITY;
    if (hold && this.hover > 0 && !this.falling) {
      // Downward jet: cancels gravity below HOVER_HEIGHT, fades out above it.
      this.hovering = true;
      this.hover -= dt;
      ay += C.GRAVITY * (1 - smoothstep(C.HOVER_HEIGHT - 0.6, C.HOVER_HEIGHT + 0.4, this.y));
      this.vy *= Math.exp(-2.5 * dt);
    }
    this.vy += ay * dt;
    this.y += this.vy * dt;
    if (this.y > 0 || this.falling) return null;
    if (surface === 'drop') { this.falling = true; return null; } // came down over the abyss
    // Touchdown: back to ground physics, velocity snaps to the nose.
    const impact = -this.vy;
    this.y = 0; this.vy = 0; this.air = false;
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 0.5) {
      const vf = this.vx * this.fx + this.vz * this.fz;
      const dir = vf < 0 ? -1 : 1;
      const keep = C.LAND_KEEP_MIN + (1 - C.LAND_KEEP_MIN) * Math.abs(vf) / sp;
      this.vx = this.fx * dir * sp * keep;
      this.vz = this.fz * dir * sp * keep;
    }
    return { impact };
  }
}
