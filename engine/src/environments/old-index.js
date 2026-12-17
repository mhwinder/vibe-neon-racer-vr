// Old Index: the VR version of chery-winder.com's canvas/index_bg.js, the old
// mhwinder.com background.
//
// The original is a gradient (#330066 at the top, #660033 at the bottom) behind
// a grid of 80 px black tiles with 5 px gaps. Each tile's darkness is
// 1 − clamp(sin((i + j)·0.5 − t)), with t going up 1° a frame, so diagonal
// bands of tiles fade away to show the gradient and back again.
//
// Here you stand in a round room of those tiles: a floor at your real floor
// height and a wall 16 m out, open to the gradient sky above. The same wave
// runs across the floor and climbs the wall in spirals. Dark tiles stand a
// little proud of the surface. The tiles are glossy, bevelled glass: where you
// point, a light from your hand puts a sheen on them, glinting on their rims;
// pull the trigger to send a ring of sheen rippling out from that spot.

import * as THREE from 'three';
import { createSky } from './sky.js';

const COLOURS = ['#660033', '#330066'];   // bottom, top
const CELL = 1.0;              // m, the original's 80 px
const TILE = CELL * 70 / 80;   // tile without its gaps
const WALL_R = 16;             // m
const WALL_ROWS = 13;
const WAVE_DEG_PER_S = 60;     // original: +1° a frame at 60 fps
const TORCH_R = 2.6;           // m, the sheen's reach around where you point
const RIPPLES = 6, RIPPLE_SPEED = 7, RIPPLE_LIFE = 3.2;
const LIFT = 0.12;             // how far a dark tile stands proud (m)

export function createOldIndex(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const sky = createSky(COLOURS, { darkenBelow: 0.25 });
  group.add(sky.mesh);

  // ── Tiles: floor (kind 0) and wall (kind 1) ──
  const cells = [], centres = [], kinds = [];
  const n = Math.floor(WALL_R / CELL);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
    if (Math.hypot(x, z) > WALL_R - 0.8) continue;
    cells.push(i, j); centres.push(x, 0, z); kinds.push(0);
  }
  const cols = Math.round((2 * Math.PI * WALL_R) / CELL);
  for (let c = 0; c < cols; c++) for (let r = 0; r < WALL_ROWS; r++) {
    const a = (c / cols) * Math.PI * 2;
    cells.push(c, r); centres.push(Math.sin(a) * WALL_R, (r + 0.5) * CELL, -Math.cos(a) * WALL_R); kinds.push(1);
  }
  const count = kinds.length;

  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(TILE, TILE);
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cells), 2));
  geo.setAttribute('aCentre', new THREE.InstancedBufferAttribute(new Float32Array(centres), 3));
  geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(kinds), 1));
  geo.instanceCount = count;

  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, -99)); // xyz, start time
  const torches = [new THREE.Vector4(), new THREE.Vector4()];                           // xyz, strength
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uWave: { value: 0 }, uTime: { value: 0 }, uFloor: { value: -1.6 },
      uRipple: { value: ripples }, uTorch: { value: torches },
      uLight: { value: new THREE.Vector3(0, 0, 0) },   // the pointing hand, group-local
    },
    vertexShader: `
      attribute vec2 aCell; attribute vec3 aCentre; attribute float aKind;
      uniform float uWave; uniform float uTime; uniform float uFloor;
      uniform vec4 uRipple[${RIPPLES}]; uniform vec4 uTorch[2];
      varying vec2 vUv; varying float vDark; varying float vFade; varying float vShine;
      varying vec3 vPos; varying vec3 vWorld; varying vec3 vNrm; varying vec3 vRight; varying vec3 vUp;
      void main(){
        vUv = uv;
        vec3 c = aCentre; c.y += uFloor;
        // the original: darkness = 1 − clamp(sin((i + j)·0.5 − t))
        float dark = 1.0 - clamp(sin((aCell.x + aCell.y) * 0.5 - uWave), 0.0, 1.0);
        // where you point, a sheen
        float shine = 0.0;
        for (int i = 0; i < 2; i++) {
          float d = distance(c, uTorch[i].xyz);
          shine = max(shine, uTorch[i].w * (1.0 - smoothstep(0.0, ${TORCH_R.toFixed(2)}, d)));
        }
        // ripples from the trigger: an expanding ring of sheen
        for (int i = 0; i < ${RIPPLES}; i++) {
          float age = uTime - uRipple[i].w;
          if (age < 0.0 || age > ${RIPPLE_LIFE.toFixed(1)}) continue;
          float d = distance(c, uRipple[i].xyz) - age * ${RIPPLE_SPEED.toFixed(1)};
          shine = max(shine, exp(-d * d / 1.2) * (1.0 - age / ${RIPPLE_LIFE.toFixed(1)}));
        }
        vShine = shine;
        vDark = dark;
        // fade the floor out towards the wall's foot and the wall towards its top
        vFade = aKind < 0.5 ? 1.0 : 1.0 - smoothstep(${(WALL_ROWS - 4).toFixed(1)}, ${WALL_ROWS.toFixed(1)}, aCentre.y);
        vec3 nrm, right, up;
        if (aKind < 0.5) { nrm = vec3(0.0, 1.0, 0.0); right = vec3(1.0, 0.0, 0.0); up = vec3(0.0, 0.0, -1.0); }
        else { nrm = -normalize(vec3(c.x, 0.0, c.z)); up = vec3(0.0, 1.0, 0.0); right = cross(up, nrm); }
        vec3 p = c + nrm * dark * ${LIFT.toFixed(2)} + right * position.x + up * position.y;
        vPos = p; vWorld = (modelMatrix * vec4(p, 1.0)).xyz; vNrm = nrm; vRight = right; vUp = up;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uLight;
      varying vec2 vUv; varying float vDark; varying float vFade; varying float vShine;
      varying vec3 vPos; varying vec3 vWorld; varying vec3 vNrm; varying vec3 vRight; varying vec3 vUp;
      void main(){
        float a = vDark * vFade;
        // a faint plum rim so dark tiles read against each other in the headset
        vec2 e = min(vUv, 1.0 - vUv);
        float rim = 1.0 - smoothstep(0.0, 0.05, min(e.x, e.y));
        vec3 col = mix(vec3(0.0), vec3(0.45, 0.2, 0.55), rim * 0.6);
        // Sheen: each tile is a sheet of glossy glass with a bevelled edge, lit from
        // your hand. Glare across the face, bright glints on the bevel.
        float s = 0.0;
        if (vShine > 0.004) {
          vec2 p = vUv - 0.5;
          vec2 g = abs(p.x) > abs(p.y) ? vec2(sign(p.x), 0.0) : vec2(0.0, sign(p.y));
          float bevel = smoothstep(0.34, 0.5, max(abs(p.x), abs(p.y)));
          vec2 tilt = g * bevel * 1.3 + p * 0.4;
          vec3 N = normalize(vNrm + vRight * tilt.x + vUp * tilt.y);
          vec3 V = normalize(cameraPosition - vWorld);
          vec3 L = normalize(uLight - vPos);
          float spec = pow(max(dot(N, normalize(L + V)), 0.0), 30.0);
          s = vShine * vFade * (0.22 + 0.5 * spec + 0.6 * spec * bevel);
        }
        float outA = a + s * (1.0 - a);
        if (outA < 0.004) discard;
        vec3 sheen = vec3(1.0, 0.86, 1.0);
        gl_FragColor = vec4((col * a * (1.0 - s) + sheen * s) / outA, outA);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  group.add(mesh);

  // A ray against the floor and the wall: where it lands first (group-local).
  const local = new THREE.Vector3(), hit = new THREE.Vector3();
  function hitRoom(origin, dir, floorY) {
    local.copy(origin).sub(group.position);
    let best = Infinity;
    if (dir.y < -1e-4) { const t = (floorY - local.y) / dir.y; if (t > 0) best = t; }
    // cylinder x² + z² = R², from inside: the far root
    const a = dir.x * dir.x + dir.z * dir.z;
    if (a > 1e-6) {
      const b = local.x * dir.x + local.z * dir.z, c = local.x * local.x + local.z * local.z - WALL_R * WALL_R;
      const t = (-b + Math.sqrt(Math.max(0, b * b - a * c))) / a;
      if (t > 0 && t < best) best = t;
    }
    if (!isFinite(best)) return null;
    return hit.copy(dir).multiplyScalar(best).add(local);
  }

  let wave = 0, nextRipple = 0;
  const wasPressed = new Map();
  return {
    group, count,
    update(dt, time, pointers = [], centre = null) {
      if (centre) group.position.copy(centre);
      const floorY = -(centre ? centre.y : 1.6);
      sky.update(dt);
      wave = (wave + WAVE_DEG_PER_S * dt) % 360;
      const u = mat.uniforms;
      u.uWave.value = wave * Math.PI / 180; u.uTime.value = time; u.uFloor.value = floorY;
      let k = 0;
      for (const p of pointers) {
        if (!p.origin || !p.dir) continue;
        const h = hitRoom(p.origin, p.dir, floorY);
        const pressed = !!p.pressed, before = wasPressed.get(p.id);
        wasPressed.set(p.id, pressed);
        if (!h) continue;
        if (k < 2) {
          const t = torches[k++];
          t.w += ((pressed ? 1 : 0.75) - t.w) * Math.min(1, dt * 8);
          t.x = h.x; t.y = h.y; t.z = h.z;
          if (k === 1) u.uLight.value.copy(p.origin).sub(group.position);
        }
        if (pressed && !before) { ripples[nextRipple].set(h.x, h.y, h.z, time); nextRipple = (nextRipple + 1) % RIPPLES; }
      }
      for (; k < 2; k++) torches[k].w = Math.max(0, torches[k].w - dt * 3);
    },
    setPalette() { /* the old index keeps its own colours */ },
    dispose() {
      scene.remove(group);
      sky.dispose(); geo.dispose(); quad.dispose(); mat.dispose();
    },
  };
}
