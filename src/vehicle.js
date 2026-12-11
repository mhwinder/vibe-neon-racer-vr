// Twin-jet hovercraft. Pure 2D on (x, z). Forward is -Z at heading 0.
// Each jet pushes along its own thrust direction (a vector, so v2 can angle
// them down/sideways). Differential thrust = yaw torque.

import { C } from './config.js';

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
  }

  get fx() { return -Math.sin(this.heading); }
  get fz() { return -Math.cos(this.heading); }
  get rx() { return Math.cos(this.heading); }
  get rz() { return -Math.sin(this.heading); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get forwardSpeed() { return this.vx * this.fx + this.vz * this.fz; }

  /** One fixed step. surface: 'track' | 'off'. */
  step(dt, tL, tR, surface) {
    this.tL = tL; this.tR = tR;
    const off = surface === 'off';
    let force = C.JET_FORCE * (off ? C.JET_OFFROAD_MULT : 1);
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
    vs *= Math.exp(-(off ? C.GRIP_OFFROAD : C.GRIP_TRACK) * dt);
    const dm = off ? C.DRAG_OFFROAD_MULT : 1;
    vf -= (C.LIN_DRAG * vf + C.QUAD_DRAG * vf * Math.abs(vf)) * dm * dt;
    vs -= (C.LIN_DRAG * vs + C.QUAD_DRAG * vs * Math.abs(vs)) * dm * dt;
    this.vx = fx * vf + rx * vs;
    this.vz = fz * vf + rz * vs;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
  }
}
