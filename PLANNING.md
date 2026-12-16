# Planning: from Neon Racer to a WebXR experiment hub

Status: **planning only**. Nothing here has been built yet.

## Goal

Turn this repo into a home for several WebXR experiments. **It's a normal website first,
with VR as a second feature.**

- A **hub page** at the root of the repo: an ordinary web page with a tile for each
  experiment. Clicking a tile opens that experiment's own page, which has its own ENTER VR
  button.
- An **ENTER VR** button off to the side of the hub drops you into a VR version of the hub.
  From there you can move on into chery-winder.com in VR without leaving VR.
- **Neon Racer** moves into its own folder as one of the experiments.
- **chery-winder.com in VR** is the next experiment. It reads the site and shows it as
  floating panels, with the site's dynamic backgrounds as VR "doodads" in the distance.
- The VR hub and chery-winder.com in VR are **one app**: the same page-reading engine.

## Proposed layout

```
/index.html          ← the hub: a normal page of tiles, plus an ENTER VR button
/engine/             ← the VR site engine: page reader, panels, link buttons, doodads
/shared/             ← optional small helpers (VR button, pointer) experiments may copy or import
/vendor/three/       ← three.js for the engine and Neon Racer
/vendor/pdfjs/       ← optional, for reading PDFs in VR
/neon-racer/         ← today's game: index.html + src/, unchanged apart from paths
/neon-racer/about.html  ← the experiment's intro page, in the standard format
/<experiment-n>/     ← future experiments, each fully self-contained, each with about.html
```

## Architecture: separate pages, one shared VR site engine

Each experiment is its **own page with its own renderer, VR session and code**. The only
place VR carries across pages is inside the VR site engine (hub ↔ chery-winder.com), because
there it's one app loading content, not unrelated programs sharing a page.

### The hub (2D, the default)

- `index.html` is ordinary HTML in the same standard format as chery-winder.com: a title, a
  short intro, and tiles for the experiments, each with a thumbnail, a short description and
  a link.
- It's styled with chery-winder.com's CSS/JS, including one of its dynamic backgrounds.
- Clicking a tile opens the experiment's **intro page** (`about.html`, see below). Its
  Launch button opens the experiment, where the user presses ENTER VR if they want VR.
  Nobody enters VR just to click a link.
- **Adding an experiment means adding one tile to `index.html`.**

### The VR hub (secondary feature)

- A smaller **ENTER VR** button sits off to the side of the 2D hub.
- Pressing it starts the VR site engine, which reads the same `index.html` and builds the
  lobby: an intro panel, a card for each experiment and a background doodad.
- From the VR hub, chery-winder.com loads **inside the same VR session**. The engine just
  reads the next page and swaps panels.
- Picking an experiment card in VR **first opens its intro page in VR**, still in the same
  session: screenshots, description, controls. Pointing at **Launch** (the second click) then
  exits VR and opens the experiment, where you press ENTER VR again. That's an accepted
  trade-off for keeping experiments independent, and the intro means you only leave VR once
  you've decided to play.
- Each experiment page gets a small **Back to hub** link (and an in-VR button where it makes
  sense).

### Standard experiment intro pages

Every experiment has an `about.html` in its folder, written in one standard format that both
the 2D site and the VR page reader understand. It replaces "read the README" as the way to
learn about an experiment.

- **Contents, in a fixed order:** title, one-line tagline, hero image, screenshot gallery,
  description, controls (VR and desktop), requirements (e.g. "Quest 3, seated"), build
  stamp, a **Launch** link and a **Back to hub** link.
- **In 2D:** a normal, nicely styled page using the shared hub/chery-winder CSS.
- **In VR:** the engine turns it into a panel set: hero and gallery as an image wall, text
  panels for the description and controls, and a big Launch button.
- **Launch link:** marked `data-vr="launch"` so the engine knows to end the VR session
  before following it. Other links (GitHub source, YouTube video) use the normal
  "exit to browser" handling.
- **Experiment's own `index.html` stays the app itself**, so direct links and Quest bookmarks
  go straight to playing. `about.html` is the front door from the hub.
- A starter `about.html` template lives in `/engine/templates/`; new experiments copy it.
- `README.md` in the repo stays developer-facing and links to the about pages. (Pages has
  Jekyll turned off via `.nojekyll`, so Markdown isn't turned into HTML; intro pages are
  HTML.)
- **Optional later:** the hub could read each `about.html` to fill its tiles (title, tagline,
  thumbnail), so adding an experiment means adding just its folder name to a list.

### Memory

- Standalone experiments run on their own page, so the browser frees everything when you
  leave. Nothing piles up.
- The engine does load and unload pages within one VR session, but it's one codebase making
  the same kinds of things (text panels, image tiles, doodads), so it has one clean-up path
  to get right. Doodads are unloaded when you leave a page. Worth a memory check on the
  Quest after browsing many pages, but the risk is far smaller than swapping whole games.

### Rejected: one page hosting every experiment with a shared renderer

The earlier idea was to keep VR across *everything* by making the sandbox one page that
loads each experiment as a module into a shared renderer and VR session. Rejected because:

- **Memory leaks add up.** Every experiment has to free all its GPU memory, listeners,
  timers and audio perfectly, or the Quest slows down and crashes after a few switches.
  One sloppy experiment hurts all the others.
- **Settings leak between experiments.** Renderer settings (tone mapping, colour space,
  shadows, foveation, resolution scale, reference space) stay as the last experiment left
  them, causing odd bugs that only show after switching.
- **Everything is locked together.** All experiments must use the same three.js version and
  follow the same contract. A quick idea can't use another library (Babylon.js, A-Frame,
  plain WebGL) or a newer three.js without affecting the rest.
- **One crash takes down everything**, and bugs are harder to pin down because they may come
  from whatever ran before.
- **Neon Racer would need a refactor** to give up its own renderer, animation loop and input.

The only benefit was not pressing ENTER VR again when switching experiments. For a sandbox
of unrelated experiments, that's not worth it.

**WebXR navigation.** Browsers have experimented with keeping VR across page loads (the
`sessiongranted` event). It isn't reliable on the Quest browser, so this plan doesn't
depend on it. If it becomes reliable, separate pages get seamless VR for free.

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
  Neon Racer can keep its own copies; sharing is optional.
- Neon Racer keeps its own renderer, VR session and input. No refactor needed.
- Add a **Back to hub** link to its entry page, and optionally a button in its VR menu.
- Write `/neon-racer/about.html` in the standard format, using the existing screenshots in
  `docs/` and the controls section of the README.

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

1. Restructure: move Neon Racer into `/neon-racer/`, add a Back to hub link, write the
   standard `about.html` template and Neon Racer's intro page, and put the 2D hub (tiles
   linking to intro pages) at the root. Shippable on its own.
2. Style the 2D hub with chery-winder.com's CSS/JS and a background.
3. Build the engine: VR entry, reading pages, text panels, link buttons, image walls.
4. Add the VR hub: the ENTER VR button on the 2D hub, with the engine reading `index.html`.
   Intro pages open in VR from the cards; Launch exits VR into the experiment.
5. Build the chery-winder experiment: point the engine at the Pages copy and add page-type
   handling.
6. Build the doodads: wrap the dynamic backgrounds and canvas demos one at a time.
7. Extras: PDF viewer, resuming your spot after an exit, more `data-vr` hints.

## Decisions so far

- Repo name: `vibe-vr-sandbox`.
- chery-winder content is read from the GitHub Pages copy; Dreamhost stays as the live site.
- Normal website first: 2D hub of tiles, each experiment on its own page. ENTER VR on the
  hub is a secondary feature that opens the VR hub → chery-winder.com engine.
- VR carries across pages only within the engine (hub ↔ chery-winder). No shared renderer
  across experiments.
- Each experiment has a standard `about.html` intro page. In VR, the first click on a card
  shows the intro; the second (Launch) opens the experiment.
- The hub reuses chery-winder.com's backgrounds and CSS/JS styling.

## Open questions

- Which background or demo should be the first doodad?

## Neat VR ideas

Future experiments for the sandbox. Each would be its own self-contained page.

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
