# Vibe VR Sandbox

A home for WebXR experiments, made for **Meta Quest 3**. It's a normal website first: the
hub is a page of tiles, each experiment is its own page with its own ENTER VR button, and
everything also runs on a desktop for testing.

**Live:** https://mhwinder.github.io/vibe-vr-sandbox/

## Experiments

| Experiment | What it is | Intro | Play |
|---|---|---|---|
| **Neon Racer** | Seated twin-jet neon racing with a tabletop track editor | [about](neon-racer/about.html) · [README](neon-racer/README.md) | [/neon-racer/](https://mhwinder.github.io/vibe-vr-sandbox/neon-racer/) |
| **Swamp Duck** | Flap your arms to fly over an endless procedural swamp; land on the water, weave through clouds | [about](swamp-duck/about.html) · [README](swamp-duck/README.md) | [/swamp-duck/](https://mhwinder.github.io/vibe-vr-sandbox/swamp-duck/) |
| **chery-winder.com in VR** | The family website as panels around you, inside VR environments built from its backgrounds | [about](chery-winder-vr/about.html) | [/engine/?page=…](https://mhwinder.github.io/vibe-vr-sandbox/engine/?page=%2Fchery-winder.com%2Findex.html) |

## Layout

```
index.html            the hub: a tile per experiment
shared/sandbox.css    tweaks on top of chery-winder.com's CSS for the hub and intro pages
engine/               the VR site engine: /engine/?page=<url> shows any page in VR
engine/templates/     about.html, the starter intro page for new experiments
vendor/three/         three.js r187 (MIT), shared
vendor/pdfjs/         PDF.js 4.10 (Apache-2.0), for PDFs in VR
neon-racer/           Neon Racer: index.html, src/, about.html, docs/, DESIGN.md
swamp-duck/           Swamp Duck: index.html, src/, about.html, docs/, README.md
chery-winder-vr/      chery-winder.com in VR: about.html and docs/ (it runs on engine/)
PLANNING.md           the roadmap: the hub, the VR site engine, chery-winder.com in VR
TODO.md               the running list: chores, bugs, Quest checks, ideas
CLAUDE.md             notes for Claude: how we work, adding an experiment, testing
```

No build step and no installs: plain HTML and ES modules.

## Local development

WebXR only runs on **HTTPS** or **localhost**.

```bash
# from the repo root
python3 -m http.server 8000
```

Open `http://localhost:8000/` for the hub. For a headset over USB, run
`adb reverse tcp:8000 tcp:8000` and open the same URL in the Quest browser; debug it from
`chrome://inspect` on your desktop.

## Deploying

GitHub Pages serves `main` from the repo root. Push, wait about a minute, reload. Pages can
cache for up to 10 minutes, so check the experiment's build stamp.

## Adding an experiment

1. Make a folder, `/<experiment>/`, with its own `index.html` (the experiment itself, with
   its own renderer and ENTER VR button). Use `../vendor/three/three.module.js` in its import
   map if it uses three.js, or bring whatever library it needs.
2. Copy `engine/templates/about.html` to `/<experiment>/about.html` and fill it in. Keep the
   section order and the `data-vr` attributes: the VR hub will read them.
3. Add a tile to the hub's `index.html` linking to that `about.html`.
4. Add a **Back to hub** link (`href="../"`) to the experiment's own page.
5. Add a row to the table above.
