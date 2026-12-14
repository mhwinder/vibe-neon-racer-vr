// World: builds the full-scale world from track data, plus a second instance
// (sharing geometry + materials) for the tabletop model. Rebuilds are split
// into sections and debounced so editing stays responsive.

import * as THREE from 'three';
import { C } from './config.js';
import { LOW, MID, HIGH, N, HALF, P, tierHeight, tierAt, cellCenterX, cellCenterZ, cornerPos, blurField, isSmooth, invalidateTiers } from './tiers.js';
import { TrackPath } from './spline.js';
import { DriveMask } from './mask.js';
import { Mats, Geo, Tex } from './materials.js';
import { mulberry32, pointSegment, headingFromDir } from './util.js';

// ── Geometry builder ──────────────────────────────────────────────────

class GB {
  constructor(withColor = false, withUV = false) {
    this.p = []; this.c = withColor ? [] : null; this.u = withUV ? [] : null;
  }
  /** Quad a-b-c-d, flipped if needed so its normal points along n. */
  quad(a, b, c, d, n, cols, uvs) {
    if (n) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * n[0] + cy * n[1] + cz * n[2] < 0) {
        [b, d] = [d, b];
        if (cols) cols = [cols[0], cols[3], cols[2], cols[1]];
        if (uvs) uvs = [uvs[0], uvs[3], uvs[2], uvs[1]];
      }
    }
    const order = [0, 1, 2, 0, 2, 3];
    const V = [a, b, c, d];
    for (const k of order) {
      this.p.push(V[k][0], V[k][1], V[k][2]);
      if (this.c) { const cc = cols ? cols[k] : 1; this.c.push(cc, cc, cc); }
      if (this.u) { const uu = uvs ? uvs[k] : [0, 0]; this.u.push(uu[0], uu[1]); }
    }
  }
  tri(a, b, c, n, uvs) {
    if (n) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) {
        [b, c] = [c, b];
        if (uvs) uvs = [uvs[0], uvs[2], uvs[1]];
      }
    }
    [a, b, c].forEach((V, k) => {
      this.p.push(V[0], V[1], V[2]);
      if (this.c) this.c.push(1, 1, 1);
      if (this.u) { const uu = uvs ? uvs[k] : [0, 0]; this.u.push(uu[0], uu[1]); }
    });
  }
  get empty() { return this.p.length === 0; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeBoundingSphere();
    return g;
  }
  mesh(mat) { return this.empty ? null : new THREE.Mesh(this.build(), mat); }
}

const _o = new THREE.Object3D();
function instanced(geo, mat, list) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((it, i) => {
    _o.position.set(it.x, it.y, it.z);
    _o.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
    _o.scale.set(it.sx, it.sy, it.sz);
    _o.updateMatrix();
    m.setMatrixAt(i, _o.matrix);
  });
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingSphere();
  m.userData.sharedGeo = true;
  return m;
}

/** Clone for the tabletop model: new objects, shared geometry/material/instances. */
function shareClone(src) {
  let out;
  if (src.isInstancedMesh) {
    out = new THREE.InstancedMesh(src.geometry, src.material, src.count);
    out.instanceMatrix = src.instanceMatrix;
    out.boundingSphere = src.boundingSphere ? src.boundingSphere.clone() : null;
  } else if (src.isMesh) out = new THREE.Mesh(src.geometry, src.material);
  else if (src.isLineSegments) out = new THREE.LineSegments(src.geometry, src.material);
  else if (src.isLine) out = new THREE.Line(src.geometry, src.material);
  else if (src.isPoints) out = new THREE.Points(src.geometry, src.material);
  else out = new THREE.Group();
  out.position.copy(src.position); out.quaternion.copy(src.quaternion); out.scale.copy(src.scale);
  out.renderOrder = src.renderOrder;
  out.userData = { ...src.userData };
  if (src.userData.miniSquash) {
    // Keep the base on the upper tier, shrink the height so spires don't wall off the model.
    const f = src.userData.miniSquash;
    out.scale.y *= f;
    out.position.y = src.position.y * f + C.HIGH_Y * (1 - f);
  }
  for (const ch of src.children) if (!ch.userData.noMini) out.add(shareClone(ch));
  return out;
}

function disposeTree(obj) {
  obj.traverse((o) => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); });
}

// ── Section builders ─────────────────────────────────────────────────

function computeCarved(track, path) {
  const carved = new Uint8Array(N * N);
  const S = path.samples, n = path.n, cs = C.CELL_SIZE;
  for (let i = 0; i < n; i++) {
    const a = S[i], b = S[(i + 1) % n];
    const hw = Math.max(a.we, b.we) / 2;
    if (hw <= 0.01) continue;
    const reach = hw + cs * 0.6;
    const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach + HALF) / cs));
    const x1 = Math.min(N - 1, Math.floor((Math.max(a.x, b.x) + reach + HALF) / cs));
    const z0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach + HALF) / cs));
    const z1 = Math.min(N - 1, Math.floor((Math.max(a.z, b.z) + reach + HALF) / cs));
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const ci = iz * N + ix;
      if (track.tiers[ci] !== HIGH || carved[ci]) continue;
      const r = pointSegment(cellCenterX(ix), cellCenterZ(iz), a.x, a.z, b.x, b.z);
      if (r.dist <= reach) carved[ci] = 1;
    }
  }
  return carved;
}

const UVS = 1 / 8;

/** Wall quad from p to q (x,z pairs), y0→y1, facing n. Grid UVs like the floor. */
function wallQuad(gb, rims, p, q, y0, y1, nx, nz, k0, k1) {
  const dx = q[0] - p[0], dz = q[1] - p[1];
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return;
  const ax = dx / l, az = dz / l;
  const up = (p[0] * ax + p[1] * az) * UVS, uq = (q[0] * ax + q[1] * az) * UVS;
  gb.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [nx, 0, nz],
    [k0, k0, k1, k1], [[up, y0 * UVS], [uq, y0 * UVS], [uq, y1 * UVS], [up, y1 * UVS]]);
  rims.push(p[0], y1 + 0.06, p[1], q[0], y1 + 0.06, q[1]);
}

const topUV = (pts) => pts.map((p) => [p[0] * UVS, p[2] * UVS]);
function topPoly(gb, pts) {
  if (!gb) return;
  if (pts.length === 4) gb.quad(pts[0], pts[1], pts[2], pts[3], [0, 1, 0], null, topUV(pts));
  else gb.tri(pts[0], pts[1], pts[2], [0, 1, 0], topUV(pts));
}

/** Square-block terrain: one top per cell, walls on every step down. */
function blockySurfaces(track, carved, G) {
  const cs = C.CELL_SIZE, tiers = track.tiers;
  const h = (i) => (carved[i] ? 0 : tierHeight(tiers[i]));
  const BASE = C.LOW_Y - 6;
  for (let iz = 0; iz < N; iz++) {
    const z0 = -HALF + iz * cs, z1 = z0 + cs;
    let runT = -1, rx0 = 0;
    for (let ix = 0; ix <= N; ix++) {
      const t = ix < N ? (carved[iz * N + ix] ? MID : tiers[iz * N + ix]) : -2;
      if (t === runT) continue;
      if (runT >= 0) { const y = tierHeight(runT), rx1 = -HALF + ix * cs; topPoly(G.top(runT), [[rx0, y, z0], [rx0, y, z1], [rx1, y, z1], [rx1, y, z0]]); }
      runT = t; rx0 = -HALF + ix * cs;
    }
  }
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const i = iz * N + ix;
    const x0 = -HALF + ix * cs, x1 = x0 + cs, z0 = -HALF + iz * cs, z1 = z0 + cs;
    const y = h(i);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const jx = ix + dx, jz = iz + dz;
      const inside = jx >= 0 && jz >= 0 && jx < N && jz < N;
      const hb = inside ? h(jz * N + jx) : BASE;
      if (hb >= y) continue;
      let a, b;
      if (dx === 1) { a = [x1, z0]; b = [x1, z1]; }
      else if (dx === -1) { a = [x0, z1]; b = [x0, z0]; }
      else if (dz === 1) { a = [x1, z1]; b = [x0, z1]; }
      else { a = [x0, z0]; b = [x1, z0]; }
      if (hb === C.LOW_Y && y === 0) wallQuad(G.lowWalls, G.rims, a, b, hb, y, dx, dz, 1.0, 0.12);
      else wallQuad(G.walls, G.rims, a, b, hb, y, dx, dz, hb <= C.LOW_Y ? 0.15 : 0.45, 1);
    }
  }
}

/**
 * Interpolated marching squares over one blurred field (iso 0.5).
 * Fully-inside dual cells merge into row runs; boundary cells emit a polygon
 * (walk the cell perimeter — always convex) plus contour segments whose normal
 * points toward lower field values (out of the region).
 */
function polygonize(F, X, top, seg) {
  const ISO = 0.5;
  for (let dz = 0; dz <= N; dz++) {
    const z0 = X[dz], z1 = X[dz + 1];
    let run = false, rx0 = 0, rx1 = 0;
    const flush = () => { if (run && top) top([[rx0, z0], [rx0, z1], [rx1, z1], [rx1, z0]]); run = false; };
    for (let dx = 0; dx <= N; dx++) {
      const x0 = X[dx], x1 = X[dx + 1];
      const v00 = F[dz * P + dx], v10 = F[dz * P + dx + 1], v01 = F[(dz + 1) * P + dx], v11 = F[(dz + 1) * P + dx + 1];
      const i00 = v00 > ISO, i10 = v10 > ISO, i01 = v01 > ISO, i11 = v11 > ISO;
      if (i00 && i10 && i01 && i11) { if (run) rx1 = x1; else { run = true; rx0 = x0; rx1 = x1; } continue; }
      flush();
      if (!i00 && !i10 && !i01 && !i11) continue;
      // Perimeter walk: corners 00 → 10 → 11 → 01; edge e joins corner e and e+1.
      const Cn = [[x0, z0, v00, i00], [x1, z0, v10, i10], [x1, z1, v11, i11], [x0, z1, v01, i01]];
      const pts = [], cross = [null, null, null, null];
      for (let e = 0; e < 4; e++) {
        const A = Cn[e], B = Cn[(e + 1) % 4];
        if (A[3]) pts.push([A[0], A[1]]);
        if (A[3] !== B[3]) {
          const t = (ISO - A[2]) / (B[2] - A[2]);
          const p = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
          pts.push(p);
          cross[e] = p;
        }
      }
      const grad = (p) => {
        const u = (p[0] - x0) / (x1 - x0), v = (p[1] - z0) / (z1 - z0);
        return [((v10 - v00) * (1 - v) + (v11 - v01) * v) / (x1 - x0), ((v01 - v00) * (1 - u) + (v11 - v10) * u) / (z1 - z0)];
      };
      const segment = (p, q) => {
        if (!seg) return;
        const g = grad([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        seg(p, q, -g[0], -g[1]);
      };
      const saddle = i00 === i11 && i10 === i01 && i00 !== i10;
      if (!saddle) {
        if (top) top(pts);
        const cs = cross.filter(Boolean);
        if (cs.length === 2) segment(cs[0], cs[1]);
      } else {
        const center = (v00 + v10 + v01 + v11) / 4;
        // Corner c sits between edges (c-1) and c.
        const isolate = (c) => segment(cross[(c + 3) % 4], cross[c]);
        if (center > ISO) {
          if (top) top(pts);
          for (let c = 0; c < 4; c++) if (!Cn[c][3]) isolate(c);
        } else {
          for (let c = 0; c < 4; c++) if (Cn[c][3]) {
            if (top) top([[Cn[c][0], Cn[c][1]], cross[c], cross[(c + 3) % 4]]);
            isolate(c);
          }
        }
      }
    }
    flush();
  }
}

/** Smooth terrain: ground (not LOW), high tops, low floor + walls along both contours. */
function smoothSurfaces(track, carved, G) {
  const tiers = track.tiers;
  const hF = blurField(tiers, (t, i) => t === HIGH && !carved[i]);
  const lF = blurField(tiers, (t) => t === LOW);
  const gF = new Float32Array(lF.length);
  for (let i = 0; i < lF.length; i++) gF[i] = 1 - lF[i];
  const X = new Float64Array(N + 2);
  for (let k = -1; k <= N; k++) X[k + 1] = cornerPos(k);
  const HY = C.HIGH_Y, LY = C.LOW_Y, BASE = C.LOW_Y - 6;
  const fan = (gb, y) => (pts) => {
    if (!gb || pts.length < 3) return;
    const P3 = pts.map((p) => [p[0], y, p[1]]);
    for (let k = 1; k < P3.length - 1; k++) gb.tri(P3[0], P3[k], P3[k + 1], [0, 1, 0], [P3[0], P3[k], P3[k + 1]].map((q) => [q[0] * UVS, q[2] * UVS]));
  };
  // Ground at y=0 everywhere that isn't LOW (hidden under HIGH, the tunnel floor where carved).
  polygonize(gF, X, fan(G.top(MID), 0), null);
  polygonize(hF, X, fan(G.top(HIGH), HY), (p, q, nx, nz) => wallQuad(G.walls, G.rims, p, q, 0, HY, nx, nz, 0.45, 1));
  polygonize(lF, X, fan(G.top(LOW), LY), (p, q, nx, nz) => wallQuad(G.lowWalls, G.rims, p, q, LY, 0, -nx, -nz, 1.0, 0.12));

  // Map boundary: split each perimeter step at the field crossings and drop walls to the base.
  const heightAt = (h, l) => (h > 0.5 ? HY : l > 0.5 ? LY : 0);
  const side = (getIdx, coordFixed, axis, nx, nz) => {
    for (let k = 0; k <= N; k++) {
      const ia = getIdx(k), ib = getIdx(k + 1);
      const a = X[k], b = X[k + 1];
      const ts = [0, 1];
      for (const F of [hF, lF]) {
        const va = F[ia], vb = F[ib];
        if ((va > 0.5) !== (vb > 0.5)) ts.push((0.5 - va) / (vb - va));
      }
      ts.sort((m, n) => m - n);
      for (let j = 0; j < ts.length - 1; j++) {
        const t0 = ts[j], t1 = ts[j + 1];
        if (t1 - t0 < 1e-6) continue;
        const tm = (t0 + t1) / 2;
        const y = heightAt(hF[ia] + (hF[ib] - hF[ia]) * tm, lF[ia] + (lF[ib] - lF[ia]) * tm);
        const c0 = a + (b - a) * t0, c1 = a + (b - a) * t1;
        const p = axis === 'x' ? [c0, coordFixed] : [coordFixed, c0];
        const q = axis === 'x' ? [c1, coordFixed] : [coordFixed, c1];
        wallQuad(G.walls, G.rims, p, q, BASE, y, nx, nz, 0.15, y <= LY ? 0.4 : 1);
      }
    }
  };
  side((k) => 0 * P + k, -HALF, 'x', 0, -1);
  side((k) => (P - 1) * P + k, HALF, 'x', 0, 1);
  side((k) => k * P + 0, -HALF, 'z', -1, 0);
  side((k) => k * P + (P - 1), HALF, 'z', 1, 0);
}

let _oceanGeo = null;
function oceanGeometry() {
  // 96 subdivisions: horizon.js matches its far ocean's inner edge to these vertices.
  if (!_oceanGeo) { _oceanGeo = new THREE.PlaneGeometry(C.MAP_SIZE, C.MAP_SIZE, 96, 96); _oceanGeo.rotateX(-Math.PI / 2); }
  return _oceanGeo;
}

/** Density-correct decoration count for one cell (rates are per 16 m²). */
function perCell(rate, rng) {
  const e = rate * (C.CELL_SIZE * C.CELL_SIZE) / 16;
  const n = Math.floor(e);
  return n + (rng() < e - n ? 1 : 0);
}

function buildTerrain(track, carved) {
  const g = new THREE.Group();
  const cs = C.CELL_SIZE, tiers = track.tiers;
  const mid = new GB(false, true), high = new GB(false, true), low = new GB(false, true);
  const G = {
    walls: new GB(true, true), lowWalls: new GB(true, true), rims: [],
    top: (t) => (t === HIGH ? high : t === LOW ? (track.lowStyle === 'spikes' ? low : null) : mid),
  };
  if (isSmooth()) smoothSurfaces(track, carved, G); else blockySurfaces(track, carved, G);
  let lowCells = 0;
  for (let i = 0; i < N * N; i++) if (tiers[i] === LOW) lowCells++;

  for (const [gb, mat] of [[mid, Mats.midTop], [high, Mats.highTop], [low, Mats.lowFloor], [G.walls, Mats.wall], [G.lowWalls, Mats.lowWall]]) {
    const m = gb.mesh(mat);
    if (m) g.add(m);
  }
  if (G.rims.length) {
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(G.rims, 3));
    g.add(new THREE.LineSegments(rg, Mats.rim));
  }

  // ── Embers rising out of the abyss ─────────────
  if (lowCells && C.FX_HEAVY) {
    const pos = [], seeds = [];
    const rate = Math.min(1, 1400 / lowCells);
    for (let i = 0; i < N * N && seeds.length < 1400; i++) {
      if (tiers[i] !== LOW) continue;
      const rng = mulberry32(i * 13 + 99);
      if (rng() > rate * 0.9) continue;
      const x = cellCenterX(i % N) + (rng() - 0.5) * cs, z = cellCenterZ((i / N) | 0) + (rng() - 0.5) * cs;
      if (tierAt(tiers, x, z) !== LOW) continue;
      pos.push(x, C.LOW_Y, z);
      seeds.push(rng());
    }
    if (seeds.length) {
      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      eg.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
      eg.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, C.LOW_Y + 15, 0), C.MAP_SIZE);
      const embers = new THREE.Points(eg, Mats.embers);
      embers.userData.noMini = true;
      embers.renderOrder = 3;
      g.add(embers);
    }
  }

  // ── Low tier style ─────────────────────────────
  if (lowCells) {
    if (track.lowStyle === 'ocean') {
      const ocean = new THREE.Mesh(oceanGeometry(), Mats.ocean);
      ocean.userData.sharedGeo = true;
      ocean.position.y = C.LOW_Y + 3;
      g.add(ocean);
    } else {
      const list = [];
      for (let i = 0; i < N * N; i++) {
        if (tiers[i] !== LOW) continue;
        const rng = mulberry32(i * 31 + 7);
        const ix = i % N, iz = (i / N) | 0;
        for (let k = perCell(2, rng); k > 0; k--) {
          const x = cellCenterX(ix) + (rng() - 0.5) * cs, z = cellCenterZ(iz) + (rng() - 0.5) * cs;
          const s = 1 + rng() * 1.8, hgt = 5 + rng() * 15;
          if (tierAt(tiers, x, z) !== LOW) continue;
          list.push({ x, y: C.LOW_Y, z, rx: (rng() - 0.5) * 0.35, ry: rng() * 6.28, rz: (rng() - 0.5) * 0.35, sx: s, sy: hgt, sz: s });
        }
      }
      const m = instanced(Geo.spike4, Mats.spike, list);
      if (m) g.add(m);
    }
  }

  // ── High tier style ────────────────────────────
  const tops = [], clouds = new GB(false, true);
  const spires = track.highStyle === 'spires';
  for (let i = 0; i < N * N; i++) {
    if (tiers[i] !== HIGH || carved[i]) continue;
    const rng = mulberry32(i * 17 + 3);
    const ix = i % N, iz = (i / N) | 0;
    const cx = cellCenterX(ix), cz = cellCenterZ(iz);
    if (spires) {
      for (let k = perCell(0.33, rng); k > 0; k--) {
        const x = cx + (rng() - 0.5) * cs, z = cz + (rng() - 0.5) * cs;
        const s = 0.8 + rng() * 1.8, hgt = (25 + rng() * 45) / 4;
        if (tierAt(tiers, x, z) === HIGH) tops.push({ x, y: C.HIGH_Y, z, ry: rng() * 6.28, sx: s, sy: hgt, sz: s });
      }
      for (let k = perCell(0.5, rng); k > 0; k--) {
        const y = C.HIGH_Y + 11 + rng() * 5, r = 6 + rng() * 6, a = rng() * 6.28;
        const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
        clouds.quad([cx - ca, y, cz - sa], [cx + sa, y, cz - ca], [cx + ca, y, cz + sa], [cx - sa, y, cz + ca],
          [0, 1, 0], null, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
    } else {
      for (let k = perCell(0.5, rng); k > 0; k--) {
        const x = cx + (rng() - 0.5) * cs, z = cz + (rng() - 0.5) * cs;
        const s = 0.9 + rng() * 1.5, hgt = 3 + rng() * 7;
        if (tierAt(tiers, x, z) === HIGH) tops.push({ x, y: C.HIGH_Y - 0.5, z, rx: (rng() - 0.5) * 1.1, ry: rng() * 6.28, rz: (rng() - 0.5) * 1.1, sx: s, sy: hgt, sz: s });
      }
    }
  }
  const tm = instanced(spires ? Geo.spire : Geo.spike3, spires ? Mats.spire : Mats.shard, tops);
  if (tm) g.add(tm);
  const cm = clouds.mesh(Mats.cloud);
  if (cm) { cm.userData.noMini = true; cm.renderOrder = 2; g.add(cm); }
  return g;
}

/** Ribbon quads along the path between consecutive samples that pass `include`. */
function ribbon(path, include, A, B, { normal = null, uvScale = 16, colA = null, colB = null } = {}) {
  const S = path.samples, n = path.n;
  const gb = new GB(colA !== null, true);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (!include(S[i], i) || !include(S[j], j)) continue;
    const a0 = A(S[i]), b0 = B(S[i]), a1 = A(S[j]), b1 = B(S[j]);
    const v0 = S[i].d / uvScale, v1 = (j === 0 ? path.length : S[j].d) / uvScale;
    gb.quad(a0, a1, b1, b0, normal,
      colA !== null ? [colA, colA, colB, colB] : null,
      [[0, v0], [0, v1], [1, v1], [1, v0]]);
  }
  return gb;
}

function buildTrack(track, path) {
  const g = new THREE.Group();
  const off = (s, d, y) => [s.x + s.nx * d, y, s.z + s.nz * d];
  const hw = (s) => s.we / 2;
  const UP = [0, 1, 0];
  const add = (gb, mat, ro = 0) => { const m = gb.mesh(mat); if (m) { m.renderOrder = ro; g.add(m); } return m; };

  add(ribbon(path, () => true, (s) => off(s, hw(s), 0.06), (s) => off(s, -hw(s), 0.06), { normal: UP }), Mats.trackSurf);
  const wide = (s) => hw(s) > 0.35;
  add(ribbon(path, wide, (s) => off(s, hw(s), 0.1), (s) => off(s, Math.max(hw(s) - 0.7, 0), 0.1), { normal: UP, uvScale: 8 }), Mats.edge, 3);
  add(ribbon(path, wide, (s) => off(s, -Math.max(hw(s) - 0.7, 0), 0.1), (s) => off(s, -hw(s), 0.1), { normal: UP, uvScale: 8 }), Mats.edge, 3);
  add(ribbon(path, (s) => hw(s) < 1.2, (s) => off(s, 0.3, 0.1), (s) => off(s, -0.3, 0.1), { normal: UP, uvScale: 8 }), Mats.edge, 3);

  // Bridges: rails + skirts on any side hanging over the low tier.
  for (const side of [1, -1]) {
    const over = (s) => (side > 0 ? s.left : s.right) === LOW;
    const tun = (s) => (side > 0 ? s.left : s.right) === HIGH;
    add(ribbon(path, over, (s) => off(s, side * hw(s), 0.1), (s) => off(s, side * hw(s), 0.95)), Mats.rail, 4);
    add(ribbon(path, over, (s) => off(s, side * hw(s), 0.0), (s) => off(s, side * hw(s), -2.5), { colA: 1.0, colB: 0.3, uvScale: 8 }), Mats.wallDouble);
    // Tunnels: walls + light strips on any side buried in the upper tier.
    add(ribbon(path, tun, (s) => off(s, side * (hw(s) + 0.05), 0), (s) => off(s, side * (hw(s) + 0.05), C.HIGH_Y),
      { colA: 0.45, colB: 1.0, uvScale: 8 }), Mats.wallDouble);
    for (const [y0, y1] of [[1.5, 1.9], [6.8, 7.0]]) {
      add(ribbon(path, tun, (s) => off(s, side * (hw(s) - 0.02), y0), (s) => off(s, side * (hw(s) - 0.02), y1), { uvScale: 4 }), Mats.lightStrip, 4);
    }
  }
  // Tunnel roof + a dashed guide line on top so you can find it from above.
  const inHigh = (s) => s.center === HIGH;
  const roofW = (s) => hw(s) + C.CELL_SIZE * 1.6;
  add(ribbon(path, inHigh, (s) => off(s, roofW(s), C.HIGH_Y + 0.04), (s) => off(s, -roofW(s), C.HIGH_Y + 0.04),
    { normal: UP, uvScale: 8 }), Mats.roof);
  const S = path.samples;
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      const lg = new THREE.BufferGeometry().setFromPoints(run);
      const line = new THREE.Line(lg, Mats.tunnelLine);
      line.computeLineDistances();
      g.add(line);
    }
    run = [];
  };
  for (let i = 0; i <= path.n; i++) {
    const s = S[i % path.n];
    if (inHigh(s)) run.push(new THREE.Vector3(s.x, C.HIGH_Y + 0.8, s.z));
    else flush();
  }
  flush();

  // Start / finish gate.
  const f = path.frameAt(track.gateS);
  const gw = Math.max(f.we, 8);
  const gate = new THREE.Group();
  gate.position.set(f.x, 0, f.z);
  gate.rotation.y = headingFromDir(f.tx, f.tz);
  const pillarG = new THREE.BoxGeometry(0.6, 7, 0.6);
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(pillarG, Mats.gate);
    p.position.set(sx * (gw / 2 + 1.2), 3.5, 0);
    gate.add(p);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(gw + 3, 0.6, 0.6), Mats.gate);
  beam.position.y = 7;
  gate.add(beam);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(gw + 2.4, 7), Mats.gateGlow);
  glow.position.y = 3.5;
  gate.add(glow);
  const chk = new THREE.Mesh(new THREE.PlaneGeometry(gw, 2.4).rotateX(-Math.PI / 2), Mats.checker);
  chk.position.y = 0.09;
  gate.add(chk);
  g.add(gate);
  return g;
}

function buildCrystals(track) {
  const g = new THREE.Group();
  const list = track.crystals.map((c) => ({
    x: c.x, y: c.scale * 0.9, z: c.z, rx: c.tilt, ry: c.yaw, rz: c.tilt * 0.5, sx: c.scale, sy: c.scale, sz: c.scale,
  }));
  const core = instanced(Geo.crystal, Mats.crystal, list);
  if (core) g.add(core);
  const glow = instanced(Geo.crystal, Mats.crystalGlow, list.map((it) => ({ ...it, sx: it.sx * 1.3, sy: it.sy * 1.15, sz: it.sz * 1.3 })));
  if (glow) { glow.renderOrder = 5; g.add(glow); }
  return g;
}

function buildBoosts(track, path) {
  const g = new THREE.Group();
  for (const b of track.boosts) {
    const f = path.frameAt(b.s);
    const w = Math.max(f.we, 6);
    const pad = new THREE.Group();
    pad.position.set(f.x, 0, f.z);
    pad.rotation.y = headingFromDir(f.tx, f.tz);
    const chev = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, 7).rotateX(-Math.PI / 2), Mats.boostChevron);
    chev.position.y = 0.13;
    chev.renderOrder = 4;
    pad.add(chev);
    const gem = new THREE.Mesh(Geo.gem, Mats.boostGem);
    gem.userData.sharedGeo = true;
    gem.userData.spin = true;
    gem.position.y = 3.2;
    gem.scale.setScalar(1.4);
    pad.add(gem);
    g.add(pad);
  }
  return g;
}

// ── World ─────────────────────────────────────────────────────────────

const SECTIONS = ['terrain', 'track', 'crystals', 'boosts'];
const DIRTY_MAP = {
  tiers: ['path', 'terrain', 'track', 'boosts'],
  points: ['path', 'terrain', 'track', 'boosts'],
  gate: ['track'],
  crystals: ['crystals'],
  boosts: ['boosts'],
  style: ['terrain'],
  all: ['path', 'terrain', 'track', 'crystals', 'boosts'],
};

export class World {
  constructor() {
    this.full = new THREE.Group();
    this.full.name = 'world-full';
    this.mini = new THREE.Group();
    this.mini.name = 'world-mini';
    this.sec = {};
    this.miniSec = {};
    this.path = new TrackPath();
    this.mask = new DriveMask();
    this.maskDirty = true;
    this.dirty = new Set();
    this.lastBuild = -1;
    this.spinners = [];
    this.track = null;
    this.version = 0;
  }

  setTrack(track) {
    this.track = track;
    this.markDirty('all');
    this.rebuild();
  }

  markDirty(kind) {
    if (kind === 'tiers' || kind === 'all') invalidateTiers();
    for (const s of DIRTY_MAP[kind] || []) this.dirty.add(s);
    if (kind === 'tiers' || kind === 'points' || kind === 'all') this.maskDirty = true;
    if (this.dirty.has('path')) {
      this.path.build(this.track);
      this.dirty.delete('path');
    }
    this.version++;
  }

  getMask() {
    if (this.maskDirty) {
      this.mask.build(this.track, this.path);
      this.maskDirty = false;
    }
    return this.mask;
  }

  /** Rebuild dirty sections, at most every `minGap` seconds. */
  update(now, minGap = 0.09) {
    if (this.dirty.size && now - this.lastBuild >= minGap) {
      this.rebuild();
      this.lastBuild = now;
    }
  }

  /** Rebuild dirty sections; `max` caps how many per call (one per frame while travelling). */
  rebuild(max = Infinity) {
    if (this.dirty.has('path')) { this.path.build(this.track); this.dirty.delete('path'); }
    let carved = null, built = 0;
    for (const name of SECTIONS) {
      if (!this.dirty.has(name)) continue;
      if (built++ >= max) break;
      this.dirty.delete(name);
      let grp;
      if (name === 'terrain') grp = buildTerrain(this.track, carved || (carved = computeCarved(this.track, this.path)));
      else if (name === 'track') grp = buildTrack(this.track, this.path);
      else if (name === 'crystals') grp = buildCrystals(this.track);
      else grp = buildBoosts(this.track, this.path);
      grp.name = name;
      if (this.sec[name]) { this.full.remove(this.sec[name]); disposeTree(this.sec[name]); }
      if (this.miniSec[name]) this.mini.remove(this.miniSec[name]);
      this.sec[name] = grp;
      this.full.add(grp);
      this.miniSec[name] = shareClone(grp);
      this.mini.add(this.miniSec[name]);
    }
    this.spinners = [];
    for (const root of [this.sec.boosts, this.miniSec.boosts]) {
      if (root) root.traverse((o) => { if (o.userData.spin) this.spinners.push(o); });
    }
  }

  animate(t) {
    for (const s of this.spinners) {
      s.rotation.y = t * 2.2;
      s.position.y = 3.2 + Math.sin(t * 3) * 0.4;
    }
  }
}
