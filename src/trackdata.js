// The track: tiers, the Bézier loop, gate, crystals, boosts. Plain data +
// (de)serialization in the schema from DESIGN.md §8.

import { C } from './config.js';
import { LOW, MID, HIGH, N, cellCenterX, cellCenterZ, tierAt, resampleTiers } from './tiers.js';
import { TrackPath } from './spline.js';
import { mulberry32, bytesToB64, b64ToBytes, hashString, lerp } from './util.js';

export const LOW_STYLES = ['ocean', 'spikes'];
export const HIGH_STYLES = ['spires', 'ledges'];

/** Catmull-Rom-ish automatic handles for a list of points. */
export function autoHandles(points, k = 1 / 5) {
  const P = points.length;
  for (let i = 0; i < P; i++) {
    const a = points[(i - 1 + P) % P], b = points[(i + 1) % P];
    const dx = (b.x - a.x) * k * 0.5 * 1.15, dz = (b.z - a.z) * k * 0.5 * 1.15;
    points[i].hout = [dx, dz];
    points[i].hin = [-dx, -dz];
  }
}

export function createDefaultTrack() {
  const tiers = new Uint8Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const x = cellCenterX(ix), z = cellCenterZ(iz);
      let t = MID;
      if (Math.abs(x + 10 + 0.3 * z) / 1.044 < 13) t = LOW;            // canyon
      if (Math.hypot(x + 55, z + 15) < 14) t = LOW;                     // pit
      if (Math.hypot(x - 52, z - 38) < 9) t = LOW;                      // sinkhole
      if (Math.hypot(x - 88, z + 52) < 27) t = HIGH;                    // mesa (tunnel)
      if (Math.hypot(x + 30, z - 45) < 11) t = HIGH;                    // island
      if (Math.hypot(x - 18, z - 18) < 12) t = HIGH;                    // centre butte
      if (Math.max(Math.abs(x), Math.abs(z)) > 116) t = HIGH;           // border cliffs
      tiers[iz * N + ix] = t;
    }
  }
  const raw = [
    [0, 90, 16], [70, 80, 14], [100, 30, 14], [80, -30, 12],
    [95, -85, 14], [30, -100, 12], [-20, -60, 8], [-70, -95, 0],
    [-105, -40, 8], [-80, 20, 12], [-100, 75, 14], [-50, 100, 16],
  ];
  const points = raw.map(([x, z, w]) => ({ x, z, w, hin: [0, 0], hout: [0, 0] }));
  autoHandles(points);

  const track = {
    name: 'NEON CANYON',
    laps: C.DEFAULT_LAPS,
    tiers,
    lowStyle: 'ocean',
    highStyle: 'spires',
    points,
    gateS: 0,
    crystals: [],
    boosts: [{ s: 0.15 }, { s: 0.47 }, { s: 0.83 }],
  };

  // Scatter crystals: loose field + clusters hugging the track + a few on it.
  const path = new TrackPath().build(track);
  const rng = mulberry32(1337);
  const addCrystal = (x, z) => track.crystals.push({
    x, z, yaw: rng() * Math.PI * 2, tilt: (rng() - 0.5) * 1.1, scale: 1.1 + rng() * 2.2,
  });
  let guard = 0;
  while (track.crystals.length < 90 && guard++ < 5000) {
    const x = (rng() * 2 - 1) * 110, z = (rng() * 2 - 1) * 110;
    if (tierAt(tiers, x, z) !== MID) continue;
    const nr = path.nearest(x, z);
    if (nr.dist < nr.hw + 4) continue;
    addCrystal(x, z);
  }
  for (let c = 0; c < 12; c++) {
    const f = path.frameAt((c + 0.37) / 12);
    const side = rng() < 0.5 ? 1 : -1;
    const off = f.we / 2 + 5 + rng() * 8;
    const cx = f.x + f.nx * off * side, cz = f.z + f.nz * off * side;
    for (let k = 0; k < 6; k++) {
      const x = cx + (rng() - 0.5) * 12, z = cz + (rng() - 0.5) * 12;
      if (tierAt(tiers, x, z) !== MID) continue;
      const nr = path.nearest(x, z);
      if (nr.dist < Math.max(nr.hw, 3) + 3) continue; // keep a corridor even where width is 0
      addCrystal(x, z);
    }
  }
  // A few crystals right on the racing line — only where the track is wide open ground.
  for (const target of [0.22, 0.55, 0.9]) {
    for (let k = 0; k < 40; k++) {
      const f = path.frameAt(target + k * 0.004);
      if (f.we < 11 || f.center !== MID) continue;
      const lat = (rng() < 0.5 ? -1 : 1) * f.we * 0.22;
      addCrystal(f.x + f.nx * lat, f.z + f.nz * lat);
      break;
    }
  }
  return track;
}

// ── Serialization (DESIGN.md §8 schema) ─────────────────────────────

export function serialize(track) {
  return {
    v: 1,
    name: track.name,
    mapSize: C.MAP_SIZE,
    cellSize: C.CELL_SIZE,
    laps: track.laps,
    tiers: bytesToB64(track.tiers),
    lowStyle: track.lowStyle,
    highStyle: track.highStyle,
    track: {
      points: track.points.map((p) => ({
        p: [r2(p.x), r2(p.z)], hIn: [r2(p.hin[0]), r2(p.hin[1])], hOut: [r2(p.hout[0]), r2(p.hout[1])], w: r2(p.w),
      })),
    },
    gate: { s: r4(track.gateS) },
    crystals: track.crystals.map((c) => ({ x: r2(c.x), z: r2(c.z), yaw: r2(c.yaw), tilt: r2(c.tilt), scale: r2(c.scale) })),
    boosts: track.boosts.map((b) => ({ s: r4(b.s) })),
  };
}

export function deserialize(obj) {
  if (!obj || obj.v !== 1) throw new Error('Unknown track version');
  // Older saves may use a different grid resolution — resample onto ours.
  const tiers = resampleTiers(b64ToBytes(obj.tiers));
  return {
    name: obj.name || 'TRACK',
    laps: obj.laps || C.DEFAULT_LAPS,
    tiers,
    lowStyle: LOW_STYLES.includes(obj.lowStyle) ? obj.lowStyle : 'ocean',
    highStyle: HIGH_STYLES.includes(obj.highStyle) ? obj.highStyle : 'spires',
    points: obj.track.points.map((p) => ({ x: p.p[0], z: p.p[1], hin: [...p.hIn], hout: [...p.hOut], w: p.w })),
    gateS: obj.gate ? obj.gate.s : 0,
    crystals: (obj.crystals || []).map((c) => ({ ...c })),
    boosts: (obj.boosts || []).map((b) => ({ s: b.s })),
  };
}

export const toString = (track) => JSON.stringify(serialize(track));
export const fromString = (str) => deserialize(JSON.parse(str));
export const cloneTrack = (track) => fromString(toString(track));

/** Records are keyed by this: everything that changes how the course races. */
export function courseHash(track) {
  const o = serialize(track);
  delete o.name;
  return hashString(JSON.stringify(o));
}

const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;

// ── Editing helpers ─────────────────────────────────────────────────

/** Split Bézier segment `seg` at param t, keeping the curve's shape exactly. */
export function insertPoint(track, seg, t) {
  const pts = track.points;
  const a = pts[seg], b = pts[(seg + 1) % pts.length];
  const P0 = [a.x, a.z], P1 = [a.x + a.hout[0], a.z + a.hout[1]];
  const P2 = [b.x + b.hin[0], b.z + b.hin[1]], P3 = [b.x, b.z];
  const L = (p, q) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
  const Q0 = L(P0, P1), Q1 = L(P1, P2), Q2 = L(P2, P3);
  const R0 = L(Q0, Q1), R1 = L(Q1, Q2);
  const S = L(R0, R1);
  a.hout = [Q0[0] - P0[0], Q0[1] - P0[1]];
  b.hin = [Q2[0] - P3[0], Q2[1] - P3[1]];
  const np = {
    x: S[0], z: S[1], w: lerp(a.w, b.w, t),
    hin: [R0[0] - S[0], R0[1] - S[1]], hout: [R1[0] - S[0], R1[1] - S[1]],
  };
  pts.splice(seg + 1, 0, np);
  return seg + 1;
}

export function deletePoint(track, i) {
  if (track.points.length <= 3) return false;
  track.points.splice(i, 1);
  return true;
}
