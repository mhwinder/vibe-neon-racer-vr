// Controller layouts for canvas demos on the VR panel.
//
// A demo listens for keys; these turn the Quest controllers into those keys,
// per demo. Every layout keeps the same two rules so nothing is a surprise:
//   - B / Y is always BACK.
//   - Point at an on-screen button (BACK, Open in browser) and the trigger or
//     A / X presses it, whatever the layout says those do in the demo.
// The trigger is a mouse click on the panel unless the layout gives it a key.
//
// Each hand: stick → a set of direction keys, trigger / a (A or X) / grip → a key.
// The legend lists what each does; it's shown next to the panel.

const ARROWS = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };
const WASD = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS' };
const TURN = { left: 'ArrowLeft', right: 'ArrowRight' };
const STEER = { left: 'KeyA', right: 'KeyD' };

const DEFAULT = {
  hands: { left: { stick: ARROWS, a: 'Space' }, right: { stick: ARROWS, a: 'Space' } },
  legend: [['Thumbstick', 'Arrow keys'], ['A / X', 'Space'], ['Trigger', 'Click on the panel']],
};

const LAYOUTS = [
  {
    match: /html_platformer\/platformer\.html$/,
    hands: {
      left: { stick: ARROWS, trigger: 'KeyQ', a: 'KeyD', grip: 'KeyW' },
      right: { stick: ARROWS, trigger: 'KeyA', a: 'KeyS', grip: 'KeyW' },
    },
    legend: [
      ['Thumbstick', 'Run, jump, jet (arrows)'],
      ['Right trigger', 'Basic shot (A)'],
      ['A', 'Wiggle shot (S)'],
      ['X', 'Arc shot (D)'],
      ['Left trigger', 'Multi shot (Q)'],
      ['Grip', 'Orbit shot (W)'],
    ],
  },
  {
    match: /maze_of_apocrypha\/(testing\/)?maze\.html$/,
    hands: { left: { stick: WASD }, right: { stick: TURN } },
    legend: [['Left stick', 'Walk and strafe (WASD)'], ['Right stick', 'Turn (← →)']],
  },
  {
    match: /vibes\/vibes_racer\.html$/,
    hands: { left: { stick: STEER, a: 'Space' }, right: { stick: STEER, a: 'Space', trigger: 'Space' } },
    legend: [['Thumbstick', 'Steer (A / D)'], ['A / X or trigger', 'Start / restart']],
  },
  {
    match: /uconn\/trajectory\.html$/,
    hands: { left: {}, right: {} },
    legend: [['Trigger', 'Press Compute'], ['', 'The starting values can only be typed in the browser']],
  },
  {
    // Nothing to control: just watch.
    match: /(dot_cluster|lightening|lightening_deluxe|he_cone_animation|vibes\/first|bouncing_box)\.html$/,
    hands: { left: {}, right: {} },
    legend: [['', 'Nothing to control: just watch']],
  },
];

/** The controller layout for a demo page's URL. */
export function layoutFor(url) {
  const path = (() => { try { return new URL(url).pathname; } catch (e) { return String(url || ''); } })();
  return LAYOUTS.find((l) => l.match.test(path)) || DEFAULT;
}

/** The legend rows, with BACK always last. */
export function legendRows(layout) {
  return [...layout.legend, ['B / Y', 'Back']];
}
