// Swamp Duck: build stamp and every tuning number in one place.
// Bump BUILD on each change you want to test on the Quest.

export const BUILD = '2026-12-18 · v0.2';

// World units are metres. The Regions demo worked in "units" over a 100-unit map; one of its
// units is WS metres here, so its trees (about 3 units tall) come out about 15 m tall.
export const WS = 5;

// ── Terrain (the swamp recipe from Regions, its default sliders) ──────────────
export const SWAMP = {
  seed: 1337,
  // heightmap: fBm + domain warp + ridges. Regions used 8 octaves on a 256 px map; only
  // the first 5 show at our 2 m grid, so the rest are dropped.
  scale: 3.9 / (100 * WS),    // noise frequency per metre (Regions: feature scale 3.9 over its map)
  octaves: 5,
  persistence: 0.8,
  lacunarity: 3.0,
  warp: 1.37,
  ridge: 1.0,
  // rivers carved where a warped low-frequency noise crosses zero
  riverDepth: 0.2,
  riverWidth: 0.03,
  riverScale: 1.3 / (100 * WS),
  riverWarp: 0.8,
  // bands: the lowest waterPct % is water, the top treePct % is forest
  waterPct: 32,
  treePct: 33,
  // detector radii, in grid cells (2 m)
  hillRadius: 10,
  isoRadius: 10,
  bandSmooth: 4,
  // the swamp biome's own sliders
  shallow: 0.09,       // lily shallows: how far below the water line lilies grow
  hillProm: 0.028,     // cattail hills: prominence above the local average
  isoThresh: 0.35,     // dead stands: forest patches more isolated than this
  treeDensity: 1.0,
  treeSize: 1.0,
  treeHeight: 2.3,
  sizeCurve: 0.6,
  canopyFill: 0.7,
  snagDensity: 0.7,
  snagHeight: 1.0,
  bushGrid: 3,
  bushDensity: 1.0,
  bushSize: 1.0,
  reedReach: 0.03,
  understory: 0.6,
  clump: 0.3,
  cattails: 0.5,
  lilies: 0.6,
  elevInf: 0.4,
  poiChance: 1.0,      // watchtower on a summit cell
  poiExtra: 0.2,       // extra towers anywhere on land
  towerSize: 1.9,
  objScale: 0.8 * WS,  // object scale, metres per Regions object unit
};

// ── Chunks and level of detail ─────────────────────────────────────────────────
// ?q=low on the page URL draws less, for when the headset can't keep up.
const LOW = typeof location !== 'undefined' && /[?&]q=low\b/.test(location.search);
export const CHUNK = 128;           // metres per chunk side; also one watchtower candidate per chunk
export const GRID = 2;              // metres per heightmap cell
export const VIEW = LOW ? 520 : 640;            // terrain is drawn out to here, fading into the haze
export const TREE_MESH_DIST = LOW ? 150 : 220;  // nearer than this, trees are blobs; further, billboards
export const DETAIL_DIST = LOW ? 105 : 150;     // bushes, reeds, cattails and lilies fade out by here
export const DETAIL_FAR = LOW ? 200 : 300;      // ...and half of them carry on out to here
export const DETAIL_FADE = 40;      // ...over this many metres
export const CLOUD_CELL = 192;
export const CLOUD_VIEW = 1500;
export const MAX_CHUNK_OPS = 3;     // chunk adds/LOD moves per frame (keeps frame times flat)

// ── Look (Regions' defaults) ──────────────────────────────────────────────────
export const LOOK = {
  treeSeason: 0.71, bushSeason: 0.43, treeVar: 1.0, bushVar: 0.5,
  wobble: 0.5, wind: 0.25,
  sunAngle: 135, sunHeight: 40,
  fog: 0.004 / WS,
  sky: '#87ceeb',
  deep: '#14305a',
  reflTint: 0.49, reflDark: 0.69, reflShift: 0.15 * WS,
  waterTint: 0.12,   // Regions had none; a light tint helps you read the surface when landing
};

// ── Flight ─────────────────────────────────────────────────────────────────────
export const FLY = {
  g: 9.8,
  cruise: 14,          // m/s where fully spread wings hold you up
  maxLift: 2.2,        // in g
  dragBase: 0.0048,    // tucked: terminal dive ≈ 45 m/s
  dragSpread: 0.0016,  // extra drag with wings spread (glide ratio ≈ 8 at cruise)
  align: 1.6,          // how fast your velocity swings round to where the duck points
  pitchMax: 0.75,      // rad, nose up/down at full pitch input
  pitchRate: 2.5,
  turnRate: 1.0,       // rad/s at full bank
  flapThrust: 5.0,     // m/s² per m/s of downstroke hand speed
  flapUp: 0.75,        // share of a flap that pushes up rather than forward
  flapSlowBoost: 1.2,  // flaps are up to (1 + this)× stronger when you're slow
  flapUpWater: 0.9,    // off the water a flap is mostly a jump up
  flapWaterBoost: 1.6,
  flapMin: 0.3,        // m/s: slower hand movement than this isn't a flap
  armGain: 2.0,        // arm flaps × this (1 was too hard: a trigger stroke is worth 2.4)
  ceiling: 380,        // lift fades out above here
  eye: 0.3,            // eye height when floating
  waterDrag: 1.4,      // 1/s, while sitting on the water
  paddle: 3.0,         // m/s² from the stick while swimming
  paddleMax: 3.5,
  startHeight: 40,
  startSpeed: 14,
};

export const COMFORT = {
  vignette: 0.55,      // 0 = off. Darkens the edge of view while turning.
};
