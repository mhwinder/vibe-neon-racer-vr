// Low-poly shapes, ported from Regions. Each vertex carries a colour and a "seasonal weight"
// (sw): how much the season tint replaces the base colour (1 for leaves, 0 for wood).
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

class GB {
  constructor() { this.p = []; this.c = []; this.s = []; this.i = []; }
  vert(p, c, sw) { this.p.push(p[0], p[1], p[2]); this.c.push(c[0], c[1], c[2]); this.s.push(sw); return this.s.length - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('sw', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.i);
    return g;
  }
}
const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
function icosphere(sub) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v3.norm);
  let Fc = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), nf = [];
    const mid = (a, b) => {
      const key = a < b ? a + '_' + b : b + '_' + a;
      if (cache.has(key)) return cache.get(key);
      V.push(v3.norm(v3.mul(v3.add(V[a], V[b]), 0.5))); cache.set(key, V.length - 1); return V.length - 1;
    };
    for (const [a, b, c] of Fc) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    Fc = nf;
  }
  return { V, F: Fc };
}
function addSphere(gb, c, r, sub, col, sw, bottom = -1) {
  const { V, F } = icosphere(sub), base = gb.s.length;
  for (const v of V) gb.vert([c[0] + v[0] * r[0], c[1] + Math.max(v[1], bottom) * r[1], c[2] + v[2] * r[2]], col, sw);
  for (const [a, b, d] of F) gb.tri(base + a, base + b, base + d);
}
function addCyl(gb, a, b, ra, rb, sides, col, sw, capTop = true) {
  const d = v3.norm(v3.sub(b, a)), ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = v3.norm(v3.cross(d, ref)), w = v3.cross(d, u), i0 = gb.s.length;
  for (let s = 0; s < sides; s++) {
    const an = s / sides * Math.PI * 2, off = v3.add(v3.mul(u, Math.cos(an)), v3.mul(w, Math.sin(an)));
    gb.vert(v3.add(a, v3.mul(off, ra)), col, sw); gb.vert(v3.add(b, v3.mul(off, rb)), col, sw);
  }
  for (let s = 0; s < sides; s++) {
    const n = (s + 1) % sides, a0 = i0 + s * 2, a1 = a0 + 1, b0 = i0 + n * 2, b1 = b0 + 1;
    gb.tri(a0, b0, a1); gb.tri(a1, b0, b1);
  }
  if (capTop) {
    const c = gb.vert(v3.add(b, v3.mul(d, rb * 0.6)), col, sw);
    for (let s = 0; s < sides; s++) gb.tri(i0 + s * 2 + 1, i0 + ((s + 1) % sides) * 2 + 1, c);
  }
}
function addBox(gb, x0, y0, z0, x1, y1, z1, col, sw = 0) {
  const b = gb.s.length;
  for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]) gb.vert([x, y, z], col, sw);
  for (const [a, c, d] of [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]]) gb.tri(b + a, b + c, b + d);
}
function addPyramid(gb, x0, z0, x1, z1, y0, apex, col) {
  const b = gb.s.length;
  for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) gb.vert([x, y0, z], col, 0);
  const t = gb.vert([(x0 + x1) / 2, apex, (z0 + z1) / 2], col, 0);
  for (let s = 0; s < 4; s++) gb.tri(b + s, b + (s + 1) % 4, t);
}
const mk = f => { const gb = new GB(); f(gb); return gb.build(); };
const LEAF = [0.3, 0.6, 0.2], WHITE = [1, 1, 1];

function dead(seed) {
  const rng = mulberry32(seed);
  return mk(gb => {
    const g = 0.5 + rng() * 0.12, gray = [g, g * 0.98, g * 0.95], top = 0.8 + rng() * 0.2;
    addCyl(gb, [0, 0, 0], [0, top, 0], 0.036, 0.016, 5, gray, 0);
    const nb = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < nb; b++) {
      const y0 = 0.3 + rng() * 0.55 * top, an = rng() * Math.PI * 2, el = 0.15 + rng() * 0.9, len = 0.06 + rng() * 0.12;
      const dir = [Math.cos(an) * Math.cos(el), Math.sin(el), Math.sin(an) * Math.cos(el)], a = [0, y0, 0];
      addCyl(gb, a, v3.add(a, v3.mul(dir, len)), 0.015, 0.008, 4, v3.mul(gray, 0.92 + rng() * 0.12), 0);
    }
  });
}

export function makeGeoms() {
  return {
    treeBlob: mk(gb => addSphere(gb, [0, 0, 0], [1, 1, 1], 1, LEAF, 1)),
    bushBlob: mk(gb => addSphere(gb, [0, 0, 0], [1, 1, 1], 0, LEAF, 1)),
    dead0: dead(11),
    dead1: dead(37),
    cattail: mk(gb => {
      addCyl(gb, [0, 0, 0], [0, 1.0, 0], 0.014, 0.006, 4, [0.4, 0.5, 0.22], 0.55, false);
      addSphere(gb, [0, 0.8, 0], [0.055, 0.13, 0.055], 0, [0.36, 0.19, 0.09], 0);
    }),
    lily: mk(gb => {   // a pad with a notch, like Regions' quad but rounder
      const c = LEAF, n = 9, ctr = gb.vert([0, 0, 0], c, 1);
      for (let k = 0; k <= n; k++) {
        const a = 0.35 + k / n * (Math.PI * 2 - 0.7);
        gb.vert([Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5], c, 1);
      }
      for (let k = 0; k < n; k++) gb.tri(ctr, ctr + 1 + k, ctr + 2 + k);
    }),
    billboard: mk(gb => { const c = [0, 0, 0]; const a = gb.vert([-1, -1, 0], c, 1), b = gb.vert([1, -1, 0], c, 1), d = gb.vert([1, 1, 0], c, 1), e = gb.vert([-1, 1, 0], c, 1); gb.tri(a, b, d); gb.tri(a, d, e); }),
    tower: mk(gb => {
      const wood = [0.42, 0.3, 0.2], darkw = [0.3, 0.21, 0.14];
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) addCyl(gb, [sx * 0.38, 0, sz * 0.38], [sx * 0.26, 1.65, sz * 0.26], 0.045, 0.04, 4, wood, 0, false);
      addCyl(gb, [0.33, 0.6, 0.33], [-0.31, 1.2, -0.31], 0.025, 0.025, 4, darkw, 0, false);
      addCyl(gb, [-0.33, 0.6, 0.33], [0.31, 1.2, -0.31], 0.025, 0.025, 4, darkw, 0, false);
      addBox(gb, -0.42, 1.62, -0.42, 0.42, 1.7, 0.42, wood);
      addBox(gb, -0.3, 1.7, -0.3, 0.3, 2.15, 0.3, [0.5, 0.37, 0.25]);
      addPyramid(gb, -0.42, -0.42, 0.42, 0.42, 2.15, 2.7, darkw);
      addCyl(gb, [0, 2.6, 0], [0, 3.0, 0], 0.012, 0.012, 3, darkw, 0, false);
      addBox(gb, 0.012, 2.82, -0.002, 0.2, 2.94, 0.006, [0.8, 0.2, 0.15]);
    }),
    cloud: mk(gb => addSphere(gb, [0, 0, 0], [1, 1, 1], 1, WHITE, 0, -0.35)),
  };
}

// The duck itself, for the desktop chase view (first person in VR shows only your wings).
export function makeDuckGeoms() {
  const body = mk(gb => {
    addSphere(gb, [0, 0, 0], [0.16, 0.12, 0.27], 1, [0.55, 0.5, 0.45], 0);          // grey-brown body
    addSphere(gb, [0, 0.03, 0.22], [0.1, 0.08, 0.1], 1, [0.42, 0.26, 0.18], 0);      // chestnut breast
    addSphere(gb, [0, 0.05, -0.26], [0.065, 0.045, 0.07], 0, [0.88, 0.88, 0.84], 0); // white tail
    addCyl(gb, [0, 0.06, 0.24], [0, 0.17, 0.3], 0.05, 0.045, 6, [0.95, 0.95, 0.92], 0, false); // white collar
    addSphere(gb, [0, 0.21, 0.33], [0.075, 0.075, 0.085], 1, [0.1, 0.42, 0.2], 0);   // green head
    addBox(gb, -0.025, 0.18, 0.39, 0.025, 0.21, 0.49, [0.95, 0.75, 0.15]);            // bill
  });
  const wing = mk(gb => {   // unit wing from the elbow (x = 0) to the tip (x = 1); leading edge +z
    const quad = (a, b, c, d, col) => { for (const t of [[a, b, c], [a, c, d]]) { const i = t.map(q => gb.vert([q[0], 0, q[1]], col, 0)); gb.tri(i[0], i[1], i[2]); } };
    const coverts = [0.56, 0.5, 0.44], spec = [0.16, 0.3, 0.8], white = [0.95, 0.95, 0.92], prim = [0.36, 0.33, 0.3];
    quad([0, 0.07], [0.55, 0.06], [0.55, -0.05], [0, -0.04], coverts);
    quad([0, -0.04], [0.55, -0.05], [0.55, -0.07], [0, -0.06], white);
    quad([0, -0.06], [0.55, -0.07], [0.55, -0.15], [0, -0.13], spec);
    quad([0, -0.13], [0.55, -0.15], [0.55, -0.17], [0, -0.15], white);
    quad([0.55, 0.06], [1.0, -0.01], [0.9, -0.12], [0.55, -0.17], prim);
  });
  return { body, wing };
}
