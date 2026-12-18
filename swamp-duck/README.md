# SWAMP DUCK

You're a duck. Flap your arms to fly over an endless procedural swamp, land on the water,
float among the lily pads, take off again, weave through the clouds. Made for **Meta Quest 3**.

![Flying low over the swamp](docs/hero.jpg)

| Your wings, in VR | Floating | A watchtower |
|---|---|---|
| ![VR wings](docs/vr-wings.jpg) | ![Floating](docs/float.jpg) | ![Tower](docs/tower.jpg) |

One of the experiments in the [Vibe VR Sandbox](../README.md). Its intro page is
[`about.html`](about.html). No build step: `index.html`, ES modules in `src/`, and the
sandbox's three.js in `../vendor/`.

**Play:** https://mhwinder.github.io/vibe-vr-sandbox/swamp-duck/ in the Meta Quest Browser,
then ENTER VR. Bump `BUILD` in `src/config.js` on each change you want to test.

## Where it came from

The swamp is the Swamp biome of the **Regions** terrain demo (one HTML page and a 2,200-line
WebGL2 script with four biomes painted over one heightmap). Kept, ported to three.js:

- the heightmap (fBm with domain warp and ridges, rivers carved in) and its bands: water
  (lilies in the shallows) · reeds (cattails on little hills) · forest (dead snags where the
  forest patch is small and isolated);
- the placement recipe and every swamp slider, at their defaults (`SWAMP` in `config.js`);
- the shapes (blob trees and reeds, snags, cattails, the watchtower) and the shaders: wobble,
  wind sway, season colours, flat shading, and the mirror (everything drawn a second time
  upside down, tinted; it's real geometry, so it's right in each eye in VR);
- the watchtower, on local summits as before.

Cut: the Voronoi districts and street BSP, the paint layer, the city, farm and highland
biomes, the ground mesh (the swamp never had one: it's plants on a mirror), erosion, the
pixelation pass, the minimap and the slider panel.

## How the endless swamp works

- **Chunks.** The world is 128 m chunks. Each is built from world-space noise, so any chunk
  can be built on its own and its edges match its neighbours exactly. The blurs (band
  smoothing, hill prominence, forest isolation) run over the chunk plus a 40 m apron.
  Regions read its band levels from the whole map; here they come from a sample of the noise
  taken once at startup. Erosion was a whole-map simulation, so it's gone.
- **Towers.** Regions put a tower on a district seed point higher than its 8 neighbours.
  Each chunk now has one jittered seed point, and the same rule applies.
- **Workers.** Up to three Web Workers build chunks (about 10 ms each on a desktop), nearest
  and straight-ahead first.
- **Pools.** Each kind of thing (blob trees, billboard trees, reeds, cattails, lilies, two
  snag shapes, towers, clouds) has one shared instance buffer. Chunks take blocks of it and
  give them back. The whole world is about 20 draw calls, plus the same again for the
  second eye.
- **Level of detail.** Trees are blobs within 220 m and two-triangle billboards beyond.
  Reeds, cattails and lilies come in two alternating halves: one is loaded within 150 m,
  the other out to 300 m, so distant shores keep their reed beds at half density. Both
  shrink away before their edge, so nothing pops. Haze hides the edge at 640 m. Clouds go out to 1.5 km.
- **Clouds.** Clusters of flat-bottomed blobs at 30–180 m, in cloudy and clear patches,
  drifting slowly. Fly into one and the view whites out.

## Flight

An arcade glider (`src/flight.js`): lift grows with airspeed² (full at 14 m/s with wings
spread), your velocity swings round toward where the duck points, and drag gives a glide
ratio of about 12. Flaps push forward and up, harder when you're slow; off the water a flap
is mostly a jump up, like a dabbling duck. Banking turns you, but the horizon never rolls.

Arms: the downward speed of your hands (in the room, doubled by `FLY.armGain`) is the flap;
with the stats on (Y or F) the top line shows the last stroke's strength, where a trigger
stroke is 2.4. Hand height
difference is bank, hand spread is lift (hands together = tuck), and the tilt of both
controllers is pitch. Sticks, triggers and the keyboard do the same, for comfort and for
desktops.

## URL options

| Option | What it does |
|---|---|
| `?q=low` | Draw less: 105 m / 200 m detail, 150 m blob trees, 520 m view |
| `?fb=0.8` | Render VR at 80% resolution |
| `?seed=42` | A different swamp |
| `?start=water` | Start floating instead of gliding in at 40 m |
| `?stats` | Stats on from the start (Y in VR, F on a desktop) |
| `?play` | Skip the start card (desktop) |
| `?freeze` | Hold the duck still (for screenshots and tests) |

## Files

```
index.html       start card, ENTER VR, desktop fallback
about.html       intro page for the hub
src/config.js    BUILD, and every tuning number
src/swampgen.js  the swamp recipe, one chunk at a time (pure; runs in the workers)
src/worker.js    the chunk worker
src/world.js     chunks around the duck, level of detail, clouds, treetop and cloud tests
src/pools.js     shared instance buffers
src/materials.js the shaders (from Regions) plus sky and water
src/geoms.js     the shapes, and the duck
src/flight.js    the flight model, and the Pilot that reads your arms
src/body.js      your wings in VR, the duck in the desktop chase view
src/input.js     controllers, keyboard, mouse
src/audio.js     procedural wind, flaps, splashes, quack
src/fx.js        ripples, the comfort vignette, text panels
```
