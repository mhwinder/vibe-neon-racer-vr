// Cockpit: the holo vehicle outline under you, jet flames, the HUD panel,
// the two tilt levers, two EJECT buttons, the prompt panel and the action
// button (SKIP / RESTART). All of it is locked to the cockpit, never your head.

import * as THREE from 'three';
import { C } from './config.js';
import { Colors } from './colors.js';
import { CanvasPanel, SmashButton, text, frame, MONO } from './ui3d.js';
import { Tex } from './materials.js';
import { formatTime, DEG, clamp } from './util.js';

function polyRibbon(points, width, y, closed = true) {
  const pos = [];
  const n = points.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = points[i], b = points[(i + 1) % n];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * width / 2, nz = (dx / l) * width / 2;
    const q = [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
    for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k][0], y, q[k][1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Rectangle + forward triangle. Used for the cockpit, the ghost and the drop-in car. */
export function vehicleOutline(width = 0.06, y = 0, role = 'holo') {
  const rect = [[-1.2, -2.4], [-1.2, 1.8], [1.2, 1.8], [1.2, -2.4]];
  const tri = [[-0.8, -2.4], [0, -3.7], [0.8, -2.4]];
  const g = new THREE.Group();
  const mat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), role, 1.3);
  g.add(new THREE.Mesh(polyRibbon(rect, width, y), mat));
  g.add(new THREE.Mesh(polyRibbon(tri, width, y, false), mat));
  const fillMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), role, 1);
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4.2).rotateX(-Math.PI / 2), fillMat);
  fill.position.set(0, y - 0.01, -0.3);
  g.add(fill);
  g.userData.mat = mat;
  g.userData.fillMat = fillMat;
  return g;
}

class Lever {
  constructor(side) {
    this.group = new THREE.Group();
    this.mat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'holo', 1.3);
    this.dimMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), 'holo', 1.0);
    this.revMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'crystal', 1.3);
    const R = 0.075;
    const arcFull = (C.MAX_TILT * 2) * DEG;
    const arc = new THREE.TorusGeometry(R, 0.0022, 4, 32, arcFull);
    arc.rotateZ(Math.PI / 2 - arcFull / 2);
    arc.rotateY(Math.PI / 2);
    this.group.add(new THREE.Mesh(arc, this.dimMat));
    const dzArc = new THREE.TorusGeometry(R, 0.006, 4, 12, C.DEADZONE * 2 * DEG);
    dzArc.rotateZ(Math.PI / 2 - C.DEADZONE * DEG);
    dzArc.rotateY(Math.PI / 2);
    this.group.add(new THREE.Mesh(dzArc, this.dimMat));
    for (const s of [-1, 1]) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 0.004), this.mat);
      const a = s * C.MAX_TILT * DEG;
      tick.position.set(0, Math.cos(a) * R, -Math.sin(a) * R);
      this.group.add(tick);
    }
    this.stick = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.006, R * 1.05, 0.006), this.mat);
    rod.position.y = R * 0.52;
    const knob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.011, 1), this.mat);
    knob.position.y = R * 1.05;
    this.stick.add(rod, knob);
    this.group.add(this.stick);
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.012), this.mat);
    this.bar.position.x = side === 'left' ? -0.03 : 0.03;
    this.group.add(this.bar);
    this.barRev = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.012), this.revMat);
    this.barRev.position.x = this.bar.position.x;
    this.group.add(this.barRev);
  }

  set(deltaDeg, thrust, active, visibleStick = true) {
    this.stick.visible = visibleStick;
    this.stick.rotation.x = -clamp(deltaDeg, -C.MAX_TILT - 12, C.MAX_TILT + 12) * DEG;
    this.mat.opacity = active ? 1 : 0.35;
    this.revMat.opacity = active ? 1 : 0.35;
    const f = Math.max(0.001, thrust) * 0.09, r = Math.max(0.001, -thrust) * 0.09;
    this.bar.scale.y = f; this.bar.position.y = f / 2;
    this.barRev.scale.y = r; this.barRev.position.y = -r / 2;
    this.bar.visible = thrust > 0.01; this.barRev.visible = thrust < -0.01;
  }
}

export class HUD {
  constructor(rig) {
    this.rig = rig;
    this.group = new THREE.Group();
    this.group.name = 'cockpit';
    rig.add(this.group);
    const floorY = -C.EYE_HEIGHT + 0.08;

    this.outline = vehicleOutline(0.06, floorY);
    this.group.add(this.outline);

    // Underglow: a pool of neon light on the road beneath you.
    this.glowMat = Colors.bindMat(new THREE.MeshBasicMaterial({ map: Tex.dot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 'holo', 1.0);
    this.underglow = new THREE.Mesh(new THREE.PlaneGeometry(7, 9).rotateX(-Math.PI / 2), this.glowMat);
    this.underglow.position.set(0, floorY + 0.04, -0.3);
    this.underglow.renderOrder = 5;
    this.group.add(this.underglow);

    // Jet flames: rear pair for forward thrust, front pair for reverse.
    this.flameMat = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 'holo', 1.6);
    const cone = new THREE.ConeGeometry(0.22, 1, 8, 1, true).translate(0, -0.5, 0);
    this.flames = { L: [], R: [] };
    for (const [key, x] of [['L', -1.0], ['R', 1.0]]) {
      const back = new THREE.Mesh(cone, this.flameMat);
      back.rotation.x = -Math.PI / 2; // tip points +Z (backward)
      back.position.set(x, floorY + 0.25, 1.8);
      const front = new THREE.Mesh(cone, this.flameMat);
      front.rotation.x = Math.PI / 2; // tip points -Z (forward)
      front.position.set(x, floorY + 0.25, -2.4);
      this.group.add(back, front);
      this.flames[key] = [back, front];
    }

    // Main HUD panel.
    this.panel = new CanvasPanel(768, 384, 0.56, 0.28);
    this.panel.mesh.position.set(0, -0.36, -0.78);
    this.panel.mesh.rotation.x = -0.5;
    this.group.add(this.panel.mesh);

    // Prompt panel (countdown, calibration, results, big messages).
    this.prompt = new CanvasPanel(1024, 512, 1.2, 0.6);
    this.prompt.mesh.position.set(0, 0.12, -1.7);
    this.group.add(this.prompt.mesh);
    this.promptKey = '';

    // Tilt levers.
    this.levers = { left: new Lever('left'), right: new Lever('right') };
    this.levers.left.group.position.set(-0.2, -0.47, -0.52);
    this.levers.right.group.position.set(0.2, -0.47, -0.52);
    this.group.add(this.levers.left.group, this.levers.right.group);

    // Eject buttons, one each side, each face (local +Y) aimed at the
    // player's eyes (the rig origin) with its label kept upright.
    this.ejects = [-1, 1].map((s) => {
      const b = new SmashButton('EJECT', { radius: 0.075, sub: 'SMASH' });
      b.group.position.set(s * 0.44, -0.34, -0.24);
      const yAx = b.group.position.clone().negate().normalize(); // toward the eyes
      const up = new THREE.Vector3(0, 1, 0);
      // Label text reads along local -Z, so -Z = world up flattened onto the face.
      const zAx = up.addScaledVector(yAx, -up.dot(yAx)).normalize().negate();
      const xAx = new THREE.Vector3().crossVectors(yAx, zAx);
      b.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, yAx, zAx));
      this.group.add(b.group);
      return b;
    });

    // Action button: SKIP calibration / RESTART race.
    this.action = new SmashButton('SKIP', { radius: 0.07, role: 'crystal' });
    this.action.group.position.set(0, -0.14, -0.5);
    this.action.group.rotation.x = Math.PI / 2 - 0.5;
    this.group.add(this.action.group);
    this.action.setVisible(false);

    this.buttons = [...this.ejects, this.action];
    this.lastDraw = 0;
    this.colorVersion = -1;
    this.msg = '';
    this.msgUntil = 0;
  }

  setVisible(v) {
    this.group.visible = v;
    for (const b of this.ejects) b.setVisible(v);
    if (!v) this.action.setVisible(false);
  }

  message(str, seconds = 1.6, now = performance.now() / 1000) {
    this.msg = str;
    this.msgUntil = now + seconds;
  }

  /** Underglow + outline react to speed, boost and the beat. */
  setGlow(speedFrac, boost, beat, t) {
    const k = 0.22 + speedFrac * 0.3 + boost * 0.35 + beat * 0.15;
    this.glowMat.color.copy(Colors.get(boost > 0 ? 'crystal' : 'holo', k));
    this.underglow.scale.setScalar(0.9 + speedFrac * 0.25 + beat * 0.08 + Math.sin(t * 40) * 0.02);
    this.outline.userData.mat.opacity = 0.75 + beat * 0.25;
    this.outline.userData.fillMat.opacity = 0.06 + boost * 0.12 + beat * 0.05;
  }

  setFlames(tL, tR, t) {
    const flick = 0.85 + Math.sin(t * 60) * 0.15;
    for (const [key, th] of [['L', tL], ['R', tR]]) {
      const [back, front] = this.flames[key];
      back.visible = th > 0.02; front.visible = th < -0.02;
      back.scale.set(1, (0.4 + th * 2.2) * flick, 1);
      front.scale.set(1, (0.4 - th * 1.6) * flick, 1);
    }
  }

  /** Redraw the panel (throttled). st: snapshot from the race controller. */
  draw(st, now, force = false) {
    if (Colors.version !== this.colorVersion) {
      this.colorVersion = Colors.version;
      for (const b of this.buttons) b.setLabel(b.text, b.sub);
      force = true;
    }
    if (!force && now - this.lastDraw < 0.1) return;
    this.lastDraw = now;
    const holo = Colors.css('holo', 1.2), dim = Colors.css('holo', 0.6), cry = Colors.css('crystal', 1.2);
    this.panel.draw((g, w, h) => {
      frame(g, 6, 6, w - 12, h - 12, holo);
      text(g, st.modeLabel, 28, 40, { size: 26, color: dim, align: 'left', spacing: 4 });
      if (st.lapLabel) text(g, st.lapLabel, w - 28, 40, { size: 30, color: holo, align: 'right', spacing: 2 });
      const kmh = Math.round(st.speed * 3.6);
      const hot = kmh > 150 || st.boost > 0;
      text(g, String(kmh), w / 2, 150, { size: 140, color: hot ? cry : holo, glow: 22 + (st.beat || 0) * 18 + (hot ? 10 : 0) });
      text(g, st.boost > 0 ? '» BOOST «' : 'KM/H', w / 2, 232, { size: st.boost > 0 ? 26 : 22, color: st.boost > 0 ? cry : dim, spacing: 6 });
      // Speed bar.
      const segs = 24, bw = (w - 120) / segs, frac = clamp(st.speed / 50, 0, 1);
      for (let i = 0; i < segs; i++) {
        g.fillStyle = i / segs < frac ? (i > segs * 0.8 ? cry : holo) : 'rgba(255,255,255,0.08)';
        g.fillRect(60 + i * bw + 2, 256, bw - 4, 12);
      }
      if (st.boost > 0) {
        g.fillStyle = cry;
        g.shadowColor = cry; g.shadowBlur = 12;
        g.fillRect(60, 274, (w - 120) * clamp(st.boost, 0, 1), 5);
        g.shadowBlur = 0;
      }
      // Scanlines.
      g.fillStyle = 'rgba(0,0,0,0.18)';
      for (let y = 8; y < h - 8; y += 4) g.fillRect(8, y, w - 16, 1);
      if (st.showClock) {
        text(g, formatTime(st.total), 40, 312, { size: 40, color: holo, align: 'left', font: MONO, glow: 8 });
        text(g, 'LAP ' + formatTime(st.lap), w - 40, 312, { size: 32, color: holo, align: 'right', font: MONO, glow: 6 });
      }
      text(g, `BEST LAP ${formatTime(st.bestLap)}   BEST ${st.laps}-LAP ${formatTime(st.bestRace)}`, w / 2, 356,
        { size: 20, color: dim, font: MONO, glow: 0 });
      if (this.msg && now < this.msgUntil) {
        g.fillStyle = 'rgba(0,0,0,0.65)';
        g.fillRect(20, 70, w - 40, 60);
        text(g, this.msg, w / 2, 100, { size: 36, color: cry, spacing: 3, glow: 16 });
      }
    });
  }

  /** Big centre prompt. Only redraws when the content changes. */
  setPrompt(big, small = '', role = 'holo') {
    const key = big + '|' + small + '|' + role + '|' + Colors.version;
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.prompt.mesh.visible = !!(big || small);
    if (!big && !small) return;
    const col = Colors.css(role, 1.3);
    this.prompt.draw((g, w, h) => {
      if (small) frame(g, 40, 300, w - 80, 150, col, { fill: 'rgba(0,0,0,0.5)' });
      if (big) text(g, big, w / 2, 170, { size: big.length > 4 ? 120 : 240, color: col, glow: 30, spacing: 6 });
      if (small) {
        const lines = small.split('\n');
        lines.forEach((ln, i) => text(g, ln, w / 2, 340 + i * 44 - (lines.length - 1) * 10, { size: 34, color: col, glow: 8, spacing: 2 }));
      }
    });
  }
}
