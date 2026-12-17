// TrackPath: samples the closed cubic-Bézier loop, works out effective widths
// (bridges + tunnels never go below the minimum), and answers "where am I on
// the track?" with a local search so flat crossroads don't make progress jump.

import { C } from './config.js';
import { MID, tierAt } from './tiers.js';
import { pointSegment, wrap01, clamp } from './util.js';

export class TrackPath {
  constructor() {
    this.samples = [];
    this.n = 0;
    this.length = 1;
    this.spacing = 1;
  }

  build(track) {
    const pts = track.points;
    const P = pts.length;
    const NS = C.SEG_SAMPLES;
    const S = [];
    for (let i = 0; i < P; i++) {
      const a = pts[i], b = pts[(i + 1) % P];
      const p0x = a.x, p0z = a.z;
      const p1x = a.x + a.hout[0], p1z = a.z + a.hout[1];
      const p2x = b.x + b.hin[0], p2z = b.z + b.hin[1];
      const p3x = b.x, p3z = b.z;
      for (let k = 0; k < NS; k++) {
        const t = k / NS, u = 1 - t;
        const x = u * u * u * p0x + 3 * u * u * t * p1x + 3 * u * t * t * p2x + t * t * t * p3x;
        const z = u * u * u * p0z + 3 * u * u * t * p1z + 3 * u * t * t * p2z + t * t * t * p3z;
        const sm = t * t * (3 - 2 * t);
        S.push({ x, z, tx: 0, tz: -1, nx: -1, nz: 0, w: a.w + (b.w - a.w) * sm, we: 0, seg: i, t, d: 0,
          center: MID, left: MID, right: MID });
      }
    }
    const n = S.length;
    // Tangents from central differences: robust even with zero-length handles.
    for (let i = 0; i < n; i++) {
      const p = S[(i - 1 + n) % n], q = S[(i + 1) % n];
      let tx = q.x - p.x, tz = q.z - p.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l; tz /= l;
      const s = S[i];
      s.tx = tx; s.tz = tz;
      s.nx = tz; s.nz = -tx; // left-hand normal
    }
    // Cumulative distance.
    let d = 0;
    for (let i = 0; i < n; i++) {
      S[i].d = d;
      const q = S[(i + 1) % n];
      d += Math.hypot(q.x - S[i].x, q.z - S[i].z);
    }
    this.length = Math.max(d, 1);
    this.spacing = this.length / n;

    // Effective width: anywhere the footprint touches LOW or HIGH, enforce the minimum.
    const tiers = track.tiers;
    const MINW = C.BRIDGE_TUNNEL_MIN_WIDTH;
    const flag = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const s = S[i];
      const r = Math.max(s.w, MINW) / 2 + 0.5;
      if (tierAt(tiers, s.x, s.z) !== MID ||
          tierAt(tiers, s.x + s.nx * r, s.z + s.nz * r) !== MID ||
          tierAt(tiers, s.x - s.nx * r, s.z - s.nz * r) !== MID) flag[i] = 1;
    }
    for (let i = 0; i < n; i++) {
      let f = 0;
      for (let k = -3; k <= 3 && !f; k++) f = flag[(i + k + n) % n];
      const s = S[i];
      s.we = f ? Math.max(s.w, MINW) : s.w;
    }
    for (let i = 0; i < n; i++) {
      const s = S[i];
      const r = s.we / 2 + 0.6;
      s.center = tierAt(tiers, s.x, s.z);
      s.left = tierAt(tiers, s.x + s.nx * r, s.z + s.nz * r);
      s.right = tierAt(tiers, s.x - s.nx * r, s.z - s.nz * r);
    }
    this.samples = S;
    this.n = n;
    return this;
  }

  /** Frame (position, tangent, normal, effective width) at normalized progress s. */
  frameAt(s) {
    const S = this.samples, n = this.n;
    const target = wrap01(s) * this.length;
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (S[mid].d <= target) lo = mid; else hi = mid - 1;
    }
    const a = S[lo], b = S[(lo + 1) % n];
    const segLen = lo === n - 1 ? this.length - a.d : b.d - a.d;
    const f = segLen > 1e-6 ? clamp((target - a.d) / segLen, 0, 1) : 0;
    let tx = a.tx + (b.tx - a.tx) * f, tz = a.tz + (b.tz - a.tz) * f;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    return {
      i: lo, f,
      x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f,
      tx, tz, nx: tz, nz: -tx,
      we: a.we + (b.we - a.we) * f,
      center: f < 0.5 ? a.center : b.center,
    };
  }

  /**
   * Nearest point on the centreline. With iPrev >= 0 only searches ±maxArc
   * metres of track around the previous sample (local search).
   */
  nearest(x, z, iPrev = -1, maxArc = Infinity) {
    const S = this.samples, n = this.n;
    let from = 0, count = n;
    if (iPrev >= 0 && isFinite(maxArc)) {
      const k = Math.ceil(maxArc / this.spacing) + 1;
      if (2 * k + 1 < n) { from = iPrev - k; count = 2 * k + 1; }
    }
    let best = null, bestD = Infinity;
    for (let c = 0; c < count; c++) {
      const i = (((from + c) % n) + n) % n;
      const a = S[i], b = S[(i + 1) % n];
      const r = pointSegment(x, z, a.x, a.z, b.x, b.z);
      if (r.dist < bestD) { bestD = r.dist; best = { i, r }; }
    }
    const { i, r } = best;
    const a = S[i], b = S[(i + 1) % n];
    const segLen = i === n - 1 ? this.length - a.d : b.d - a.d;
    const nx = a.nx + (b.nx - a.nx) * r.t, nz = a.nz + (b.nz - a.nz) * r.t;
    const lat = (x - r.cx) * nx + (z - r.cz) * nz;
    return {
      i, f: r.t,
      s: wrap01((a.d + r.t * segLen) / this.length),
      dist: r.dist, lat,
      hw: (a.we + (b.we - a.we) * r.t) / 2,
      x: r.cx, z: r.cz,
      tx: a.tx, tz: a.tz,
    };
  }

  /** Bézier segment + param for a nearest() result (used to split segments exactly). */
  segParam(near) {
    const S = this.samples, n = this.n;
    const a = S[near.i], b = S[(near.i + 1) % n];
    const tb = b.seg === a.seg ? b.t : 1;
    return { seg: a.seg, t: a.t + (tb - a.t) * near.f };
  }
}
