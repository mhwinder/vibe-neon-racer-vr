// Synthwave sky: gradient dome that melts into the fog, a striped neon sun,
// and a sprinkle of stars. Follows the player so it's always infinitely far.

import * as THREE from 'three';
import { Colors } from './colors.js';

const DOME_VS = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const DOME_FS = /* glsl */`
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
varying vec3 vDir;
void main() {
  float h = vDir.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uTop, 1.0 - exp(-h * 9.0))
                     : mix(uHorizon, uBottom, 1.0 - exp(h * 6.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SUN_VS = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SUN_FS = /* glsl */`
uniform vec3 uTop;
uniform vec3 uBottom;
uniform float uTime;
varying vec2 vUv;
void main() {
  float y = vUv.y;
  if (y < 0.58) {
    float band = fract(y * 16.0 + uTime * 0.25);
    float th = (0.58 - y) * 1.4;
    if (band < th) discard;
  }
  vec3 col = mix(uBottom, uTop, smoothstep(0.1, 0.95, y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  constructor(sharedTime) {
    this.group = new THREE.Group();
    this.group.name = 'sky';
    const domeMat = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() } },
      vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false,
    });
    Colors.bind(domeMat.uniforms.uTop.value, 'fog', 0.035);
    Colors.bind(domeMat.uniforms.uHorizon.value, 'fog', 1.0);
    Colors.bind(domeMat.uniforms.uBottom.value, 'fog', 0.12);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), domeMat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.group.add(dome);

    const sunMat = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() }, uTime: sharedTime },
      vertexShader: SUN_VS, fragmentShader: SUN_FS, depthWrite: false,
    });
    Colors.bind(sunMat.uniforms.uTop.value, 'holo', 1.25);
    Colors.bind(sunMat.uniforms.uBottom.value, 'fog', 1.6);
    const sun = new THREE.Mesh(new THREE.CircleGeometry(230, 64), sunMat);
    sun.position.set(0, 130, -1400);
    sun.renderOrder = -9;
    sun.frustumCulled = false;
    this.group.add(sun);

    const starPos = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    while (starPos.length < 600 * 3) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2;
      const y = Math.abs(u);
      if (y < 0.12) continue;
      const r = Math.sqrt(1 - y * y);
      starPos.push(Math.cos(a) * r * 1400, y * 1400, Math.sin(a) * r * 1400);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, fog: false }));
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    this.group.add(stars);
  }

  follow(pos) { this.group.position.copy(pos); }
}

/**
 * Searchlight lasers raking the sky from behind the border cliffs. They live in
 * world space (not on the sky dome) so they sweep past as you drive.
 */
export class Lasers {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'lasers';
    const len = 700;
    const geo = new THREE.CylinderGeometry(14, 0.6, len, 12, 1, true);
    geo.translate(0, len / 2, 0);
    const col = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < geo.attributes.position.count; i++) {
      const k = Math.pow(1 - geo.attributes.position.getY(i) / len, 1.6);
      col.set([k, k, k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const roles = ['holo', 'crystal', 'fog', 'crystal', 'holo', 'fog'];
    this.beams = roles.map((role, i) => {
      const mat = Colors.bindMat(new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, fog: false,
      }), role, role === 'fog' ? 2.2 : 1.3, 0.9);
      const m = new THREE.Mesh(geo, mat);
      const a = (i / roles.length) * Math.PI * 2 + 0.4;
      m.position.set(Math.cos(a) * 150, 10, Math.sin(a) * 150);
      m.frustumCulled = false;
      m.renderOrder = -5;
      this.group.add(m);
      return { m, mat, phase: i * 1.7, speed: 0.12 + (i % 3) * 0.05, base: a };
    });
  }

  /** Dimmer while you hover up in the sky so they don't wash over the model; `fade` (0..1) hides them mid-trip. */
  setDim(dim, fade = 1) { for (const b of this.beams) b.mat.opacity = (dim ? 0.12 : 0.35) * fade; }

  update(t) {
    for (const b of this.beams) {
      // Lean outward and sweep back and forth.
      const yaw = b.base + Math.sin(t * b.speed + b.phase) * 0.9;
      const lean = 0.35 + 0.25 * Math.sin(t * b.speed * 1.7 + b.phase * 2);
      b.m.rotation.set(0, 0, 0);
      b.m.rotateY(-yaw);
      b.m.rotateZ(-lean);
    }
  }
}
