// The tier grid: every cell is LOW, MID or HIGH. All flat.
//
// Two edge modes:
//  • BLOCKY – each cell is a square block.
//  • SMOOTH – each tier's membership is blurred (1-2-1 kernel) onto the dual
//    grid (corners = cell centres) and contoured at 0.5 with interpolated
//    marching squares, so edges run at any angle instead of stair-stepping.
//    Collision samples the same fields (bilinear), so what you see is what you hit.

import { C } from './config.js';

export const LOW = 0, MID = 1, HIGH = 2;
export const N = Math.round(C.MAP_SIZE / C.CELL_SIZE); // cells per side
export const HALF = C.MAP_SIZE / 2;

let SMOOTH = C.SMOOTH_EDGES;
export const setSmooth = (v) => { SMOOTH = !!v; };
export const isSmooth = () => SMOOTH;

export const tierHeight = (tier) => (tier === HIGH ? C.HIGH_Y : tier === LOW ? C.LOW_Y : 0);

/** Cell index for a world position, or -1 when outside the map. */
export function cellIndex(x, z) {
  const ix = Math.floor((x + HALF) / C.CELL_SIZE);
  const iz = Math.floor((z + HALF) / C.CELL_SIZE);
  if (ix < 0 || iz < 0 || ix >= N || iz >= N) return -1;
  return iz * N + ix;
}

export const cellCenterX = (ix) => -HALF + (ix + 0.5) * C.CELL_SIZE;
export const cellCenterZ = (iz) => -HALF + (iz + 0.5) * C.CELL_SIZE;

/** Dual-grid corner coordinate for corner index k ∈ [-1, N], clamped to the map edge. */
export const cornerPos = (k) => Math.max(-HALF, Math.min(HALF, -HALF + (k + 0.5) * C.CELL_SIZE));
const ci = (k) => (k < 0 ? 0 : k >= N ? N - 1 : k);

/** Padded dual-grid size: corners -1..N. Corner k lives at index k+1. */
export const P = N + 2;

/** Blurred membership field on the padded corner grid. pred(tier, cellIndex) → bool. */
export function blurField(tiers, pred) {
  const raw = new Float32Array(P * P), tmp = new Float32Array(P * P), out = new Float32Array(P * P);
  for (let l = -1; l <= N; l++) for (let k = -1; k <= N; k++) {
    const i = ci(l) * N + ci(k);
    raw[(l + 1) * P + (k + 1)] = pred(tiers[i], i) ? 1 : 0;
  }
  const cp = (k) => (k < 0 ? 0 : k >= P ? P - 1 : k);
  for (let r = 0; r < P; r++) for (let c = 0; c < P; c++)
    tmp[r * P + c] = (raw[r * P + cp(c - 1)] + 2 * raw[r * P + c] + raw[r * P + cp(c + 1)]) * 0.25;
  for (let r = 0; r < P; r++) for (let c = 0; c < P; c++)
    out[r * P + c] = (tmp[cp(r - 1) * P + c] + 2 * tmp[r * P + c] + tmp[cp(r + 1) * P + c]) * 0.25;
  return out;
}

// Collision-side cache of the raw (uncarved) fields. Bumped whenever tiers change.
let cache = { ref: null, ver: -1, h: null, l: null };
let version = 0;
export const invalidateTiers = () => { version++; };
function fieldsFor(tiers) {
  if (cache.ref !== tiers || cache.ver !== version) {
    cache = { ref: tiers, ver: version, h: blurField(tiers, (t) => t === HIGH), l: blurField(tiers, (t) => t === LOW) };
  }
  return cache;
}

function smoothTier(tiers, x, z) {
  const F = fieldsFor(tiers);
  const cs = C.CELL_SIZE;
  const dx = Math.min(N, Math.floor((x + HALF) / cs + 0.5));
  const dz = Math.min(N, Math.floor((z + HALF) / cs + 0.5));
  const x0 = cornerPos(dx - 1), x1 = cornerPos(dx), z0 = cornerPos(dz - 1), z1 = cornerPos(dz);
  const u = x1 > x0 ? (x - x0) / (x1 - x0) : 0, v = z1 > z0 ? (z - z0) / (z1 - z0) : 0;
  const i00 = dz * P + dx, i10 = i00 + 1, i01 = i00 + P, i11 = i01 + 1;
  const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
  const h = F.h[i00] * w00 + F.h[i10] * w10 + F.h[i01] * w01 + F.h[i11] * w11;
  if (h > 0.5) return HIGH;
  const l = F.l[i00] * w00 + F.l[i10] * w10 + F.l[i01] * w01 + F.l[i11] * w11;
  return l > 0.5 ? LOW : MID;
}

/** Tier at a world position. Outside the map counts as HIGH (a wall). */
export function tierAt(tiers, x, z) {
  if (x <= -HALF || x >= HALF || z <= -HALF || z >= HALF) return HIGH;
  if (SMOOTH) return smoothTier(tiers, x, z);
  return tiers[cellIndex(x, z)];
}

export const insideMap = (x, z) => Math.abs(x) < HALF && Math.abs(z) < HALF;

/** Resample a square tier grid of any size onto this build's grid (nearest cell). */
export function resampleTiers(src) {
  const sn = Math.round(Math.sqrt(src.length));
  if (sn * sn !== src.length) return new Uint8Array(N * N).fill(MID);
  if (sn === N) return src;
  const out = new Uint8Array(N * N);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const sx = Math.min(sn - 1, Math.floor(((ix + 0.5) / N) * sn));
    const sz = Math.min(sn - 1, Math.floor(((iz + 0.5) / N) * sn));
    out[iz * N + ix] = src[sz * sn + sx];
  }
  return out;
}
