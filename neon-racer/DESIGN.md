# NEON RACER — v1 Design Spec

*Working title. A seated WebXR racing game with a built-in track editor, made for Meta Quest 3.*

---

## 0. How to use this doc (for Claude Code)

- This file is the source of truth for the design. Build in milestone order (§10). Each milestone should be playable on the headset before the next one starts.
- §12 logs the design decisions that are already settled. Follow them, and leave a `// DECISION:` comment in the code where one matters.
- Don't build anything from the v2 pin board (§13), but don't make design choices that block it. Notes in §13 say where this matters.
- Every number in §11 is a starting point. Keep them all in one `src/config.js` so tuning never means hunting through the code.

---

## 1. Pillars

1. **Your body is the controller.** You tilt your hands to fire jets and smash a holo button to eject.
2. **Two scales at once.** You're either inside a cockpit at full scale, or hovering high above the real track while leaning over a tabletop model of it.
3. **Hands-on editing.** You grab and drag the track itself instead of pointing at menus.
4. **Neon Tron spectacle** that fits within the Quest's performance budget.

---

## 2. Platform & tech

- **Target:** Meta Quest 3, Meta Quest Browser, WebXR `immersive-vr`. Played seated.
- **Static site with no build step.** No bundler, and nothing needs npm to run. The site is `index.html` plus native ES modules in `src/`.
- **Three.js** loads through an import map from a CDN, pinned to an exact version (the latest stable at build time). Use `three/addons/` only where needed, e.g. `VRButton`.
- **No physics engine.** The world is flat, so driving is a 2D simulation on (x, z) that's rendered in 3D.
- **Hosting:** GitHub Pages from a public repo. The loop is: push, wait for Pages to deploy, reload the URL on the Quest. Any static server plus `adb reverse` also works for local iteration. WebXR requires HTTPS or localhost.
- **Build stamp:** show a `BUILD` constant (date and time) on the entry page and in map mode so it's obvious when the headset is running cached code. Cache-bust module URLs with a version query.
- **No DOM inside VR.** All text in VR is drawn with `CanvasTexture` on planes, with no extra dependencies.
- **Reference space:** `local` (seated). Anchor the cockpit to the head's position and yaw when the session starts and again on the reference space `reset` event (Quest recenter).
- **Desktop development:** use the Immersive Web Emulator extension plus the permanent keyboard and mouse controls (§9).

---

## 3. Modes & flow

```
[Entry page: Enter VR]
        │
        ▼
   MAP MODE  ◄────────────── smash EJECT ──────────────┐
     │   │                                              │
     │   └─ drop holo car anywhere ─► dive ─► PRACTICE ─┤
     │                                                  │
     └─ RACE button ─► dive to gate ─► CALIBRATE/COUNTDOWN ─► RACE (N laps) ─► RESULTS
```

- First launch loads a default track that ships in the code.
- **Only the RACE button starts an official timed run.** It always starts at the gate with a countdown.
  - Dropping in anywhere else, including right at the gate, is PRACTICE.
  - Driving through the gate during practice never starts a race.
  - Ejecting abandons any race in progress.

---

## 4. Race mode

### 4.1 Cockpit

- You sit in the vehicle. In v1 the vehicle is just a flat holo rectangle with a forward-pointing triangle on the floor beneath you, in the HUD color.
- **Everything stays level:** no pitch, roll, banking or jumps.
- Eye height above the track is tunable. Sitting low feels faster.
- The HUD is **locked to the cockpit** and moves with the vehicle. It is never locked to the head.

### 4.2 Controls: twin jets

- Each hand controls the jet on its own side. **A jet fires only while that hand's trigger is held.**
- Controller pitch, meaning forward/back tilt from the calibrated neutral, maps to thrust in [-1, +1]:
  - Inside the deadzone, thrust is 0.
  - Past the deadzone, thrust ramps to ±1 at the max tilt angle. The curve exponent is tunable.
  - Tilting forward gives forward thrust. Tilting back gives reverse thrust.
- **Thrust is a force (acceleration), not a target speed.** These are jet engines, not tank treads.
  - Both jets forward accelerates you straight. Opposite directions spin you in place. Uneven thrust makes an arc.
  - When a trigger is released, that jet turns off and drag slows the vehicle as it coasts.
- Read pitch from each controller's grip space. Use only rotation about the controller's local X axis relative to neutral, and ignore yaw and roll.

### 4.3 Holo levers (tilt indicators)

- A holo lever floats just in front of each hand's resting position and copies that controller's tilt live.
- Each lever shows the deadzone band, the max-angle limits and a fill for current thrust, with different styles for forward and reverse.
- A lever is dim when its trigger isn't held and bright while its jet fires.
- These levers are the deadzone and angle indicators. v1 has no separate settings screen; deadzone and max angle live in config.

### 4.4 Calibration & countdown

- **Race start (at the gate):** engines are locked during a combined countdown and calibration: "Hands relaxed, hold triggers… 3, 2, 1". During the count, sample each controller's pitch and average it to get that hand's neutral. Save it to localStorage. On GO, the engines unlock and the race clock starts.
- **Saved calibration exists:** show a SKIP holo button. Smashing it uses the saved neutral and goes straight to GO.
- **Practice drop-in:** no countdown. Use the saved calibration. If none exists, run calibration once without a countdown.
- A map-mode palette button clears the saved calibration, so the next race recalibrates.

### 4.5 Vehicle model (2D)

The state is position (x, z), heading, velocity (x, z) and yaw rate. Use a fixed-step simulation (e.g. 120 Hz with an accumulator).

- **Jets** sit at lateral offsets ±L from center. Each applies `thrust × JET_FORCE` along the heading.
  - Net force is `(tL + tR) × JET_FORCE`.
  - Torque comes from the difference between the jets: right jet forward with the left idle turns you left.
  - Store each jet's **thrust direction as a vector** in the vehicle frame. v1 uses (0, 0, forward) only, but this keeps v2's angled jets a data change (§13).
- **Lateral grip:** split velocity into forward and sideways parts, and decay the sideways part by a grip rate. Grip is high on the track and lower off it, which gives some drift.
- **Drag:** linear plus quadratic, so top speed emerges on its own. Add angular drag too.
- **Surfaces:**
  - **On track:** full grip and normal drag.
  - **Offroad** (middle tier outside the track): more drag, less grip, reduced jet force and a haptic buzz. Driving is worse but possible.
- **Boost crystal:** driving through one gives a short jet-force multiplier (M6).

### 4.6 Collisions & retracking

**Collision world:** a 2D *drivable mask* plus crystal circles.

- *Drivable* means middle-tier cells plus the track footprint. The footprint includes bridges over the low tier and tunnels through the high tier.
- Each non-drivable boundary has a type:
  - **WALL:** high-tier cliff faces and tunnel walls.
  - **DROP:** the edge down to the low tier, and bridge edges.
  - **CRYSTAL:** a circle at the crystal's base.
- Suggested implementation: rasterize the drivable mask at fine resolution (~0.5 m) whenever the map changes. Treat the vehicle as a circle, and take the surface normal from the nearest boundary or the mask gradient.
- **DROP edges have an energy barrier** that flickers visibly when touched. You never fall off. *(Replaced in v1.5: you can now fall off and crash out. See the v1.5 changes.)*

**Impact classification** works the same for walls, drops and crystals:

- Compute the incidence angle between the velocity and the surface tangent.
- **GLANCING** (incidence < `GLANCE_ANGLE`, or speed < `HEADON_MIN_SPEED`):
  - Remove the inward normal velocity, with a little restitution bounce.
  - Scale the tangential speed by `GLANCE_KEEP`.
  - Fire a sharp haptic pulse on the side that hit, plus a spark flash.
- **HEAD-ON** ("quantum tunneling"):
  - The vehicle keeps sliding into and through the obstacle while its speed decays exponentially (`TUNNEL_DECAY_TAU`).
  - The view fades through holo static to black.
  - Then it retracks.
- **RETRACK** (Lakitu-style):
  - Place the vehicle on the track centerline at the last valid track progress, minus `RETRACK_BACKOFF`.
  - Point it along the track with zero velocity, then fade back in. The engines work immediately.
  - **The race clock keeps running.** The lost time is the penalty.

**Comfort rules:** never freeze or override head tracking. Fades darken the view; they never lock it. All decay and fade durations are tunable.

### 4.7 Track progress, laps & timing

- Track progress `s` is the parameter along the closed spline at the nearest centerline point. **Search locally around the previous `s`**, not globally, so stretches where the track passes close to itself don't cause jumps.
- A lap counts when you cross the start/finish gate going forward **and** have passed checkpoints at 25%, 50% and 75% in order. Offroad corner-cutting is allowed; skipping big chunks of the track isn't.
- **Race:** the track's own lap count (`laps` in the track JSON, default 3, set on the palette). A tiny track might want 8 laps and a huge one 1. The clock starts at GO.
- **Practice:** endless. It may show an unofficial lap split, but practice times are never recorded.
- **Results panel:** total time, each lap and best lap. A RESTART holo button can be smashed to go back to the gate countdown; EJECT works as usual.
- **Records:** each course keeps two bests, both from official races only:
  - **Best lap:** the fastest single lap inside any race.
  - **Best race:** the fastest total for the track's X laps.
  - **Key them by a course hash,** not by save slot. Hash the fields that affect racing: tiers, track, gate, crystals, boosts and laps. Any edit naturally starts fresh records, undoing the edit brings the old records back, and unsaved tracks work too.

### 4.8 HUD

Translucent and holographic in one primary color, with thin Tron lines. It's locked to the cockpit, sits below eye line and is about 0.8–1.2 m ahead.

- **Readouts:** speed (big), lap n/N, current lap clock, total clock, and this course's best lap and best race.
- **EJECT buttons:** two physical holo buttons, one on each side of the cockpit at hand height.
  - Each fires on contact with a controller only above `SMASH_MIN_SPEED`, so a resting hand never triggers it.
  - Either hand can smash either button.
- **Holo levers** (§4.3).
- **Countdown/calibration prompts** and the SKIP button during the start.
- Text uses `CanvasTexture`. Redraw at ≤10 Hz, except the clock at ≤30 Hz.

### 4.9 Feel: speed, haptics, audio

- **Sense of speed** comes from peripheral motion:
  - a Tron grid on the middle tier
  - glowing strips along both track edges
  - crystals as roadside reference points
- **Haptics** (`gamepad.hapticActuators[0].pulse`):
  - per-hand continuous rumble proportional to |thrust|, re-issuing short pulses
  - an offroad buzz on both hands
  - a sharp pulse on the hit side for glancing hits
  - a long decaying pulse for head-on hits
  - a big hit on eject
  - a swell on boost
- **Audio:** Web Audio, all procedural with no asset files.
  - one synth voice per jet, with pitch and volume driven by thrust and speed, panned left and right
  - a positional whoosh when passing crystals
  - an impact zap
  - a falling-pitch-plus-static sound for tunneling
  - countdown beeps
- Resume the AudioContext on the Enter VR click.

---

## 5. Map mode

### 5.1 Eject & dive transitions

- **Eject:** smash EJECT and feel a big haptic hit. You rocket straight up from where you were to `SKY_HEIGHT` above the real, full-scale track. On the way up, a **tabletop model** of the whole map takes shape in front of your seat: about `DIORAMA_SIZE` across, with its surface about `TABLE_DROP` below eye height. Durations are tunable.
- **You get both views:** the model to work on up close, and the real track far below you. The model is there because your eyes stop seeing depth beyond about 10–20 m, so the world below looks like a flat map. Within arm's reach the model stays 3D, and you can touch it. The world below is there for the spectacle of size.
- **The sky world is optional.** A `SKY_WORLD` config flag and a palette toggle control it. It's the first thing to drop if map mode can't hold frame rate (§7).
- Ejecting abandons any race in progress.
- **Dive:** the model dissolves and you plunge from the sky down to the cockpit. If the car was dropped somewhere other than under you, the dive swoops to that spot.

### 5.2 The tabletop model

- The whole map is visible at once: all tiers, styles, crystals, boosts and the gate.
- **World grab:** hold grip on either hand to drag the model. Holding grip on both hands rotates it (yaw only) and scales it. It always stays level. The palette has a Reset View button.
- **Tunnels:** wherever the track runs through the high tier, draw it as a glowing dashed line on the high tier's top so it stays visible and editable.
- **The world below stays put.** Grabbing, rotating and scaling the model never moves the real track below you.
- **Edits show up in both places.** The model and the world below are two instances of the same world, built from shared geometry and materials. They rebuild together, debounced.
- **Drop beacon:** while you hold the drop-in car over the model, a holo beam marks the matching spot on the real track below.

### 5.3 Palettes

- **Two identical floating palettes,** one to the left of the table and one to the right, angled toward you. They are **not** attached to the wrists.
- **Each palette rests as a small "TOOLS" icon** and unfolds when you look at it. Only one is open at a time (v1.1).
- Poking a tool on either palette with either hand gives **that hand** that tool. Each hand holds its own tool, and **both hands have identical editing powers**, so one hand can paint while the other drags the curve.
- The active tool appears as a small holo icon at that controller's tip.
- Palette buttons:
  - RACE, Undo, Redo, Save/Load
  - Laps − / + (this track's race length)
  - low-tier style, high-tier style
  - COLORS page (§7)
  - Reset View, Sky World toggle, Clear Calibration, FPS toggle

### 5.4 Tools

Trigger means use, at the controller tip, by touching the model directly. Hovering anything grabbable gives a haptic tick.

| Tool | Action |
|---|---|
| **MOVE** (default) | Grab and drag track control points, tangent handles, width handles, the gate (slides along the track), crystals and boost crystals. |
| **TRACK POINT** | Trigger on the track inserts a control point. Trigger on a point deletes it (keep at least 3). |
| **PAINT HIGH** | Circular brush that paints cells to the high tier. Thumbstick up/down sets brush size. |
| **PAINT LOW** | The same, painting to the low tier. |
| **PAINT MIDDLE** | The same, painting back to the middle tier. |
| **CRYSTAL** | Trigger sprays obstacle crystals with random yaw, tilt and scale within set ranges. Thumbstick sets brush size. |
| **BOOST** | Trigger on the track places a boost crystal that snaps to the track and spans its width. |
| **ERASER** | Removes crystals and boosts under the brush. Thumbstick sets size. |

- **Width editing:** each control point has two edge handles, one on each side of the track. Drag them in or out with MOVE. Width runs from 0 to `TRACK_MAX_WIDTH` and interpolates between points. Width 0 forces offroad driving.
  - **Bridges and tunnels never go below `BRIDGE_TUNNEL_MIN_WIDTH`.** Wherever the track crosses LOW or HIGH cells, the effective width is `max(storedWidth, BRIDGE_TUNNEL_MIN_WIDTH)`.
  - The stored width isn't changed. Painting that area back to MID brings back the narrow or zero-width section.
- **Drop-in car:** this isn't a tool. A small holo car sits at the table's edge.
  - Grab it with grip from any tool. Grip on the car takes priority over world grab.
  - Set it down anywhere drivable. Its heading comes from your hand's yaw, and it snaps to the track direction when placed on the track.
  - Release it and you dive in to PRACTICE mode.

### 5.5 One extra feature per tier

- **Middle:** crystals placed with the tool. They're obstacles that jut out at various angles.
- **Low tier style** (per track): `JAGGED SPIKES` or `QUANTUM OCEAN`.
- **High tier style** (per track): `SPIRES INTO STATIC CLOUDS` or `SPIKY LEDGES`.
- Styles apply to the whole track in v1 and are toggled on the palette.

---

## 6. World model

- **Map:** a square `MAP_SIZE` meters across, on a tier grid of `CELL_SIZE` cells. Each cell is `LOW`, `MID` or `HIGH`, at heights `LOW_Y`, `0` and `HIGH_Y`. Every surface is flat.
- **Tier meshes:** blocky cells in v1, with merged geometry for top faces and vertical cliff walls. Cliff rims get glowing edge lines. Rebuild after edits, debounced.
- **Track:**
  - A closed loop of cubic Bézier segments through control points. Each point has a position, in and out handles (mirrored by default for smoothness) and a width.
  - **Exactly one loop.** It's flat at y = 0 everywhere.
  - **It may cross itself** as a flat crossroads, like a figure-8 with no overpass. Progress tracking's local search (§4.7) keeps the lap logic correct at crossings.
  - **Over LOW cells it becomes a bridge:** a deck with thin holo rails. Beyond the deck edge is a DROP edge.
  - **Through HIGH cells it becomes a tunnel:** the high tier is carved along the track's footprint. The roof is the high tier's top, and the tunnel walls follow the track edges as WALL boundaries.
  - **On MID cells** you can drive offroad on either side.
- **Start/finish gate:** a holo arch at track position `s`, perpendicular to the track.
- **Crystals:** `{x, z, yaw, tilt, scale}`, placed on drivable ground. They can sit on the track itself. Collision is a circle at the base, with radius proportional to scale.
- **Boost crystals:** `{s}` on the track.

---

## 7. Visual style & performance

- **Look:** a near-black world with neon edge lines everywhere, in three color roles:

  | Role | Default | Used for |
  |---|---|---|
  | `holo` | orange `#FF8A1F` | HUD, vehicle, levers, palettes, gate, holo buttons |
  | `crystal` | cyan `#22F0FF` | obstacle and boost crystals |
  | `fog` | magenta `#B0107A` | `FogExp2` and the clear color, so distance fades into magenta |

  - Other elements (grid, track edges, tier rims, low and high styles) derive from these three by default. Add a role only if something reads badly.
- **Color sliders:** a COLORS page on the palettes has hue, saturation and brightness sliders for each role (grab and drag the knob). Changes apply live and are saved globally in `nr.settings`, not per track. Add a Reset Colors button. The desktop mouse uses the same panel.
- **No full-screen post-processing.** Bloom works badly in WebXR and is too expensive on Quest. Fake the glow instead with:
  - unlit or emissive materials in saturated colors
  - additive-blended soft quads and line strips layered for halos
  - fog to give depth and atmosphere
- **Budget:**
  - Hold 72 Hz minimum and try for 90.
  - Aim for fewer than ~100 draw calls in race mode.
  - Use `InstancedMesh` for crystals, spikes, spires and cloud puffs, and merge static tier geometry.
  - Call `renderer.xr.setFoveation(1)`.
  - **Map mode renders the world twice** (the model and the sky world), which roughly doubles its draw calls. Budget map mode separately, and draw the sky world with cheaper settings if needed (no clouds or ocean animation, fewer instances).
  - Fog is distance-based, so in map mode use a much lighter fog density or the world below will vanish.
  - If map mode still can't hold frame rate, turn the sky world off by default.
- **Quantum ocean:** a cheap animated grid with vertex displacement in a shader.
- **Static clouds:** a scrolling noise texture on a layer of planes that the spires pierce.
- **Debug:** an FPS counter toggle on the palette and the `F` key.

---

## 8. Persistence

- **Storage:** localStorage, with versioned keys.
  - `nr.calibration`: `{ left, right, savedAt }`
  - `nr.settings`: colors, sky world toggle and similar
  - `nr.slot.1` … `nr.slot.6`: track JSON
  - `nr.best.<courseHash>`: `{ bestLap, bestRace, laps }` (§4.7)
- **Save/Load UI:** 6 slots, each shown as a small top-down preview drawn from the track data onto a canvas.
  - Saving over a slot takes a second smash to confirm.
  - Loading replaces the current track, and is undoable.
- **Undo/redo:** snapshot-based, a deep copy of the track JSON per committed edit, capped at `UNDO_CAP`.
- Note: localStorage belongs to the site's origin in the headset's browser, so clearing browser data wipes the saved tracks.

**Track JSON schema**

```json
{
  "v": 1,
  "name": "Slot 1",
  "mapSize": 256,
  "cellSize": 4,
  "laps": 3,
  "tiers": "<base64 Uint8Array, row-major, 0=LOW 1=MID 2=HIGH>",
  "lowStyle": "spikes | ocean",
  "highStyle": "spires | ledges",
  "track": {
    "points": [
      { "p": [0, 0], "hIn": [-10, 0], "hOut": [10, 0], "w": 12 }
    ]
  },
  "gate": { "s": 0.0 },
  "crystals": [ { "x": 0, "z": 0, "yaw": 0, "tilt": 0.3, "scale": 1 } ],
  "boosts": [ { "s": 0.42 } ]
}
```

Keep this object self-contained and JSON-serializable, so v2's share string can simply be this object compressed and base64-encoded.

---

## 9. Keyboard & desktop controls (permanent)

Without a headset, the same game runs in a flat browser window. These controls ship in production; they're not debug-only.

**Race**

| Key | Action |
|---|---|
| W / S | Left jet forward / reverse (held = full thrust, trigger held) |
| I / K | Right jet forward / reverse |
| ↑ ↓ ← → | Alternative: both jets, with left/right steering differentially |
| E | Eject |
| Space | Skip calibration / start |
| R | Force retrack |

**Map**

| Input | Action |
|---|---|
| Mouse | Acts as a third "hand": a ray from the camera onto the model |
| LMB | Trigger (use current tool) |
| RMB drag | Orbit |
| MMB drag | Pan |
| Wheel | Zoom |
| 1–8 | Pick the mouse hand's tool |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Enter | Race |
| Drag the holo car | Drop in to practice |

**Global:** `F` toggles FPS, and `` ` `` toggles a debug overlay showing the drivable mask, track progress, checkpoints and collision normals.

**Architecture note:** write every tool against a `Hand` interface:

```
{ tipPosition, trigger, grip, thumbstickY, tool, pulse(intensity, ms) }
```

VR controllers and the mouse both implement it, so all tool code is shared.

---

## 10. Milestones

Each milestone ends with a test on the Quest through GitHub Pages.

- **M0 — Skeleton.**
  - Repo, `index.html`, import map and Enter VR.
  - Seated reference space with recenter handling.
  - Desktop camera fallback, Tron grid, fog and the build stamp.
- **M1 — Driving feel.** *(Riskiest part, so it goes first.)*
  - Twin-jet model on an empty grid.
  - Tilt mapping with trigger gating, calibration and saved calibration.
  - Holo levers, speed readout, per-jet haptic rumble and keyboard driving.
  - Tune until steering feels good.
- **M2 — Track & timing.**
  - Default track with spline rendering, width and edge strips.
  - Offroad penalty.
  - Gate, progress tracking, checkpoints and laps.
  - Clocks, countdown and SKIP, results panel.
- **M3 — World & collisions.**
  - Tier grid and meshes, low and high styles, crystals, bridges and tunnels.
  - Drivable mask.
  - Glancing hits, head-on tunneling, retrack and the barrier flicker.
- **M4 — Eject & map mode.**
  - Eject and dive transitions, the tabletop model and world grab.
  - The sky world below, with a frame-rate check (drop it if needed).
  - Both palettes, tools per hand and every edit tool.
  - Drop-in car and drop beacon.
- **M5 — Persistence & settings.**
  - Save/load slots with previews and undo/redo.
  - Lap count per track and records keyed by course hash.
  - COLORS page.
- **M6 — Juice.**
  - Procedural audio, boost crystals and sparks.
  - A haptics polish pass.
  - Optional: a ghost of your best lap.

---

## 11. Starting tunables (`src/config.js`)

| Name | Start | Notes |
|---|---|---|
| `MAP_SIZE` | 256 m | square |
| `CELL_SIZE` | 4 m | 64×64 tier grid |
| `HIGH_Y` | +12 m | |
| `LOW_Y` | −25 m | |
| `EYE_HEIGHT` | 1.0 m | above the track; lower feels faster |
| `JET_OFFSET` (L) | 1.0 m | lateral |
| `VEHICLE_RADIUS` | 1.4 m | collision circle |
| `JET_FORCE` | tune → ~45 m/s top speed on track | |
| `DEADZONE` | ±8° | |
| `MAX_TILT` | ±35° | full thrust |
| `THRUST_CURVE` | 1.5 | exponent |
| `TRIGGER_THRESHOLD` | 0.5 | |
| `GRIP_TRACK` | 8 /s | sideways decay rate |
| `GRIP_OFFROAD` | 2 /s | |
| `DRAG_OFFROAD_MULT` | 2.5 | |
| `JET_OFFROAD_MULT` | 0.7 | |
| `GLANCE_ANGLE` | 30° | below = glancing |
| `GLANCE_KEEP` | 0.75 | tangential speed kept |
| `HEADON_MIN_SPEED` | 8 m/s | below = always glancing |
| `TUNNEL_DECAY_TAU` | 0.2 s | |
| `FADE_OUT` / `FADE_IN` | 0.5 s / 0.4 s | |
| `RETRACK_BACKOFF` | 15 m | |
| `EJECT_DURATION` | 1.2 s | |
| `DIVE_DURATION` | 1.0 s | |
| `SKY_HEIGHT` | 200 m | how high eject takes you above the real track |
| `SKY_WORLD` | on | render the full-scale world below in map mode |
| `MAP_FOG_DENSITY` | ~10% of race fog | so the world below stays visible |
| `DIORAMA_SIZE` | 1.4 m | map width on the table |
| `TABLE_DROP` | 0.6 m | table surface below eye |
| `SMASH_MIN_SPEED` | 1.0 m/s | for holo buttons |
| `DEFAULT_LAPS` | 3 | new tracks; each track stores its own |
| `TRACK_DEFAULT_WIDTH` | 12 m | |
| `TRACK_MAX_WIDTH` | 40 m | |
| `BRIDGE_TUNNEL_MIN_WIDTH` | 6 m | §5.4 |
| `COLOR_HOLO` / `COLOR_CRYSTAL` / `COLOR_FOG` | `#FF8A1F` / `#22F0FF` / `#B0107A` | defaults; the sliders override them |
| `UNDO_CAP` | 50 | |

---

## 12. Decisions log (settled)

1. **Flat self-crossings are allowed** as crossroads. A real overpass is v2.
2. **Bridges and tunnels enforce a minimum width.** The stored width is kept, so painting back to MID restores it (§5.4).
3. **Official runs only start at the gate with a countdown,** from the RACE button. Ejecting abandons a race. Dropping in anywhere is practice, and crossing the gate in practice never starts a race.
4. **Records:** a best lap and a best X-lap race per course, where X is the track's own lap count. They're keyed by course hash, so editing the course starts fresh records. Low priority for v1, but the structure matters later.
5. **Crystals are allowed on the track surface.**
6. **Two EJECT buttons,** one on each side of the cockpit.
7. **Colors:** orange holo, cyan crystals, magenta fog, all adjustable with sliders.
8. **Map mode gives both views:** the tabletop model up close, and the real track far below. The sky world is the first thing to drop if performance suffers.

---

## 13. v2 pin board (don't build it, don't block it)

- **Reverse jets angled down and/or sideways** for big banks, hops and wild air control. The jet thrust vectors in §4.5 keep this a data change.
- **Elevation:** a figure-8 with a real overpass, plus ramps and jumps. Keep track points 2D for now, but structure them so adding `y` only adds to them.
- **Banks, leans and rollovers.**
- **Shareable track string:** compressed track JSON as base64 or a URL hash.
- **Analog trigger** as a throttle multiplier.
- **Smoothed tier edges** (marching squares).
- **Ghost racer**, if it isn't done in M6.
- **Hand-tracking pokes** for editing.

---

## 14. Implementation notes (v1 build, 2026-12-03)

Where the build differs from the spec above, or fills in details the spec left open:

- **three.js is vendored** (`vendor/three/`, r187) rather than loaded from a CDN. The site still has no build step, but it works offline and on a local server, and the version is pinned.
- **Desktop palettes:** desktop uses the same 3D palettes, clicked with a mouse ray, so all tool code goes through one `Hand` interface.
- **`HEADON_MIN_SPEED` is 12 m/s,** up from 8, so slow offroad bumps don't trigger tunnelling.
- **Spires are squashed to 30% height in the tabletop model** so they don't wall it off. The full-scale world keeps their full height.
- **The gate is grabbed by its left pillar,** so it never hides under a control point.
- **Extras:**
  - floating "data dust" for a sense of speed
  - a striped neon sun
  - procedural audio plus a small synthwave groove (toggle with M or the palette)
  - a best-lap ghost
  - an FPS readout (F) and a debug readout (`)
- **Autosave:** the working track autosaves to `nr.current` after every edit.
- **Tested** headless in desktop mode and with Meta's IWER Quest 3 emulator: palette poke → race, calibration, tilt thrust, smashing EJECT, and grip-and-drop the car. It has not been tested on real hardware yet.

### v1.1 changes (2026-12-03)

- **Tier grid is 2 m** (`CELL_SIZE: 2`, 128×128). Older saves are resampled automatically.
- **SMOOTH edges** (default, with a palette toggle back to BLOCKY):
  - Each tier's membership is blurred with a 1-2-1 kernel onto the dual grid and contoured at 0.5 using interpolated marching squares, so edges run at any angle.
  - Collision and the mask sample the same fields bilinearly.
  - Uniform cells merge into row runs, so smooth mode uses fewer triangles than blocky.
- **Walls wear the floor's grid** (crystal role) instead of the fog colour.
- **Spires:**
  - 1/4 of their previous height.
  - Dressed in the floor grid instead of the crystal look.
  - The static clouds were lowered so the spires still reach them.
- **Palettes fold into "TOOLS" hex icons:**
  - Looking at an icon (within `PALETTE_OPEN_ANGLE`) unfolds it. Only one is open at a time.
  - It folds back past `PALETTE_CLOSE_ANGLE`, unless a hand is within 30 cm.
  - On desktop, hovering the icon opens it, and moving the pointer off the panel closes it.
- **Painting rebuilds the world at most every 0.3 s mid-stroke** (otherwise every 0.09 s).

### v1.6 changes (2026-12-14): island palettes

- **Each track carries a palette** (`colors` in the track JSON: holo / crystal / fog as h, s, l). The defaults live in `DEFAULT_TRACKS`:
  - NEON CANYON: sunset orange, cyan, hot pink (the original)
  - SUNKEN CIRCUIT: mint, periwinkle, deep-sea blue
  - MESA TUNNELS: desert gold, ember red, dusk violet
  - CRYSTAL FLATS: hot pink, acid lime, emerald
- Tracks saved without a palette get their island's. Island 0 inherits any colours saved globally by older builds.
- Palettes aren't part of the course hash, so recolouring a track keeps its records and ghost.
- **During NEXT / PREV the live palette blends** (HSL, with hue taking the short way round) from the old island's palette to the new one's, between 10% and 90% of the trip. Every bound material follows: sky, sun, fog, ocean, pillars, track and UI.
- **Cubes preview their island:** each cube's edges and floating label use that island's own palette.
- **COLORS page:** the sliders edit the current track's palette, which is saved with the track 0.3 s after the last change (before this, slider changes weren't saved at all). RESET restores the island's default palette.

### v1.5 changes (2026-12-14): jump, hover and falling

- **Jump:** A / X on either controller (Space on desktop). A tap pops you up at `JUMP_SPEED`, about a 2 m hop with ~0.9 s of airtime, which is about 35 m at full speed. That's enough to clear the canyon.
- **Hover jet:** hold the button to keep a downward jet firing. It cancels gravity below `HOVER_HEIGHT` (2.5 m, well under the 12 m tunnel roof) for up to `HOVER_TIME` (1.2 s per tank), and refills at `HOVER_RECHARGE` on the ground. The controllers rumble while it runs.
- **Air physics:**
  - Grip drops to `GRIP_AIR`, the jets push at `AIR_THRUST_MULT` and drag falls to `AIR_DRAG_MULT`. Turning in the air spins the nose but barely changes where you're going.
  - On landing, ground physics resume and the velocity snaps to the nose, keeping `LAND_KEEP_MIN`..100% of your speed (all of it when you land nose-first). So you can jump into a corner sideways and come out facing the exit.
  - Landing gives a shockwave, sparks, a thud and haptics scaled by how hard you came down.
- **Falling:** DROP edges no longer have barriers. If your centre goes over a drop on the ground, or you land over one, you fall. `FALL_CRASH_DEPTH` (5 m, about 0.7 s) below the ledge you crash out ("LOST TO THE ABYSS") and retrack like a head-on hit. Bridges are track, so they're solid.
- **Crystals:** a hop clears the small ones (you collide only below 2.4× a crystal's scale). Walls still block at any height.
- Trails, the camera and the best-lap ghost follow your height.

### v1.4 changes (2026-12-14): the archipelago

- **Four default tracks**, one per island (`DEFAULT_TRACKS` in `trackdata.js`):
  - NEON CANYON (the original, unchanged)
  - SUNKEN CIRCUIT: a bridge circuit over open ocean with a few landing pads
  - MESA TUNNELS: three mesas bored through by tunnels, a spiked trench, ledges
  - CRYSTAL FLATS: wide-open zig-zags through dense crystal fields
- **Islands** sit on a ring `ISLAND_SPACING` (700 m) apart, neighbour to neighbour. The live island is always at the world origin, and everything else is offset around it. The others are black cubes with neon edges and a floating name, and the next one is marked NEXT TRACK ▶. The pillars are placed around the ring, clear of every island, with a giant in the middle.
- **NEXT TRACK ▶** (main palette, or N on desktop) flies you to the next island over `TRAVEL_DURATION`:
  - You dip to `TRAVEL_HEIGHT` over the water while the fog thickens to `TRAVEL_FOG_DENSITY`.
  - At the halfway point, inside the haze, the island behind becomes a cube and the island ahead is built one world section per frame, then replaces its cube.
  - On arrival everything shifts back so the new island is at the origin, and the tabletop pops back in.
  - The ocean's `uShift` uniform keeps its pattern continuous through the swap.
- **◀ PREV** (palette, or B on desktop) flies the other way round the ring. The neighbour cubes are labelled NEXT TRACK ▶ and ◀ PREV TRACK.
- **Storage:** each island keeps its own track (`nr.current` for island 0, `nr.island.N` for the others). The live island is saved in settings. Undo history resets when you arrive. DEFAULT TRACK resets just the island you're on.

### v1.3 changes (2026-12-14): horizon

- **Far ocean** (`horizon.js`): the cyber ocean now runs from the map edge out to `HORIZON_RADIUS` (2.8 km), past where the fog hides it, so there's no visible edge.
  - It's a ring mesh whose inner edge reuses the inner ocean plane's edge vertices, so the two join without cracks.
  - Rings get coarser with distance (spacing about 5% of the range, halving the vertices per ring past ~1.2 km), going from square to circle. About 9k vertices in all.
  - The swell calms past ~450 m, where the mesh is too coarse to carry it.
  - Shader LOD, which the inner ocean shares: the 6 m grid hands over to a 48 m grid plus an average glow, and the static fades to its average, once they'd shimmer.
- **Horizon pillars:** `PILLAR_COUNT` (20) tapered, twisted 3–5-sided monoliths at 420–1670 m, some leaning hard, some broken with a floating chunk bobbing above the break. They're one merged draw call (a few hundred triangles).
  - Dark facets with neon edges, upward-crawling bands, a data pulse racing up the shaft, a hot tip, and a beat pump.
  - Their fog never gets thicker than `PILLAR_FOG_DENSITY`, so they loom through the race haze. Their bases dissolve into mist.
  - One stands in front of the setting sun.

### v1.2 changes (2026-12-10): cyber ocean + juice pass

- **Low tier:**
  - The ocean is a bright pink grid (fog role ×2.8) with drifting TV-static patches, glitch bands, crest highlights and a beat pump.
  - Pink embers rise from low cells.
  - Low walls glow pink from below. The spikes style uses a pink floor grid and pink spikes.
- **Beat** (`beat.js`):
  - Visuals key off the music's kick drum, with an internal 118 BPM clock when audio is off.
  - Bindings registered with a pulse amount swell on each beat.
  - Every bar fires a grid shockwave from the player, or from the you-are-here point in map mode.
- **Grid shaders** (`gridFx` and `crystalFx`, injected with `onBeforeCompile`):
  - Lines swell with the beat.
  - Up to 6 shockwave rings use object-space coordinates, so they appear on the tabletop model in the same place.
- **New effects:**
  - Tron light trails off both rear jets, and one for the ghost
  - underglow under the cockpit and the ghost
  - warp-streak dust
  - flowing edge and tunnel lights
  - expanding rings and materialize beams
  - sweeping sky lasers (dimmed in map mode)
  - a holo-table scanner sweeping the model
- **Moments:**
  - countdown riser and gate flashes
  - sub drop on GO
  - shockwaves on boosts and crashes, plus the music going underwater while tunnelling
  - fireworks on laps and records
  - launch blast on eject
  - muffled music while in the sky
- **HUD:** speed turns crystal above 150 km/h or while boosting, with a boost drain bar and scanlines.
- **`FX_HEAVY`** (config) turns off shockwaves, embers and lasers if the Quest needs headroom.
