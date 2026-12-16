# Planning: from Neon Racer to a WebXR experiment hub

Status: **planning only**. Nothing here has been built yet.

## Goal

Turn this repo into a home for several WebXR experiments:

- A **VR hub** at the root of the repo. You open the GitHub Pages URL, press ENTER VR, and
  pick an experiment: Neon Racer, chery-winder.com in VR, cool_experiment_3, and so on.
- **Neon Racer** moves into its own folder as one of the experiments.
- **chery-winder.com in VR** is the next experiment. It reads the live site and shows it as
  floating panels, with the site's dynamic backgrounds as VR "doodads" in the distance.
- The hub is built on the **same engine as the chery-winder experiment**. See "The hub" below.

## Proposed layout

```
/index.html          ← the hub page (also works as a plain 2D page of links)
/engine/             ← the VR site engine: page reader, panels, link buttons, doodad host
/shared/             ← VR entry button, controller input, pointer, common UI (from ui3d.js)
/vendor/three/       ← one copy, shared by every experiment
/vendor/pdfjs/       ← optional, for reading PDFs in VR
/neon-racer/         ← today's game: index.html + src/
/chery-winder/       ← the chery-winder.com experiment (mostly config on top of /engine)
/<experiment-n>/     ← future experiments
```

## The hub

The hub is just another page that the VR site engine reads.

- `index.html` is ordinary HTML in the same standard format as chery-winder.com: a title,
  a short intro, and a list of experiment links, each with a thumbnail and a description.
- Without a headset it's a normal page of links. With one, the engine reads the same HTML
  and builds the lobby from it: an intro panel, and a portal or card for each experiment.
- **Adding an experiment means adding one link to `index.html`.** There is no separate
  menu to keep in step.
- Every link opens **inside the same VR session**. See "Staying in VR" below.
- The hub reuses chery-winder.com's look: its panel style, CSS colours, and one or more of
  its background doodads behind the lobby. If staying in VR between experiments turns out
  not to be workable, the hub still reuses the chery-winder CSS/JS.
- Each experiment gets a **Back to hub** button.

## Staying in VR

Goal: press ENTER VR once on the hub, then move between hub, chery-winder pages, Neon Racer
and cool_experiment_3 without ever leaving VR.

The Quest browser ends the VR session whenever the page changes, so the whole sandbox has to
be **one page** that keeps the session open and swaps experiments in and out:

- The hub page owns the one renderer, the VR session, the controllers and the audio context.
- Each experiment is an ES module, loaded on demand with `import()`, that follows a small
  contract:
  ```js
  export default {
    async start(host) { /* build scene using host.renderer, host.input, host.audio */ },
    update(dt, frame) { /* per frame */ },
    dispose() { /* free geometry, textures, listeners, sounds */ },
  };
  ```
- Switching experiments: fade to black in the headset, `dispose()` the old one, `import()`
  and `start()` the new one, fade back in. The VR session never ends.
- `dispose()` must really clean up (GPU memory, event listeners, timers, audio nodes) or the
  Quest runs out of memory after a few switches. Plan to check memory after switching back
  and forth a few times.
- Each experiment folder also keeps its own `index.html` that boots the same module with a
  minimal host. So any experiment can still be opened on its own, linked directly or
  debugged in isolation.
- chery-winder pages are not separate experiments: the engine just loads the next page into
  the current scene.
- Links that leave the sandbox (YouTube, GitHub, other sites) still have to exit VR.

**Neon Racer refactor.** Today `src/main.js` has one `App` that creates its own
`WebGLRenderer`, scene, animation loop and ENTER VR button, and `src/input.js` attaches
window/canvas listeners. To fit the contract: take the renderer and input from the host
instead of creating them, move the per-frame code into `update()`, and add `dispose()`.
Moderate work, mostly moving code rather than rewriting it.

**WebXR navigation.** Browsers have experimented with keeping VR across page loads (the
`sessiongranted` event), but it isn't reliable on the Quest browser, so this plan doesn't
depend on it.

## Translation layer (the VR site engine)

Reads ordinary web pages live and turns them into a VR scene. Nothing is mirrored or synced:
new photos or links on the site show up in VR automatically.

### Reading chery-winder.com

**Decision: read the GitHub Pages copy.** The site stays live on Dreamhost; the VR app
reads the copy published by GitHub Pages from the public chery-winder repo. Pages lets other
sites read it, so nothing else is needed. The repo also lets Claude read the source and page
template while building the engine.

Why Pages rather than reading the public repo's raw files (`raw.githubusercontent.com`):
raw files can be fetched as text and images, but they're served as plain text, so the
browser refuses to *run* JavaScript from them. The canvas demos and background doodads need
their JS to run, which rules raw files out. Raw is also not meant as a website host. Pages
serves everything with the right file types.

(Alternative not taken: one `.htaccess` line on Dreamhost,
`Header set Access-Control-Allow-Origin "*"`, would let the VR app read the live site
directly.)

### How each kind of content is handled

| Site content | In VR |
|---|---|
| Standard pages (text, photo grids) | Text panels plus a wall or carousel of image tiles. The consistent page format keeps the parser simple. Images are already web sized, but the engine only loads the tiles you can see. |
| Link-list pages | A column of buttons with an icon picked from the URL (YouTube, GitHub, PDF, internal page). Internal links load the page into the scene without leaving VR. |
| Canvas demo pages | Each becomes a VR doodad. The demo's own code draws to a hidden canvas, and that canvas is shown as a live texture on a screen, dome or sky. Demos that respond to the mouse need the controller pointer turned into fake mouse events, either with one shared adapter or with one per demo. |
| Dynamic backgrounds | Each one becomes a VR doodad in the distance, the same way as the canvas demos. |
| YouTube / GitHub links | These leave VR. Trigger ends the VR session and opens the link in the normal Quest browser. **Back** returns to the VR page, and ENTER VR resumes at the same panel because the URL remembers your spot. Opening a new tab while staying in VR may be blocked as a popup, so test it on the headset. |
| Resume PDF | Read it in VR with PDF.js, which turns pages into a document you page through. This adds about 1 MB to `vendor/`. It could also exit to the Quest browser's own PDF viewer, which needs checking on the headset. Both can be offered. |

### Optional `data-vr` hints

If guessing from the HTML gets unreliable, add attributes such as `data-vr="gallery"` or
`data-vr="doodad"` to a few elements on the site. Visitors never see them, and the engine
uses them to lay things out deliberately. The site changes slowly and breakage in the
experiments is acceptable, so start without hints and add them only where needed.

## Moving Neon Racer

- Move `index.html` and `src/` into `/neon-racer/`. Change the import map from
  `./vendor/three/three.module.js` to `../vendor/three/three.module.js`.
- Saved tracks survive. localStorage belongs to `mhwinder.github.io` as a whole, not to a
  path, and the storage keys don't depend on the folder.
- Pull reusable pieces (`ui3d.js` panels, input, VR entry) into `/shared/` gradually.
  Neon Racer can keep its own copies until the extraction is done.
- Add a **Back to hub** button to its menu.

## Renaming the repo

- Rename the repo in GitHub's Settings from `vibe-neon-racer-vr` to **`vibe-vr-sandbox`**
  (if available; GitHub's rename box says whether the name is free). The new Pages URL
  will be `mhwinder.github.io/vibe-vr-sandbox/`.
- GitHub forwards the old *repo* URL, but **not** the GitHub Pages URL.
  `mhwinder.github.io/vibe-neon-racer-vr/` will stop working, so update the Quest bookmark.
- Check that Pages is still deploying from `main` / root.

## Manual steps (the user's side)

1. Create the chery-winder repo on GitHub and push the site source. Make it public if the
   GitHub Pages fallback is used.
2. Turn on GitHub Pages for the chery-winder repo.
3. Rename this repo and update the Quest bookmark.
4. Test on the Quest: each experiment, the link exits, and PDF behaviour.

Claude can do the rest in code: restructure the folders, build the hub and engine, build the
chery-winder doodads, add the PDF viewer and update the README.

## Suggested order

1. Restructure: move Neon Racer into `/neon-racer/` and put a plain 2D link page at the root.
   Shippable on its own.
2. Build the host: one page owning the renderer, VR session, input and audio, plus the
   experiment contract and fade-switching. Prove it with two tiny test experiments.
3. Refactor Neon Racer to the contract (keeping `/neon-racer/index.html` working alone).
4. Build the engine: reading pages, text panels, link buttons, image walls.
5. Make the hub in VR: the root `index.html` read by the engine, with chery-winder styling.
6. Build the chery-winder experiment: point the engine at the Pages copy and add page-type
   handling.
7. Build the doodads: wrap the dynamic backgrounds and canvas demos one at a time.
8. Extras: PDF viewer, resuming your spot after an exit, more `data-vr` hints.

## Decisions so far

- Repo name: `vibe-vr-sandbox`.
- chery-winder content is read from the GitHub Pages copy; Dreamhost stays as the live site.
- Stay in VR across hub, pages and experiments (single-page host).
- The hub reuses chery-winder.com's backgrounds and CSS/JS styling.

## Open questions

- Which background or demo should be the first doodad?

## Neat VR ideas

Future experiments for the sandbox. Each would be a module following the experiment
contract.

- **Infinite Neon Racer.** An endless version of Neon Racer: track generated ahead of you
  and dropped behind, with difficulty and speed ramping up. It reuses the spline, track and
  palette code and the island colour blending.
- **Procedural terrain flyover.** Fly over endless generated terrain, based on the swamp
  demo from chery-winder.com. Terrain built in chunks around the player, with fog to hide
  the edge. Could borrow Neon Racer's jet/hover flight controls.
- **Something really kinetic.** Arm-swing locomotion in the style of games like Gorilla
  Tag: push off the ground and walls with your hands to run and climb. Add shooting or
  throwing, such as hurling glowing objects at targets. Physics and hand velocity matter
  most here.
- **Maze of apocrypha!** A maze to explore. Details to be worked out.
