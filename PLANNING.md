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
- Optional `data-vr` hints on the links say how each one opens:
  - `data-vr="engine"`: the link is another page in the engine's format (like
    chery-winder.com). It loads inside the same VR session, so you stay in VR.
  - `data-vr="app"`: the link is a standalone VR app (like Neon Racer). Following it exits
    VR and opens the new page, where you press ENTER VR again. The Quest browser ends the VR
    session when the page changes.
- The hub can borrow the chery-winder look: the same panel style and one of the background
  doodads behind it. That makes the hub and the chery-winder experiment two sites built on
  one engine.
- Each experiment gets a **Back to hub** button. For standalone apps like Neon Racer, this
  is a small addition to its menu.

## Translation layer (the VR site engine)

Reads ordinary web pages live and turns them into a VR scene. Nothing is mirrored or synced:
new photos or links on the site show up in VR automatically.

### Reading chery-winder.com

The site stays on Dreamhost. For the VR app (on github.io) to read it, the site has to allow
other sites to read it. Two options:

1. **Preferred:** add one line to `.htaccess` at the site root on Dreamhost:
   ```
   Header set Access-Control-Allow-Origin "*"
   ```
   The VR app then reads the live site directly.
2. **Fallback:** publish a copy of the site with GitHub Pages from the chery-winder repo.
   Pages already allows other sites to read it.

The chery-winder GitHub repo is useful either way, because it lets Claude read the source
and the page template while building the engine.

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

- Rename the repo in GitHub's Settings. The current name is `vibe-neon-racer-vr`; the new
  name is not decided yet (ideas: `vibe-vr-lab`, `webvr-experiments`).
- GitHub forwards the old *repo* URL, but **not** the GitHub Pages URL.
  `mhwinder.github.io/vibe-neon-racer-vr/` will stop working, so update the Quest bookmark.
- Check that Pages is still deploying from `main` / root.

## Manual steps (the user's side)

1. Create the chery-winder repo on GitHub and push the site source. Make it public if the
   GitHub Pages fallback is used.
2. Add the `.htaccess` header on Dreamhost, or turn on Pages for the chery-winder repo.
3. Rename this repo and update the Quest bookmark.
4. Test on the Quest: each experiment, the link exits, and PDF behaviour.

Claude can do the rest in code: restructure the folders, build the hub and engine, build the
chery-winder doodads, add the PDF viewer and update the README.

## Suggested order

1. Restructure: move Neon Racer into `/neon-racer/` and put a plain 2D link page at the root.
   Shippable on its own.
2. Build the engine: VR entry, reading pages, text panels, link buttons, image walls.
3. Make the hub in VR: the root `index.html` read by the engine.
4. Build the chery-winder experiment: point the engine at the live site and add page-type
   handling.
5. Build the doodads: wrap the dynamic backgrounds and canvas demos one at a time.
6. Extras: PDF viewer, resuming your spot after an exit, more `data-vr` hints.

## Open questions

- What should the repo be renamed to?
- Can the Dreamhost `.htaccess` header be added, or should the GitHub Pages copy be used?
- Which background or demo should be the first doodad?
- Should the hub lobby have its own background doodad, or reuse one from chery-winder.com?
