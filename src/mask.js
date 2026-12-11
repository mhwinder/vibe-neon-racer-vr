// Drivable mask: a fine 2D raster of the world saying what's under each spot.
// MID ground is offroad, the track footprint (incl. bridges + tunnels) is
// track, HIGH is a wall, LOW is a drop guarded by an energy barrier.

import { C } from './config.js';
import { LOW, HIGH, HALF, tierAt } from './tiers.js';

export const M_WALL = 0, M_DROP = 1, M_OFF = 2, M_TRACK = 3;

export class DriveMask {
  constructor() {
    this.res = C.MASK_RES;
    this.n = Math.round(C.MAP_SIZE / this.res);
    this.data = new Uint8Array(this.n * this.n);
  }

  build(track, path) {
    const n = this.n, res = this.res, D = this.data;
    // 1. Tiers — sampled with the same rule the terrain mesh uses (smooth or blocky).
    for (let mz = 0; mz < n; mz++) {
      const pz = -HALF + (mz + 0.5) * res;
      for (let mx = 0; mx < n; mx++) {
        const t = tierAt(track.tiers, -HALF + (mx + 0.5) * res, pz);
        D[mz * n + mx] = t === HIGH ? M_WALL : t === LOW ? M_DROP : M_OFF;
      }
    }
    // 2. Stamp the track footprint.
    const S = path.samples, ns = path.n;
    for (let i = 0; i < ns; i++) {
      const a = S[i], b = S[(i + 1) % ns];
      const hwA = a.we / 2, hwB = b.we / 2;
      if (hwA <= 0.01 && hwB <= 0.01) continue;
      const hwMax = Math.max(hwA, hwB);
      const minX = Math.max(0, Math.floor((Math.min(a.x, b.x) - hwMax + HALF) / res));
      const maxX = Math.min(n - 1, Math.ceil((Math.max(a.x, b.x) + hwMax + HALF) / res));
      const minZ = Math.max(0, Math.floor((Math.min(a.z, b.z) - hwMax + HALF) / res));
      const maxZ = Math.min(n - 1, Math.ceil((Math.max(a.z, b.z) + hwMax + HALF) / res));
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1e-9;
      for (let mz = minZ; mz <= maxZ; mz++) {
        const pz = -HALF + (mz + 0.5) * res;
        for (let mx = minX; mx <= maxX; mx++) {
          const px = -HALF + (mx + 0.5) * res;
          let t = ((px - a.x) * dx + (pz - a.z) * dz) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = px - (a.x + dx * t), ez = pz - (a.z + dz * t);
          const hw = hwA + (hwB - hwA) * t;
          if (ex * ex + ez * ez <= hw * hw) D[mz * n + mx] = M_TRACK;
        }
      }
    }
    return this;
  }

  typeAt(x, z) {
    const mx = Math.floor((x + HALF) / this.res), mz = Math.floor((z + HALF) / this.res);
    if (mx < 0 || mz < 0 || mx >= this.n || mz >= this.n) return M_WALL;
    return this.data[mz * this.n + mx];
  }

  drivable(x, z) { return this.typeAt(x, z) >= M_OFF; }
}
