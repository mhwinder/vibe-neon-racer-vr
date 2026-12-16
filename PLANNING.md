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

## Step-by-step todo

Tags: **[You]** needs you (GitHub settings, Dreamhost, the headset). **[Claude]** is code
work. **[Both]** means Claude does it and you check it. Each phase ends in a state that
works and can be merged to `main`.

### Phase 1: chery-winder.com on GitHub

- [ ] **[You]** Download the site from Dreamhost (SFTP or the Dreamhost file manager): all
      HTML, CSS, JS, images, the resume PDF and the canvas demos. Leave out anything
      private: server config, passwords, logs, stats folders.
- [ ] **[You]** Create a **public** repo `mhwinder/chery-winder` and push the files with
      the site's own folder structure.
- [ ] **[You]** Turn on Pages: Settings → Pages → Deploy from a branch → `main` / `(root)`.
- [ ] **[You]** Open `https://mhwinder.github.io/chery-winder/` and click around. Note
      anything broken. The usual culprit: links starting with `/` (like `/images/a.jpg`)
      point at the root of `mhwinder.github.io`, not the `/chery-winder/` folder.
- [ ] **[You]** Attach the chery-winder repo to a Claude session so Claude can read it.
- [ ] **[Claude]** Fix broken paths by making them relative (`images/a.jpg`). Relative paths
      work on both Dreamhost and Pages, so upload the fixed files to Dreamhost too and the
      two copies stay identical.
- [ ] **[Claude]** Survey the site and record it here: the page template, every page type
      (standard, link list, canvas demo, other), each dynamic background and how it draws
      (canvas 2D, WebGL, CSS), what the demos need (mouse, keyboard, window size), and the
      PDF.
- [ ] **[Both]** Choose the first doodad (the open question below).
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

- [ ] **[Claude]** Point the engine at `https://mhwinder.github.io/chery-winder/` and add a
      tile for it on the hub plus its own `about.html`.
- [ ] **[Claude]** Handle each page type from the Phase 1 survey: standard pages, photo
      grids and link-list pages.
- [ ] **[Claude]** Resume PDF: start with exit-to-browser; add the PDF.js in-VR viewer if you
      want it.
- [ ] **[Claude]** Doodad host: run a background's or demo's own JS on a hidden canvas and
      show that canvas as a live texture (screen, dome or sky), paused and unloaded when you
      leave the page.
- [ ] **[Claude]** First doodad: the background chosen in Phase 1. Then the rest of the
      backgrounds, one at a time.
- [ ] **[Claude]** Canvas demos as doodads, with a controller-to-mouse adapter for any that
      need mouse input.
- [ ] **[Both]** Add `data-vr` hints to chery-winder pages only where the guessing is wrong
      (push to the chery-winder repo and upload to Dreamhost).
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
