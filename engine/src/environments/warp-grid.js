// Warp Grid: the VR version of chery-winder.com's animated_bg.js.
//
// The original is a checkerboard of white-bordered boxes behind the page. Each
// box morphs square → circle → square on a staggered timer, so a wave runs
// across the grid; the hidden half of the checkerboard fades in near the mouse
// and the visible half brightens.
//
// Here the boxes tile a dome around you, all in one instanced mesh. A shader
// draws each panel's border as a rounded rectangle whose corner radius follows
// the same timer. Where a controller ray (or the mouse) meets the dome, panels
// glow in, lean towards you, and the glow lingers along the ray's path. Pull
// the trigger and the wave speeds up. The page's gradient is the sky behind.
//
// Each panel is shaded as a slightly domed sheet of glass with a bevelled rim,
// for a specular sheen: one light circles the dome slowly, another rides out
// along your ray so panels glint where you point.

import * as THREE from 'three';
import { createSky } from './sky.js';

const DOME_R = 17;          // m
const CELL = 1.73;          // panel size (m): 3× the area of the first build's 1 m panels
const STEP = 2.08;          // panel + gap, the original's 100 px + 20 px proportions (≈ 1/3 the panels)
const ELEV_MIN = -48 * Math.PI / 180, ELEV_MAX = 72 * Math.PI / 180;
const GLOW_R = 4.5;         // glow radius in metres on the dome (≈ 2 panels, like the original's 250 px)
const TRAIL = 6;            // glow samples kept per pointer
const MAX_GLOW = 16;
const WAVE_DEG_PER_S = 30;  // original: +0.5° per frame at 60 fps
const PUSH = 1.6;           // how far a glowing panel leans in (m)

export function createWarpGrid(scene, { palette }) {
  const group = new THREE.Group();
  scene.add(group);

  // ── Sky: the page gradient ──
  const sky = createSky(palette);
  group.add(sky.mesh);

  // ── The panels ──
  // Rows of constant elevation; each row has as many panels as fit its circumference.
  const rows = [];
  const arc = (ELEV_MAX - ELEV_MIN) * DOME_R;
  const nRows = Math.floor(arc / STEP);
  for (let r = 0; r < nRows; r++) {
    const el = ELEV_MIN + (r + 0.5) * (STEP / DOME_R);
    const circ = 2 * Math.PI * DOME_R * Math.cos(el);
    const n = Math.max(6, Math.floor(circ / STEP));
    rows.push({ el, n });
  }
  const count = rows.reduce((s, r) => s + r.n, 0);

  const geo = new THREE.InstancedBufferGeometry();
  const base = new THREE.PlaneGeometry(CELL, CELL);
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const aDir = new Float32Array(count * 3);     // direction from dome centre
  const aPhase = new Float32Array(count);       // the original's n * 10°
  const aHidden = new Float32Array(count);      // the checkerboard's hidden half
  const aScale = new Float32Array(count);       // shrink panels near the top/bottom rows a touch
  let i = 0;
  rows.forEach((row, r) => {
    const twist = (r % 2) * 0.5; // offset alternate rows so columns don't line up into seams
    for (let c = 0; c < row.n; c++, i++) {
      const az = ((c + twist) / row.n) * Math.PI * 2;
      const ce = Math.cos(row.el);
      aDir[i * 3] = Math.sin(az) * ce; aDir[i * 3 + 1] = Math.sin(row.el); aDir[i * 3 + 2] = -Math.cos(az) * ce;
      aPhase[i] = (r * 31 + c) * 10;     // row-major index × 10°, like the original
      aHidden[i] = (r + c) % 2;
      aScale[i] = 1;
    }
  });
  geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(aDir, 3));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(aPhase, 1));
  geo.setAttribute('aHidden', new THREE.InstancedBufferAttribute(aHidden, 1));
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 1));
  geo.instanceCount = count;

  const glow = new Float32Array(MAX_GLOW * 4); // xyz = direction on the dome, w = strength
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uWave: { value: 0 },
      uGlow: { value: glow },
      uGlowCos: { value: Math.cos(GLOW_R / DOME_R) },
      uR: { value: DOME_R },
      uPush: { value: PUSH },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uKey: { value: new THREE.Vector3(0, 0.5, 1).normalize() },  // the circling light's direction
      uHand: { value: new THREE.Vector4(0, 0, 0, 0) },            // xyz = hand position, w = on
    },
    vertexShader: `
      attribute vec3 aDir; attribute float aPhase; attribute float aHidden; attribute float aScale;
      uniform float uWave; uniform vec4 uGlow[${MAX_GLOW}]; uniform float uGlowCos; uniform float uR; uniform float uPush;
      varying vec2 vUv; varying float vRadius; varying float vAlpha; varying float vGlow;
      varying vec3 vWorld; varying vec3 vRight; varying vec3 vUp; varying vec3 vN;
      void main(){
        vUv = uv;
        // corner radius: the original's (n*10 + timer) % 360, ramping 0 → 80 px and back on a 100 px box
        float t = mod(aPhase + uWave, 360.0);
        float k = t < 180.0 ? t / 180.0 : (360.0 - t) / 180.0;
        vRadius = min(0.5, 0.8 * k);
        // glow from the pointers
        float g = 0.0;
        for (int i = 0; i < ${MAX_GLOW}; i++) {
          float c = dot(aDir, uGlow[i].xyz);
          float d = clamp((c - uGlowCos) / (1.0 - uGlowCos), 0.0, 1.0); // 1 at the centre, 0 at the edge
          g = max(g, d * uGlow[i].w);
        }
        vGlow = g;
        vAlpha = aHidden > 0.5 ? g : 0.5 + 0.5 * g;
        // place and orient the panel on the dome, facing the centre
        vec3 n = normalize(aDir);
        vec3 up0 = abs(n.y) > 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(up0, n));
        vec3 up = cross(n, right);
        vec3 centre = n * (uR - uPush * g * g);
        float s = aScale * (1.0 + 0.08 * g);
        vec3 p = centre - right * position.x * s + up * position.y * s;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz; vRight = right; vUp = up; vN = n;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 uTint; uniform vec3 uKey; uniform vec4 uHand;
      varying vec2 vUv; varying float vRadius; varying float vAlpha; varying float vGlow;
      varying vec3 vWorld; varying vec3 vRight; varying vec3 vUp; varying vec3 vN;
      float sdRound(vec2 p, float b, float r) {
        vec2 q = abs(p) - vec2(b - r);
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      }
      void main(){
        if (vAlpha < 0.004) discard;
        vec2 p = vUv - 0.5;
        float d = sdRound(p, 0.5, vRadius);
        float aa = fwidth(d) * 1.2;
        float w = 0.05;                                   // the original's 5 px border on 100 px
        float ring = smoothstep(-w - aa, -w, d) * (1.0 - smoothstep(-aa, 0.0, d));
        float fill = (1.0 - smoothstep(-aa, 0.0, d)) * 0.10 * vGlow;   // faint fill while glowing
        float inside = 1.0 - smoothstep(-aa, 0.0, d);
        // Sheen: each panel is a slightly domed sheet of glass with a bevelled rim.
        // The surface normal tilts out towards the rounded-rect edge (the bevel)
        // and gently across the whole face (the dome).
        vec2 q = abs(p) - vec2(0.5 - vRadius);
        vec2 g = (q.x > 0.0 && q.y > 0.0) ? normalize(q) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
        g *= sign(p + 1e-5);
        float bevel = smoothstep(-0.12, 0.0, d);
        vec2 tilt = g * bevel * 1.4 + p * 0.5;
        vec3 N = normalize(-vRight * tilt.x + vUp * tilt.y - vN);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 Hk = normalize(uKey + V);
        float spec = pow(max(dot(N, Hk), 0.0), 48.0) * 0.8;
        if (uHand.w > 0.0) {
          vec3 Lh = normalize(uHand.xyz - vWorld);
          spec += pow(max(dot(N, normalize(Lh + V)), 0.0), 140.0) * 1.4 * uHand.w;
        }
        float sheen = spec * inside * (0.35 + 0.65 * bevel);
        float a = (max(ring, fill) + sheen) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uTint, min(a, 1.0));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  group.add(mesh);

  // ── Pointer trails ──
  const trails = new Map(); // pointer id → [{dir, w}]
  const tmp = new THREE.Vector3(), oc = new THREE.Vector3();
  let wave = 0, speed = 1, sampleT = 0;

  function hitDome(origin, dir, centre) {
    // ray from inside the sphere: take the far root
    oc.copy(origin).sub(centre);
    const b = oc.dot(dir), c = oc.lengthSq() - DOME_R * DOME_R;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b + Math.sqrt(disc);
    return tmp.copy(dir).multiplyScalar(t).add(oc).normalize();
  }

  return {
    group,
    count,
    update(dt, time, pointers = [], centre = null) {
      if (centre) group.position.copy(centre);
      sky.update(dt);
      // wave: faster while a trigger is held
      const pressed = pointers.some((p) => p.pressed);
      speed += ((pressed ? 3.5 : 1) - speed) * Math.min(1, dt * 3);
      wave = (wave + WAVE_DEG_PER_S * speed * dt) % 360;
      mat.uniforms.uWave.value = wave;

      // sheen: the key light circles the dome about once a minute; a second
      // light rides 2 m out along your ray (the pressed one first), brighter
      // while the trigger is held
      const ka = time * 0.1;
      mat.uniforms.uKey.value.set(-Math.sin(ka), -0.3, Math.cos(ka)).normalize();
      const hp = pointers.find((p) => p.pressed && p.origin && p.dir) || pointers.find((p) => p.origin && p.dir);
      const hand = mat.uniforms.uHand.value;
      if (hp) hand.set(hp.origin.x + hp.dir.x * 2, hp.origin.y + hp.dir.y * 2, hp.origin.z + hp.dir.z * 2, hp.pressed ? 1 : 0.55);
      else hand.w = 0;

      // glow trails: a new sample every 70 ms, all fading
      sampleT += dt;
      const addSample = sampleT > 0.07; if (addSample) sampleT = 0;
      const seen = new Set();
      for (const p of pointers) {
        if (!p.origin || !p.dir) continue;
        seen.add(p.id);
        const d = hitDome(p.origin, p.dir, group.position);
        if (!d) continue;
        let tr = trails.get(p.id);
        if (!tr) { tr = []; trails.set(p.id, tr); }
        if (!tr.length || addSample) { tr.unshift({ dir: d.clone(), w: 1 }); if (tr.length > TRAIL) tr.pop(); }
        else { tr[0].dir.copy(d); tr[0].w = 1; } // the newest sample follows the ray exactly
      }
      for (const [id, tr] of trails) {
        for (let k = 0; k < tr.length; k++) if (k > 0 || !seen.has(id)) tr[k].w -= dt / 0.6; // linger ~0.6 s
        while (tr.length && tr[tr.length - 1].w <= 0) tr.pop();
        if (!tr.length) trails.delete(id);
      }
      glow.fill(0);
      let n = 0;
      for (const tr of trails.values()) for (const s of tr) {
        if (n >= MAX_GLOW) break;
        glow[n * 4] = s.dir.x; glow[n * 4 + 1] = s.dir.y; glow[n * 4 + 2] = s.dir.z; glow[n * 4 + 3] = Math.max(0, s.w);
        n++;
      }
    },
    setPalette(p) { sky.setPalette(p); },
    dispose() {
      scene.remove(group);
      sky.dispose();
      geo.dispose(); base.dispose(); mat.dispose();
    },
  };
}
