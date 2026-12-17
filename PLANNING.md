# Planning: from Neon Racer to a WebXR experiment hub

Status: Phases 1–6 built and merged: the hub, the VR site engine, all four environments,
chery-winder.com in VR, PDFs in VR and controller layouts for the demos. What's left is in
[TODO.md](TODO.md). Next: Phase 7, the next experiment.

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
  floating panels inside a **VR environment** built for whichever background the page uses.
- The VR hub and chery-winder.com in VR are **one app**: the same page-reading engine.

## Proposed layout

```
/index.html          ← the hub: a normal page of tiles, plus an ENTER VR button
/engine/             ← the VR site engine: page reader, panels, link buttons
/engine/environments/ ← one VR environment per chery-winder background (e.g. animated-bg.js)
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
  lobby: an intro panel, a card for each experiment, inside the **"Warp Grid" dome** (the VR
  version of `animated_bg`).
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
  the same kinds of things (text panels, image tiles, environments), so it has one clean-up
  path to get right. Panels are unloaded when you leave a page; the environment is only torn
  down when the next page uses a different background. Worth a memory check on the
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
the browser treats them as one site. The engine can `fetch()` any page with no CORS setup.

Why Pages rather than reading the public repo's raw files (`raw.githubusercontent.com`):
raw files can be fetched as text and images, but they're served as plain text, so the
browser refuses to *run* JavaScript from them, so the demos couldn't be opened from there.
Raw is also not meant as a website host. Pages serves everything with the right file types.

(Alternative not taken: one `.htaccess` line on Dreamhost,
`Header set Access-Control-Allow-Origin "*"`, would let the VR app read the live site
directly.)

### How each kind of content is handled

| Site content | In VR |
|---|---|
| Standard pages (text, photo grids) | Text panels plus a wall or carousel of image tiles. The consistent page format keeps the parser simple. Images are already web sized, but the engine only loads the tiles you can see. |
| Link-list pages | A column of buttons with an icon picked from the URL (YouTube, GitHub, PDF, internal page). Internal links load the page into the scene without leaving VR. |
| Canvas demo pages | **Shown on one panel in front of you, keeping the environment of the page you came from.** The page runs in a hidden iframe built from its own HTML; the engine drives its animation frames (so it keeps running inside an immersive session) and shows its biggest `<canvas>` as a live texture. The controller ray on the panel becomes mouse events at that spot; each demo has its own controller layout (`engine/src/controls.js`, shown on a Controls card); by default sticks become arrow keys and A/X becomes Space. Pages with no canvas (made of page elements) offer **Open in browser**. |
| Dynamic backgrounds | **Replaced, not copied.** The engine looks at which background script the page loads (e.g. `javascript/animated_bg.js`) and builds its own native three.js VR environment inspired by it. See "VR environments" below. |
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

| File | Used by | Draws with | Input | VR environment |
|---|---|---|---|---|
| `javascript/animated_bg.js` | every main page | **DOM divs**: a checkerboard of 100px boxes morphing square↔circle | mouse (boxes brighten near the cursor) | **Warp Grid** (first). Mouse glow → controller ray hit point. |
| `javascript/breeze_bg.js` | `404.html` | **DOM divs**: bubbles drifting across | none | Bubble Breeze (next). |
| `javascript/bouncing_box.js` | its demo page | **DOM div**: one violet box | none | Skip. |
| `javascript/canvas/index_bg.js` | its demo page (old mhwinder.com background) | canvas 2D: purple gradient with a wave of dark tiles | none | **Old Index**. |
| `javascript/canvas/aqua_bg.js` (+ `fish.js`, `bubble.js`) | its demo page | canvas 2D: fish and bubbles | none | **Aquarium**. |
| `javascript/animated_bg_original.js` | nothing on the main site | DOM divs | mouse | Older copy; ignore. |

**Bugs found in `animated_bg.js`:** the script runs `init()` as soon as it loads, before
`<body>` exists, so every page logs `Cannot read properties of null (reading 'appendChild')`.
`onload` then calls `init()` again, which works. And every window resize calls `init()` once
more, adding another `mousemove` listener and another `requestAnimationFrame` loop that never
stops, so the page gets slower each time it's resized. Each loop also calls
`getBoundingClientRect()` on every box every frame. Worth fixing before porting it.

**Canvas demos** (`javascript_index.html` lists them all)

| Demo | Draws with | Input | In VR |
|---|---|---|---|
| `canvas/dot_cluster.html` | canvas 2D, fixed 800×480, `setInterval` | none | Panel. Tested. |
| `canvas/lightening.html`, `lightening_deluxe.html` | canvas 2D, 800×480, `setInterval` | none | Panel. |
| `canvas/uconn/he_cone_animation.html` | canvas 2D, 800×480 | none | Panel. |
| `canvas/uconn/trajectory.html` | canvas 2D, 800×480 | form inputs + Compute button | Panel, but the form isn't shown: use Open in browser. |
| `canvas/html_platformer/platformer.html` | canvas 2D | keyboard (arrows to move, Q/W/A/S/D to shoot) | Panel. Stick moves (tested on desktop: keys reach it); shooting keys aren't mapped to buttons yet. |
| `canvas/maze_of_apocrypha/maze.html` | canvas 2D (`testing/` has an old three.js 3D view) | keyboard | Panel (stick → arrows). Also the seed for a "Maze" experiment. |
| `vibes/first.html` | p5.js canvas, loaded from cdnjs | none | Panel. |
| `vibes/warped_paragraph.html` | **DOM text** | mouse/touch | No canvas: offers Open in browser. Could be remade in VR as its own thing. |
| `vibes/vibes_racer.html` | three.js r160 from unpkg | keyboard (A/D) | Panel, if its WebGL canvas copies into a texture; check on the headset. |
| `bouncing_box.html`, `breeze_bg.html`, `animated_bg.html` | DOM divs | — | The backgrounds above on a blank page. |

None of the original background code runs in VR: each background gets a VR environment
rebuilt from scratch (below), so it doesn't matter that most are made of divs.

### VR environments

**Decision:** the engine never shows the original background as a flat picture. Each
chery-winder background script maps to a custom VR environment, written from scratch in
three.js, that keeps the original's idea and goes big with it.

- **How the engine picks one:** while reading a page it notes the background `<script src>`
  (`javascript/animated_bg.js`, `javascript/breeze_bg.js`, …) and the `<body>` gradient
  from its inline style. A lookup table in `/engine/environments/` maps script name →
  environment module; the gradient colours are passed in as the environment's palette. An
  unknown or missing background gets the default environment (Warp Grid).
- **One environment interface:** `create(scene, {palette})`, `update(dt, time, pointers)`,
  `setPalette(colors)` and `dispose()`. `pointers` carries controller ray hits so
  environments can react the way the originals react to the mouse.
- **Smooth page changes:** moving between two pages with the same background keeps the
  environment and just blends its palette, the way Neon Racer blends island palettes.
- **Performance budget on the Quest:** one draw call for the main effect (instanced meshes
  and shaders), a steady 72 fps, nothing allocated per frame.

**First environment: Warp Grid** (from `animated_bg.js`, as seen on `javascript_index.html`)

- The original: a checkerboard of 100px white-bordered boxes that each morph square → circle
  → square on a staggered timer, over the red-orange → purple gradient
  (`#FF4444` → `#7733ff`, "to top right"). The checkerboard's hidden boxes fade in near the
  mouse, and the visible ones brighten.
- In VR: a dome around the viewer, tiled with those panels. Each panel morphs square ↔
  circle in a wave travelling across the dome, done in one instanced mesh with a
  rounded-rectangle shader (corner radius is a per-instance value). The sky behind it is the
  page's gradient. Where a controller ray hits the dome, the hidden half of the checkerboard
  glows in and the visible panels brighten, with the effect lingering briefly behind the
  ray. Room to go further once the basics work: panels pushing in or out near the ray, the
  wave speeding up on a trigger pull, subtle parallax with a second, farther layer.
- It's also the default environment, used behind the VR hub and on any page without a
  known background.

**The four environments** (decided). Warp Grid first, then the others one at a time:

| Environment | From | Used by | Idea |
|---|---|---|---|
| **Warp Grid** | `javascript/animated_bg.js` | every main chery-winder page, the sandbox hub and about pages, and the default | Dome of panels morphing square ↔ circle, glowing where you point (above). |
| **Bubble Breeze** | `javascript/breeze_bg.js` | `404.html` | Bubbles of all sizes drifting past and around you on a breeze that sways, fading in and out at the edges of the space like the original fades at the window edges. |
| **Aquarium** | `javascript/canvas/aqua_bg.js` | its demo page | You're inside the tank: the blue gradient as water, fish swimming around you at different depths, bubbles rising from below. |
| **Old Index** | `javascript/canvas/index_bg.js` | `archive/mhwinder_2023_index.html`, `archive/about_2021.html`, `about_2023.html` | The old mhwinder.com background: the purple-to-plum gradient behind a field of dark tiles shifting in a diagonal wave, as a floor and walls of tiles around you. |

`bouncing_box.js` has no environment of its own and gets the default.

**Background demo pages switch the environment.** Opening one of the backgrounds' own demo
pages in VR (`animated_bg.html`, `breeze_bg.html`, `canvas/aqua_bg.html`,
`canvas/index_bg.html`) changes the environment to that background, rather than showing the
flat original on a panel.

### The flat background for the experiments' 2D pages

The same `animated_bg` with the `javascript_index.html` gradient (red-orange → purple) is
the background for the flat pages of every experiment: the hub and each `about.html`. They
load `animated_bg.js` and `site_style.css` from the chery-winder.com Pages copy, so the VR
engine picks Warp Grid for them automatically. Because every experiment page will run it,
**fix `animated_bg.js` first** (the load error and the loops that stack up on resize).

### Drum layout

Each content page becomes a **drum**: a horizontal strip wrapped around you at 2.5 m, read left
to right where the 2D site reads top to bottom.

- **Hero** (the first big picture) sits **left of centre**.
- **Centre, in front of you:** the title, then the text in columns (about 0.95 m wide, a new
  column when one gets too tall), then the link icons, family pictures or experiment tiles
  in a row. On the home page the four family pictures are treated like link icons and stay
  centred. Link-list pages get a column of buttons per section.
- **Pictures** carry on to the **right, two tall**, as far as they need to, curving round
  the drum.
- **Turning the drum:** thumbstick left/right, or grip and drag with either hand; on the
  desktop, drag or scroll. It stops when the hero or the last picture is in front of you.
  Panels fade out as they go behind you; pictures load as they come round.
- **Link previews:** each card or icon that leads to another page has a simplified preview
  of that page floating far away above it: the destination's gradient, its hero picture,
  its title and a ghost of its layout. Picking the link (or the preview) fades the current
  page out and flies the preview in, then the new page fades in around you.
- **Canvas pages** (demos) go on one panel in front of you, with BACK and Open in browser
  under it, and keep the environment of the page you came from.
- **BACK** sits low in front of you (B / Y, or Esc on the desktop). The URL's `?page=`
  always holds the current page, so leaving VR for a link and coming back resumes there.

### Optional `data-vr` hints

If guessing from the HTML gets unreliable, add attributes such as `data-vr="gallery"` or
`data-vr="text"` to a few elements on the site. Visitors never see them, and the engine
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

This step-by-step list is nearly done and will be retired. Ongoing chores, bugs, Quest
checks and ideas live in **[TODO.md](TODO.md)**.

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
- [x] **[You]** Click around the Pages copy on the Quest browser once, to make sure it looks
      right there.
- [x] **[Both]** Choose the first background for VR: `animated_bg`, as Warp Grid (see
      "VR environments").
- [x] *Optional:* A GitHub Action that uploads the site to Dreamhost: moved to TODO.md.

### Phase 2: Turn this repo into vibe-vr-sandbox

- [x] **[You]** Rename the repo to `vibe-vr-sandbox` (Settings → General). If the name is
      taken, pick another and update this file.
- [x] **[You]** Check Pages still deploys from `main` / root, and replace the Quest bookmark
      with `https://mhwinder.github.io/vibe-vr-sandbox/neon-racer/` once Phase 2 is merged.
- [x] **[Claude]** Move Neon Racer into `/neon-racer/`: `index.html`, `src/`, `DESIGN.md`
      and the screenshots in `docs/`. Keep `vendor/three/` at the root.
- [x] **[Claude]** Change Neon Racer's import map to `../vendor/three/three.module.js`, add a
      **Back to hub** link to its entry page and bump `BUILD` in `src/config.js`.
- [x] **[Claude]** Write the `about.html` template in `/engine/templates/` and Neon Racer's
      `/neon-racer/about.html` from it, using the screenshots and the README's controls.
      Styled in Phase 3.
- [x] **[Claude]** Build the 2D hub at `/index.html`: intro text and tiles linking to each
      `about.html`. Plain styling for now. Neon Racer is the only tile; add a "coming soon"
      tile for chery-winder.com in VR.
- [x] **[Claude]** Rewrite the root `README.md` for the sandbox: what it is, the experiment
      list, local dev, and how to add an experiment. Move Neon Racer's README to
      `/neon-racer/README.md`.
- [x] **[You]** Test on desktop and on the Quest: hub → intro → Launch → Neon Racer plays,
      Back to hub works, and **your saved tracks are still there**.
- [x] **[You]** Merge to `main`.

### Phase 3: chery-winder look for the 2D hub

- [x] **[Claude]** Fix `animated_bg.js` in the chery-winder.com repo: don't run `init()`
      before `<body>` exists, and make `init()` safe to call again (one `mousemove` listener,
      one animation loop, rebuild the grid on resize). The Dreamhost upload is in TODO.md.
- [x] **[Claude]** Link the hub to chery-winder's CSS straight from its Pages site (no
      copy), then add hub-specific tweaks in a small local stylesheet.
- [x] **[Claude]** Run `animated_bg.js` behind the hub, loaded from the chery-winder Pages
      site, with the `javascript_index.html` gradient (`#FF4444` → `#7733ff`).
- [x] **[Claude]** Make the `about.html` template and Neon Racer's `about.html` use the same
      styling and background. They use chery-winder's own classes (`body_div`, `my_text`),
      plus sandbox-only ones (`xp_tile`, `launch`, `gallery`) in `/shared/sandbox.css`.
- [x] **[You]** Check it on desktop, phone and the Quest browser in 2D. Merge.

### Phase 4: The VR site engine

Built in `/engine/` (`index.html` plus `src/`): open `/engine/?page=<url>`, then ENTER VR or
EXPLORE ON DESKTOP. Tested on the desktop and in an emulated Quest 3 (Meta's IWER runtime):
pointing and the trigger, the thumbstick, grip-drag, B to go back, link previews, the zoom-in
transition and canvas panels with keyboard input.

- [x] **[Claude]** Shared basics: renderer, ENTER VR, controller laser pointers with trigger
      to click, fade to black, and a desktop mode (drag/scroll the drum, right-drag to look,
      click, Esc for back).
- [x] **[Claude]** Panels (`src/panels.js`): text columns, titles, pictures that load as they
      come round, link icons, photo cards, buttons and link previews, all canvas-drawn in
      chery-winder's translucent-white style.
- [x] **[Claude]** Page reader (`src/reader.js`): chery-winder's classes and the sandbox's
      `data-vr` hints; sorts pages into content, canvas (app) and open-in-browser.
- [x] **[Claude]** Drum layout (`src/layout.js`), as described under "Drum layout".
- [x] **[Claude]** Navigation: fade and preview zoom, back history (kept for the browser tab,
      so it survives a trip out to YouTube), unloading on page change, environment swap or
      palette blend by background.
- [x] **[Claude]** Canvas pages on a panel (`src/apphost.js`).
- [x] **[Claude]** Leaving VR: launch links and other sites end the session, then open.
      (PDFs now stay in VR: Phase 6.)
- [x] **[Claude]** Placeholder environment (`src/environments/`): the page's gradient as a sky
      dome with floor rings, behind the interface Warp Grid will use. (Retired once all four
      environments were built.)
- [x] **[You]** Test on the Quest: readability at 2.5 m, pointer feel, drum turning speed,
      loading speed, previews, a few canvas demos.
- [x] **[Claude]** Tune from your notes. Looks great.

### Phase 5: The VR hub

- [x] **[Claude]** The **ENTER VR** button on the 2D hub, under the tagline. It opens the
      engine on the hub (`engine/`, whose default page is `index.html`), where its own ENTER
      VR starts the session: the headset only starts VR from a tap on the page that runs it,
      so it's two taps.
- [x] **[Claude]** Card → that experiment's `about.html` in VR → **Launch** exits VR and
      opens the experiment. (Built into the engine in Phase 4.)
- [x] **[Claude]** The environment system: the lookup from background script → environment,
      the shared interface (`create` / `update(dt, time, pointers, centre)` / `setPalette` /
      `dispose`), palette from the page's gradient, and palette blending. Pointers are the
      controller rays (or the mouse ray) and whether each trigger is held.
- [x] **[Claude]** **Warp Grid** (`engine/src/environments/warp-grid.js`): about 700 panels,
      1.73 m each (after your first Quest look: a third as many, three times the size), on a 17 m dome from 48° below the horizon to 72° above, one instanced draw call. Each
      panel's white border morphs square ↔ circle on the original's timer (n × 10° + 30°/s),
      the hidden half of the checkerboard glows in where you point and the rest brightens,
      glowing panels lean up to 1.6 m towards you, the glow trails behind the ray for about
      0.6 s, and holding a trigger speeds the wave up 3.5×. The page gradient is the sky.
      It's the default too, so the VR lobby and about pages already use it.
- [x] **[You]** First Quest look at Warp Grid: distance and glow are right; panels changed to
      a third as many at three times the area (`CELL` 1 → 1.73 m, `STEP` 1.2 → 2.08 m, glow
      radius 3.3 → 4.5 m so it still covers about two panels).
- [x] **[Claude]** Specular sheen on the panels' bevelled rims (the faces stay clear: no fill
      glow, after your second Quest look). One light circles the dome about once a minute; another rides
      2 m out along your ray (brighter with the trigger held), so panels glint where you point.
- [x] **[You]** Check the new panel size on the Quest: good.
- [x] *The full-loop Quest test (hub → card → intro → Launch → Neon Racer → back): moved to
      TODO.md.*

### Phase 6: chery-winder.com in VR

- [x] **[Claude]** `chery-winder-vr/about.html` and its hub tile. Launch opens
      `/engine/?page=/chery-winder.com/index.html`; from inside VR (hub → card → intro →
      Launch) it stays in VR and goes straight to the site, with BACK returning to the intro.
- [x] **[Claude]** Each page type from the Phase 1 survey: home, person pages (bio, link
      tiles, photo grid) and the two link-list pages (built in Phase 4). The old college
      pages open in the browser.
- [x] **[Claude]** **PDFs in VR** (`engine/src/pdfview.js`, PDF.js vendored in
      `vendor/pdfjs/`): downloading a resume threw you out of VR into the Quest UI, so PDFs on
      the site now open in VR. Each page is a panel on the drum (1.25 m tall, side by side,
      keeping the environment you came from); pick a page to pull it in to 1.3 m to read it,
      pick it again to send it back. Links to PDFs get a page-shaped preview.
- [x] **[You]** Warp Grid picks up each page's gradient, and the transition between them is nice.
- [x] **[Claude]** **Bubble Breeze** (`engine/src/environments/bubble-breeze.js`): 520
      white-ringed bubbles (0.175–0.525 m, the original's 10–30 px with its 5 px border) in
      the space from 3.6 m to 24 m around you. They ride a breeze that sways in strength on
      the original's timer, big ones faster, with the breeze's heading slowly turning so they
      circle you; they fade at the edges of the space and near you, and wrap back in
      upwind. Hold a trigger to blow a gust along your ray.
- [x] **[You]** Bubble Breeze on the Quest: delightful. Bubbles halved in size (0.35–1.05 m →
      0.175–0.525 m) with the same count and speed.
- [x] **[Claude]** **Aquarium** (`engine/src/environments/aquarium.js`): you're inside the
      tank, its water the original's gradient (#33beFF above, #7777FF below, darker deep
      down) with faint light shafts from the surface. 16 fish in the original's three
      colours and sizes (a scale-1 fish is 1.6 m), each built like the original from a
      triangle head, 8 vertebra blocks (65–95 px tall) and a trapezoid tail, each part bobbing
      up and down 10 px like the original, 0.5 rad behind the one before, at 3° a frame. They swim straight passes
      past and around you at different depths, 2.9–6.6 m away, and turn back at the far
      walls. 220 translucent bubbles rise from below with a little jitter. Point and pull
      the trigger at a fish to startle it (it darts off, wiggling hard); hold the trigger to
      blow bubbles from your hand.
- [x] **[You]** Aquarium on the Quest: looks cool. The fish now bob up and down like the
      original (they wiggled sideways, with a flappy tail) at the original's amplitude.
- [x] **[Claude]** **Old Index** (`engine/src/environments/old-index.js`): a round room of
      the original's tiles (1 m, the original's 80 px with its 5 px gaps): a floor at your real
      floor height and a 13 m wall 16 m out, open to the gradient sky (#330066 above, #660033
      below). The original's diagonal wave (darkness = 1 − clamp(sin((i + j)·0.5 − t)), 60°/s)
      runs across the floor and spirals up the wall; dark tiles stand 12 cm proud. The tiles
      are glossy bevelled glass: where you point, a light from your hand puts a sheen on them
      (glare across the face, glints on the bevel); pull the trigger to send a ring of sheen
      rippling out from that spot.
- [x] **[Claude]** The archive's 2021–2023 mhwinder.com pages (`mhwinder_2023_index.html`,
      `about_2021.html`, `about_2023.html`) have no `.body_div`: the reader now reads a page
      with a known background and links or paragraphs straight from `<body>`, with `a.tile`
      links as icons, the first picture as the hero and the rest as the gallery. They show in
      Old Index. Pages without a known background (the maze, the lab timer) stay canvas panels.
- [x] **[You]** Old Index on the Quest: cool. Pointing now adds a sheen instead of clearing
      the tiles.
- [x] **[Claude]** Background demo pages (`animated_bg.html`, `breeze_bg.html`, and later
      `canvas/aqua_bg.html`, `canvas/index_bg.html`) switch the environment instead of
      opening a panel, with the page title, BACK and "The original" (opens in the browser).
- [x] **[Claude]** Links and pictures pointing at www.chery-winder.com (the 404 page's)
      are read from the Pages copy, so they stay in VR and the pictures load.
- [x] **[Claude]** Controller layouts per demo (`engine/src/controls.js`), shown on a
      Controls card to the right of the panel. B / Y is always Back, and pointing at an
      on-screen button (BACK, Open in browser) the trigger or A / X presses it.
      Platformer: stick arrows, right trigger A (basic), A S (wiggle), X D (arc), left
      trigger Q (multi), grip W (orbit). Maze: left stick WASD, right stick turns. Vibes
      Racer: stick A / D, A / X or trigger starts. Trajectory: trigger presses Compute (the
      starting values can only be typed in the browser). Bouncing box, dot cluster, the
      lightning pair, the UConn cone and first.html: nothing to control. Any other demo:
      stick arrows, A / X Space, trigger clicks.
- [x] *Trying the demos with the new layouts, `data-vr` hints and the memory check: moved to
      TODO.md.*

### Phase 7: Start a new experiment

- [ ] **[Both]** Choose one from "Neat VR ideas". Suggested first: **Infinite Neon Racer**,
      because it reuses Neon Racer's track, spline and palette code; or the **swamp
      flyover** once you've dropped in the swamp demo zip.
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
- Backgrounds aren't copied into VR. The engine sees which background script a page loads
  and swaps in a custom VR environment inspired by it. First one: **Warp Grid**, from
  `animated_bg.js`.
- The flat pages of every experiment (hub, `about.html`) use `animated_bg` with the
  `javascript_index.html` gradient.
- Content pages are drums read left to right: hero left, text and links centred, pictures
  two tall to the right. Links show far-off previews of where they go.
- Canvas pages show on one panel in front of you and keep the previous environment.
- Four VR environments: Warp Grid, Bubble Breeze, Aquarium and Old Index.
- The old college website (`archive/undergrad/`, including the UNH Wildlife Society site)
  opens in the normal Quest browser rather than being rebuilt in VR: its links stay on the
  Archive page, marked "Opens in the browser". The `SKIP` list in `engine/src/reader.js`.
- Normal website first: 2D hub of tiles, each experiment on its own page. ENTER VR on the
  hub is a secondary feature that opens the VR hub → chery-winder.com engine.
- VR carries across pages only within the engine (hub ↔ chery-winder). No shared renderer
  across experiments.
- Each experiment has a standard `about.html` intro page. In VR, the first click on a card
  shows the intro; the second (Launch) opens the experiment.
- The hub reuses chery-winder.com's backgrounds and CSS/JS styling.

## Open questions

- **Pages shown as they are, on a panel.** A quick test copied pages into a picture with the
  html2canvas library (about 200 KB, vendored, no CDN). The old mhwinder.com home page came
  out almost identical, live canvas background included. On Mike's page the only miss was
  the page's background gradient. Each copy took 90–230 ms on a desktop, so expect roughly
  0.5–1 s on the Quest: fine for a still page that re-copies after you scroll or click,
  not for live animation. Clicks would reach the real page underneath the same way the
  canvas panel does now. Good for the archive pages and pages built from page elements
  (like the warped-text demo); about a day's work. Not started.

- The swamp demo is a zip in an earlier Claude chat; you'll drop it in when the flyover
  experiment starts.

## Neat VR ideas

Future experiments for the sandbox. Each would be its own self-contained page.

- **Infinite Neon Racer.** An endless version of Neon Racer: track generated ahead of you
  and dropped behind, with difficulty and speed ramping up. It reuses the spline, track and
  palette code and the island colour blending.
- **Procedural terrain flyover.** Fly over endless generated terrain, based on the swamp
  demo (a zip from an earlier Claude chat; you'll add it to the repo when we start this). Terrain built in chunks around the player, with fog to hide
  the edge. Could borrow Neon Racer's jet/hover flight controls.
- **Something really kinetic.** Arm-swing locomotion in the style of games like Gorilla
  Tag: push off the ground and walls with your hands to run and climb. Add shooting or
  throwing, such as hurling glowing objects at targets. Physics and hand velocity matter
  most here.
- **Maze of apocrypha!** A maze to explore. Details to be worked out. There's an early web
  port on chery-winder.com (`javascript/canvas/maze_of_apocrypha/`: 2D canvas with keyboard
  controls, plus a `testing/` copy with an old three.js 3D view) to borrow level generation
  from.
