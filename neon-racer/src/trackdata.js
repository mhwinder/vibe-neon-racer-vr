// The track: tiers, the Bézier loop, gate, crystals, boosts. Plain data +
// (de)serialization in the schema from DESIGN.md §8.

import { C } from './config.js';
import { LOW, MID, HIGH, N, cellCenterX, cellCenterZ, tierAt, resampleTiers } from './tiers.js';
import { TrackPath } from './spline.js';
import { mulberry32, bytesToB64, b64ToBytes, hashString, lerp, hexToHsl } from './util.js';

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

// ── Default tracks ──────────────────────────────────────────────────
// One per island in the archipelago (see horizon.js). Each is a tier painter,
// a loop of [x, z, width] points, a few boost positions and a palette (holo =
// track + UI, crystal = crystals + accents, fog = sky, ocean and haze). The
// border cliffs are added for every track.

const circle = (x, z, cx, cz, r) => Math.hypot(x - cx, z - cz) < r;
const band = (x, z, a, b, c, half) => Math.abs(a * x + b * z + c) / Math.hypot(a, b) < half;

export const DEFAULT_TRACKS = [
  {
    name: 'NEON CANYON', lowStyle: 'ocean', highStyle: 'spires', seed: 1337, crystals: 90,
    colors: { holo: '#FF8A1F', crystal: '#22F0FF', fog: '#B0107A' },   // sunset orange, cyan, hot pink
    tier(x, z) {
      let t = MID;
      if (Math.abs(x + 10 + 0.3 * z) / 1.044 < 13) t = LOW;                  // canyon
      if (circle(x, z, -55, -15, 14)) t = LOW;                                  // pit
      if (circle(x, z, 52, 38, 9)) t = LOW;                                     // sinkhole
      if (circle(x, z, 88, -52, 27)) t = HIGH;                                  // mesa (tunnel)
      if (circle(x, z, -30, 45, 11)) t = HIGH;                                  // island
      if (circle(x, z, 18, 18, 12)) t = HIGH;                                   // centre butte
      return t;
    },
    points: [
      [0, 90, 16], [70, 80, 14], [100, 30, 14], [80, -30, 12],
      [95, -85, 14], [30, -100, 12], [-20, -60, 8], [-70, -95, 0],
      [-105, -40, 8], [-80, 20, 12], [-100, 75, 14], [-50, 100, 16],
    ],
    boosts: [0.15, 0.47, 0.83],
  },
  {
    // A bridge circuit flung across open cyber ocean, with a few landing pads.
    name: 'SUNKEN CIRCUIT', lowStyle: 'ocean', highStyle: 'spires', seed: 4242, crystals: 40,
    colors: { holo: '#3DFFB0', crystal: '#6E8BFF', fog: '#0A46B4' },   // mint, periwinkle, deep-sea blue
    tier(x, z) {
      let t = LOW;
      if (circle(x, z, -78, 82, 24)) t = MID;   // start pad
      if (circle(x, z, 92, -82, 20)) t = MID;
      if (circle(x, z, -95, -88, 18)) t = MID;
      if (circle(x, z, 10, 10, 26)) t = MID;    // centre island
      if (circle(x, z, 10, 10, 10)) t = HIGH;
      if (circle(x, z, 55, 50, 7)) t = HIGH;    // sea stacks
      if (circle(x, z, -40, -15, 6)) t = HIGH;
      return t;
    },
    points: [
      [-80, 85, 16], [0, 98, 14], [80, 82, 16], [100, 15, 14], [62, -22, 12], [92, -82, 14],
      [20, -96, 14], [-28, -55, 12], [-92, -86, 16], [-102, -12, 14], [-62, 28, 12], [-98, 56, 14],
    ],
    boosts: [0.1, 0.36, 0.62, 0.86],
  },
  {
    // Three great mesas, each bored through by a tunnel, and a spiked trench.
    name: 'MESA TUNNELS', lowStyle: 'spikes', highStyle: 'ledges', seed: 777, crystals: 70,
    colors: { holo: '#FFD23F', crystal: '#FF4D2E', fog: '#6A1FB0' },   // desert gold, ember red, dusk violet
    tier(x, z) {
      let t = MID;
      if (band(x, z, 1, -1, -20, 9) && Math.abs(x + z) < 120) t = LOW;   // diagonal trench
      if (circle(x, z, 35, 48, 34)) t = HIGH;
      if (circle(x, z, -58, -42, 30)) t = HIGH;
      if (circle(x, z, 70, -55, 22)) t = HIGH;
      if (circle(x, z, -70, 60, 10)) t = HIGH;
      return t;
    },
    points: [
      [-92, 70, 14], [-30, 92, 12], [35, 48, 12], [92, 72, 14], [100, 0, 14], [70, -55, 10],
      [10, -95, 12], [-20, -50, 12], [-58, -42, 12], [-98, -85, 14], [-104, -10, 14],
    ],
    boosts: [0.2, 0.55, 0.8],
  },
  {
    // Wide-open flats for flat-out zig-zags through crystal fields.
    name: 'CRYSTAL FLATS', lowStyle: 'ocean', highStyle: 'spires', seed: 9001, crystals: 160,
    colors: { holo: '#FF2E88', crystal: '#B8FF3A', fog: '#11946E' },   // hot pink, acid lime, emerald
    tier(x, z) {
      let t = MID;
      if (circle(x, z, -2, 52, 15)) t = LOW;
      if (circle(x, z, 0, -22, 18)) t = LOW;
      if (circle(x, z, 65, -5, 9)) t = LOW;
      if (circle(x, z, -65, -5, 9)) t = LOW;
      if (circle(x, z, -70, 95, 7) || circle(x, z, 70, 95, 7)) t = HIGH;
      return t;
    },
    points: [
      [-95, 92, 18], [-40, 38, 14], [0, 88, 12], [40, 38, 14], [95, 92, 18], [100, 0, 16],
      [45, -28, 12], [100, -62, 14], [72, -100, 14], [0, -58, 14],
      [-72, -100, 14], [-100, -62, 14], [-45, -28, 12], [-100, 0, 16],
    ],
    boosts: [0.08, 0.3, 0.58, 0.8],
  },
];

const defFor = (index) => { const n = DEFAULT_TRACKS.length; return DEFAULT_TRACKS[((index % n) + n) % n]; };

/** An island's default palette as { holo, crystal, fog } of { h, s, l }. */
export function defaultPalette(index = 0) {
  const c = defFor(index).colors;
  return { holo: hexToHsl(c.holo), crystal: hexToHsl(c.crystal), fog: hexToHsl(c.fog) };
}

export function createDefaultTrack(index = 0) {
  const def = defFor(index);
  const tiers = new Uint8Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const x = cellCenterX(ix), z = cellCenterZ(iz);
      let t = def.tier(x, z);
      if (Math.max(Math.abs(x), Math.abs(z)) > 116) t = HIGH;           // border cliffs
      tiers[iz * N + ix] = t;
    }
  }
  const points = def.points.map(([x, z, w]) => ({ x, z, w, hin: [0, 0], hout: [0, 0] }));
  autoHandles(points);

  const track = {
    name: def.name,
    laps: C.DEFAULT_LAPS,
    tiers,
    lowStyle: def.lowStyle,
    highStyle: def.highStyle,
    points,
    gateS: 0,
    crystals: [],
    boosts: def.boosts.map((s) => ({ s })),
    colors: defaultPalette(index),
  };

  // Scatter crystals: loose field + clusters hugging the track + a few on it.
  const path = new TrackPath().build(track);
  const rng = mulberry32(def.seed);
  const addCrystal = (x, z) => track.crystals.push({
    x, z, yaw: rng() * Math.PI * 2, tilt: (rng() - 0.5) * 1.1, scale: 1.1 + rng() * 2.2,
  });
  let guard = 0;
  while (track.crystals.length < def.crystals && guard++ < 5000) {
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
    colors: track.colors ? Object.fromEntries(Object.entries(track.colors).map(([r, c]) => [r, { h: r4(c.h), s: r4(c.s), l: r4(c.l) }])) : undefined,
  };
}

const validPalette = (p) => p && ['holo', 'crystal', 'fog'].every((r) => p[r] && ['h', 's', 'l'].every((k) => Number.isFinite(p[r][k])));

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
    colors: validPalette(obj.colors) ? obj.colors : null, // older saves have none: the island's palette fills in
  };
}

export const toString = (track) => JSON.stringify(serialize(track));
export const fromString = (str) => deserialize(JSON.parse(str));
export const cloneTrack = (track) => fromString(toString(track));

/** Records are keyed by this: everything that changes how the course races. */
export function courseHash(track) {
  const o = serialize(track);
  delete o.name;
  delete o.colors; // recolouring a track keeps its records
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
