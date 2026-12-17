// Horizon: the cyber ocean carried out past the map edge to beyond the fog,
// giant neon pillars jutting out of it, and the archipelago of other tracks
// (black cubes until you fly to one). Lives in world space around the
// full-scale map only (never on the tabletop model).

import * as THREE from 'three';
import { C } from './config.js';
import { Colors, paletteColor, paletteCss } from './colors.js';
import { Mats, Shared, FX } from './materials.js';
import { mulberry32 } from './util.js';

// ── Far ocean ─────────────────────────────────────────────────────────
// A ring mesh from the map boundary out to HORIZON_RADIUS. Its inner edge has
// exactly the inner ocean plane's edge vertices (96 per side), so the seam is
// crack-free. Rings then get coarser with distance (about 5% of the range per
// step, and half the vertices per ring past ~1.2 km), going from a square to a
// circle on the way out. About 9k vertices in all.

const SEG = 96; // must match oceanGeometry() in world.js

function farOceanGeometry() {
  const H = C.MAP_SIZE / 2, R = C.HORIZON_RADIUS, RC = H * 1.15;
  const n0 = SEG * 4, dirs = [], base = [];
  for (let i = 0; i < n0; i++) {
    const side = Math.floor(i / SEG), t = -H + ((i % SEG) / SEG) * 2 * H;
    const [x, z] = side === 0 ? [t, -H] : side === 1 ? [H, t] : side === 2 ? [-t, H] : [-H, -t];
    const a = Math.hypot(x, z);
    dirs.push(x / a, z / a);
    base.push(a);
  }
  const pos = [], index = [];
  let stride = 1;
  const ring = (s, w) => {
    const ids = [];
    for (let i = 0; i < n0; i += stride) {
      const r = (base[i] + (RC - base[i]) * w) * s;
      ids.push(pos.length / 3);
      pos.push(dirs[2 * i] * r, 0, dirs[2 * i + 1] * r);
    }
    return ids;
  };
  const stitch = (a, b) => {
    const m = a.length;
    if (b.length === m) {
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m;
        index.push(a[i], a[j], b[j], a[i], b[j], b[i]);
      }
    } else {
      for (let j = 0; j < b.length; j++) {
        const A = a[2 * j], B = a[2 * j + 1], Cc = a[(2 * j + 2) % m], o0 = b[j], o1 = b[(j + 1) % b.length];
        index.push(A, B, o0, B, Cc, o1, B, o1, o0);
      }
    }
  };
  const blend = (s) => { const k = Math.min(1, Math.max(0, (s - 1) / 2)); return k * k * (3 - 2 * k); };
  let s = 1, prev = ring(1, 0);
  for (;;) {
    const rho = RC * s;
    const want = Math.max(2.7, rho * (rho < 1200 ? 0.05 : 0.1)); // target vertex spacing, m
    const have = (2 * Math.PI * rho) / (n0 / stride);
    if (have * 2 <= want && n0 / stride >= 96) stride *= 2;
    let next = s * (1 + want / rho);
    const last = next * RC >= R;
    if (last) next = R / RC;
    const cur = ring(next, last ? 1 : blend(next));
    stitch(prev, cur);
    prev = cur; s = next;
    if (last) break;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

// ── Pillars ───────────────────────────────────────────────────────────

const PILLAR_VS = /* glsl */`
attribute float aH;
attribute float aSeed;
attribute float aShade;
attribute float aBob;
attribute vec3 aRole;
uniform float uTime;
varying vec2 vUv;
varying float vH;
varying float vSeed;
varying float vShade;
varying vec3 vRole;
varying float vY;
varying float vDepth;
void main() {
  vec3 p = position;
  p.y += sin(uTime * 0.5 + aSeed * 40.0) * 6.0 * aBob; // floating shards bob
  vUv = uv; vH = aH; vSeed = aSeed; vShade = aShade; vRole = aRole; vY = p.y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

// Dark faceted monoliths: neon edges, thin bands crawling upward, a data
// pulse racing up the shaft, a hot tip, all pumping on the beat. Their own
// fog is thinner than the scene's so they loom through the race haze, and the
// base dissolves into mist so they rise out of the sea.
const PILLAR_FS = /* glsl */`
uniform float uTime;
uniform float uBeat;
uniform float uFogDensity;
uniform float uLowY;
uniform vec3 uFogColor;
uniform vec3 uBody;
uniform vec3 uCrystal;
uniform vec3 uHolo;
uniform vec3 uPink;
varying vec2 vUv;
varying float vH;
varying float vSeed;
varying float vShade;
varying vec3 vRole;
varying float vY;
varying float vDepth;
void main() {
  vec3 glow = uCrystal * vRole.x + uHolo * vRole.y + uPink * vRole.z;
  float pump = 1.0 + uBeat * 0.6;
  // Edges: ~2 px lines with a soft halo.
  float eu = min(vUv.x, 1.0 - vUv.x);
  float edge = 1.0 - smoothstep(1.0, 2.5, eu / max(fwidth(vUv.x), 1e-4));
  float halo = exp(-eu * 12.0) * 0.3;
  // Bands every 34 m crawling up; fade before they alias.
  float bq = vH / 34.0 - uTime * 0.3 + vSeed * 9.0;
  float bw = max(fwidth(bq), 1e-4);
  float band = (1.0 - smoothstep(0.5, 1.6, abs(fract(bq) - 0.5) / bw)) * (1.0 - smoothstep(0.15, 0.45, bw));
  band += smoothstep(0.15, 0.45, bw) * 0.08; // their average glow once they've faded
  // A data pulse racing up the shaft.
  float pd = vUv.y - fract(uTime * (0.07 + vSeed * 0.05) + vSeed * 3.0);
  float pulse = exp(-abs(pd) * 30.0) * step(-0.2, pd);
  float tip = smoothstep(0.82, 1.0, vUv.y);
  vec3 col = uBody * vShade * (0.6 + 0.6 * vUv.y)
           + glow * (edge * 1.7 + halo + band * 0.6 + pulse * 1.4 + tip * 1.1) * pump;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float f = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  float mist = 1.0 - smoothstep(uLowY, uLowY + 110.0, vY);
  f = max(f, mist * 0.9);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, f);
}`;

/** Builds every pillar into one merged, non-indexed geometry (one draw call). */
class PillarBuilder {
  constructor() { this.p = []; this.uv = []; this.h = []; this.seed = []; this.shade = []; this.bob = []; this.role = []; }
  vert(v, u, vn, h, a) {
    this.p.push(v.x, v.y, v.z); this.uv.push(u, vn); this.h.push(h);
    this.seed.push(a.seed); this.shade.push(a.shade); this.bob.push(a.bob); this.role.push(...a.role);
  }
  tri(A, B, Cc, a) { for (const [v, u, vn, h] of [A, B, Cc]) this.vert(v, u, vn, h, a); }

  /**
   * A tapered, twisted prism along local +Y, transformed by m. Faces carry
   * u across 0..1 (for edge glow) and v up 0..1. top: 'spike' | 'flat'.
   */
  prism(m, { sides, r0, r1, h, twist, top, seed, role, bob = 0, apex = 0 }) {
    const B = [], T = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      B.push(new THREE.Vector3(Math.cos(a) * r0, 0, Math.sin(a) * r0).applyMatrix4(m));
      T.push(new THREE.Vector3(Math.cos(a + twist) * r1, h, Math.sin(a + twist) * r1).applyMatrix4(m));
    }
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      // Lit side brighter, so the facets read even at a distance.
      const at = { seed, role, bob, shade: 0.55 + 0.45 * (0.5 + 0.5 * Math.cos((k / sides) * Math.PI * 2 + seed * 6)) };
      this.tri([B[k], 0, 0, 0], [T[j], 1, 1, h], [B[j], 1, 0, 0], at);
      this.tri([B[k], 0, 0, 0], [T[k], 0, 1, h], [T[j], 1, 1, h], at);
      if (top === 'spike') {
        const ap = new THREE.Vector3(0, h + apex, 0).applyMatrix4(m);
        this.tri([T[k], 0, 0.85, h], [ap, 0.5, 1, h + apex], [T[j], 1, 0.85, h], { ...at, shade: at.shade * 1.2 });
      } else {
        const c = new THREE.Vector3(0, h, 0).applyMatrix4(m);
        this.tri([T[k], 0, 1, h], [c, 0.5, 1, h], [T[j], 1, 1, h], { ...at, shade: 0.3 });
      }
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aH', new THREE.Float32BufferAttribute(this.h, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(this.seed, 1));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(this.shade, 1));
    g.setAttribute('aBob', new THREE.Float32BufferAttribute(this.bob, 1));
    g.setAttribute('aRole', new THREE.Float32BufferAttribute(this.role, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const ROLES = { crystal: [1, 0, 0], holo: [0, 1, 0], pink: [0, 0, 1] };

/** Pillars around the archipelago (ring centre = origin), kept clear of every island. */
function buildPillars(islands) {
  const rng = mulberry32(0xC0FFEE);
  const pb = new PillarBuilder();
  const n = C.PILLAR_COUNT;
  const baseY = C.LOW_Y - 20; // sunk well below the swell
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const roleCycle = ['crystal', 'pink', 'crystal', 'holo', 'pink'];
  const placed = [];
  const clear = (x, z) => islands.every((p) => Math.hypot(x - p.x, z - p.z) > 300)
    && placed.every((p) => Math.hypot(x - p.x, z - p.z) > 120);
  for (let i = 0; i < n; i++) {
    // Pillar 0 is a giant in the middle of the ring; the rest spread around it.
    let x = 0, z = 0;
    for (let tries = 0; i > 0 && tries < 200; tries++) {
      const ang = (i / n) * Math.PI * 2 + (rng() - 0.5) * (Math.PI * 2 / n) * 0.9;
      const dist = 200 + Math.pow(rng(), 0.8) * 1500;
      x = Math.cos(ang) * dist; z = Math.sin(ang) * dist;
      if (clear(x, z)) break;
    }
    placed.push({ x, z });
    const giant = rng() < 0.2;
    const h = (giant ? 260 + rng() * 200 : 70 + Math.pow(rng(), 1.4) * 200) + (i === 0 ? 220 : 0);
    const r0 = Math.min(60, Math.max(12, h * (0.1 + rng() * 0.08)));
    const lean = i === 0 ? 0.08 : rng() < 0.3 ? 0.35 + rng() * 0.35 : rng() * 0.22; // a few jut hard
    e.set(Math.cos(rng() * 6.28) * lean, rng() * 6.28, Math.sin(rng() * 6.28) * lean);
    m.compose(new THREE.Vector3(x, baseY, z), q.setFromEuler(e), new THREE.Vector3(1, 1, 1));
    const seed = rng();
    const role = ROLES[roleCycle[i % roleCycle.length]];
    const sides = 3 + Math.floor(rng() * 3);
    const broken = rng() < 0.3;
    const r1 = r0 * (broken ? 0.55 + rng() * 0.25 : 0.25 + rng() * 0.3);
    const twist = (rng() - 0.5) * 1.2;
    pb.prism(m, { sides, r0, r1, h, twist, top: broken ? 'flat' : 'spike', apex: r1 * (2 + rng() * 3), seed, role });
    // Broken pillars get a chunk of themselves floating above the break.
    if (broken) {
      const cm = m.clone().multiply(new THREE.Matrix4().compose(
        new THREE.Vector3(0, h + r1 * 2.5 + 12, 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 0.6, rng() * 6.28, rng() * 0.6)),
        new THREE.Vector3(1, 1, 1)));
      const ch = r1 * (1.5 + rng());
      pb.prism(cm, { sides, r0: r1 * 0.95, r1: r1 * 0.6, h: ch, twist: 0.3, top: 'spike', apex: ch * 0.8, seed: seed + 0.37, role, bob: 1 });
    }
  }
  return pb.build();
}

function makePillarMaterial() {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: Shared.time, uBeat: FX.beat,
      uFogDensity: { value: C.PILLAR_FOG_DENSITY }, uLowY: { value: C.LOW_Y },
      uFogColor: { value: new THREE.Color() }, uBody: { value: new THREE.Color() },
      uCrystal: { value: new THREE.Color() }, uHolo: { value: new THREE.Color() }, uPink: { value: new THREE.Color() },
    },
    vertexShader: PILLAR_VS, fragmentShader: PILLAR_FS,
  });
  Colors.bind(m.uniforms.uFogColor.value, 'fog', 1.0);
  Colors.bind(m.uniforms.uBody.value, 'fog', 0.09);
  Colors.bind(m.uniforms.uCrystal.value, 'crystal', 1.3);
  Colors.bind(m.uniforms.uHolo.value, 'holo', 1.3);
  Colors.bind(m.uniforms.uPink.value, 'fog', 2.6);
  return m;
}

// ── Islands ───────────────────────────────────────────────────────────
// Every default track is an island on a ring ISLAND_SPACING apart (neighbour to
// neighbour). Only the live island is real; the rest are black cubes with neon
// edges and a floating name. The live island always sits at the world origin:
// the "hood" (cubes + pillars) is offset so that it does.

function islandPositions(n) {
  if (n < 2) return [new THREE.Vector3()];
  const R = C.ISLAND_SPACING / (2 * Math.sin(Math.PI / n));
  return Array.from({ length: n }, (_, k) => {
    const a = Math.PI / 2 + (k / n) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R);
  });
}

function makeLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 256;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  sprite.scale.set(240, 60, 1);
  sprite.position.y = C.HIGH_Y + 70;
  sprite.renderOrder = 8;
  return { sprite, canvas, tex, key: '' };
}

/** Drawn in the island's own palette, so each cube previews its colours. */
function drawLabel(L, title, sub, pal) {
  const key = title + '|' + sub + '|' + JSON.stringify(pal);
  if (L.key === key) return;
  L.key = key;
  const g = L.canvas.getContext('2d'), w = L.canvas.width, h = L.canvas.height;
  g.clearRect(0, 0, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 96px "Segoe UI", Arial, sans-serif';
  g.shadowColor = paletteCss(pal, 'crystal', 1.2); g.shadowBlur = 24;
  g.fillStyle = paletteCss(pal, 'crystal', 1.4);
  g.fillText(title, w / 2, h * 0.38);
  g.font = '600 52px "Segoe UI", Arial, sans-serif';
  g.shadowColor = paletteCss(pal, 'holo', 1.2);
  g.fillStyle = paletteCss(pal, 'holo', 1.3);
  g.fillText(sub, w / 2, h * 0.8);
  L.tex.needsUpdate = true;
}

export class Horizon {
  constructor(count, active) {
    this.group = new THREE.Group();
    this.group.name = 'horizon';
    this.count = count;
    this.active = active;
    this.islands = islandPositions(count);
    // The far ocean (and the live island) sit at `oceanAt`; it only differs
    // from the origin mid-trip, between the swap and the recentre.
    this.ocean = new THREE.Mesh(farOceanGeometry(), Mats.ocean);
    this.ocean.position.y = C.LOW_Y + 3; // same level as the inner ocean
    this.ocean.frustumCulled = false;
    this.group.add(this.ocean);

    this.hood = new THREE.Group();
    this.hood.name = 'archipelago';
    this.group.add(this.hood);
    this.pillarMat = makePillarMaterial();
    this.pillars = new THREE.Mesh(buildPillars(this.islands), this.pillarMat);
    this.pillars.frustumCulled = false;
    this.hood.add(this.pillars);

    // Black cubes standing in for the islands you're not on.
    const yLo = C.LOW_Y - 14, yHi = C.HIGH_Y;
    const box = new THREE.BoxGeometry(C.MAP_SIZE, yHi - yLo, C.MAP_SIZE).translate(0, (yHi + yLo) / 2, 0);
    const edges = new THREE.EdgesGeometry(box);
    const cubeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    this.cubes = this.islands.map((p) => {
      const g = new THREE.Group();
      g.position.copy(p);
      const edgeMat = new THREE.LineBasicMaterial({}); // the island's own crystal colour
      g.add(new THREE.Mesh(box, cubeMat), new THREE.LineSegments(edges, edgeMat));
      const label = makeLabel();
      g.add(label.sprite);
      this.hood.add(g);
      return { group: g, label, edgeMat };
    });
    this.info = [];
    this.place();
  }

  /** Where island `k` is, relative to the live island (which sits at the origin). */
  offsetTo(k) { return this.islands[k].clone().sub(this.islands[this.active]); }

  place() {
    this.hood.position.copy(this.islands[this.active]).negate();
    this.cubes.forEach((c, k) => { c.group.visible = k !== this.active; });
  }

  /** info[k] = { name, colors } for every island. */
  setIslands(info) {
    this.info = info;
    this.cubes.forEach((c, k) => {
      const next = (this.active + 1) % this.count === k;
      const prev = (this.active - 1 + this.count) % this.count === k;
      const sub = next && prev ? '◀ PREV · NEXT ▶' : next ? 'NEXT TRACK ▶' : prev ? '◀ PREV TRACK' : `TRACK ${k + 1} / ${this.count}`;
      const it = info[k];
      drawLabel(c.label, it.name || `TRACK ${k + 1}`, sub, it.colors);
      c.edgeMat.color.copy(paletteColor(it.colors, 'crystal', 1.4));
    });
  }

  /** Mid-trip: the live island hops to `to` (at offset d); the island you left becomes a cube. */
  swap(to, d) {
    const from = this.active;
    this.active = to;
    this.ocean.position.x = d.x; this.ocean.position.z = d.z;
    Mats.ocean.uniforms.uShift.value.x += d.x;
    Mats.ocean.uniforms.uShift.value.y += d.z;
    this.cubes[from].group.visible = true;
    this.setIslands(this.info);
  }

  /** The new island is built: drop its cube. */
  reveal() { this.cubes[this.active].group.visible = false; }

  /** End of trip: shift everything by -d so the live island is back at the origin. */
  recenter() {
    this.ocean.position.x = 0; this.ocean.position.z = 0;
    this.place();
  }

  showLabels(v) { for (const c of this.cubes) c.label.sprite.visible = v; }

  /** Pillars never fog thicker than PILLAR_FOG_DENSITY, so they loom through the race haze. */
  update(sceneFogDensity) {
    this.pillarMat.uniforms.uFogDensity.value = Math.min(sceneFogDensity, C.PILLAR_FOG_DENSITY);
  }
}
