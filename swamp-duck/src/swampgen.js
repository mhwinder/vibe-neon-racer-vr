// The swamp, generated one chunk at a time. Ported from the Swamp biome of the Regions demo.
//
// Regions built one 256 px heightmap for a fixed square map, normalised it, eroded it and
// read bands from quantiles of the whole map. To tile endlessly, everything here is a
// function of world position instead:
//   - the heightmap is world-space noise (fBm + warp + ridges, rivers carved in); erosion is
//     gone because it's a whole-map simulation that can't be split into chunks;
//   - normalisation and the band thresholds (water, forest) come from a one-off sample of
//     the noise at startup ("calibration"), then stay fixed;
//   - each chunk computes its grid with a 20-cell apron, so the blurs (band smoothing,
//     prominence, isolation) are exact inside the chunk and match across chunk edges;
//   - the Voronoi districts are gone. They only decided where watchtowers go: on a district
//     seed that's higher than its 8 neighbours. Now each chunk is one cell with one jittered
//     seed point, and the same rule applies.
//
// Bands, as in Regions: water·lilies | reeds·cattails | trees·dead stands. There is no
// ground: everything stands on the mirror at y = 0.

import { mulberry32, hashU, clamp, lerp, smoothstep, makePerlin, fbm, boxBlur } from './noise.js';
import { SWAMP, CHUNK, GRID, WS } from './config.js';

export const INST = 16; // floats per instance: pos3 scale3 | rotY tilt seed pheno | jitter spin | r g b mode
export const KINDS = ['trees', 'bushes', 'cattails', 'lilies', 'dead0', 'dead1', 'towers', 'bushesFar', 'cattailsFar', 'liliesFar'];
export const DETAIL_KINDS = ['bushes', 'cattails', 'lilies'];   // each also has a ...Far half

const N = CHUNK / GRID;   // cells per chunk side
const A = 20;             // apron cells: bandSmooth×2 + isoRadius + smoothing, rounded up
const R = N + 1 + 2 * A;  // grid samples per side

export function createSwampGen(seed = SWAMP.seed, over = {}) {
  const S = { ...SWAMP, ...over };
  const noise = makePerlin(seed), warpN = makePerlin(seed + 7777);
  const rn = makePerlin(seed + 4242), wn = makePerlin(seed + 4343), tuftN = makePerlin(seed + 101);
  const cal = { mn: 0, mx: 1, wl: 0.3, tl: 0.7 };

  // Raw fractal height at a world point (metres).
  function rawH(x, z) {
    let X = x * S.scale, Y = z * S.scale;
    if (S.warp > 0) {
      X += S.warp * fbm(warpN, X + 5.2, Y + 1.3, 3, 0.5, 2, 0);
      Y += S.warp * fbm(warpN, X - 3.7, Y + 8.1, 3, 0.5, 2, 0);
    }
    return fbm(noise, X, Y, S.octaves, S.persistence, S.lacunarity, S.ridge);
  }
  // Normalised height with the rivers carved in.
  function carve(h, x, z) {
    if (S.riverDepth <= 0) return h;
    let X = x * S.riverScale, Y = z * S.riverScale;
    X += S.riverWarp * 0.5 * wn(X * 2.1 + 3.3, Y * 2.1 - 1.7);
    Y += S.riverWarp * 0.5 * wn(X * 2.1 - 7.1, Y * 2.1 + 4.9);
    const n = fbm(rn, X, Y, 3, 0.45, 2.1, 0);
    return Math.max(0, h - S.riverDepth * (1 - smoothstep(0, S.riverWidth, Math.abs(n))));
  }
  const norm = h => clamp((h - cal.mn) / (cal.mx - cal.mn), 0, 1);
  function heightAt(x, z) { return carve(norm(rawH(x, z)), x, z); }

  // The chunk's grids: H (height), hs (smoothed, for bands), prom (prominence), iso (forest isolation).
  function fields(ci, cj, withIso = true) {
    const x0 = ci * CHUNK - A * GRID, z0 = cj * CHUNK - A * GRID;
    let H = new Float32Array(R * R);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const x = x0 + i * GRID, z = z0 + j * GRID;
      H[j * R + i] = carve(norm(rawH(x, z)), x, z);
    }
    H = boxBlur(H, R, 1);   // Regions' one smoothing pass
    let hs = boxBlur(H, R, S.bandSmooth); hs = boxBlur(hs, R, S.bandSmooth);
    const avg = boxBlur(H, R, S.hillRadius), prom = new Float32Array(R * R);
    for (let k = 0; k < R * R; k++) prom[k] = H[k] - avg[k];
    let iso = null;
    if (withIso) {
      const ind = new Float32Array(R * R);
      for (let k = 0; k < R * R; k++) ind[k] = hs[k] >= cal.tl ? 1 : 0;
      iso = boxBlur(ind, R, S.isoRadius);
    }
    return { H, hs, prom, iso };
  }

  // Calibration: sample the noise far and wide, fix the normalisation and band levels.
  function calibrate() {
    const spots = [];
    for (const a of [-37, -11, 13, 41]) for (const b of [-29, -7, 17, 33]) spots.push([a, b]);
    const raw = [];
    for (const [a, b] of spots) for (let j = 0; j < 48; j++) for (let i = 0; i < 48; i++)
      raw.push(rawH((a + i / 48) * CHUNK, (b + j / 48) * CHUNK));
    raw.sort((p, q) => p - q);
    cal.mn = raw[Math.floor(raw.length * 0.005)];
    cal.mx = raw[Math.floor(raw.length * 0.995)];
    const hsv = [];
    for (const [a, b] of spots.slice(0, 8)) {
      const f = fields(a, b, false);
      for (let j = A; j <= A + N; j += 2) for (let i = A; i <= A + N; i += 2) hsv.push(f.hs[j * R + i]);
    }
    hsv.sort((p, q) => p - q);
    const q = t => hsv[clamp(Math.floor(t * (hsv.length - 1)), 0, hsv.length - 1)];
    cal.wl = q(S.waterPct / 100);
    cal.tl = Math.max(q(1 - S.treePct / 100), cal.wl + 0.002);
    return { ...cal };
  }

  // Watchtowers: one candidate per chunk, on its jittered seed point. A tower stands there if
  // the point is on land and higher than its 8 neighbours' (or by a small extra chance).
  const siteCache = new Map();
  function site(ci, cj) {
    const key = ci + ',' + cj;
    let s = siteCache.get(key);
    if (s) return s;
    const x = (ci + 0.5 + (hashU(ci, cj, seed * 2) - 0.5) * 0.8) * CHUNK;
    const z = (cj + 0.5 + (hashU(ci, cj, seed * 2 + 1) - 0.5) * 0.8) * CHUNK;
    s = { x, z, h: heightAt(x, z), id: (hashU(ci, cj, 999 + seed) * 2147483647) | 0 };
    if (siteCache.size > 4000) siteCache.clear();
    siteCache.set(key, s);
    return s;
  }
  function towerAt(ci, cj) {
    const s = site(ci, cj);
    if (s.h < cal.wl + 0.01) return null;
    let summit = true;
    for (let a = -1; a <= 1 && summit; a++) for (let b = -1; b <= 1; b++) {
      if ((a || b) && site(ci + a, cj + b).h > s.h) { summit = false; break; }
    }
    if ((summit && hashU(s.id, 1, 3) < S.poiChance) || hashU(s.id, 2, 3) < S.poiExtra)
      return { x: s.x, z: s.z, ang: hashU(s.id, 4, 5) * Math.PI * 2 };
    return null;
  }

  // Everything that grows in one chunk, as instance arrays per kind.
  function buildChunk(ci, cj) {
    const t0 = performance.now();
    const f = fields(ci, cj, true), hs = f.hs, prom = f.prom, iso = f.iso;
    const out = {};
    for (const k of KINDS) out[k] = [];
    const push = (g, x, y, z, sx, sy, sz, rot, tilt, sd, pheno, jit, spin, r, gg, b, mode) =>
      out[g].push(x, y, z, sx, sy, sz, rot, tilt, sd, pheno, jit, spin, r, gg, b, mode);
    const X0 = ci * CHUNK, Z0 = cj * CHUNK;
    const rng = mulberry32((hashU(ci, cj, seed + 17) * 4294967296) >>> 0);
    const wl = cal.wl, tl = cal.tl, s = S.objScale;
    const gx = x => (x - X0) / GRID + A, gz = z => (z - Z0) / GRID + A;
    const sampleHS = (x, z) => {
      const fx = clamp(gx(x), 0, R - 1.001), fz = clamp(gz(z), 0, R - 1.001);
      const xi = fx | 0, zi = fz | 0, tx = fx - xi, tz = fz - zi, k = zi * R + xi;
      return hs[k] * (1 - tx) * (1 - tz) + hs[k + 1] * tx * (1 - tz) + hs[k + R] * (1 - tx) * tz + hs[k + R + 1] * tx * tz;
    };
    const pix = (x, z) => clamp(Math.round(gz(z)), 0, R - 1) * R + clamp(Math.round(gx(x)), 0, R - 1);
    const DEEP = 0, SHALLOW = 1, REED = 2, HILL = 3, SNAG = 4, FOREST = 5;
    const classAt = (x, z, h, pk) => {
      if (h < wl) return wl - h < S.shallow ? SHALLOW : DEEP;
      if (h < tl) return prom[pk] > S.hillProm ? HILL : REED;
      return iso[pk] < S.isoThresh ? SNAG : FOREST;
    };

    const towers = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const t = towerAt(ci + a, cj + b);
      if (t) towers.push({ ...t, own: !a && !b });
    }
    const ts = S.towerSize * s, clearR = 0.9 * ts;
    const nearTower = (x, z) => towers.some(t => Math.hypot(t.x - x, t.z - z) < clearR);

    // trees and dead snags, on a jittered grid
    const TG = Math.round(CHUNK / s), tc = CHUNK / TG;
    for (let j = 0; j < TG; j++) for (let i = 0; i < TG; i++) {
      const x = X0 + (i + 0.5 + (rng() - 0.5) * 0.9) * tc, z = Z0 + (j + 0.5 + (rng() - 0.5) * 0.9) * tc;
      const h = sampleHS(x, z), c = classAt(x, z, h, pix(x, z));
      if (nearTower(x, z)) continue;
      if (c === FOREST) {
        if (rng() >= S.treeDensity) continue;
        const ef = clamp((h - tl) / Math.max(1 - tl, 1e-3), 0, 1);
        const r = 0.74 * s * S.treeSize * (0.9 + 0.2 * rng()) * (1 + S.sizeCurve * 0.5 * ef);
        const ry = r * (0.95 + 0.3 * rng()) * S.treeHeight;
        const pheno = lerp(rng(), 1 - ef, S.elevInf), j0 = rng(), sd = rng() * 100;
        push('trees', x, ry * 0.5, z, r, ry, r, rng() * 6.28, 0, sd, pheno, j0, 0, 1, 1, 1, 0);
        if (rng() < S.canopyFill) {
          const an = rng() * 6.28, d = r * (0.5 + 0.4 * rng()), rr = r * (0.6 + 0.2 * rng()), rry = rr * 1.05 * S.treeHeight;
          push('trees', x + Math.cos(an) * d, rry * 0.45, z + Math.sin(an) * d, rr, rry, rr, rng() * 6.28, 0, sd + 7.3, pheno, clamp(j0 + (rng() - 0.5) * 0.2, 0, 1), 0, 1, 1, 1, 0);
        }
      } else if (c === SNAG && rng() < S.snagDensity) {
        const ht = (1.6 + 3.6 * rng()) * s * S.treeSize * S.snagHeight * (rng() < 0.25 ? 0.55 : 1), thick = 0.8 + 0.6 * rng();
        push(rng() < 0.5 ? 'dead0' : 'dead1', x, -0.05 * WS, z, ht * thick, ht, ht * thick, rng() * 6.28, (rng() - 0.5) * 0.3, 0, 0.5, 0.5, 0, 1, 1, 1, 0);
      }
    }

    // bushes (reeds), cattails on the little hills, lilies in the shallows: a finer grid
    const BG = Math.max(1, Math.round(TG * S.bushGrid)), bc = CHUNK / BG, tuftScale = (6 + (100 / 0.8) * 0.15) / (100 * WS);
    for (let j = 0; j < BG; j++) for (let i = 0; i < BG; i++) {
      const x = X0 + (i + 0.5 + (rng() - 0.5) * 0.9) * bc, z = Z0 + (j + 0.5 + (rng() - 0.5) * 0.9) * bc;
      const pk = pix(x, z), h = sampleHS(x, z), c = classAt(x, z, h, pk), e = clamp((h - wl) / Math.max(tl - wl, 1e-3), 0, 1);
      let zone;
      if (c === FOREST) zone = S.understory;
      else if (c >= REED) zone = 1;
      else zone = S.reedReach > 0 ? smoothstep(wl - S.reedReach, wl, h) : 0;
      if (zone > 0 && rng() < S.bushDensity * zone) {
        const tuft = clamp(0.5 + tuftN(x * tuftScale, z * tuftScale) * 1.4, 0, 1);
        const sz = bc * 1.1 * S.bushSize * (0.8 + 0.4 * rng()) * lerp(1, 0.55 + 0.9 * tuft, S.clump) * (0.85 + 0.3 * e) * (0.55 + 0.45 * zone);
        const sy = sz * (0.5 + 0.5 * rng());
        push('bushes', x, -sy * 0.2, z, sz * (0.9 + 0.3 * rng()), sy, sz * (0.9 + 0.3 * rng()), rng() * 6.28, 0, rng() * 100, lerp(rng(), 1 - e, S.elevInf), rng(), 0, 1, 1, 1, 0);
      }
      if (c === HILL && rng() < S.cattails * 0.35) {
        const pkp = clamp((prom[pk] - S.hillProm) / Math.max(S.hillProm * 2, 0.005), 0, 1);
        const n = 2 + Math.floor(rng() * 4), ph = rng();
        for (let k = 0; k < n; k++) {
          const len = (0.65 + 0.5 * rng()) * s * S.bushSize * (0.85 + 0.45 * pkp);
          push('cattails', x + (rng() - 0.5) * bc * 1.4, -0.05 * WS, z + (rng() - 0.5) * bc * 1.4, len, len, len, rng() * 6.28, (rng() - 0.5) * 0.45, 0, clamp(ph + (rng() - 0.5) * 0.2, 0, 1), rng(), 0, 1, 1, 1, 0);
        }
      }
      if (c === SHALLOW && rng() < S.lilies) {
        const n = 1 + Math.floor(rng() * 2);
        for (let k = 0; k < n; k++) {
          const sz = bc * (0.35 + 0.4 * rng());
          push('lilies', x + (rng() - 0.5) * bc, (0.015 + rng() * 0.004) * WS, z + (rng() - 0.5) * bc, sz, 1, sz, rng() * 6.28, 0, 0, rng(), rng(), 0, 1, 1, 1, 0);
        }
      }
    }
    for (const t of towers) if (t.own) push('towers', t.x, -0.1 * WS, t.z, ts, ts, ts, t.ang, 0, 0, 0.5, 0.5, 0, 1, 1, 1, 1);

    // Small things split in two alternating halves: one is drawn near only, the other out to
    // twice the distance, so distant reed beds still read as reed beds at half the cost.
    for (const k of DETAIL_KINDS) {
      const all = out[k], near = [], far = [];
      for (let i = 0, n = 0; i < all.length; i += INST, n++) (n & 1 ? far : near).push(...all.slice(i, i + INST));
      out[k] = near; out[k + 'Far'] = far;
    }
    const arrays = {};
    for (const k of KINDS) arrays[k] = new Float32Array(out[k]);
    return { ci, cj, arrays, towers: towers.filter(t => t.own).map(t => ({ x: t.x, z: t.z, ang: t.ang, size: ts })), ms: performance.now() - t0 };
  }

  return { calibrate, buildChunk, heightAt, fields, cal, setCal(c) { Object.assign(cal, c); } };
}
