// NEON RACER — every tunable lives here. Tweak, reload, feel the difference.

export const BUILD = '2026-12-14 · v1.6';

export const C = {
  // ── World ─────────────────────────────────────────────
  MAP_SIZE: 256,            // m, square map centred on the origin
  CELL_SIZE: 2,             // m, tier grid cell → 128×128 grid (4 = coarser + faster rebuilds)
  SMOOTH_EDGES: true,       // 45° marching-squares edges; false = square blocks (palette toggle too)
  HIGH_Y: 12,               // m, height of the upper tier
  LOW_Y: -25,               // m, depth of the lower tier
  SEG_SAMPLES: 24,          // spline samples per Bézier segment
  MASK_RES: 0.5,            // m, drivable-mask resolution
  HORIZON_RADIUS: 2800,     // m, how far the ocean runs past the map (keep under the camera's far plane, 3200)
  PILLAR_COUNT: 20,         // giant neon pillars out on the horizon
  ISLAND_SPACING: 700,      // m between neighbouring tracks in the archipelago

  // ── Cockpit ───────────────────────────────────────────
  EYE_HEIGHT: 1.0,          // m above the track. Lower feels faster.

  // ── Twin-jet hovercraft ───────────────────────────────
  JET_OFFSET: 1.0,          // m, lateral offset of each jet
  VEHICLE_RADIUS: 1.4,      // m, collision circle
  JET_FORCE: 10,            // m/s² per jet at full thrust
  YAW_TORQUE: 3.2,          // rad/s² per unit of jet difference
  LIN_DRAG: 0.1,            // 1/s
  QUAD_DRAG: 0.0077,        // 1/m  → ~45 m/s top speed with both jets full
  ANG_DRAG: 2.6,            // 1/s
  GRIP_TRACK: 8,            // 1/s, how fast sideways slide dies on track
  GRIP_OFFROAD: 2,          // 1/s
  DRAG_OFFROAD_MULT: 2.5,
  JET_OFFROAD_MULT: 0.7,
  SIM_HZ: 120,              // fixed physics step

  // ── Tilt controls ─────────────────────────────────────
  DEADZONE: 8,              // ° either side of neutral
  MAX_TILT: 35,             // ° for full thrust
  THRUST_CURVE: 1.5,        // exponent on the ramp past the deadzone
  TRIGGER_THRESHOLD: 0.5,
  CALIBRATE_SECONDS: 3,     // countdown doubles as calibration

  // ── Jump + hover jet ──────────────────────────────────
  JUMP_SPEED: 9,            // m/s straight up on a tap (~2 m hop, ~0.9 s airtime → ~35 m at full speed)
  GRAVITY: 20,              // m/s²
  HOVER_HEIGHT: 2.5,        // m, holding jump hovers about here (well under the 12 m tunnel roof)
  HOVER_TIME: 1.2,          // s of hover jet per tank
  HOVER_RECHARGE: 0.8,      // s of hover regained per second on the ground
  AIR_THRUST_MULT: 0.3,     // jets barely push you around in the air…
  GRIP_AIR: 0.15,           // 1/s …and there's almost no grip, so you slide
  AIR_DRAG_MULT: 0.35,      // less drag in the air, so a hop carries you across a gap
  LAND_KEEP_MIN: 0.75,      // landing sideways keeps this much speed (nose-aligned keeps all)
  FALL_CRASH_DEPTH: 5,      // m below the ledge before you crash out

  // ── Crashes ───────────────────────────────────────────
  GLANCE_ANGLE: 30,         // ° incidence; below = glancing bounce
  GLANCE_KEEP: 0.75,        // tangential speed kept on a glancing hit
  RESTITUTION: 0.25,
  HEADON_MIN_SPEED: 12,     // m/s; slower hits are always glancing
  TUNNEL_DECAY_TAU: 0.2,    // s, quantum-tunnelling speed decay
  FADE_OUT: 0.55,           // s
  FADE_IN: 0.4,             // s
  RETRACK_BACKOFF: 15,      // m behind the crash point

  // ── Boosts ────────────────────────────────────────────
  BOOST_MULT: 1.8,
  BOOST_TIME: 1.2,          // s
  BOOST_KICK: 8,            // m/s instant shove

  // ── Racing ────────────────────────────────────────────
  DEFAULT_LAPS: 3,
  CHECKPOINT_SLACK: 20,     // m beyond the track edge that still counts

  // ── Track editing ─────────────────────────────────────
  TRACK_DEFAULT_WIDTH: 14,
  TRACK_MAX_WIDTH: 40,
  BRIDGE_TUNNEL_MIN_WIDTH: 6,
  MAX_CRYSTALS: 400,
  UNDO_CAP: 50,
  BRUSH_MIN: 4, BRUSH_MAX: 48, BRUSH_DEFAULT: 12,

  // ── Map mode ──────────────────────────────────────────
  EJECT_DURATION: 1.2,      // s
  DIVE_DURATION: 1.1,       // s
  SKY_HEIGHT: 200,          // m above the real track
  TRAVEL_DURATION: 4.5,     // s, NEXT TRACK flight between islands
  TRAVEL_HEIGHT: 45,        // m, how low you skim the ocean mid-flight
  TRAVEL_FOG_DENSITY: 0.0095, // haze at mid-flight; hides the swap from cube to real island
  SKY_WORLD: true,          // show the full-scale world below you
  DIORAMA_SIZE: 1.4,        // m, map width on the table
  TABLE_DROP: 0.6,          // m below eye level
  TABLE_DIST: 0.75,         // m in front of you
  PALETTE_OPEN_ANGLE: 24,   // ° — look within this of a palette icon to open it
  PALETTE_CLOSE_ANGLE: 40,  // ° — look further away than this and it folds back up
  PICK_RADIUS: 0.04,        // m (real), how close a hand must be to grab a handle
  HANDLE_SIZE: 0.014,       // m (real)

  // ── Fog ───────────────────────────────────────────────
  RACE_FOG_DENSITY: 0.0085,
  MAP_FOG_DENSITY: 0.0012,
  PILLAR_FOG_DENSITY: 0.001, // the horizon pillars never fog thicker than this, so they loom through the race haze

  // ── Holo buttons ──────────────────────────────────────
  SMASH_MIN_SPEED: 1.0,     // m/s hand speed needed to trigger EJECT etc.

  // ── Juice ─────────────────────────────────────────────
  FX_HEAVY: true,           // grid shockwaves, abyss embers, sky lasers. false if the Quest struggles.

  // ── XR ────────────────────────────────────────────────
  TARGET_FRAMERATE: 72,     // 72 is safe; try 90 once things run smooth

  // ── Colours (start-up fallback; each track carries its own palette, see DEFAULT_TRACKS) ─
  COLORS: { holo: '#FF8A1F', crystal: '#22F0FF', fog: '#B0107A' },
};
