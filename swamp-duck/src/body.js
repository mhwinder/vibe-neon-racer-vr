// Your body: in VR, a wing from each shoulder out past each controller, tilting with your
// wrist (that's your pitch control, so you can see it). On a desktop, a little mallard for the
// chase view.
import * as THREE from 'three';
import { makeDuckGeoms } from './geoms.js';
import { makeDuckMaterial } from './materials.js';

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();

export class Wings {
  constructor(rig) {
    const g = makeDuckGeoms(), mat = makeDuckMaterial();
    this.left = new THREE.Mesh(g.wing, mat);
    this.right = new THREE.Mesh(g.wing, mat);
    for (const w of [this.left, this.right]) { w.matrixAutoUpdate = false; w.frustumCulled = false; w.visible = false; rig.add(w); }
  }

  /** head: rig-local head position; bodyYaw: the body frame; hands: Input hands. */
  update(head, bodyYaw, input, show) {
    const c = Math.cos(bodyYaw), s = Math.sin(bodyYaw);
    const fwd = new THREE.Vector3(-s, 0, -c), right = new THREE.Vector3(c, 0, -s);
    for (const [w, h, side] of [[this.left, input.left, -1], [this.right, input.right, 1]]) {
      w.visible = show && h.connected;
      if (!w.visible) continue;
      // from the shoulder to the hand; the wing starts at the "elbow" so it stays out of your face
      _s.copy(head).addScaledVector(right, side * 0.17).add(new THREE.Vector3(0, -0.3, 0)).addScaledVector(fwd, 0.02);
      _x.copy(h.pos).sub(_s);
      _s.addScaledVector(_x, 0.35);
      const len = Math.max(0.15, _x.length() * 0.65) * 1.6;
      _x.normalize();
      // the wing's leading edge follows the controller's pointing direction
      _z.copy(h.dir).addScaledVector(_x, -h.dir.dot(_x));
      if (_z.lengthSq() < 1e-4) _z.copy(fwd);
      _z.normalize();
      _y.crossVectors(_z, _x);
      if (_y.y < 0) _y.negate();
      _m.makeBasis(_x.clone().multiplyScalar(len), _y.clone().multiplyScalar(len), _z.clone().multiplyScalar(len));
      _m.setPosition(_s);
      w.matrix.copy(_m);
    }
  }
}

export class DuckModel {
  constructor(scene) {
    const g = makeDuckGeoms(), mat = makeDuckMaterial();
    this.group = new THREE.Group();
    this.body = new THREE.Mesh(g.body, mat);
    this.group.add(this.body);
    this.wl = new THREE.Mesh(g.wing, mat); this.wr = new THREE.Mesh(g.wing, mat);
    this.wl.scale.set(-0.55, 0.55, 0.55); this.wr.scale.set(0.55, 0.55, 0.55);
    this.wl.position.set(-0.1, 0.07, 0.05); this.wr.position.set(0.1, 0.07, 0.05);
    this.group.add(this.wl, this.wr);
    this.group.scale.setScalar(1.6);
    this.phase = 0;
    scene.add(this.group);
  }

  update(dt, duck, pilot, visible) {
    this.group.visible = visible;
    if (!visible) return;
    this.group.position.copy(duck.pos).y -= duck.onWater ? 0.32 : 0.15;
    this.group.rotation.set(duck.onWater ? 0 : -duck.pitch * 0.6, duck.yaw + Math.PI, 0, 'YXZ');
    this.group.rotateZ(duck.onWater ? 0 : duck.bank);
    let flapA;
    if (pilot.flap > 0.3) { this.phase += dt * 14; flapA = Math.sin(this.phase) * 0.9; }
    else if (duck.onWater) flapA = 0.2;                         // folded back along the body
    else flapA = pilot.out.spread < 0.3 ? 0.9 : 0.05;           // tucked, or gliding flat
    this.wl.rotation.z = flapA; this.wr.rotation.z = -flapA;
    const fold = duck.onWater && pilot.flap <= 0.3 ? 1.45 : 0;
    this.wl.rotation.y = -fold; this.wr.rotation.y = fold;
  }
}
