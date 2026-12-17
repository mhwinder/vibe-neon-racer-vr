// VR environments. Each chery-winder background script maps to an environment
// built from scratch in three.js (see PLANNING.md, "VR environments").
//
// Interface: create(scene, { palette }) returns
//   { update(dt, time, pointers, centre), setPalette(colors), dispose() }
// `pointers` is a list of { id, origin, dir, pressed }: each controller ray (or
// the mouse ray on the desktop) in world space, and whether its trigger is
// held, so an environment can react to where you point. `centre` is the
// viewer's head-height centre (the drum's centre).

import { createGradientSky } from './gradient-sky.js';
import { createWarpGrid } from './warp-grid.js';

// Background script name → environment factory.
// To come: 'breeze_bg.js' → Bubble Breeze, 'aqua_bg.js' → Aquarium,
// 'index_bg.js' → Old Index. Until then they use the gradient sky.
const BY_SCRIPT = {
  'animated_bg.js': createWarpGrid,
  'breeze_bg.js': createGradientSky,
  'aqua_bg.js': createGradientSky,
  'index_bg.js': createGradientSky,
};
const DEFAULT = createWarpGrid;

export function environmentFor(script) {
  return BY_SCRIPT[script] || DEFAULT;
}
