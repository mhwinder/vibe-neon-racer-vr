// Input: two XR controllers (as Hands), a mouse "third hand" for desktop, and
// the keyboard. Everything reports in rig-local space so a hand's speed is
// relative to the cockpit, not the world (you're doing 45 m/s, your fist isn't).

import * as THREE from 'three';
import { C } from './config.js';
import { Colors } from './colors.js';
import { clamp } from './util.js';

const FWD = new THREE.Vector3(0, 0, -1);
const _v = new THREE.Vector3();

export class Hand {
  constructor(side) {
    this.side = side;
    this.isMouse = false;
    this.connected = false;
    this.source = null;
    this.ctrl = null;
    this.tip = new THREE.Vector3();
    this.prevTip = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.speed = 0;
    this.tipWorld = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, -1);
    this.trigger = 0; this.triggerDown = false; this.triggerPressed = false; this.triggerReleased = false;
    this.squeeze = 0; this.gripDown = false; this.gripPressed = false; this.gripReleased = false;
    this.thumbX = 0; this.thumbY = 0;
    this.btnA = false; this.btnAPressed = false; this.btnB = false; this.btnBPressed = false;
    this.elevation = 0; // degrees, pointing-ray pitch
    this.yaw = 0;       // rig-local heading of the pointing ray
    this.tool = 'move';
    this.brush = C.BRUSH_DEFAULT;
    this.hapticUntil = 0;
    this.first = true;
  }

  /** Haptics. Priority pulses (impacts) aren't stomped by continuous rumble. */
  pulse(intensity, ms, priority = false) {
    const act = this.source && this.source.gamepad && this.source.gamepad.hapticActuators && this.source.gamepad.hapticActuators[0];
    if (!act) return;
    const now = performance.now();
    if (!priority && now < this.hapticUntil) return;
    if (priority) this.hapticUntil = now + ms;
    try { act.pulse(clamp(intensity, 0, 1), ms); } catch (e) { /* not supported */ }
  }

  edge(name, down) {
    const prev = this[name + 'Down'];
    this[name + 'Pressed'] = down && !prev;
    this[name + 'Released'] = !down && prev;
    this[name + 'Down'] = down;
  }
}

export class Input {
  constructor(renderer, rig, canvas) {
    this.renderer = renderer;
    this.rig = rig;
    this.left = new Hand('left');
    this.right = new Hand('right');
    this.hands = [this.left, this.right];
    this.mouse = new Hand('mouse');
    this.mouse.isMouse = true;
    this.mouse.connected = true;
    this.mouseNDC = new THREE.Vector2(0, 0);
    this.mouseInside = false;
    this.mouseButtons = 0;
    this.mouseDownEvent = false;
    this.wheel = 0;
    this.drag = { dx: 0, dy: 0 };
    this.raycaster = new THREE.Raycaster();
    this.keys = new Set();
    this.pressed = new Set();

    for (let i = 0; i < 2; i++) {
      const ctrl = renderer.xr.getController(i);
      rig.add(ctrl);
      const vis = makeHandVisual();
      ctrl.add(vis);
      ctrl.addEventListener('connected', (e) => {
        if (!e.data || e.data.hand) return; // controllers only
        const h = e.data.handedness === 'left' ? this.left : this.right;
        h.ctrl = ctrl; h.source = e.data; h.connected = true; h.first = true;
        ctrl.userData.hand = h;
        vis.visible = true;
      });
      ctrl.addEventListener('disconnected', () => {
        const h = ctrl.userData.hand;
        if (h) { h.connected = false; h.source = null; h.ctrl = null; }
        vis.visible = false;
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseNDC.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouseInside = true;
      if (e.buttons) { this.drag.dx += e.movementX; this.drag.dy += e.movementY; }
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.mouseButtons = e.buttons;
      if (e.button === 0) this.mouseDownEvent = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointerup', (e) => { this.mouseButtons = e.buttons; });
    canvas.addEventListener('pointerleave', () => { this.mouseInside = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  }

  key(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }

  update(dt, camera, xr) {
    this.rig.updateMatrixWorld(true);
    for (const h of this.hands) this.updateHand(h, dt, xr);
    // Mouse "hand": a ray from the desktop camera.
    const m = this.mouse;
    this.raycaster.setFromCamera(this.mouseNDC, camera);
    m.tipWorld.copy(this.raycaster.ray.origin);
    m.dir.copy(this.raycaster.ray.direction);
    const down = !!(this.mouseButtons & 1) || this.mouseDownEvent;
    m.trigger = down ? 1 : 0;
    m.edge('trigger', down);
    m.edge('grip', !!(this.mouseButtons & 4));
    m.rightDown = !!(this.mouseButtons & 2);
  }

  updateHand(h, dt, xr) {
    if (!xr || !h.connected || !h.ctrl) {
      h.edge('trigger', false); h.edge('grip', false);
      h.trigger = 0; h.squeeze = 0; h.thumbY = 0; h.thumbX = 0;
      return;
    }
    const c = h.ctrl;
    h.dir.copy(FWD).applyQuaternion(c.quaternion);
    h.prevTip.copy(h.tip);
    h.tip.copy(c.position).addScaledVector(h.dir, 0.025);
    if (h.first) { h.prevTip.copy(h.tip); h.first = false; }
    h.vel.copy(h.tip).sub(h.prevTip).divideScalar(Math.max(dt, 1e-4));
    h.speed = h.vel.length();
    h.tipWorld.copy(h.tip);
    this.rig.localToWorld(h.tipWorld);
    h.elevation = Math.atan2(h.dir.y, Math.hypot(h.dir.x, h.dir.z)) * 180 / Math.PI;
    h.yaw = Math.atan2(-h.dir.x, -h.dir.z);
    const gp = h.source.gamepad;
    if (gp) {
      h.trigger = gp.buttons[0] ? gp.buttons[0].value : 0;
      h.squeeze = gp.buttons[1] ? gp.buttons[1].value : 0;
      h.edge('trigger', h.triggerDown ? h.trigger > 0.4 : h.trigger > C.TRIGGER_THRESHOLD);
      h.edge('grip', h.gripDown ? h.squeeze > 0.4 : h.squeeze > 0.55);
      h.thumbX = gp.axes.length > 2 ? gp.axes[2] : 0;
      h.thumbY = gp.axes.length > 3 ? gp.axes[3] : 0;
      const a = !!(gp.buttons[4] && gp.buttons[4].pressed), b = !!(gp.buttons[5] && gp.buttons[5].pressed);
      h.btnAPressed = a && !h.btnA; h.btnA = a;
      h.btnBPressed = b && !h.btnB; h.btnB = b;
    }
  }

  /** Call at the very end of a frame. */
  endFrame() {
    this.mouseDownEvent = false;
    this.pressed.clear();
    this.wheel = 0;
    this.drag.dx = 0; this.drag.dy = 0;
  }

  /** Keyboard thrust for desktop driving. */
  keyboardThrust() {
    let l = 0, r = 0;
    if (this.key('KeyW')) l += 1;
    if (this.key('KeyS')) l -= 1;
    if (this.key('KeyI')) r += 1;
    if (this.key('KeyK')) r -= 1;
    if (this.key('ArrowUp')) { l += 1; r += 1; }
    if (this.key('ArrowDown')) { l -= 1; r -= 1; }
    if (this.key('ArrowLeft')) { l -= 0.8; r += 0.8; }
    if (this.key('ArrowRight')) { l += 0.8; r -= 0.8; }
    const any = l !== 0 || r !== 0;
    return { l: clamp(l, -1, 1), r: clamp(r, -1, 1), any };
  }
}

function makeHandVisual() {
  const g = new THREE.Group();
  const orbMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), 'holo', 1.4);
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.011, 1), orbMat);
  orb.position.z = -0.025;
  g.add(orb);
  const stick = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.05), orbMat);
  stick.position.z = 0.005;
  g.add(stick);
  g.visible = false;
  return g;
}
