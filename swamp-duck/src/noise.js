// Small deterministic helpers shared by the main thread and the terrain worker.
// Ported from the Regions demo (regions.js).

export function mulberry32(a) {
  a = a >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash of three integers to [0, 1). */
export function hashU(a, b, c) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x3c6ef372, 0x165667b1) ^ Math.imul((c | 0) + 0x5bd1e995, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 2D gradient noise, roughly [-1, 1]. Tiles every 256 units, so callers keep coordinates varied with offsets. */
export function makePerlin(seed) {
  const rng = mulberry32(seed * 2654435761);
  const perm = new Uint8Array(256);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rng() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  return function (x, y) {
    const X = Math.floor(x), Y = Math.floor(y);
    const xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
    const n00 = gx[aa] * xf + gy[aa] * yf, n10 = gx[ba] * (xf - 1) + gy[ba] * yf;
    const n01 = gx[ab] * xf + gy[ab] * (yf - 1), n11 = gx[bb] * (xf - 1) + gy[bb] * (yf - 1);
    const x1 = n00 + (n10 - n00) * u, x2 = n01 + (n11 - n01) * u;
    return (x1 + (x2 - x1) * v) * 1.414;
  };
}

/** Fractal noise with an optional ridged blend (as in Regions). */
export function fbm(noise, x, y, oct, pers, lac, ridge) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < oct; o++) {
    const n = noise(x * freq + o * 17.31, y * freq - o * 9.17);
    let v = n;
    if (ridge > 0) { let r = 1 - Math.abs(n) * 1.5; r = r * r - 0.4; v = lerp(n, r, ridge); }
    sum += v * amp; norm += amp; amp *= pers; freq *= lac;
  }
  return sum / norm;
}

/** Separable box blur of an R×R grid. Near the grid edge the window shrinks, so keep an apron. */
export function boxBlur(src, R, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < R; y++) {
    let s = 0, n = 0;
    for (let x = -r; x <= r; x++) if (x >= 0 && x < R) { s += src[y * R + x]; n++; }
    for (let x = 0; x < R; x++) {
      tmp[y * R + x] = s / n;
      const xo = x - r, xi = x + r + 1;
      if (xo >= 0) { s -= src[y * R + xo]; n--; }
      if (xi < R) { s += src[y * R + xi]; n++; }
    }
  }
  for (let x = 0; x < R; x++) {
    let s = 0, n = 0;
    for (let y = -r; y <= r; y++) if (y >= 0 && y < R) { s += tmp[y * R + x]; n++; }
    for (let y = 0; y < R; y++) {
      out[y * R + x] = s / n;
      const yo = y - r, yi = y + r + 1;
      if (yo >= 0) { s -= tmp[yo * R + x]; n--; }
      if (yi < R) { s += tmp[yi * R + x]; n++; }
    }
  }
  return out;
}
