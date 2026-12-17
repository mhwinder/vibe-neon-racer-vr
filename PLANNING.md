# Planning: from Neon Racer to a WebXR experiment hub

Status: **Phase 1 done** (chery-winder.com is on GitHub and Pages). **Next: Phase 2.**
Nothing in this repo has been built yet.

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
reads the copy GitHub Pages publishes from the public repo
[`mhwinder/chery-winder.com`](https://github.com/mhwinder/chery-winder.com), at
`https://mhwinder.github.io/chery-winder.com/`. The repo also lets Claude read the source and
page template while building the engine.

**Same origin, which makes this easy.** The sandbox (`mhwinder.github.io/vibe-vr-sandbox/`)
and the site (`mhwinder.github.io/chery-winder.com/`) are both on `mhwinder.github.io`, so
the browser treats them as one site. The engine can `fetch()` any page with no CORS setup,
and can load a background or demo in a hidden same-origin `<iframe>` and reach straight into
it to grab its `<canvas>`. That `<iframe>` also keeps each demo's global variables
(`init`, `draw`, `timer`, used by nearly all of them) away from the engine and each other.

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

### Site survey (Phase 1)

Taken from `mhwinder/chery-winder.com` at commit `708a36e`. Plain static HTML, CSS and JS,
no build step.

**Page template.** Every main page has the same skeleton, which makes it easy to read
without `data-vr` hints:

- `<script src="javascript/animated_bg.js">` (before `<head>`), `site_style.css`, and
  `<body onload="init()">`.
- All content is inside one `div.body_div`, a translucent white card centred in the page.
- Building blocks, identified by class:
  - `h1`: the page title.
  - A hero `img` straight after the `h1`.
  - `p.my_text`: text blocks (the bios, with `<br><br>` between paragraphs).
  - `a.grid_div` (an `img` plus an `h2` name): photo cards that link to another page.
  - `a.tile_div` (an icon `img` plus an `h2` label): link tiles.
  - `div.grid_div` (an `img`): photo grid tiles. They're square, cropped with
    `object-fit: cover`.
  - `div.link_div`: a list of plain `<a>` links, sometimes followed by a short note, with
    `h1` section headings.

**Page types**

| Type | Pages | Contents → VR |
|---|---|---|
| Home | `index.html` | Title, family photo, intro, four `a.grid_div` cards (Mike, Steph, Tobin, Cassie) → a hero image plus four portal cards. |
| Person | `mike.html`, `steph.html`, `tobin.html`, `cassie.html` | Title, hero, bio, optional `a.tile_div` links (YouTube, JavaScript, Resume, GitHub, itch.io, LinkedIn, Archive), photo grid (4 to 12 photos) → text panel, column of link buttons, curved photo wall. |
| Link list | `javascript_index.html`, `archive_index.html` | Gradient body (inline style), `div.link_div` with `h1` sections → column of buttons per section. |
| Demo / background | everything under `javascript/` | See below. |
| Archive | `archive/**` | Old sites kept as they were. No shared template. → exit to browser. |
| 404 | `404.html` | Uses `breeze_bg.js`. Absolute links to www.chery-winder.com on purpose. |

**Link targets on person pages:** internal pages (`javascript_index.html`,
`archive_index.html`), PDFs (`Michael Chery-Winder - Resume.pdf`, `Steph Chery-Winder -
Resume.pdf`, both at the site root with spaces in the name, so URL-encode them), and outside
sites (YouTube, GitHub, itch.io, LinkedIn).

**Dynamic backgrounds**

| File | Used by | Draws with | Input | VR notes |
|---|---|---|---|---|
| `javascript/animated_bg.js` | every main page | **DOM divs**: a checkerboard of 100px boxes morphing square↔circle | mouse (boxes brighten near the cursor) | The site's signature look. Can't be turned into a texture as is; needs a canvas (or three.js) port. Mouse glow → controller ray hit point. |
| `javascript/breeze_bg.js` | `404.html` | **DOM divs**: bubbles drifting across | none | Needs a canvas port. |
| `javascript/bouncing_box.js` | its demo page | **DOM div**: one violet box | none | Trivial; port or skip. |
| `javascript/canvas/index_bg.js` | its demo page (old mhwinder.com background) | canvas 2D: purple gradient with a wave of dark tiles | none | Runs as is. **Easiest first doodad.** |
| `javascript/canvas/aqua_bg.js` (+ `fish.js`, `bubble.js`) | its demo page | canvas 2D: fish and bubbles | none | Runs as is. Good "aquarium" dome or screen. |
| `javascript/animated_bg_original.js` | nothing on the main site | DOM divs | mouse | Older copy; ignore. |

**Bugs found in `animated_bg.js`:** the script runs `init()` as soon as it loads, before
`<body>` exists, so every page logs `Cannot read properties of null (reading 'appendChild')`.
`onload` then calls `init()` again, which works. And every window resize calls `init()` once
more, adding another `mousemove` listener and another `requestAnimationFrame` loop that never
stops, so the page gets slower each time it's resized. Each loop also calls
`getBoundingClientRect()` on every box every frame. Worth fixing before porting it.

**Canvas demos** (`javascript_index.html` lists them all)

| Demo | Draws with | Input | Notes |
|---|---|---|---|
| `canvas/dot_cluster.html` | canvas 2D, fixed 800×480, `setInterval` | none | Ready to run as a doodad screen. |
| `canvas/lightening.html`, `lightening_deluxe.html` | canvas 2D, 800×480, `setInterval` | none | Ready to run as a doodad screen. |
| `canvas/uconn/he_cone_animation.html` | canvas 2D, 800×480 | none | Ready to run. |
| `canvas/uconn/trajectory.html` | canvas 2D, 800×480 | form inputs + Compute button | Needs the HTML form; exit to browser, or a VR keypad later. |
| `canvas/html_platformer/platformer.html` | canvas 2D | keyboard (arrows to move, Q/W/A/S/D to shoot) | Game; needs a controller → key adapter. |
| `canvas/maze_of_apocrypha/maze.html` | canvas 2D (`testing/` has an old three.js 3D view) | keyboard | Game; key adapter. Also the seed for a "Maze" experiment. |
| `vibes/first.html` | p5.js canvas, loaded from cdnjs | none | Runs as is (CDN load). |
| `vibes/warped_paragraph.html` | **DOM text** | mouse/touch | Can't be textured; would be rebuilt in VR as its own thing. |
| `vibes/vibes_racer.html` | three.js r160 from unpkg | keyboard (A/D) | Neon Racer's ancestor. Leave it as an exit-to-browser link. |
| `bouncing_box.html`, `breeze_bg.html`, `animated_bg.html` | DOM divs | — | The backgrounds above on a blank page. |

So for the doodad host: anything that draws to a `<canvas>` can run unmodified inside a
hidden iframe; the DOM-based backgrounds need a canvas port first.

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

## Step-by-step todo

Tags: **[You]** needs you (GitHub settings, Dreamhost, the headset). **[Claude]** is code
work. **[Both]** means Claude does it and you check it. Each phase ends in a state that
works and can be merged to `main`.

### Phase 1: chery-winder.com on GitHub

- [x] **[You]** Download the site from Dreamhost.
- [x] **[You]** Put it in a **public** repo. It became `mhwinder/chery-winder.com` (the old
      mhwinder.com repo, now holding chery-winder.com with mhwinder.com kept in `archive/`).
- [x] **[You]** Turn on Pages from `main` / root. The first "pages build and deployment"
      run succeeded on 2026-12-17.
- [x] **[You]** Attach the repo to a Claude session.
- [x] **[Claude]** Make paths relative. Already done: every main page uses relative paths.
      The one exception is `404.html`, whose links are absolute `https://www.chery-winder.com/…`
      on purpose so it works at any depth; on Pages those load from Dreamhost, which is fine.
- [x] **[Claude]** Survey the site (see "Site survey" above).
- [x] **[Claude]** Check the Pages copy: every page, image, script and both resumes load
      from `https://mhwinder.github.io/chery-winder.com/` with the right file types, and
      missing pages get the custom 404. The only script error is the `animated_bg.js` one
      below, which the live site has too.
- [ ] **[You]** Click around the Pages copy on the Quest browser once, to make sure it looks
      right there.
- [ ] **[Both]** Choose the first doodad (see "Open questions"; Claude suggests `index_bg`).
- [ ] *Optional:* **[Claude]** Fix the `animated_bg.js` load error and stacking resize loops (see
      survey). Small change in the chery-winder.com repo, then upload to Dreamhost.
- [ ] *Optional:* **[Claude]** A GitHub Action that uploads the site to Dreamhost on every
      push, so the repo becomes the one place you edit. Needs Dreamhost SFTP details stored
      as GitHub secrets **[You]**.

### Phase 2: Turn this repo into vibe-vr-sandbox

- [ ] **[You]** Rename the repo to `vibe-vr-sandbox` (Settings → General). If the name is
      taken, pick another and update this file.
- [ ] **[You]** Check Pages still deploys from `main` / root, and replace the Quest bookmark
      with `https://mhwinder.github.io/vibe-vr-sandbox/neon-racer/` once Phase 2 is merged.
- [ ] **[Claude]** Move Neon Racer into `/neon-racer/`: `index.html`, `src/`, `DESIGN.md`
      and the screenshots in `docs/`. Keep `vendor/three/` at the root.
- [ ] **[Claude]** Change Neon Racer's import map to `../vendor/three/three.module.js`, add a
      **Back to hub** link to its entry page and bump `BUILD` in `src/config.js`.
- [ ] **[Claude]** Write the `about.html` template in `/engine/templates/` and Neon Racer's
      `/neon-racer/about.html` from it, using the screenshots and the README's controls.
- [ ] **[Claude]** Build the 2D hub at `/index.html`: intro text and tiles linking to each
      `about.html`. Plain styling for now. Neon Racer is the only tile; add a "coming soon"
      tile for chery-winder.com in VR.
- [ ] **[Claude]** Rewrite the root `README.md` for the sandbox: what it is, the experiment
      list, local dev, and how to add an experiment. Move Neon Racer's README to
      `/neon-racer/README.md`.
- [ ] **[You]** Test on desktop and on the Quest: hub → intro → Launch → Neon Racer plays,
      Back to hub works, and **your saved tracks are still there**.
- [ ] **[You]** Merge to `main`.

### Phase 3: chery-winder look for the 2D hub

- [ ] **[Claude]** Link the hub to chery-winder's CSS straight from its Pages site (no
      copy), then add hub-specific tweaks in a small local stylesheet.
- [ ] **[Claude]** Run one of the dynamic backgrounds behind the hub, also loaded from the
      chery-winder Pages site.
- [ ] **[Claude]** Make Neon Racer's `about.html` use the same styling.
- [ ] **[You]** Check it on desktop, phone and the Quest browser in 2D. Merge.

### Phase 4: The VR site engine

- [ ] **[Claude]** Shared basics in `/engine/`: renderer setup, ENTER VR button, controller
      laser pointer with trigger to click, fade to black, and a desktop fallback (mouse look
      and click) so it can be tested without a headset.
- [ ] **[Claude]** Panels: text panel (from Neon Racer's `ui3d.js` canvas panels), image tile
      that loads only when visible, and link button with an icon chosen from the URL.
- [ ] **[Claude]** Page reader: fetch a page, parse it, resolve relative links, and pick out
      the title, text blocks, images, galleries, link lists and `data-vr` hints.
- [ ] **[Claude]** Layout: arrange those pieces around the viewer (text in front, galleries
      as curved walls, links as columns).
- [ ] **[Claude]** Navigation: internal links load the next page in VR with a fade; a back
      button; leaving a page unloads its textures and doodads.
- [ ] **[Claude]** Leaving VR: `data-vr="launch"` and outside links (YouTube, GitHub) end the
      session first, then open the link. Remember the current page in the URL so ENTER VR
      resumes there.
- [ ] **[You]** Test on the Quest: readability, pointer feel, loading speed.

### Phase 5: The VR hub

- [ ] **[Claude]** Add the side **ENTER VR** button to the 2D hub. It starts the engine on
      `index.html`, showing the intro and a card per experiment.
- [ ] **[Claude]** Card → that experiment's `about.html` in VR → **Launch** exits VR and
      opens the experiment.
- [ ] **[Claude]** Put a background doodad behind the VR lobby (after Phase 6's first
      doodad exists, or a simple placeholder until then).
- [ ] **[You]** Test the full loop on the Quest: hub → card → intro → Launch → Neon Racer →
      Back to hub. Merge.

### Phase 6: chery-winder.com in VR

- [ ] **[Claude]** Point the engine at `https://mhwinder.github.io/chery-winder.com/` and add a
      tile for it on the hub plus its own `about.html`.
- [ ] **[Claude]** Handle each page type from the Phase 1 survey: home, person pages (bio,
      link tiles, photo grid) and the two link-list pages. Archive pages exit to the browser.
- [ ] **[Claude]** Resume PDFs (two, Mike's and Steph's): start with exit-to-browser; add the
      PDF.js in-VR viewer if you want it.
- [ ] **[Claude]** Doodad host: run a background's or demo's own JS on a hidden canvas and
      show that canvas as a live texture (screen, dome or sky), paused and unloaded when you
      leave the page.
- [ ] **[Claude]** First doodad: the background chosen in Phase 1. Then the rest of the
      backgrounds, one at a time. The div-based ones (`animated_bg`, `breeze_bg`) need a
      canvas port first; put the ports in the chery-winder.com repo so the 2D site can use
      them too.
- [ ] **[Claude]** Canvas demos as doodads, with a controller-to-mouse adapter for any that
      need mouse input.
- [ ] **[Both]** Add `data-vr` hints to chery-winder pages only where the guessing is wrong
      (push to the chery-winder.com repo and upload to Dreamhost).
- [ ] **[You]** Test on the Quest, including a **memory check**: browse 20+ pages back and
      forth and watch for slowdown. Merge.

### Phase 7: Start a new experiment

- [ ] **[Both]** Choose one from "Neat VR ideas". Suggested first: **Infinite Neon Racer**,
      because it reuses Neon Racer's track, spline and palette code; or the **swamp
      flyover** if you want a doodad-style project after Phase 6.
- [ ] **[Claude]** Create `/<experiment>/` with its own `index.html` and ENTER VR button,
      plus `about.html` from the template.
- [ ] **[Claude]** Add its tile to the hub (2D and VR pick it up from `index.html`).
- [ ] **[Claude]** Build a first playable version.
- [ ] **[You]** Test on the Quest, add screenshots to its intro page and merge.
- [ ] **[Claude]** Update the root README's experiment list and this plan.

## Decisions so far

- Repo name: `vibe-vr-sandbox`.
- chery-winder content is read from the GitHub Pages copy of `mhwinder/chery-winder.com`
  (`https://mhwinder.github.io/chery-winder.com/`); Dreamhost stays as the live site.
- Doodads run in hidden same-origin iframes; their canvas becomes a texture. DOM-based
  backgrounds are ported to canvas first.
- Normal website first: 2D hub of tiles, each experiment on its own page. ENTER VR on the
  hub is a secondary feature that opens the VR hub → chery-winder.com engine.
- VR carries across pages only within the engine (hub ↔ chery-winder). No shared renderer
  across experiments.
- Each experiment has a standard `about.html` intro page. In VR, the first click on a card
  shows the intro; the second (Launch) opens the experiment.
- The hub reuses chery-winder.com's backgrounds and CSS/JS styling.

## Open questions

- Which background or demo should be the first doodad? **Suggestion: `canvas/index_bg`.** It
  already draws to a canvas, needs no input and has no dependencies, so it tests the doodad
  host with no porting. Second: a canvas port of `animated_bg`, the background every page
  shows, so the VR site looks like the real one.
- Where is the swamp demo mentioned under "Neat VR ideas"? It isn't in the
  chery-winder.com repo.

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
- **Maze of apocrypha!** A maze to explore. Details to be worked out. There's an early web
  port on chery-winder.com (`javascript/canvas/maze_of_apocrypha/`: 2D canvas with keyboard
  controls, plus a `testing/` copy with an old three.js 3D view) to borrow level generation
  from.
