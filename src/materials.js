// Shared textures + materials. Everything is unlit (MeshBasic / custom
// shaders) and glows through colour, additive blending and fog — no bloom pass.

import * as THREE from 'three';
import { Colors } from './colors.js';
import { C } from './config.js';

function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export const Tex = {
  grid: canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = 'rgb(16,16,22)'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgb(60,60,70)';
    g.fillRect(w / 2 - 1, 0, 1, h); g.fillRect(0, h / 2 - 1, w, 1);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
  }),
  track: canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = 'rgb(26,22,30)'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgb(70,64,80)';
    g.fillRect(10, 0, 2, h); g.fillRect(w - 12, 0, 2, h);
    g.fillStyle = 'rgb(255,255,255)';
    g.fillRect(w / 2 - 2, 0, 4, h * 0.45);
    g.fillStyle = 'rgb(48,44,56)';
    for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 1);
  }),
  edge: canvasTex(16, 64, (g, w, h) => {
    g.fillStyle = 'rgb(70,70,70)'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h * 0.5);
  }),
  dash: canvasTex(16, 128, (g, w, h) => {
    g.fillStyle = 'rgb(40,40,40)'; g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, 0, h * 0.35);
    grd.addColorStop(0, '#fff'); grd.addColorStop(1, 'rgb(40,40,40)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h * 0.35);
  }),
  checker: canvasTex(64, 16, (g, w, h) => {
    for (let x = 0; x < 8; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#fff' : 'rgb(20,20,20)';
      g.fillRect(x * 8, y * 8, 8, 8);
    }
  }),
  chevron: canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 14; g.lineJoin = 'miter';
    for (const y of [30, 70, 110]) {
      g.beginPath(); g.moveTo(14, y + 20); g.lineTo(w / 2, y - 14); g.lineTo(w - 14, y + 20); g.stroke();
    }
  }, { repeat: false }),
  hex: canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 3;
    const r = 16, dx = r * Math.sqrt(3);
    for (let row = -1; row < 7; row++) for (let col = -1; col < 6; col++) {
      const cx = col * dx + (row % 2 ? dx / 2 : 0), cy = row * r * 1.5;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 6 + k * Math.PI / 3;
        const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        k ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath(); g.stroke();
    }
  }),
  dot: canvasTex(64, 64, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, { repeat: false }),
};

export function setAnisotropy(n) {
  for (const t of Object.values(Tex)) { t.anisotropy = n; t.needsUpdate = true; }
}

const basic = (opts, role, k, pulse = 0) => Colors.bindMat(new THREE.MeshBasicMaterial(opts), role, k, pulse);
const offset = (f, u) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: u });
const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

export const Shared = { time: { value: 0 } };

// ── Shared FX: beat level + grid shockwave ripples ───────────────────

const RIPS = 6;
export const FX = {
  beat: { value: 0 },
  rip: { value: Array.from({ length: RIPS }, () => new THREE.Vector4(0, 0, -100, 0)) },
  ripCol: { value: Array.from({ length: RIPS }, () => new THREE.Color()) },
  next: 0,
};

/** Fire a shockwave ring across the grid from world (x, z). Shows on the model too. */
export function ripple(x, z, strength = 1, role = 'crystal') {
  const i = FX.next++ % RIPS;
  FX.rip.value[i].set(x, z, Shared.time.value, strength);
  FX.ripCol.value[i].copy(Colors.get(role, 1.8));
}

const RIPS_ACTIVE = C.FX_HEAVY ? RIPS : 0;
const RIPPLE_GLSL = /* glsl */`
uniform float uBeat;
uniform float uFxTime;
uniform vec4 uRip[${RIPS}];
uniform vec3 uRipCol[${RIPS}];
vec3 rippleAt(vec2 p) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${RIPS_ACTIVE}; i++) {
    float age = uFxTime - uRip[i].z;
    if (age < 0.0 || age > 2.6) continue;
    float d = length(p - uRip[i].xy);
    float x = (d - age * 75.0) / 3.5;
    acc += uRipCol[i] * exp(-x * x) * (1.0 - age / 2.6) * uRip[i].w;
  }
  return acc;
}`;

function fxUniforms(sh) {
  sh.uniforms.uBeat = FX.beat;
  sh.uniforms.uFxTime = Shared.time;
  sh.uniforms.uRip = FX.rip;
  sh.uniforms.uRipCol = FX.ripCol;
}

/**
 * Grid materials: lines swell on the beat and light up as shockwaves roll past.
 * Uses object-space position, which is world units for both the full world and
 * the tabletop copy — so ripples show on the model in the right place.
 */
function gridFx(mat, beatAmp = 0.45) {
  mat.onBeforeCompile = (sh) => {
    fxUniforms(sh);
    sh.vertexShader = 'varying vec3 vFxPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFxPos = transformed;');
    sh.fragmentShader = 'varying vec3 vFxPos;\n' + RIPPLE_GLSL + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
  float fxLine = 1.0;
  #ifdef USE_MAP
    fxLine = smoothstep(0.15, 0.7, sampledDiffuseColor.g);
  #endif`)
      .replace('#include <opaque_fragment>', `outgoingLight = outgoingLight * (1.0 + uBeat * ${beatAmp.toFixed(2)} * fxLine) + rippleAt(vFxPos.xz) * (0.15 + 0.85 * fxLine);
  #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'gridfx' + beatAmp;
  return mat;
}

/** Crystals shimmer, pulse on the beat, and flash when a shockwave passes. */
function crystalFx(mat) {
  mat.onBeforeCompile = (sh) => {
    fxUniforms(sh);
    sh.vertexShader = 'varying vec3 vFxPos;\nvarying float vPhase;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
    vFxPos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
    vPhase = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
  #else
    vFxPos = transformed; vPhase = 0.0;
  #endif`);
    sh.fragmentShader = 'varying vec3 vFxPos;\nvarying float vPhase;\n' + RIPPLE_GLSL + '\n' + sh.fragmentShader
      .replace('#include <opaque_fragment>', `outgoingLight = outgoingLight * (0.82 + 0.3 * sin(uFxTime * 2.4 + vPhase) + uBeat * 0.35) + rippleAt(vFxPos.xz) * 1.2;
  #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'crystalfx';
  return mat;
}

// ── Custom shaders ────────────────────────────────────────────────────

const OCEAN_VS = /* glsl */`
uniform float uTime;
uniform vec2 uShift; // keeps the pattern continuous when the ocean moves between islands
varying vec2 vW;
varying float vH;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  // Swell calms far out, where the horizon mesh gets too coarse to carry it.
  float calm = 1.0 - smoothstep(450.0, 1100.0, length(p.xz));
  vec2 w = p.xz + uShift;
  float h = (sin(w.x * 0.06 + uTime * 0.9) * 1.2 + sin(w.y * 0.08 - uTime * 1.3) * 0.9
          + sin((w.x + w.y) * 0.03 + uTime * 0.5) * 1.5) * calm;
  p.y += h;
  vH = h;
  vW = w;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
// Cyber ocean: hot-pink grid, drifting patches of TV static, glitch bands,
// crests that catch the light, everything pumping on the beat.
const OCEAN_FS = /* glsl */`
uniform vec3 uLine;
uniform vec3 uBase;
uniform vec3 uStatic;
uniform float uTime;
uniform float uBeat;
varying vec2 vW;
varying float vH;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 q = vW / 6.0;
  vec2 fw = max(fwidth(q), vec2(1e-4));
  vec2 gq = abs(fract(q - 0.5) - 0.5);
  vec2 g = gq / fw;
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float halo = 1.0 - smoothstep(0.0, 0.14, min(gq.x, gq.y));
  // LOD: once 6 m cells shrink to a few pixels they shimmer, so hand over to a
  // 48 m grid plus a flat glow of the same average brightness.
  float fine = 1.0 - smoothstep(0.12, 0.4, max(fw.x, fw.y));
  vec2 q2 = q / 8.0, fw2 = fw / 8.0;
  vec2 g2 = abs(fract(q2 - 0.5) - 0.5) / fw2;
  float line2 = (1.0 - min(min(g2.x, g2.y), 1.0)) * (1.0 - smoothstep(0.12, 0.4, max(fw2.x, fw2.y)));
  line = line * fine + (line2 * 0.85 + 0.22) * (1.0 - fine);
  halo *= fine;
  // Static: blocky noise flickering at 24 Hz, only inside slowly drifting patches.
  float patchN = vnoise(vW * 0.018 + vec2(uTime * 0.06, -uTime * 0.04));
  float patchMask = smoothstep(0.52, 0.78, patchN);
  vec2 cell = floor(vW * 0.9);
  float st = hash(cell + floor(uTime * 24.0));
  float pick = hash(cell * 1.7 + floor(uTime * 12.0));
  float scan = 0.55 + 0.45 * sin(vW.y * 1.6 + uTime * 34.0);
  // Far away the per-metre static would sparkle, so it fades to its average.
  float stK = 1.0 - smoothstep(0.35, 0.9, max(fw.x, fw.y) * 5.4);
  vec3 staticCol = (mix(uLine * 0.55, uStatic, step(0.6, pick)) * st * scan * stK
                  + mix(uLine * 0.55, uStatic, 0.4) * 0.27 * (1.0 - stK)) * patchMask;
  // Glitch band sweeping across the water.
  float band = clamp(1.0 - abs(fract(vW.y * 0.005 - uTime * 0.11) - 0.5) * 40.0, 0.0, 1.0);
  float crest = smoothstep(1.5, 3.4, vH);
  float pump = 1.0 + uBeat * 0.7;
  vec3 col = uBase * (0.65 + 0.2 * vH / 3.0)
           + uLine * (line * pump + halo * 0.22 * pump + band * (line + 0.25) * 0.8 + crest * 0.3)
           + staticCol;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// Embers: pink motes drifting up out of the abyss.
const EMBER_VS = /* glsl */`
attribute float seed;
uniform float uTime;
uniform float uLowY;
varying float vA;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float rise = mod(seed * 31.0 + uTime * (1.5 + fract(seed * 7.3) * 2.5), 30.0);
  p.y = uLowY + rise;
  p.x += sin(uTime * 0.7 + seed * 12.0) * 1.2;
  p.z += cos(uTime * 0.6 + seed * 9.0) * 1.2;
  vA = (1.0 - rise / 30.0) * (0.55 + 0.45 * sin(uTime * 6.0 + seed * 40.0));
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(260.0 / -mvPosition.z, 1.5, 18.0);
  #include <fog_vertex>
}`;
const EMBER_FS = /* glsl */`
uniform vec3 uColor;
varying float vA;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float k = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor * k * vA, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const CLOUD_VS = /* glsl */`
varying vec2 vUv;
varying vec2 vW;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = position.xz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const CLOUD_FS = /* glsl */`
uniform float uTime;
uniform vec3 uA;
uniform vec3 uB;
varying vec2 vUv;
varying vec2 vW;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 c = vUv - 0.5;
  float r = length(c) * 2.0;
  float edge = smoothstep(1.0, 0.35, r);
  float n = hash(floor(vW * 1.3) + floor(uTime * 20.0));
  float band = 0.55 + 0.45 * sin(vW.y * 0.9 + uTime * 7.0);
  vec3 col = mix(uA, uB, n) * band;
  gl_FragColor = vec4(col, edge * (0.14 + 0.3 * n));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

function fogShader(vs, fs, extra, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, extra]),
    vertexShader: vs, fragmentShader: fs, fog: true, ...opts,
  });
}

function makeOcean() {
  const m = fogShader(OCEAN_VS, OCEAN_FS, {
    uTime: { value: 0 }, uBeat: { value: 0 }, uShift: { value: new THREE.Vector2() },
    uLine: { value: new THREE.Color() }, uBase: { value: new THREE.Color() }, uStatic: { value: new THREE.Color() },
  });
  m.uniforms.uTime = Shared.time;
  m.uniforms.uBeat = FX.beat;
  Colors.bind(m.uniforms.uLine.value, 'fog', 2.8);   // bright pink grid
  Colors.bind(m.uniforms.uBase.value, 'fog', 0.07);
  Colors.bind(m.uniforms.uStatic.value, 'crystal', 0.9);
  return m;
}

function makeEmbers() {
  const m = fogShader(EMBER_VS, EMBER_FS, {
    uTime: { value: 0 }, uLowY: { value: 0 }, uColor: { value: new THREE.Color() },
  }, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  m.uniforms.uTime = Shared.time;
  m.uniforms.uLowY.value = -25;
  Colors.bind(m.uniforms.uColor.value, 'fog', 3.0);
  return m;
}

function makeCloud() {
  const m = fogShader(CLOUD_VS, CLOUD_FS, {
    uTime: { value: 0 }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() },
  }, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.uniforms.uTime = Shared.time;
  Colors.bind(m.uniforms.uA.value, 'fog', 0.7);
  Colors.bind(m.uniforms.uB.value, 'crystal', 0.55);
  return m;
}

// ── The material set ─────────────────────────────────────────────────

export const Mats = {
  midTop: gridFx(basic({ map: Tex.grid }, 'crystal', 0.34)),
  highTop: gridFx(basic({ map: Tex.grid }, 'fog', 0.62)),
  lowFloor: gridFx(basic({ map: Tex.grid }, 'fog', 2.4), 0.7),          // bright pink abyss floor
  // Walls wear the floor's grid so cliffs read as ground, not sky.
  wall: gridFx(basic({ vertexColors: true, map: Tex.grid }, 'crystal', 0.4)),
  wallDouble: gridFx(basic({ vertexColors: true, side: THREE.DoubleSide, map: Tex.grid }, 'crystal', 0.4)),
  // Walls dropping into the low tier glow pink from below.
  lowWall: gridFx(basic({ vertexColors: true, map: Tex.grid }, 'fog', 1.6), 0.6),
  rim: Colors.bindMat(new THREE.LineBasicMaterial({}), 'crystal', 0.95, 0.8),
  trackSurf: basic({ map: Tex.track, ...offset(-1, -4) }, 'holo', 0.85),
  edge: basic({ map: Tex.edge, ...additive, ...offset(-2, -8), side: THREE.DoubleSide }, 'holo', 1.6, 0.5),
  rail: basic({ ...additive, opacity: 0.4, side: THREE.DoubleSide }, 'holo', 1.0),
  lightStrip: basic({ map: Tex.dash, ...additive, side: THREE.DoubleSide }, 'holo', 1.6, 0.4),
  roof: gridFx(basic({ map: Tex.grid, side: THREE.DoubleSide, ...offset(-1, -4) }, 'fog', 0.62)),
  gate: basic({}, 'holo', 1.25),
  gateGlow: basic({ ...additive, opacity: 0.18, side: THREE.DoubleSide }, 'holo', 1.0, 0.8),
  checker: basic({ map: Tex.checker, ...offset(-2, -8) }, 'holo', 0.9),
  crystal: crystalFx(basic({ vertexColors: true }, 'crystal', 1.0)),
  crystalGlow: basic({ ...additive, opacity: 0.2 }, 'crystal', 0.7, 1.2),
  boostChevron: basic({ map: Tex.chevron, ...additive, ...offset(-3, -12), side: THREE.DoubleSide }, 'holo', 1.6, 0.8),
  boostGem: basic({ vertexColors: true }, 'holo', 1.4),
  spike: basic({ vertexColors: true }, 'fog', 2.4, 0.6),  // pink spikes in the abyss
  spire: basic({ vertexColors: true, map: Tex.grid }, 'crystal', 0.45),
  shard: basic({ vertexColors: true }, 'crystal', 1.2),
  tunnelLine: Colors.bindMat(new THREE.LineDashedMaterial({ dashSize: 3, gapSize: 3 }), 'holo', 1.2),
  beacon: basic({ ...additive, opacity: 0.55, side: THREE.DoubleSide }, 'holo', 1.2),
  ghost: basic({ ...additive, opacity: 0.5, side: THREE.DoubleSide, wireframe: false }, 'crystal', 1.0),
  ocean: makeOcean(),
  embers: makeEmbers(),
  cloud: makeCloud(),
};

// ── Geometry helpers ─────────────────────────────────────────────────

/** Octahedron crystal with baked per-face shading (fake lighting, zero cost). */
export function crystalGeometry(sx = 0.55, sy = 1.9) {
  let g = new THREE.OctahedronGeometry(1, 0);
  if (g.index) g = g.toNonIndexed();
  g.scale(sx, sy, sx);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const L = new THREE.Vector3(0.45, 1, 0.3).normalize();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const k = 0.35 + 0.65 * Math.max(0, n.dot(L));
    for (let j = 0; j < 3; j++) col.set([k, k, k * 1.05], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Pyramid spike with a dark base and a glowing tip. Base at y=0, tip at y=1. */
export function spikeGeometry(sides = 4) {
  const g = new THREE.ConeGeometry(1, 1, sides, 1);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = 0.04 + 0.96 * Math.pow(y, 2.2);
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Short four-sided spire dressed in the floor grid (4 tiles around, 2 up). */
export function spireGeometry() {
  const g = new THREE.ConeGeometry(1, 1, 4, 2);
  g.translate(0, 0.5, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 2);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = 0.7 + 0.9 * pos.getY(i);
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export const Geo = {
  spire: spireGeometry(),
  crystal: crystalGeometry(),
  gem: crystalGeometry(0.5, 1.2),
  spike4: spikeGeometry(4),
  spike3: spikeGeometry(3),
};
