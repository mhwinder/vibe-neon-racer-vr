// Input: two XR controllers, plus keyboard and mouse on a desktop.
// Controller poses are in rig-local space (the controllers are children of the rig), which is
// the space the player's body lives in, so flight never leaks into hand speeds.
import * as THREE from 'three';

class Hand {
  constructor(side) {
    this.side = side;
    this.connected = false;
    this.source = null;
    this.grip = null; this.ray = null;
    this.pos = new THREE.Vector3();        // grip position, rig-local
    this.quat = new THREE.Quaternion();    // pointing ray orientation, rig-local
    this.dir = new THREE.Vector3(0, 0, -1);
    this.trigger = 0; this.squeeze = 0; this.thumbX = 0; this.thumbY = 0;
    this.a = false; this.b = false; this.aPressed = false; this.bPressed = false;
    this.triggerPressed = false;
    this.hapticUntil = 0;
  }
  pulse(intensity, ms, priority = false) {
    const act = this.source?.gamepad?.hapticActuators?.[0];
    if (!act) return;
    const now = performance.now();
    if (!priority && now < this.hapticUntil) return;
    if (priority) this.hapticUntil = now + ms;
    try { act.pulse(Math.min(1, Math.max(0, intensity)), ms); } catch (e) { /* not supported */ }
  }
}

export class Input {
  constructor(renderer, rig, canvas) {
    this.renderer = renderer;
    this.left = new Hand('left');
    this.right = new Hand('right');
    this.hands = [this.left, this.right];
    this.keys = new Set();
    this.pressed = new Set();
    this.look = { yaw: 0, pitch: 0, dragging: false };

    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
      rig.add(ray); rig.add(grip);
      ray.addEventListener('connected', (e) => {
        if (!e.data || e.data.hand) return;   // controllers only
        const h = e.data.handedness === 'left' ? this.left : this.right;
        h.ray = ray; h.grip = grip; h.source = e.data; h.connected = true;
        ray.userData.hand = h;
      });
      ray.addEventListener('disconnected', () => {
        const h = ray.userData.hand;
        if (h) { h.connected = false; h.source = null; }
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code); this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('pointerdown', (e) => { this.look.dragging = true; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', () => { this.look.dragging = false; });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.look.dragging) return;
      this.look.yaw -= e.movementX * 0.004;
      this.look.pitch = Math.max(-1.3, Math.min(1.3, this.look.pitch - e.movementY * 0.004));
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  key(code) { return this.keys.has(code); }
  keyPressed(code) { return this.pressed.has(code); }

  update() {
    for (const h of this.hands) {
      h.aPressed = h.bPressed = h.triggerPressed = false;
      if (!h.connected || !h.source) continue;
      h.pos.copy(h.grip.position);
      h.quat.copy(h.ray.quaternion);
      h.dir.set(0, 0, -1).applyQuaternion(h.quat);
      const gp = h.source.gamepad;
      if (!gp) continue;
      const btn = k => (gp.buttons[k] ? gp.buttons[k].value || (gp.buttons[k].pressed ? 1 : 0) : 0);
      const t = btn(0);
      h.triggerPressed = t > 0.6 && h.trigger <= 0.6;
      h.trigger = t;
      h.squeeze = btn(1);
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
      h.thumbX = Math.abs(ax[0]) > 0.15 ? ax[0] : 0;
      h.thumbY = Math.abs(ax[1]) > 0.15 ? ax[1] : 0;
      const a = btn(4) > 0.5, b = btn(5) > 0.5;
      h.aPressed = a && !h.a; h.bPressed = b && !h.b;
      h.a = a; h.b = b;
    }
  }

  endFrame() { this.pressed.clear(); }
}
