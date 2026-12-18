# TODO

The running list for the sandbox: chores, bugs, things to check on the Quest, and ideas.
It outlives the step-by-step list in [PLANNING.md](PLANNING.md), which is being retired.
Tick things off or delete them when they're done.

Tags: **[You]** needs you (Dreamhost, the headset, GitHub settings). **[Claude]** is code work.

## Chores

- [ ] **[You]** Upload the fixed `javascript/animated_bg.js` from the chery-winder.com repo to
      Dreamhost, so the live site gets the fix too (it throws an `appendChild` error on load
      and stacks animation loops on resize; the Pages copy already has the fix).
- [ ] *Optional:* **[Claude]** A GitHub Action in the chery-winder.com repo that uploads the
      site to Dreamhost on every push, so the repo is the one place you edit and chores like
      the one above go away. Needs the Dreamhost SFTP details stored as GitHub secrets **[You]**.

## Bugs

- [ ] **Black screen after switching pages** (maybe after hitting back); a page reload fixed it.
      Likely cause, fixed on 2026-12-17: leaving VR (a Launch, another site, a download) fades
      to black, ends the session and changes the page address, and nothing faded back in. If
      you came back to the engine (the browser restores the page as you left it) or the link
      didn't leave the page (a download), the screen stayed black. Now the fade lifts when the
      page is shown again, 1.5 s after an exit that didn't leave, and whenever VR starts; and
      a page that fails to show reports the error instead of leaving everything faded out.
      **[You]** Watch for it on the Quest. If it happens again, note the last two or three
      things you did (which page, which button) and whether the scene or only the panels went black.

## Check on the Quest

- [ ] **[You]** Swamp Duck, first flight. Things to judge by feel (all the numbers are in
      `swamp-duck/src/config.js`, `FLY`):
      - Flapping (v0.2 made it about twice as strong): does a normal flap register, and is it
        now too easy or still too tiring to stay up? Stats (Y) show `flap` for the last stroke;
        a trigger stroke is 2.4. Dials: `armGain`, `flapMin`, `flapThrust`.
      - Far reeds (v0.2): half the bushes, cattails and lilies now draw out to 300 m. Do
        distant shores look better, and does the frame rate hold? (`DETAIL_FAR` in config.)
      - Turning by lowering a wing (`turnRate`), climbing and diving by tilting your wrists
        (`pitchMax`; the wings on screen tilt with your wrists). Is wrist tilt the right pitch
        control, or would hand height or head pitch be better?
      - Landing, floating, paddling (right stick) and taking off again from the water.
      - Comfort: the edge-of-view vignette while turning (`COMFORT.vignette`, 0 turns it off).
      - Frame rate: Y shows the stats. If it drops below 72, try `?q=low` and/or `?fb=0.8` on
        the URL and say which helped.
      - Flying into a cloud (it whites out) and brushing through treetops (slows you, rumbles).

- [ ] **[You]** The full loop: hub → ENTER VR → card → intro → Launch → Neon Racer → back.
- [ ] **[You]** The resumes in VR (Mike's, Steph's and the 2023 one): readable when pulled in?
- [ ] **[You]** Bubble Breeze with the smaller bubbles, the Aquarium's bobbing fish, Old Index's sheen.
- [ ] **[You]** The canvas demos with their controller layouts (the Controls card beside each
      panel). Vibes Racer especially: it loads three.js from unpkg.com, which couldn't be
      tested here.
- [ ] **[You]** Memory: browse 20+ pages back and forth and watch for slowdown.
- [ ] **[You]** Frame rate in each environment.

## Later

- [ ] **[Both]** `data-vr` hints on chery-winder pages, only where the engine's guessing is
      wrong (push to the chery-winder.com repo and upload to Dreamhost).
- [ ] **[Claude]** Pages shown as they are, on a panel, with html2canvas (see "Open
      questions" in PLANNING.md): for the archive pages and the page-element demos like
      warped_paragraph. About a day's work.
- [ ] **[Claude]** Swamp Duck ideas, once flight feels right: land on watchtower roofs;
      other birds and frogs, fish jumping, dragonflies; sounds of the swamp (frogs, insects);
      time of day; a duck's reflection under you in VR; back into other biomes (Regions had
      city, farm and highlands).
- [ ] **[Claude]** Typing into a demo's text boxes from VR (trajectory.html's starting values).
