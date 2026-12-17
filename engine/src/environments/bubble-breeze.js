// Bubble Breeze: the VR version of chery-winder.com's breeze_bg.js.
//
// The original is 50 white-ringed bubbles, 10–30 px, drifting across the page
// on a breeze that sways: each frame a bubble moves right by
// (sin(t)·0.8 + 1.2)·size/15 and up or down by −cos(t + 110°)·size/15, so big
// bubbles move faster, and they all sway together. They fade out near the
// window's edges and wrap round to the other side.
//
// Here the bubbles fill the space around you. The breeze blows them past and
// around you, its heading slowly turning so they circle you over time; they
// fade in and out at the edges of the space and near you, and wrap round
// upwind. Hold a trigger to blow a gust of wind along your ray. The page's
// gradient is the sky.

import * as THREE from 'three';
import { createSky } from './sky.js';

const COUNT = 520;
const R_MIN = 3.6;          // keep clear of the drum of panels (2.5 m)
const R_MAX = 24;           // edge of the space
const Y_MIN = -7, Y_MAX = 13;
const FADE = 3;             // fade distance at the edges (m), like the original's 100 px
const SIZE_MIN = 0.175, SIZE_MAX = 0.525; // the original's 10–30 px (halved after the first Quest look)
const SPEED = 2.3;          // m/s per m of bubble size at the original's mean breeze (doubled with the halved sizes, so speeds stay the same)
const TURN = 0.035;         // how fast the breeze's heading turns (rad/s)
const GUST = 9;             // gust strength (m/s) at the ray

export function createBubbleBreeze(scene, { palette }) {
  const group = new THREE.Group();
  scene.add(group);
  const sky = createSky(palette);
  group.add(sky.mesh);

  // ── Bubbles ──
  const pos = new Float32Array(COUNT * 3);
  const vel = new Float32Array(COUNT * 3);  // extra velocity from gusts
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const alpha = new Float32Array(COUNT);
  const border = new Float32Array(COUNT);
  let heading = Math.random() * Math.PI * 2;

  function spawn(i, upwind) {
    let x, z, y = Y_MIN + Math.random() * (Y_MAX - Y_MIN);
    if (upwind) {
      // come in from the upwind edge, spread across the breeze
      const wx = Math.sin(heading), wz = -Math.cos(heading);
      const across = (Math.random() * 2 - 1) * R_MAX * 0.9;
      const back = Math.sqrt(Math.max(0, R_MAX * R_MAX - across * across)) - 0.5;
      x = -wx * back + wz * across * -1; z = -wz * back + wx * across;
    } else {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(R_MIN * R_MIN + Math.random() * (R_MAX * R_MAX - R_MIN * R_MIN));
      x = Math.sin(a) * r; z = -Math.cos(a) * r;
    }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vel[i * 3 + 1] = vel[i * 3 + 2] = 0;
    const s = Math.random();
    size[i] = SIZE_MIN + s * (SIZE_MAX - SIZE_MIN);
    border[i] = 5 / (10 + s * 20) * 0.5;   // the original's 5 px border on a 10–30 px bubble
    phase[i] = (Math.random() - 0.5) * 40;  // degrees: mostly in step, like the original
  }
  for (let i = 0; i < COUNT; i++) spawn(i, false);

  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const aPos = new THREE.InstancedBufferAttribute(pos, 3); aPos.setUsage(THREE.DynamicDrawUsage);
  const aAlpha = new THREE.InstancedBufferAttribute(alpha, 1); aAlpha.setUsage(THREE.DynamicDrawUsage);
  const aSize = new THREE.InstancedBufferAttribute(size, 1); aSize.setUsage(THREE.DynamicDrawUsage);
  const aBorder = new THREE.InstancedBufferAttribute(border, 1); aBorder.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aPos', aPos); geo.setAttribute('aAlpha', aAlpha);
  geo.setAttribute('aSize', aSize); geo.setAttribute('aBorder', aBorder);
  geo.instanceCount = COUNT;

  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute vec3 aPos; attribute float aAlpha; attribute float aSize; attribute float aBorder;
      varying vec2 vUv; varying float vAlpha; varying float vBorder;
      void main(){
        vUv = uv; vAlpha = aAlpha; vBorder = aBorder;
        vec4 mv = modelViewMatrix * vec4(aPos, 1.0);   // a billboard: always faces you
        mv.xy += position.xy * aSize;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv; varying float vAlpha; varying float vBorder;
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float aa = fwidth(r) * 1.3;
        float ring = smoothstep(1.0 - vBorder * 2.0 - aa, 1.0 - vBorder * 2.0, r) * (1.0 - smoothstep(1.0 - aa, 1.0, r));
        float inside = 1.0 - smoothstep(1.0 - aa, 1.0, r);
        // a faint fill and a soft highlight so they read as bubbles, not just rings
        float sheen = 0.05 * inside + 0.22 * inside * smoothstep(0.55, 0.0, length(p - vec2(-0.35, 0.35)));
        float a = max(ring, sheen) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(1.0, 1.0, 1.0, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  group.add(mesh);

  let timer = 0;
  const o = new THREE.Vector3();

  return {
    group,
    count: COUNT,
    update(dt, time, pointers = [], centre = null) {
      if (centre) group.position.copy(centre);
      sky.update(dt);
      timer = (timer + 60 * dt) % 360;      // the original's 1° per frame
      heading += TURN * dt;
      const wx = Math.sin(heading), wz = -Math.cos(heading);

      // gusts along each ray whose trigger is held
      const gusts = [];
      for (const p of pointers) if (p.pressed && p.origin && p.dir) {
        o.copy(p.origin).sub(group.position);
        gusts.push({ ox: o.x, oy: o.y, oz: o.z, dx: p.dir.x, dy: p.dir.y, dz: p.dir.z });
      }
      const damp = Math.pow(0.35, dt);

      for (let i = 0; i < COUNT; i++) {
        const k = i * 3;
        const t = (timer + phase[i]) * Math.PI / 180;
        const s = size[i] * SPEED;
        const along = (Math.sin(t) * 0.8 + 1.2) * s;   // the breeze, swaying in strength
        const upd = -Math.cos(t + 110 * Math.PI / 180) * s * 0.6;
        let x = pos[k], y = pos[k + 1], z = pos[k + 2];
        for (const g of gusts) {
          const rx = x - g.ox, ry = y - g.oy, rz = z - g.oz;
          const proj = rx * g.dx + ry * g.dy + rz * g.dz;
          if (proj < 0) continue;
          const px = rx - g.dx * proj, py = ry - g.dy * proj, pz = rz - g.dz * proj;
          const d = Math.sqrt(px * px + py * py + pz * pz);
          const reach = 1.2 + proj * 0.18;
          if (d < reach) {
            const f = GUST * (1 - d / reach) * dt;
            vel[k] += g.dx * f + (px / (d + 1e-3)) * f * 0.3;
            vel[k + 1] += g.dy * f + (py / (d + 1e-3)) * f * 0.3;
            vel[k + 2] += g.dz * f + (pz / (d + 1e-3)) * f * 0.3;
          }
        }
        x += (wx * along + vel[k]) * dt;
        y += (upd + vel[k + 1]) * dt;
        z += (wz * along + vel[k + 2]) * dt;
        vel[k] *= damp; vel[k + 1] *= damp; vel[k + 2] *= damp;

        // wrap: past the edge → back in upwind; top ↔ bottom
        const r = Math.sqrt(x * x + z * z);
        if (r > R_MAX) { spawn(i, true); x = pos[k]; y = pos[k + 1]; z = pos[k + 2]; }
        if (y > Y_MAX) y = Y_MIN + 0.1; else if (y < Y_MIN) y = Y_MAX - 0.1;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;

        // fade near every edge of the space, and near you, like the original's edge fade
        const rr = Math.sqrt(x * x + z * z);
        const edge = Math.min(R_MAX - rr, rr - R_MIN + 0.8, y - Y_MIN, Y_MAX - y);
        alpha[i] = Math.max(0, Math.min(1, edge / FADE)) * 0.85;
      }
      aPos.needsUpdate = true; aAlpha.needsUpdate = true; aSize.needsUpdate = true; aBorder.needsUpdate = true;
    },
    setPalette(p) { sky.setPalette(p); },
    dispose() {
      scene.remove(group);
      sky.dispose(); geo.dispose(); base.dispose(); mat.dispose();
    },
  };
}
