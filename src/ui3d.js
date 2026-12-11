// In-VR UI building blocks: canvas-textured panels (no DOM in VR) and
// physical holo buttons you have to actually smash.

import * as THREE from 'three';
import { C } from './config.js';
import { Colors } from './colors.js';

export const FONT = '"Arial Black", "Helvetica Neue", Roboto, Arial, sans-serif';
export const MONO = '"Roboto Mono", "DejaVu Sans Mono", "Courier New", monospace';

export class CanvasPanel {
  constructor(pxW, pxH, mW, mH, { opacity = 1, additive = false, depthTest = true } = {}) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = pxW; this.canvas.height = pxH;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.mat = new THREE.MeshBasicMaterial({
      map: this.tex, transparent: true, opacity, depthWrite: false, depthTest,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(mW, mH), this.mat);
    this.mesh.renderOrder = 20;
    this.w = pxW; this.h = pxH; this.mW = mW; this.mH = mH;
  }

  draw(fn) {
    const g = this.ctx;
    g.clearRect(0, 0, this.w, this.h);
    g.save();
    fn(g, this.w, this.h);
    g.restore();
    this.tex.needsUpdate = true;
  }

  /** Canvas pixel coords for a panel-local point (x, y in metres). */
  toPx(lx, ly) {
    return [(lx / this.mW + 0.5) * this.w, (0.5 - ly / this.mH) * this.h];
  }
}

export function text(g, str, x, y, { size = 40, color = '#fff', align = 'center', base = 'middle', glow = 12, font = FONT, spacing = 0 } = {}) {
  g.font = `${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = base;
  if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`;
  g.shadowColor = color;
  g.shadowBlur = glow;
  g.fillStyle = color;
  g.fillText(str, x, y);
  g.shadowBlur = 0;
}

/** Sci-fi frame with corner brackets. */
export function frame(g, x, y, w, h, color, { fill = 'rgba(0,0,0,0.45)', corner = 22, lw = 3 } = {}) {
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
  g.strokeStyle = color;
  g.globalAlpha = 0.35;
  g.lineWidth = 1.5;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.globalAlpha = 1;
  g.lineWidth = lw;
  g.shadowColor = color; g.shadowBlur = 8;
  const c = corner;
  g.beginPath();
  g.moveTo(x, y + c); g.lineTo(x, y); g.lineTo(x + c, y);
  g.moveTo(x + w - c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + c);
  g.moveTo(x + w, y + h - c); g.lineTo(x + w, y + h); g.lineTo(x + w - c, y + h);
  g.moveTo(x + c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + h - c);
  g.stroke();
  g.shadowBlur = 0;
}

const _wp = new THREE.Vector3();

/**
 * A physical hex button. Triggers when a hand passes through it fast enough
 * (SMASH_MIN_SPEED), so a resting hand never sets it off. Mouse clicks work too.
 */
export class SmashButton {
  constructor(label, { radius = 0.07, role = 'holo', sub = '' } = {}) {
    this.group = new THREE.Group();
    this.radius = radius;
    this.role = role;
    this.enabled = true;
    this.cool = 0;
    this.flash = 0;
    this.onPress = null;
    this.matCore = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55 }), role, 0.9);
    this.matRing = Colors.bindMat(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), role, 1.5);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.82, radius * 0.82, 0.02, 6), this.matCore);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.006, 4, 6), this.matRing);
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = Math.PI / 6;
    this.core = core; this.ring = ring;
    this.group.add(core, ring);
    this.label = new CanvasPanel(256, 96, radius * 2.4, radius * 0.9);
    this.label.mesh.position.set(0, 0.02, radius * 1.45);
    this.label.mesh.rotation.x = -Math.PI / 2;
    this.group.add(this.label.mesh);
    core.userData.button = this;
    this.setLabel(label, sub);
  }

  setLabel(label, sub = '') {
    this.text = label; this.sub = sub;
    this.label.draw((g, w, h) => {
      text(g, label, w / 2, sub ? h * 0.38 : h / 2, { size: sub ? 44 : 52, color: Colors.css(this.role, 1.2), spacing: 3 });
      if (sub) text(g, sub, w / 2, h * 0.8, { size: 22, color: Colors.css(this.role, 0.8), glow: 4, font: MONO });
    });
  }

  setVisible(v) { this.group.visible = v; this.enabled = v; }

  /** hands: Hand[] with rig-local `tip` and `speed`. rig: the player rig. */
  update(dt, hands, rig, t) {
    this.cool = Math.max(0, this.cool - dt);
    this.flash = Math.max(0, this.flash - dt * 3);
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    this.ring.scale.setScalar(1 + this.flash * 0.6 + pulse * 0.05);
    this.matCore.opacity = 0.4 + 0.25 * pulse + this.flash * 0.5;
    if (!this.enabled || !this.group.visible || this.cool > 0) return;
    this.group.getWorldPosition(_wp);
    rig.worldToLocal(_wp);
    for (const h of hands) {
      if (!h.connected) continue;
      if (h.tip.distanceTo(_wp) < this.radius + 0.035 && h.speed > C.SMASH_MIN_SPEED) {
        this.press(h);
        break;
      }
    }
  }

  press(hand) {
    if (!this.enabled || this.cool > 0) return;
    this.cool = 0.6;
    this.flash = 1;
    if (hand) hand.pulse(1, 90, true);
    if (this.onPress) this.onPress(hand);
  }
}
