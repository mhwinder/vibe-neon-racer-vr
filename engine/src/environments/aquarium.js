// Aquarium: the VR version of chery-winder.com's canvas/aqua_bg.js.
//
// The original is a side view of a tank: a blue gradient (#33beFF at the top,
// #7777FF at the bottom), 10 translucent bubbles rising with a little jitter,
// and 3 fish. Each fish is a triangle head, 8 rectangular vertebrae (heights
// 65 80 90 95 90 80 65 45 px) and a trapezoid tail; each part bobs on a sine
// wave offset 0.5 rad from the last, so a wiggle runs down the body. A fish
// crosses the screen, then turns back at a new height.
//
// Here you're inside the tank. The fish are built from the same parts as
// blocks, with the original's wiggle (each part bobbing up and down 10 px), and swim straight
// passes past and around you at different depths, turning back at the far
// walls. Bubbles rise from below all around you. Point at a fish and pull the
// trigger to startle it; hold the trigger to blow bubbles from your hand.

import * as THREE from 'three';
import { createSky } from './sky.js';

const WATER = ['#7777FF', '#33beFF'];   // bottom, top
const PX = 1.6 / 295;                   // metres per original pixel: a scale-1 fish is 1.6 m long
const TANK = 12;                        // a fish turns back this far from the centre (m)
const Y_MIN = -1.2, Y_MAX = 3.2;        // fish depths, relative to your head
const NEAR = 2.9;                       // closest a fish's path comes to you (clear of the panels)
const WIGGLE_DEG_PER_S = 180;           // original: +3° per frame at 60 fps
const SPEED = 0.33;                     // m/s per unit of the original's px/frame speed
const BUBBLES = 220;
const BUB_R = 16, BUB_Y0 = -6, BUB_Y1 = 10;
const BLOW_RATE = 14;                   // bubbles a second from a held trigger

// The original's three fish, then a few more of the same kinds.
const FISH = [
  { speed: 2.0, scale: 1.0, color: 'rgb(254,200,100)' },
  { speed: 1.5, scale: 0.5, color: 'rgb(230,230,240)' },
  { speed: 1.2, scale: 0.4, color: 'rgb(254,100,50)' },
  { speed: 1.8, scale: 0.8, color: 'rgb(254,200,100)' },
  { speed: 1.4, scale: 0.45, color: 'rgb(230,230,240)' },
  { speed: 1.6, scale: 0.5, color: 'rgb(230,230,240)' },
  { speed: 1.1, scale: 0.35, color: 'rgb(254,100,50)' },
  { speed: 1.3, scale: 0.42, color: 'rgb(254,100,50)' },
  { speed: 2.2, scale: 0.7, color: 'rgb(254,200,100)' },
  { speed: 1.0, scale: 0.3, color: 'rgb(254,100,50)' },
  { speed: 1.7, scale: 0.6, color: 'rgb(230,230,240)' },
  { speed: 1.25, scale: 0.38, color: 'rgb(254,100,50)' },
  { speed: 1.9, scale: 0.9, color: 'rgb(254,200,100)' },
  { speed: 1.45, scale: 0.4, color: 'rgb(230,230,240)' },
  { speed: 1.15, scale: 0.33, color: 'rgb(254,100,50)' },
  { speed: 1.5, scale: 0.55, color: 'rgb(254,200,100)' },
];
const BONES = [65, 80, 90, 95, 90, 80, 65, 45];
const FREQ = 0.5, OFFSET = 10;

// Unit parts in original pixels, facing +x (the original draws facing −x and flips).
function extrude(points, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 3, bevelSize: 2, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}
function partGeometries() {
  const head = extrude([[50, 0], [5, 30], [5, -30]], 26);
  const tail = extrude([[-200, 10], [-245, 30], [-245, -30], [-200, -10]], 10);
  const bones = BONES.map((h) => {
    const g = new THREE.BoxGeometry(20, h, Math.max(14, h * 0.38));
    return g;
  });
  return { head, tail, bones };
}

export function createAquarium(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const sky = createSky(WATER, { darkenBelow: 0.35 });
  group.add(sky.mesh);

  // Light for the fish (they're the only lit things in the scene).
  const hemi = new THREE.HemisphereLight(0xeaf6ff, 0x3a3a90, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(0.3, 1, 0.2);
  group.add(hemi, sun);

  // ── Light shafts from the surface ──
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; varying vec2 vUv;
      void main(){
        float across = sin(vUv.x * 3.14159);
        float a = across * across * smoothstep(0.0, 0.9, vUv.y) * (0.55 + 0.45 * sin(uTime * 0.7 + vUv.x * 4.0));
        gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * a * 0.11, 1.0);
      }`,
  });
  const shafts = [];
  for (let i = 0; i < 9; i++) {
    const w = 1.5 + Math.random() * 2.5;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 26), shaftMat);
    const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5, r = 7 + Math.random() * 9;
    m.position.set(Math.sin(a) * r, 5, -Math.cos(a) * r);
    m.rotation.set(0, -a, 0.18);
    m.userData = { a, r, sway: Math.random() * 6 };
    shafts.push(m); group.add(m);
  }

  // ── Fish ──
  const parts = partGeometries();
  const fishMats = new Map();
  const fishMat = (c) => {
    if (!fishMats.has(c)) fishMats.set(c, new THREE.MeshLambertMaterial({ color: c, emissive: new THREE.Color(c).multiplyScalar(0.45) }));
    return fishMats.get(c);
  };
  const fish = FISH.map((f, n) => {
    const root = new THREE.Group();
    const body = new THREE.Group();   // pixel units, scaled down
    body.scale.setScalar(PX * f.scale);
    root.add(body);
    const mat = fishMat(f.color);
    const head = new THREE.Mesh(parts.head, mat);
    const tail = new THREE.Mesh(parts.tail, mat);
    const bones = parts.bones.map((g, i) => { const m = new THREE.Mesh(g, mat); m.position.x = -(i * 25 + 10); return m; });
    body.add(head, tail, ...bones);
    // centre the body on the fish's middle
    body.position.x = 100 * PX * f.scale;
    group.add(root);
    const fi = { ...f, root, head, tail, bones, mat, startle: 0, s: 0, len: 0, dir: new THREE.Vector3(), start: new THREE.Vector3() };
    newPass(fi, true);
    return fi;
  });

  // A pass is a straight line across the tank: a random heading, passing at a
  // random distance from you at a random depth.
  function newPass(f, first) {
    const h = Math.random() * Math.PI * 2;
    f.dir.set(Math.cos(h), 0, Math.sin(h));
    const side = new THREE.Vector3(-f.dir.z, 0, f.dir.x);
    const off = (NEAR + Math.random() * (TANK * 0.55 - NEAR)) * (Math.random() < 0.5 ? -1 : 1);
    f.len = 2 * Math.sqrt(TANK * TANK - off * off);
    f.start.copy(side).multiplyScalar(off).addScaledVector(f.dir, -f.len / 2);
    f.start.y = Y_MIN + Math.random() * (Y_MAX - Y_MIN);
    f.s = first ? Math.random() * f.len : 0;
    f.root.rotation.set(0, -h, 0);
  }

  // ── Bubbles: translucent discs, like the original's rgba(200,200,254,0.5) ──
  const bPos = new Float32Array(BUBBLES * 3), bSize = new Float32Array(BUBBLES), bAlpha = new Float32Array(BUBBLES);
  const bVel = new Float32Array(BUBBLES * 3);
  const bubGeo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  bubGeo.index = quad.index;
  bubGeo.setAttribute('position', quad.attributes.position);
  bubGeo.setAttribute('uv', quad.attributes.uv);
  const aPos = new THREE.InstancedBufferAttribute(bPos, 3).setUsage(THREE.DynamicDrawUsage);
  const aAlpha = new THREE.InstancedBufferAttribute(bAlpha, 1).setUsage(THREE.DynamicDrawUsage);
  bubGeo.setAttribute('aPos', aPos);
  bubGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(bSize, 1).setUsage(THREE.DynamicDrawUsage));
  bubGeo.setAttribute('aAlpha', aAlpha);
  bubGeo.instanceCount = BUBBLES;
  const bubMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec3 aPos; attribute float aSize; attribute float aAlpha;
      varying vec2 vUv; varying float vA;
      void main(){
        vUv = uv; vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
        mv.xy += position.xy * aSize;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vA;
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float d = length(p);
        float aa = fwidth(d);
        float disc = 1.0 - smoothstep(1.0 - aa, 1.0, d);
        float rim = smoothstep(0.7, 1.0, d) * 0.35;
        float hi = smoothstep(0.32, 0.0, length(p - vec2(-0.35, 0.38))) * 0.5;
        vec3 c = vec3(200.0, 200.0, 254.0) / 255.0 + hi;
        gl_FragColor = vec4(c, disc * vA * (0.5 + rim));
        #include <colorspace_fragment>
      }`,
  });
  const bubbles = new THREE.Mesh(bubGeo, bubMat);
  bubbles.frustumCulled = false;
  group.add(bubbles);

  const spawnBubble = (i, y = null, at = null) => {
    if (at) { bPos[i * 3] = at.x; bPos[i * 3 + 1] = at.y; bPos[i * 3 + 2] = at.z; }
    else {
      const a = Math.random() * Math.PI * 2, r = 2.6 + Math.sqrt(Math.random()) * (BUB_R - 2.6);
      bPos[i * 3] = Math.sin(a) * r; bPos[i * 3 + 2] = -Math.cos(a) * r;
      bPos[i * 3 + 1] = y ?? BUB_Y0;
    }
    bVel[i * 3] = bVel[i * 3 + 1] = bVel[i * 3 + 2] = 0;
    bSize[i] = (Math.random() * 30 + 10) * 2 * PX * (at ? 0.6 : 1.5);  // the original's 10–40 px radius
  };
  for (let i = 0; i < BUBBLES; i++) spawnBubble(i, BUB_Y0 + Math.random() * (BUB_Y1 - BUB_Y0));
  let nextBlown = 0, blowDebt = 0;

  const tmp = new THREE.Vector3(), rel = new THREE.Vector3();
  let wiggle = 0;

  return {
    update(dt, time, pointers = [], centre = null) {
      dt = Math.min(dt, 0.1);
      if (centre) group.position.copy(centre); // everything is placed relative to your head
      sky.update(dt);
      shaftMat.uniforms.uTime.value = time;
      for (const m of shafts) m.rotation.z = 0.18 + Math.sin(time * 0.15 + m.userData.sway) * 0.06;

      // Startle: a pressed ray passing close to a fish
      for (const p of pointers) if (p.pressed && p.origin && p.dir) {
        for (const f of fish) {
          f.root.getWorldPosition(tmp);
          rel.copy(tmp).sub(p.origin);
          const along = rel.dot(p.dir);
          if (along < 0) continue;
          const miss = rel.addScaledVector(p.dir, -along).length();
          if (miss < 0.5 + 1.2 * f.scale) f.startle = 1;
        }
      }

      // Fish
      wiggle += WIGGLE_DEG_PER_S * dt * Math.PI / 180;
      for (const f of fish) {
        f.startle = Math.max(0, f.startle - dt * 0.5);
        const boost = 1 + 4 * f.startle;
        f.s += f.speed * SPEED * boost * dt;
        if (f.s > f.len) newPass(f, false);
        f.root.position.copy(f.start).addScaledVector(f.dir, f.s);
        f.root.position.y += Math.sin(time * 0.4 + f.speed * 7) * 0.15;
        // The original's wiggle: each part bobs up and down 10 px on a sine wave
        // 0.5 rad behind the one before it (faster when startled).
        const w = wiggle * (1 + f.startle);
        f.head.position.y = Math.sin(w - FREQ) * OFFSET;
        f.bones.forEach((b, i) => { b.position.y = Math.sin(w + i * FREQ) * OFFSET; });
        f.tail.position.y = Math.sin(w + 8 * FREQ) * OFFSET;
        // Grow in and shrink away at the far walls.
        const edge = Math.min(f.s, f.len - f.s);
        f.root.visible = edge > 0.05;
        f.root.scale.setScalar(Math.min(1, edge / 2.5));
      }

      // Bubbles: rise ~0.35 m/s with a little jitter (original: 1 px up, ±0.5 px a frame).
      let blowing = null;
      for (const p of pointers) if (p.pressed && p.origin && p.dir) blowing = p;
      if (blowing) {
        blowDebt += BLOW_RATE * dt;
        while (blowDebt >= 1) {
          blowDebt--;
          const i = nextBlown; nextBlown = (nextBlown + 1) % BUBBLES;
          tmp.copy(blowing.origin).addScaledVector(blowing.dir, 0.12).sub(group.position);
          spawnBubble(i, null, tmp);
          bVel[i * 3] = blowing.dir.x * 1.6 + (Math.random() - 0.5) * 0.3;
          bVel[i * 3 + 1] = blowing.dir.y * 1.6;
          bVel[i * 3 + 2] = blowing.dir.z * 1.6 + (Math.random() - 0.5) * 0.3;
        }
      } else blowDebt = 0;
      const damp = Math.exp(-dt * 1.2);
      for (let i = 0; i < BUBBLES; i++) {
        const k = i * 3;
        bPos[k] += ((Math.random() - 0.5) * 0.35 + bVel[k]) * dt;
        bPos[k + 1] += (0.25 + bSize[i] * 1.2 + bVel[k + 1]) * dt;
        bPos[k + 2] += ((Math.random() - 0.5) * 0.35 + bVel[k + 2]) * dt;
        bVel[k] *= damp; bVel[k + 1] *= damp; bVel[k + 2] *= damp;
        if (bPos[k + 1] > BUB_Y1) spawnBubble(i, BUB_Y0);
        const y = bPos[k + 1];
        bAlpha[i] = Math.min(1, (y - BUB_Y0) / 2, (BUB_Y1 - y) / 3);
      }
      aPos.needsUpdate = true; aAlpha.needsUpdate = true;
      bubGeo.attributes.aSize.needsUpdate = true;
    },
    fish, newPass,
    setPalette() { /* the tank keeps its own water colours */ },
    dispose() {
      scene.remove(group);
      sky.dispose();
      shaftMat.dispose(); shafts.forEach((m) => m.geometry.dispose());
      parts.head.dispose(); parts.tail.dispose(); parts.bones.forEach((g) => g.dispose());
      fishMats.forEach((m) => m.dispose());
      bubGeo.dispose(); quad.dispose(); bubMat.dispose();
    },
  };
}
