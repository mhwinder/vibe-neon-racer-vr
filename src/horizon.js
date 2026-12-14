// Horizon: the cyber ocean carried out past the map edge to beyond the fog,
// plus a scatter of giant neon pillars jutting out of it. Lives in world space
// around the full-scale map only (never on the tabletop model).

import * as THREE from 'three';
import { C } from './config.js';
import { Colors } from './colors.js';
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

function buildPillars() {
  const rng = mulberry32(0xC0FFEE);
  const pb = new PillarBuilder();
  const n = C.PILLAR_COUNT;
  const baseY = C.LOW_Y - 20; // sunk well below the swell
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const roleCycle = ['crystal', 'pink', 'crystal', 'holo', 'pink'];
  for (let i = 0; i < n; i++) {
    // Spread around the compass with jitter. Pillar 0 stands where the sun sets (-Z).
    const ang = i === 0 ? -Math.PI / 2 - 0.12 : (i / n) * Math.PI * 2 + (rng() - 0.5) * (Math.PI * 2 / n) * 0.9;
    const dist = i === 0 ? 1050 : 420 + Math.pow(rng(), 0.8) * 1250;
    const giant = rng() < 0.2;
    const h = (giant ? 260 + rng() * 200 : 70 + Math.pow(rng(), 1.4) * 200) + (i === 0 ? 120 : 0);
    const r0 = Math.min(60, Math.max(12, h * (0.1 + rng() * 0.08)));
    const lean = rng() < 0.3 ? 0.35 + rng() * 0.35 : rng() * 0.22; // a few jut hard
    const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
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

export class Horizon {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'horizon';
    this.ocean = new THREE.Mesh(farOceanGeometry(), Mats.ocean);
    this.ocean.position.y = C.LOW_Y + 3; // same level as the inner ocean
    this.ocean.frustumCulled = false;
    this.group.add(this.ocean);
    this.pillarMat = makePillarMaterial();
    this.pillars = new THREE.Mesh(buildPillars(), this.pillarMat);
    this.pillars.frustumCulled = false;
    this.group.add(this.pillars);
  }

  /** Pillars never fog thicker than PILLAR_FOG_DENSITY, so they loom through the race haze. */
  update(sceneFogDensity) {
    this.pillarMat.uniforms.uFogDensity.value = Math.min(sceneFogDensity, C.PILLAR_FOG_DENSITY);
  }
}
