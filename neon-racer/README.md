# NEON RACER

A seated WebXR racing game with a built-in track editor, made for **Meta Quest 3**.
Tilt your controllers to fire twin jets, smash a holo button to rocket into the sky,
and rebuild the track on a tabletop model while the real thing glows 200 m below you.

![Map mode](docs/map-mode.jpg)

| Boost (chase cam) | Cyber ocean | Quantum tunnelling |
|---|---|---|
| ![Boost](docs/boost.jpg) | ![Cyber ocean](docs/cyber-ocean.jpg) | ![Quantum tunnelling](docs/quantum-tunnelling.jpg) |

One of the experiments in the [Vibe VR Sandbox](../README.md). Its intro page is
[`about.html`](about.html).

No build step and no installs. It's one `index.html`, plain ES modules in `src/`, and the
sandbox's pinned copy of three.js in `../vendor/`.

---

## Play it on your Quest

Open **https://mhwinder.github.io/vibe-vr-sandbox/neon-racer/** in the **Meta Quest
Browser**, sit down, and hit **ENTER VR**. Bookmark it. (The hub is one level up, and each
experiment's intro page is its `about.html`.)

**Updating:** push to `main`, wait about a minute, then reload on the headset. GitHub Pages
can cache files for up to 10 minutes. Check the build stamp (bottom right of the entry page,
on the palettes and on the intro page) to see which version you're running. Bump `BUILD` in
`src/config.js` each time you push.

**Saved tracks** live in the browser's `localStorage`, which belongs to the whole
`mhwinder.github.io` site rather than to a folder, so they carried over when the game moved
here from `vibe-neon-racer-vr/`.

## Local development

WebXR only runs on **HTTPS** or **localhost**.

```bash
# from the repo root (the game needs ../vendor/)
python3 -m http.server 8000
```

- **Desktop:** open `http://localhost:8000/neon-racer/` and click **PLAY ON DESKTOP**. Keyboard and mouse
  controls are below. The Immersive Web Emulator Chrome extension gives you a fake Quest.
- **Headset over USB:** plug the Quest in, run `adb reverse tcp:8000 tcp:8000`, then open
  `http://localhost:8000/neon-racer/` in the Quest browser. For debugging, open `chrome://inspect` on your
  desktop.

---

## Controls

### VR (seated)

| | |
|---|---|
| **Hold trigger + tilt controller forward / back** | That side's jet: forward / reverse thrust (it's acceleration, not speed) |
| **Both forward** | Go. **Opposite** = spin on the spot. **Uneven** = arc |
| **A / X** (either hand) | Jump. **Hold** to keep a downward jet firing and hover (about 1.2 s per tank, refills on the ground) |
| **Smash EJECT** (left or right of the cockpit) | Rocket into the sky → map mode |
| **Countdown** | Relax your hands and hold both triggers. The countdown also calibrates your neutral tilt |
| **SKIP** (smash) | Use your saved calibration and go straight to GO |
| **RESTART** (smash, after a race) | Back to the gate |

The **holo levers** in front of your hands mirror each controller's tilt. They show the
deadzone band, the full-thrust limits and a thrust bar, and they light up while the trigger
is held.

### Map mode

| | |
|---|---|
| **Look at a TOOLS icon** (left or right of the table) | It unfolds into a palette. Only one is open at a time, and it stays open while your hand is near it |
| **Poke a palette button** (either palette, either hand) | That hand gets the tool. Each hand holds its own tool |
| **Trigger** | Use your tool on the model |
| **Grip** (one hand) | Drag the model around |
| **Grip** (both hands) | Rotate and scale the model |
| **Thumbstick up / down** | Brush size |
| **Grip the little holo car** and set it down anywhere drivable | Dive in for a practice run. A beam marks the spot on the real track below |
| **RACE** | Dive to the gate for an official, timed run with a countdown |
| **NEXT ▶ / ◀ PREV** | Skim the ocean to the next / previous island in the archipelago (see below) |

**The archipelago:** four tracks (NEON CANYON, SUNKEN CIRCUIT, MESA TUNNELS, CRYSTAL FLATS)
sit on islands in the same ocean, 700 m apart in a ring. The others show as black cubes with
their names floating above them (the neighbours marked NEXT and PREV). NEXT / PREV fly you low over the water through a haze to
that island, which loads in mid-flight. Each island remembers its own edits. DEFAULT TRACK
on the SLOTS page resets just the island you're on.

**Island colours:** each track has its own palette: NEON CANYON is sunset orange, cyan and hot pink;
SUNKEN CIRCUIT is mint, periwinkle and deep-sea blue; MESA TUNNELS is desert gold, ember red and dusk violet;
CRYSTAL FLATS is hot pink, acid lime and emerald. The sky, ocean, haze, pillars and track all blend from
one palette to the next while you fly between islands, and each cube's edges and label show that island's
colours. The COLORS page edits the palette of the track you're on and saves it with that track (and into a
slot if you save one). RESET goes back to the island's own palette.

**Tools:** MOVE (control points, tangent handles, width handles, the gate by its pillar,
crystals, boosts) · POINT (add on the track / delete a point) · PAINT HIGH / LOW / MID ·
CRYSTAL (spray) · BOOST · ERASE.

### Desktop

| Key | |
|---|---|
| W / S | Left jet forward / reverse |
| I / K | Right jet forward / reverse |
| Arrows | Both jets / differential steer |
| E | Eject |
| Space | Jump (hold to hover) · skip calibration / restart |
| N / B | Next / previous track (map mode) |
| R | Force retrack |
| F | FPS + draw calls |
| H | Hide the help line |
| M | Music on / off (the visuals keep their own beat) |
| \` | Debug readout (track progress, checkpoints) |

In map mode the mouse is a third hand. Hover a TOOLS icon to open that palette, click its buttons, and drag handles. **RMB-drag** rotates
the model, **MMB-drag** pans, the **wheel** zooms, **Shift+wheel** or **[ ]** changes the
brush, **1–8** pick tools, **Ctrl+Z / Ctrl+Y** undo and redo, **Enter** races, and dragging
the holo car drops you in.

---

## How it plays

- **Three tiers, all flat:** high cliffs, low drops and a raceable middle. You paint them on a
  2 m grid. With **EDGES: SMOOTH** (the default), the edges are contoured from a smoothed field,
  so they run at any angle instead of stepping like pixels. **EDGES: BLOCKY** on the palette
  switches back to square blocks. Collision always matches what you see. The track becomes
  a **bridge** over the low tier and a **tunnel** through the high one. Bridges and tunnels
  never go narrower than `BRIDGE_TUNNEL_MIN_WIDTH`, but your width setting is kept, so
  painting the area back to the middle tier restores it.
- **Width can be 0.** That forces offroad driving: more drag, less grip, a rumble, and the
  crystals waiting for you.
- **Crashes:** glancing hits bounce you and cost speed. Straight-on hits trigger **quantum
  tunnelling**: you slide into the obstacle while the view dissolves into holo static, then a
  Lakitu-style **retrack** puts you back on the track. Head tracking is never frozen. The
  race clock keeps running, so the lost time is your penalty.
- **Official runs** only start from the gate with a countdown. Dropping in anywhere is
  practice, and practice only shows unofficial splits. Ejecting abandons a race.
- **Records:** each course keeps a best lap and a best X-lap race (X is the track's own lap
  count). Records are tied to a hash of the course, so editing it starts fresh records and
  undoing brings the old ones back. Your best lap also leaves a **ghost** to race against.
- **Saves:** six slots, an autosave of the track you're working on, and 50 levels of undo.
  Everything lives in `localStorage` in the headset browser, so clearing browser data wipes it.

## Juice

- **Everything pulses with the music.**
  - Grid lines, cliff rims, track edges, crystals, the gate, sky lasers and the underglow all
    swell on the kick drum.
  - Every bar, a shockwave rolls out across the grid from wherever you are. You see it on
    the tabletop model too.
- **The cyber ocean** at the bottom of every drop:
  - a hot-pink grid on rolling waves, with drifting patches of TV static and glitch bands
  - pink embers rising out of the abyss
  - cliff faces that glow pink from below
- **Driving effects:**
  - Tron light trails off both jets
  - underglow on the road beneath you
  - dust that stretches into warp streaks as you speed up
  - track-edge lights and tunnel strips that flow faster the faster you go
  - crystals that shimmer and flash as shockwaves pass them
- **Big moments** get rings, shockwaves, sparks and sound:
  - **Countdown:** a noise riser, gate flashes and shockwaves on each beep.
  - **GO:** a sub drop and a big shockwave.
  - **Boost:** double rings and a shockwave.
  - **Crash:** a ring plus the music dropping underwater while you tunnel.
  - **Retrack and drop-in:** a materialize beam.
  - **Laps and records:** fireworks off the gate pillars.
  - **Eject:** a launch blast, then the music muffles while you're up in the sky.
- **Searchlight lasers** sweep the sky from behind the border cliffs. They dim while you're
  in map mode.

If the Quest struggles, set `FX_HEAVY: false` in `src/config.js`. That drops the grid
shockwaves, embers and lasers and keeps everything else.

## Tuning

Every number lives in **`src/config.js`**. `CELL_SIZE` sets the paint grid: 2 m is the
default, and 4 m is coarser but rebuilds faster. `SMOOTH_EDGES` sets the default edge style.
The rest includes jet force, drag, grip, deadzone, max tilt, crash
angles, fade times, sky height, tabletop size, palette gaze angles, colours and more. Change one, reload, and feel
the difference. The three colour roles (holo, crystal, fog) can also be changed in-game on the
palette's **COLORS** page.

## Project layout

```
index.html            entry page + import map
about.html            intro page (the sandbox's standard format)
src/
  main.js             bootstrap, mode state machine, eject/dive transitions
  config.js           every tunable
  race.js             race/practice: calibration, sim loop, collisions, laps, records, ghost
  vehicle.js          twin-jet hovercraft physics (2D)
  world.js            builds the full-scale world + the shared-geometry tabletop copy
  spline.js           closed Bézier track sampling, effective widths, progress search
  mask.js             drivable mask (track / offroad / wall / drop)
  trackdata.js        track data, the default tracks, (de)serialization, point insert/delete
  mapmode.js          tabletop model, tools, grabbing, drop-in car, undo/redo
  palette.js          the two palettes (MAIN / SLOTS / COLORS pages)
  hud.js              cockpit outline, flames, HUD panel, tilt levers, EJECT buttons
  input.js            XR controllers, mouse "hand", keyboard
  ui3d.js             canvas-texture panels + smashable holo buttons
  fx.js               sparks, energy barriers, speed dust, tunnelling fade
  sky.js              synthwave sky, neon sun, stars
  horizon.js          far ocean (LOD ring mesh), giant neon pillars, the archipelago's island cubes
  audio.js            procedural sound + a tiny synthwave groove
  materials.js        shared textures, materials, shaders
  colors.js           colour roles + live slider binding
  storage.js          localStorage wrapper
  tiers.js, util.js   helpers
../vendor/three/      three.js r187 (MIT), shared by the sandbox
docs/                 screenshots
DESIGN.md             the design spec this was built from
```

## Status

- It was tested in desktop mode and in an emulated Quest 3 (Meta's IWER runtime). That
  covered poking palettes, calibration, tilt thrust, smashing EJECT and the grip-and-drop
  car. **It has not been tested on a real headset yet.** Expect to tune feel and frame rate
  there.
- If map mode drops frames, turn **SKY** off on the palette. It stops drawing the full-scale
  world below you.
- **Painting performance:** while you paint, the world rebuilds about three times a second.
  On a desktop core a terrain rebuild takes 25–40 ms, and the Quest will probably be a bit
  slower, so expect small hitches mid-stroke. If they bother you, switch EDGES to BLOCKY or
  set `CELL_SIZE: 4`. Driving costs nothing extra, because collision data is built once when
  you dive in.

See **DESIGN.md** §13 for the v2 pin board: angled jets for banks and air control, elevation
with a real figure-8 overpass, ramps, and shareable track strings.
