// VR environments. Each chery-winder background script maps to an environment
// built from scratch in three.js (see PLANNING.md, "VR environments").
//
// Interface: create(scene, { palette }) returns
//   { update(dt, time, pointers), setPalette(colors), dispose() }
// `pointers` is a list of { point: Vector3 } controller-ray hits on the scene,
// so an environment can react to where you point.

import { createGradientSky } from './gradient-sky.js';

// Background script name → environment factory. Warp Grid (Phase 5) will take
// over 'animated_bg.js' and the default.
const BY_SCRIPT = {
  'animated_bg.js': createGradientSky,
};
const DEFAULT = createGradientSky;

export function environmentFor(script) {
  return BY_SCRIPT[script] || DEFAULT;
}
