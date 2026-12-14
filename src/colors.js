// Three colour roles drive the whole look: holo, crystal, fog.
// Materials and uniforms bind to a role with a brightness factor. Each track
// carries its own palette ({ holo, crystal, fog } of { h, s, l }); the COLORS
// page sliders edit the live one, and NEXT / PREV blend between islands.

import * as THREE from 'three';
import { C } from './config.js';
import { Store } from './storage.js';
import { lerpHsl } from './util.js';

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
    this.hsl = this.defaults();
    this.recompute();
  }

  /** Colours saved by older builds (one global set). Island 0 inherits them. */
  legacy() {
    const saved = Store.getSettings().colors;
    return saved && ROLES.every((r) => saved[r]) ? clonePalette(saved) : null;
  }

  /** Copy of the live palette. */
  snapshot() { return clonePalette(this.hsl); }

  setPalette(pal) {
    this.hsl = clonePalette(pal);
    this.recompute();
  }

  /** Live palette = a blended toward b by t (0..1). */
  blend(a, b, t) {
    for (const r of ROLES) this.hsl[r] = lerpHsl(a[r], b[r], t);
    this.recompute();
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

export const clonePalette = (p) => Object.fromEntries(ROLES.map((r) => [r, { h: p[r].h, s: p[r].s, l: p[r].l }]));

/** A palette role as a linear THREE.Color × k, without touching the live colours. */
export function paletteColor(pal, role, k = 1) {
  const { h, s, l } = pal[role];
  return new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace).multiplyScalar(k);
}

/** A palette role as a CSS string × k. */
export function paletteCss(pal, role, k = 1) {
  const c = paletteColor(pal, role, k), o = { r: 0, g: 0, b: 0 };
  c.getRGB(o, THREE.SRGBColorSpace);
  const q = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${q(o.r)},${q(o.g)},${q(o.b)})`;
}

export const Colors = new ColorSystem();
