# Vibe VR Sandbox: notes for Claude

A hub of WebXR experiments for Meta Quest 3, served by GitHub Pages from `main` at
`https://mhwinder.github.io/vibe-vr-sandbox/`. Plain HTML and ES modules: no build step, no
installs. Read `README.md` (layout, local dev, adding an experiment), `TODO.md` (open chores,
bugs, Quest checks) and, for history and decisions, `PLANNING.md`.

## How we work

- Build on a branch; merge to `main` (fast-forward push) only when the owner says so. They test
  on the Quest from the live Pages site, so a merge is how they try things. After a merge, wait
  about a minute and check the changed files are served before saying it's live.
- Bump the experiment's `BUILD` stamp on each change people will test, so they can tell when the
  Quest has the new version (Pages and the Quest browser cache).
- Keep `TODO.md` current: add bugs and Quest checks as they come up, tick or delete them when
  done. Update the README's experiments table when an experiment is added.
- Commit messages: a short summary line, then what changed and why in plain words.
- The owner tunes by feel on the headset. Build the thing, test it as far as possible here, send
  screenshots, and say plainly what couldn't be tested.

## Adding an experiment

Follow "Adding an experiment" in `README.md`. `neon-racer/` is the worked example to copy.
Things that aren't obvious:

- **Its own page, its own ENTER VR.** An experiment is a self-contained `/<experiment>/index.html`
  with its own renderer, ENTER VR button and desktop fallback where it makes sense. three.js is
  vendored: import map `"three": "../vendor/three/three.module.js"` (r187). Vendor any other
  library under `vendor/` too (no CDNs: the Quest should load everything from Pages).
- **Launch leaves VR.** In the VR hub, an intro page's Launch ends the VR session and opens the
  experiment, so the experiment starts in 2D and needs its ENTER VR tapped. (The headset only
  starts VR from a tap on the page that runs it.)
- **Intro page:** copy `engine/templates/about.html` to `/<experiment>/about.html`. Keep the
  section order and every `data-vr` attribute: the VR hub reads them. The hero and gallery
  pictures are 16:9; put them in `/<experiment>/docs/`.
- **Hub tile:** an `a.xp_tile[data-vr="experiment"]` in the root `index.html`, linking to the
  intro page, with a 16:9 picture. The 2D hub and the VR hub both pick it up.
- **Back to hub:** a link with `href="../"` on the experiment's page.
- **Look:** the hub and intro pages use chery-winder.com's stylesheet and animated background,
  loaded from its Pages copy, plus `shared/sandbox.css`. The experiment itself can look like
  anything.

## The VR site engine (`engine/`)

`/engine/?page=<url>` shows any page of the sandbox or of chery-winder.com in VR: the hub, the
intro pages, the family site, PDFs, and canvas demos on a panel. Each chery-winder.com animated
background becomes a VR environment in `engine/src/environments/` (Warp Grid, Bubble Breeze,
Aquarium, Old Index). Controller layouts for canvas demos are in `engine/src/controls.js`.
`window.__engine` exposes state for tests (`view`, `scroll`, `navigate`, `back`, `activate`,
`stack`, `env`).

chery-winder.com (repo `mhwinder/chery-winder.com`) has a copy on Pages at
`https://mhwinder.github.io/chery-winder.com/`. It's on the same site as the sandbox, so pages
can fetch each other's files and pictures. The live site (www.chery-winder.com, on Dreamhost)
is uploaded by hand by the owner.

## Testing without a headset

Chromium and Playwright are preinstalled in Claude Code cloud sessions (`require('playwright')`).

- **Serve:** `python3 -m http.server` from the repo root for the sandbox alone. To test the
  engine on chery-winder.com pages too, serve a folder holding both repos side by side (symlinks
  `vibe-vr-sandbox` and `chery-winder.com`) and open
  `http://localhost:<port>/vibe-vr-sandbox/engine/?page=<url>`.
- **WebGL in headless Chromium:** launch with
  `args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']`.
- **An emulated Quest 3** (Meta's IWER): `npm i iwer` in a scratch folder, then inject
  `iwer/build/iwer.js` with `page.addInitScript(code + ';window.__dev = new IWER.XRDevice(IWER.metaQuest3); window.__dev.installRuntime({ forceInstall: true });')`.
  Click the page's ENTER VR, then drive it: `__dev.controllers.right.position.set(...)` /
  `.quaternion.set(...)` to aim, `updateButtonValue('trigger' | 'squeeze' | 'a-button' |
  'b-button' | 'x-button' | 'y-button', 1 then 0)`, `updateAxes('thumbstick', x, y)`.
- Capture `pageerror` and `console` errors in every test; shader compile errors only show up
  as console errors.
- Screenshots of the engine make good intro-page pictures (1280×720, saved as JPEG).
