// Placeholder environment: the page's gradient as a sky dome, with a faint
// floor ring so you have a sense of ground. Colours blend when the palette
// changes. Replaced by Warp Grid for animated_bg pages in Phase 5.

import * as THREE from 'three';

export function createGradientSky(scene, { palette }) {
  const group = new THREE.Group();
  const cA = new THREE.Color(palette[0]), cB = new THREE.Color(palette[1]);
  const fromA = cA.clone(), fromB = cB.clone(), toA = cA.clone(), toB = cB.clone();
  let blend = 1;

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { cA: { value: cA }, cB: { value: cB }, time: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 cA; uniform vec3 cB; uniform float time; varying vec3 vDir;
      void main(){
        // "to top right": colour A low on one side, colour B high on the other
        float t = clamp(0.5 + 0.55 * vDir.y + 0.18 * dot(normalize(vDir.xz + 1e-4), vec2(0.7071, -0.7071)) * (1.0 - abs(vDir.y)), 0.0, 1.0);
        vec3 c = mix(cA, cB, smoothstep(0.0, 1.0, t));
        c *= 0.82 + 0.18 * smoothstep(-0.2, 0.3, vDir.y);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), skyMat);
  sky.renderOrder = -10;
  group.add(sky);

  // Floor rings
  const ringMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false });
  const ringGeos = [];
  for (const r of [1.5, 3, 6, 12, 24]) {
    const pts = [];
    for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)); }
    const g = new THREE.BufferGeometry().setFromPoints(pts); ringGeos.push(g);
    group.add(new THREE.Line(g, ringMat));
  }
  scene.add(group);

  return {
    group,
    update(dt, time) {
      skyMat.uniforms.time.value = time;
      if (blend < 1) {
        blend = Math.min(1, blend + dt / 1.2);
        const k = blend * blend * (3 - 2 * blend);
        cA.copy(fromA).lerp(toA, k); cB.copy(fromB).lerp(toB, k);
      }
    },
    setPalette(p) {
      fromA.copy(cA); fromB.copy(cB);
      toA.set(p[0]); toB.set(p[1]);
      blend = 0;
    },
    dispose() {
      scene.remove(group);
      sky.geometry.dispose(); skyMat.dispose();
      ringGeos.forEach((g) => g.dispose()); ringMat.dispose();
    },
  };
}
