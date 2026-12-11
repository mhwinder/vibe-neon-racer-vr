// Effects: sparks, energy-barrier flickers, speed dust, and the head-locked
// quantum-tunnelling fade (holo static → black). None of it freezes tracking.

import * as THREE from 'three';
import { Colors } from './colors.js';
import { Tex } from './materials.js';

export class Sparks {
  constructor(max = 700) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.35, map: Tex.dot, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.next = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;
  }

  burst(x, y, z, count, role = 'holo', speed = 8, spread = 1, up = 0) {
    const c = Colors.get(role, 1.4);
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % this.max;
      this.pos.set([x, y, z], i * 3);
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - u * u);
      const v = speed * (0.4 + Math.random() * 0.8);
      this.vel.set([Math.cos(a) * r * v * spread, Math.abs(u) * v + up, Math.sin(a) * r * v * spread], i * 3);
      this.life[i] = 0.35 + Math.random() * 0.5;
      this.base.set([c.r, c.g, c.b], i * 3);
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= 14 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const f = Math.max(0, this.life[i] * 2);
      this.col[k] = this.base[k] * f; this.col[k + 1] = this.base[k + 1] * f; this.col[k + 2] = this.base[k + 2] * f;
      if (this.life[i] <= 0) this.pos[k + 1] = -9999;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

export class Barriers {
  constructor(count = 5) {
    this.group = new THREE.Group();
    this.items = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: Tex.hex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.2), mat);
      m.visible = false;
      m.renderOrder = 7;
      this.group.add(m);
      this.items.push({ m, t: 0 });
    }
    this.next = 0;
  }

  flash(x, z, nx, nz, role = 'holo') {
    const it = this.items[this.next]; this.next = (this.next + 1) % this.items.length;
    it.m.position.set(x, 1.5, z);
    it.m.rotation.set(0, Math.atan2(nx, nz), 0);
    it.m.material.color.copy(Colors.get(role, 1.3));
    it.t = 0.6;
    it.m.visible = true;
  }

  update(dt) {
    for (const it of this.items) {
      if (it.t <= 0) continue;
      it.t -= dt;
      const flick = 0.6 + 0.4 * Math.sin(it.t * 90);
      it.m.material.opacity = Math.max(0, it.t / 0.6) * flick;
      if (it.t <= 0) it.m.visible = false;
    }
  }
}

/**
 * Data-dust that wraps around the player and stretches into warp streaks with
 * speed — the single biggest "I'm going fast" cue in VR.
 */
export class Dust {
  constructor(count = 600, box = [90, 14, 90]) {
    this.box = box;
    this.count = count;
    this.seed = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.seed[i * 3] = Math.random() * box[0];
      this.seed[i * 3 + 1] = Math.random() * box[1];
      this.seed[i * 3 + 2] = Math.random() * box[2];
    }
    this.pos = new Float32Array(count * 6);
    this.col = new Float32Array(count * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    Colors.bindMat(mat, 'crystal', 1.1, 0.6);
    this.points = new THREE.LineSegments(g, mat);
    this.points.frustumCulled = false;
  }

  update(cx, cy, cz, vx = 0, vz = 0, boost = 0) {
    const [bx, by, bz] = this.box;
    const sp = Math.hypot(vx, vz);
    const k = Math.min(0.09, 0.012 + sp * 0.0016) * (1 + boost * 0.8);
    const bright = Math.min(1, 0.25 + sp / 45) * (1 + boost);
    for (let i = 0; i < this.count; i++) {
      const s3 = i * 3, s6 = i * 6;
      const x = this.seed[s3] - cx, y = this.seed[s3 + 1], z = this.seed[s3 + 2] - cz;
      const px = cx + (((x % bx) + bx) % bx) - bx / 2;
      const py = 0.3 + (y / by) * 7;
      const pz = cz + (((z % bz) + bz) % bz) - bz / 2;
      this.pos[s6] = px; this.pos[s6 + 1] = py; this.pos[s6 + 2] = pz;
      this.pos[s6 + 3] = px - vx * k; this.pos[s6 + 4] = py; this.pos[s6 + 5] = pz - vz * k;
      this.col[s6] = this.col[s6 + 1] = this.col[s6 + 2] = bright;
      this.col[s6 + 3] = this.col[s6 + 4] = this.col[s6 + 5] = 0;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

/** Tron light-cycle ribbon: a glowing wall that trails behind a point and fades with age. */
export class Trail {
  constructor(role = 'holo', max = 64, life = 1.6) {
    this.max = max; this.life = life;
    this.pts = []; // {x, z, y0, y1, t, k}
    this.pos = new Float32Array(max * 2 * 3);
    this.col = new Float32Array(max * 2 * 3);
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mat = Colors.bindMat(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), role, 1.4, 0.3);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  clear() { this.pts.length = 0; }

  /** Add the current head position. k = brightness 0..1. */
  push(x, z, y0, y1, k, now) {
    const last = this.pts[this.pts.length - 1];
    const head = { x, z, y0, y1, t: now, k };
    if (last && Math.hypot(x - last.x, z - last.z) < 0.7 && this.pts.length > 1) {
      this.pts[this.pts.length - 1] = head; // slide the head; only commit every ~0.7 m
      return;
    }
    if (last && Math.hypot(x - last.x, z - last.z) > 20) this.pts.length = 0; // teleported
    this.pts.push(head);
    if (this.pts.length > this.max) this.pts.shift();
  }

  update(now) {
    while (this.pts.length && now - this.pts[0].t > this.life) this.pts.shift();
    const n = this.pts.length;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      const age = (now - p.t) / this.life;
      const f = Math.max(0, 1 - age) * p.k * (i / Math.max(1, n - 1));
      const o = i * 6;
      this.pos[o] = p.x; this.pos[o + 1] = p.y0; this.pos[o + 2] = p.z;
      this.pos[o + 3] = p.x; this.pos[o + 4] = p.y1; this.pos[o + 5] = p.z;
      this.col[o] = this.col[o + 1] = this.col[o + 2] = f * 0.25;
      this.col[o + 3] = this.col[o + 4] = this.col[o + 5] = f;
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, Math.max(0, n - 1) * 6);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    this.mesh.visible = n > 1;
  }
}

/** Expanding neon rings on the ground: boosts, crashes, launches, laps. */
export class Rings {
  constructor(count = 8) {
    this.group = new THREE.Group();
    this.items = [];
    const geo = new THREE.RingGeometry(0.92, 1, 64).rotateX(-Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 7; m.frustumCulled = false;
      this.group.add(m);
      this.items.push({ m, t: 0, dur: 1, r0: 1, r1: 10 });
    }
    this.next = 0;
  }

  spawn(x, y, z, r0, r1, dur = 0.7, role = 'holo', k = 1.6) {
    const it = this.items[this.next]; this.next = (this.next + 1) % this.items.length;
    it.m.position.set(x, y, z);
    it.m.material.color.copy(Colors.get(role, k));
    Object.assign(it, { t: 0, dur, r0, r1, base: it.m.material.color.clone() });
    it.m.visible = true;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.m.visible) continue;
      it.t += dt;
      const f = it.t / it.dur;
      if (f >= 1) { it.m.visible = false; continue; }
      const e = 1 - Math.pow(1 - f, 3);
      it.m.scale.setScalar(it.r0 + (it.r1 - it.r0) * e);
      it.m.material.color.copy(it.base).multiplyScalar(1 - f);
    }
  }
}

/** Vertical materialize beam for retracks and drop-ins. */
export class Beams {
  constructor(count = 3) {
    this.group = new THREE.Group();
    this.items = [];
    const geo = new THREE.CylinderGeometry(1.6, 1.6, 40, 16, 1, true);
    geo.translate(0, 20, 0);
    const col = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < geo.attributes.position.count; i++) {
      const k = Math.pow(1 - geo.attributes.position.getY(i) / 40, 2);
      col.set([k, k, k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 7; m.frustumCulled = false;
      this.group.add(m);
      this.items.push({ m, t: 0, dur: 1 });
    }
    this.next = 0;
  }

  spawn(x, z, role = 'crystal', dur = 0.9) {
    const it = this.items[this.next]; this.next = (this.next + 1) % this.items.length;
    it.m.position.set(x, 0, z);
    it.base = Colors.get(role, 1.8);
    it.t = 0; it.dur = dur;
    it.m.visible = true;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.m.visible) continue;
      it.t += dt;
      const f = it.t / it.dur;
      if (f >= 1) { it.m.visible = false; continue; }
      it.m.scale.set(1 - f * 0.7, 0.3 + f * 1.4, 1 - f * 0.7);
      it.m.material.color.copy(it.base).multiplyScalar(Math.sin(Math.PI * Math.min(1, f * 1.4)) * (0.8 + Math.random() * 0.4));
    }
  }
}

const FADE_FS = /* glsl */`
uniform float uBlack;
uniform float uStatic;
uniform float uTime;
uniform vec3 uColor;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = floor(gl_FragCoord.xy / 3.0);
  float n = hash(p + floor(uTime * 30.0));
  float scan = 0.6 + 0.4 * sin(gl_FragCoord.y * 0.35 + uTime * 40.0);
  vec3 col = uColor * n * scan * uStatic;
  col = mix(col, vec3(0.0), uBlack);
  float a = clamp(max(uBlack, uStatic * (0.35 + 0.5 * n)), 0.0, 1.0);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

/** Head-locked sphere that fades the view. Darkens only — head tracking stays live. */
export class Fader {
  constructor(sharedTime) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uBlack: { value: 0 }, uStatic: { value: 0 }, uTime: sharedTime, uColor: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: FADE_FS, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
    });
    Colors.bind(this.mat.uniforms.uColor.value, 'crystal', 1.0);
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 12), this.mat);
    this.mesh.renderOrder = 9999;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  set(black, stat) {
    this.mat.uniforms.uBlack.value = black;
    this.mat.uniforms.uStatic.value = stat;
    this.mesh.visible = black > 0.001 || stat > 0.001;
  }
}
