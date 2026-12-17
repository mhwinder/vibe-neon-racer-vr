// Little effects: ripples on the water, the comfort vignette, and a text panel for VR.
import * as THREE from 'three';
import { U } from './materials.js';

// Expanding rings where you land, take off and paddle.
export class Ripples {
  constructor(scene, n = 24) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.85, 1, 40, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false; m.position.y = 0.03; m.renderOrder = 2;
      scene.add(m);
      this.items.push({ m, t: 0, life: 1, size: 1 });
    }
    this.k = 0;
  }
  spawn(x, z, size = 1, life = 1.6) {
    const it = this.items[this.k++ % this.items.length];
    it.t = 0; it.life = life; it.size = size; it.m.position.set(x, 0.03, z); it.m.visible = true;
  }
  update(dt) {
    for (const it of this.items) {
      if (!it.m.visible) continue;
      it.t += dt;
      const a = it.t / it.life;
      if (a >= 1) { it.m.visible = false; continue; }
      const s = it.size * (0.3 + a * 2.2);
      it.m.scale.set(s, 1, s);
      it.m.material.opacity = 0.45 * (1 - a) * (1 - a);
    }
  }
}

// Darkens the edge of view while you turn. A sphere round your head, drawn last.
export class Vignette {
  constructor(camera) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uAmt: { value: 0 } },
      vertexShader: /* glsl */`varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uAmt; varying vec3 vP;
        void main(){
          float c = dot(normalize(vP), vec3(0.0, 0.0, -1.0));
          float a = (1.0 - smoothstep(0.55 - uAmt * 0.3, 0.92 - uAmt * 0.25, c)) * uAmt;
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }`,
      side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 12), this.mat);
    this.mesh.renderOrder = 1000;
    this.mesh.frustumCulled = false;
    this.amt = 0;
    camera.add(this.mesh);
  }
  update(dt, target) {
    this.amt += (target - this.amt) * Math.min(1, dt * 6);
    this.mat.uniforms.uAmt.value = this.amt;
    this.mesh.visible = this.amt > 0.01;
  }
}

// A canvas texture on a quad, for words in VR.
export class Panel {
  constructor(w, h, mw, mh) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.mesh.renderOrder = 999;
    this.mesh.frustumCulled = false;
  }
  draw(fn) { fn(this.g, this.canvas.width, this.canvas.height); this.tex.needsUpdate = true; }
}

export function textLines(g, w, h, lines, opt = {}) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = opt.bg || 'rgba(12, 24, 16, 0.78)';
  const r = 18;
  g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, r); g.fill();
  g.strokeStyle = 'rgba(185, 224, 122, 0.6)'; g.lineWidth = 3; g.stroke();
  let y = opt.top ?? 54;
  for (const ln of lines) {
    const big = ln.startsWith('# ');
    g.font = `${big ? 'bold 40px' : (opt.size || 28) + 'px'} ui-monospace, Menlo, Consolas, monospace`;
    g.fillStyle = big ? '#b9e07a' : '#e8f0e0';
    g.textAlign = opt.align || 'center';
    g.fillText(big ? ln.slice(2) : ln, opt.align === 'left' ? 28 : w / 2, y);
    y += big ? 56 : (opt.lh || 40);
  }
}

export { U };
