// The page's gradient as a sky dome, shared by the environments.
// "linear-gradient(to top right, A, B)": A low on the left, B high on the right.
// setPalette() blends to new colours over about a second.

import * as THREE from 'three';

export function createSky(palette, { radius = 60, darkenBelow = 0 } = {}) {
  const cA = new THREE.Color(palette[0]), cB = new THREE.Color(palette[1]);
  const fromA = cA.clone(), fromB = cB.clone(), toA = cA.clone(), toB = cB.clone();
  let blend = 1;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { cA: { value: cA }, cB: { value: cB }, uDark: { value: darkenBelow } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 cA; uniform vec3 cB; uniform float uDark; varying vec3 vDir;
      void main(){
        float side = dot(normalize(vDir.xz + 1e-4), vec2(0.7071, -0.7071)) * (1.0 - abs(vDir.y));
        float t = clamp(0.5 + 0.6 * vDir.y + 0.25 * side, 0.0, 1.0);
        vec3 c = mix(cA, cB, smoothstep(0.0, 1.0, t));
        c *= 1.0 - uDark * smoothstep(0.0, -0.8, vDir.y);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  mesh.renderOrder = -10;
  return {
    mesh, cA, cB,
    update(dt) {
      if (blend >= 1) return;
      blend = Math.min(1, blend + dt / 1.2);
      const k = blend * blend * (3 - 2 * blend);
      cA.copy(fromA).lerp(toA, k); cB.copy(fromB).lerp(toB, k);
    },
    setPalette(p) { fromA.copy(cA); fromB.copy(cB); toA.set(p[0]); toB.set(p[1]); blend = 0; },
    dispose() { mesh.geometry.dispose(); mat.dispose(); },
  };
}
