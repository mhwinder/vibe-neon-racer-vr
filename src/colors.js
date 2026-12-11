// Three colour roles drive the whole look: holo, crystal, fog.
// Materials and uniforms bind to a role with a brightness factor, and the
// COLORS page sliders (hue / saturation / lightness) update them live.

import * as THREE from 'three';
import { C } from './config.js';
import { Store } from './storage.js';

export const ROLES = ['holo', 'crystal', 'fog'];

class ColorSystem {
  constructor() {
    this.hsl = {};
    this.base = {};
    this.bindings = [];
    this.version = 0;
    this.load();
  }

  defaults() {
    const out = {};
    for (const r of ROLES) {
      const c = new THREE.Color(C.COLORS[r]);
      const hsl = {};
      c.getHSL(hsl, THREE.SRGBColorSpace);
      out[r] = { h: hsl.h, s: hsl.s, l: hsl.l };
    }
    return out;
  }

  load() {
    const saved = Store.getSettings().colors;
    const d = this.defaults();
    for (const r of ROLES) this.hsl[r] = saved && saved[r] ? { ...saved[r] } : d[r];
    this.recompute();
  }

  reset() {
    this.hsl = this.defaults();
    this.recompute();
    this.save();
  }

  save() {
    const s = Store.getSettings();
    s.colors = this.hsl;
    Store.setSettings(s);
  }

  recompute() {
    for (const r of ROLES) {
      const { h, s, l } = this.hsl[r];
      this.base[r] = (this.base[r] || new THREE.Color()).setHSL(h, s, l, THREE.SRGBColorSpace);
    }
    this.version++;
    this.apply();
  }

  set(role, key, value) {
    this.hsl[role][key] = value;
    this.recompute();
  }

  /** Linear THREE.Color for a role × factor (new object). */
  get(role, k = 1) {
    return this.base[role].clone().multiplyScalar(k);
  }

  /** CSS colour string for canvas drawing. */
  css(role, k = 1, alpha = 1) {
    const c = this.base[role].clone().multiplyScalar(k);
    const srgb = { r: 0, g: 0, b: 0 };
    c.getRGB(srgb, THREE.SRGBColorSpace);
    const q = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
    const r = q(srgb.r), g = q(srgb.g), b = q(srgb.b);
    return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
  }

  /** Bind a THREE.Color-holding target (material.color, uniform.value, fog.color…). */
  /** pulse > 0 makes the binding swell with the music's beat (see pulse()). */
  bind(colorObj, role, k = 1, pulse = 0) {
    const b = { colorObj, role, k, pulse };
    this.bindings.push(b);
    if (pulse > 0) (this.pulsing = this.pulsing || []).push(b);
    colorObj.copy(this.base[role]).multiplyScalar(k);
    return colorObj;
  }

  bindMat(material, role, k = 1, pulse = 0) {
    this.bind(material.color, role, k, pulse);
    return material;
  }

  apply() {
    for (const b of this.bindings) b.colorObj.copy(this.base[b.role]).multiplyScalar(b.k);
  }

  /** Called every frame with the beat level (0..1). Cheap: only pulsing bindings. */
  pulse(level) {
    if (!this.pulsing) return;
    for (const b of this.pulsing) b.colorObj.copy(this.base[b.role]).multiplyScalar(b.k * (1 + b.pulse * level));
  }
}

export const Colors = new ColorSystem();
