// Shaders, ported from Regions: flat-shaded instanced blobs with wobble, wind sway and season
// colours, drawn twice: once upright and once mirrored in the water (y → -y - shift). The
// mirror copy is real geometry, so the reflection is right in each eye in VR.
//
// Added for the endless world: a fade-out by distance for small things (so level-of-detail
// changes don't pop), a haze ramp that hides the edge of the loaded world, and a white-out
// when you fly into a cloud.
import * as THREE from 'three';
import { LOOK } from './config.js';

const hex = h => new THREE.Color(h);

// Uniforms every material shares (one object, so updating it updates them all).
export const U = {
  uTime: { value: 0 },
  uLight: { value: new THREE.Vector3(0, 1, 0) },
  uHorizon: { value: new THREE.Color() },
  uSky: { value: hex(LOOK.sky) },
  uDeep: { value: hex(LOOK.deep) },
  uFog: { value: LOOK.fog },
  uReflTint: { value: LOOK.reflTint },
  uReflDark: { value: LOOK.reflDark },
  uShift: { value: LOOK.reflShift },
  uCloudFog: { value: 0 },
  uCloudCol: { value: new THREE.Color(0.93, 0.95, 0.97) },
};
{
  const s = U.uSky.value;
  U.uHorizon.value.setRGB(s.r + (1 - s.r) * 0.45, s.g + (1 - s.g) * 0.45, s.b + (1 - s.b) * 0.45);
  const sa = LOOK.sunAngle * Math.PI / 180, sh = LOOK.sunHeight * Math.PI / 180;
  U.uLight.value.set(Math.cos(sh) * Math.cos(sa), Math.sin(sh), Math.cos(sh) * Math.sin(sa));
}

const SEASON_GLSL = /* glsl */`
vec3 seasonal(float t){
  vec3 c0 = vec3(0.30, 0.82, 0.16), c1 = vec3(0.70, 0.80, 0.14), c2 = vec3(0.93, 0.52, 0.10), c3 = vec3(0.55, 0.05, 0.06);
  if (t < 0.33) return mix(c0, c1, t / 0.33);
  if (t < 0.66) return mix(c1, c2, (t - 0.33) / 0.33);
  return mix(c2, c3, (t - 0.66) / 0.34);
}`;
const INST_ATTRS = /* glsl */`
in vec3 iPos;
in vec3 iScale;
in vec4 iA;   // rotY, tilt, seed, pheno
in vec2 iB;   // jitter, spin
in vec4 iC;   // rgb, mode
`;
const COMMON_VS = /* glsl */`
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform float uReflect, uShift, uTime, uWobble, uWind, uSeason, uVar, uFadeStart, uFadeEnd;
uniform vec2 uDrift;
${SEASON_GLSL}
vec3 objColor(vec3 baseCol, float sw){
  float t = clamp(uSeason * (1.0 + uVar) - iA.w * uVar + (iB.x - 0.5) * 0.08, 0.0, 1.0);
  if (iC.a > 0.5) return baseCol * iC.rgb;                              // instance colour
  return mix(baseCol, seasonal(t) * (0.82 + 0.36 * iB.x), sw);           // seasonal plant
}
vec2 windSway(vec3 w, vec3 ip){
  float s = sin(uTime * 1.6 + ip.x * 0.074 + ip.z * 0.046 + iA.z) + 0.4 * sin(uTime * 3.1 + ip.z * 0.18);
  return uWind * s * 0.025 * max(w.y, 0.0) * vec2(1.0, 0.6);
}
// 0 when this instance should not be drawn (freed slot, or faded out by distance)
float fadeK(vec3 ip){
  if (iScale.y == 0.0) return 0.0;
  return 1.0 - smoothstep(uFadeStart, uFadeEnd, distance(ip, cameraPosition));
}`;
const LIT_FS_COMMON = /* glsl */`
uniform float uReflect, uReflTint, uReflDark, uFog, uFarStart, uFarEnd, uCloudFog, uShift;
uniform vec3 uLight, uHorizon, uDeep, uCloudCol;
uniform vec3 cameraPosition;
vec3 finish(vec3 col, vec3 world){
  if (uReflect > 0.5) col = mix(col * uReflDark, uDeep, uReflTint);
  float d = length(world - cameraPosition);
  float f = max(1.0 - exp(-d * uFog), smoothstep(uFarStart, uFarEnd, d));
  col = mix(col, uHorizon, clamp(f, 0.0, 1.0));
  return mix(col, uCloudCol, uCloudFog * (0.6 + 0.4 * (1.0 - exp(-d * 0.08))));
}`;

const MESH_VS = /* glsl */`
precision highp float;
in vec3 position;
in vec3 color;
in float sw;
${INST_ATTRS}
${COMMON_VS}
out vec3 vWorld; out vec3 vOrig; out vec3 vCol;
void main(){
  vec3 ip = iPos; ip.xz += uDrift;
  float k = fadeK(ip);
  if (k <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p = position;
  if (uWobble > 0.0) {
    vec3 n = normalize(position + vec3(1e-5)); float s = iA.z;
    float w = 0.5 * sin(n.x * 2.3 + s) + 0.5 * sin(n.y * 3.1 + s * 1.7) + 0.5 * sin(n.z * 2.7 + s * 2.3) + 0.35 * sin((n.x + n.z) * 5.3 + s * 3.1);
    p *= 1.0 + uWobble * w * 0.35;
  }
  p *= iScale * k;
  float ct = cos(iA.y), st = sin(iA.y);
  p = vec3(p.x, ct * p.y - st * p.z, st * p.y + ct * p.z);
  float cr = cos(iA.x), sr = sin(iA.x);
  p = vec3(cr * p.x + sr * p.z, p.y, -sr * p.x + cr * p.z);
  vec3 w = ip + p;
  w.xz += windSway(w, ip);
  vOrig = w;
  if (uReflect > 0.5) w.y = -w.y - uShift;
  vWorld = w;
  vCol = objColor(color, sw);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const MESH_FS = /* glsl */`
precision highp float;
in vec3 vWorld; in vec3 vOrig; in vec3 vCol;
${LIT_FS_COMMON}
uniform vec3 uLit;   // ambient, sky, sun
out vec4 o;
void main(){
  vec3 N = normalize(cross(dFdx(vOrig), dFdy(vOrig)));
  if (uReflect > 0.5) { if (vWorld.y > 0.0) discard; }
  else if (vWorld.y < -0.01) discard;
  vec3 cam = uReflect > 0.5 ? vec3(cameraPosition.x, -cameraPosition.y - uShift, cameraPosition.z) : cameraPosition;
  if (dot(N, cam - vOrig) < 0.0) N = -N;
  float d = max(dot(N, uLight), 0.0), hemi = 0.5 + 0.5 * N.y;
  vec3 col = vCol * (uLit.x + uLit.y * hemi + uLit.z * d);
  o = vec4(finish(col, vWorld), 1.0);
}`;

// Far trees: camera-facing discs shaded like blobs (Regions' billboard mode). Two triangles each.
const BB_VS = /* glsl */`
precision highp float;
in vec3 position;
${INST_ATTRS}
${COMMON_VS}
out vec2 vUV; out vec3 vCol; out float vSeed; out float vWY; out vec3 vWorld;
void main(){
  vec3 c = iPos;
  if (iScale.y == 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  c.xz += windSway(vec3(0.0, iScale.y, 0.0), iPos) * 0.5;
  if (uReflect > 0.5) c.y = -c.y - uShift;
  vec4 vc = viewMatrix * vec4(c, 1.0);
  vec2 sz = vec2(max(iScale.x, iScale.z), iScale.y) * 1.05;
  vc.xy += position.xy * sz;
  vUV = position.xy; vWY = c.y + position.y * sz.y; vWorld = c; vSeed = iA.z;
  vCol = objColor(vec3(0.3, 0.6, 0.2), 1.0);
  gl_Position = projectionMatrix * vc;
}`;
const BB_FS = /* glsl */`
precision highp float;
in vec2 vUV; in vec3 vCol; in float vSeed; in float vWY; in vec3 vWorld;
${LIT_FS_COMMON}
uniform float uWobble;
uniform mat4 viewMatrix;
out vec4 o;
void main(){
  float r = length(vUV), a = atan(vUV.y, vUV.x);
  float edge = 1.0 - uWobble * 0.32 * (0.5 + 0.5 * sin(a * 5.0 + vSeed) * sin(a * 3.0 - vSeed * 2.0));
  if (r > edge) discard;
  if (uReflect > 0.5) { if (vWY > 0.0) discard; }
  else if (vWY < -0.01) discard;
  vec2 q = vUV / edge;
  vec3 n = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q))));
  if (uReflect > 0.5) n.y = -n.y;
  n = normalize(floor(n * 3.0 + 0.5) / 3.0 + vec3(0.0, 0.0, 0.001));
  vec3 lv = normalize((viewMatrix * vec4(uLight, 0.0)).xyz);
  float d = max(dot(n, lv), 0.0);
  o = vec4(finish(vCol * (0.42 + 0.75 * d), vWorld), 1.0);
}`;

function common(extra) {
  return {
    ...U,
    uReflect: { value: 0 }, uWobble: { value: 0 }, uWind: { value: 0 }, uSeason: { value: 0 }, uVar: { value: 0 },
    uFadeStart: { value: 1e8 }, uFadeEnd: { value: 2e8 }, uFarStart: { value: 1e8 }, uFarEnd: { value: 2e8 },
    uLit: { value: new THREE.Vector3(0.34, 0.22, 0.72) }, uDrift: { value: new THREE.Vector2() },
    ...extra,
  };
}

/**
 * A pair of materials for one kind of thing: upright and mirrored.
 * o: { wob, wind, season: 'tree'|'bush'|'none', fade: [start, end], far: [start, end], lit, billboard, drift }
 */
export function makeKindMaterials(o) {
  const season = o.season === 'tree' ? LOOK.treeSeason : o.season === 'bush' ? LOOK.bushSeason : 0;
  const vr = o.season === 'tree' ? LOOK.treeVar : o.season === 'bush' ? LOOK.bushVar : 0;
  const mats = [0, 1].map(refl => {
    const uniforms = common({
      uReflect: { value: refl },
      uWobble: { value: (o.wob ?? 0) * LOOK.wobble },
      uWind: { value: (o.wind ?? 0) * LOOK.wind },
      uSeason: { value: season }, uVar: { value: vr },
    });
    // small things' reflections fade sooner: you barely see them, and it halves their cost
    if (o.fade) { const k = refl ? 0.7 : 1; uniforms.uFadeStart.value = o.fade[0] * k; uniforms.uFadeEnd.value = o.fade[1] * k; }
    if (o.far) { uniforms.uFarStart.value = o.far[0]; uniforms.uFarEnd.value = o.far[1]; }
    if (o.lit) uniforms.uLit.value.set(...o.lit);
    if (o.drift) uniforms.uDrift = o.drift;   // shared uniform object (clouds drift)
    return new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: o.billboard ? BB_VS : MESH_VS,
      fragmentShader: o.billboard ? BB_FS : MESH_FS,
      uniforms,
      side: THREE.DoubleSide,
    });
  });
  return { upright: mats[0], mirror: mats[1] };
}

// Sky dome: Regions' gradient (horizon to sky by |dir.y|, so the water mirrors it), plus a soft sun.
export function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = (modelMatrix * vec4(position, 0.0)).xyz;
        vec4 p = projectionMatrix * viewMatrix * vec4((modelMatrix * vec4(position, 1.0)).xyz, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSky, uHorizon, uLight, uCloudCol;
      uniform float uCloudFog;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = mix(uHorizon, uSky, pow(abs(d.y), 0.55));
        vec3 m = vec3(d.x, abs(d.y), d.z);
        float s = max(dot(m, uLight), 0.0);
        col += vec3(1.0, 0.95, 0.8) * (pow(s, 400.0) * 0.8 + pow(s, 12.0) * 0.12) * (d.y > 0.0 ? 1.0 : 0.6);
        col = mix(col, uCloudCol, uCloudFog);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
}

// The water surface: a light tint with slow ripples, so you can read how high and how fast you
// are over open water. Fades out with distance, leaving the pure mirror at the horizon.
export function makeWaterMaterial(tint) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uTint: { value: tint } },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uDeep, uCloudCol;
      uniform float uTime, uTint, uCloudFog;
      varying vec3 vW;
      void main(){
        float d = length(vW - cameraPosition);
        vec2 p = vW.xz;
        float n = sin(p.x * 0.9 + uTime * 1.3) * sin(p.y * 0.7 - uTime * 1.1)
                + 0.6 * sin((p.x + p.y) * 0.31 + uTime * 0.8) * sin((p.x - p.y) * 0.43 - uTime * 0.6);
        n = floor(n * 2.0 + 0.5) / 2.0;
        float detail = 1.0 - smoothstep(30.0, 140.0, d);
        float a = uTint * (0.75 + 0.35 * n * detail) * (1.0 - smoothstep(250.0, 600.0, d));
        gl_FragColor = vec4(mix(uDeep, uCloudCol, uCloudFog), a);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

// Simple lit material for the duck (desktop chase view) and the wings in VR.
export function makeDuckMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */`
      attribute vec3 color;
      varying vec3 vC; varying vec3 vW;
      void main(){ vC = color; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLight;
      varying vec3 vC; varying vec3 vW;
      void main(){
        vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
        if (dot(N, cameraPosition - vW) < 0.0) N = -N;
        float d = max(dot(N, uLight), 0.0), hemi = 0.5 + 0.5 * N.y;
        gl_FragColor = vec4(vC * (0.4 + 0.25 * hemi + 0.6 * d), 1.0);
      }`,
    side: THREE.DoubleSide,
  });
}
