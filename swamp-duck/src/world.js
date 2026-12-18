// The endless swamp: chunks around the duck, built by workers, drawn from shared pools.
//
// Each loaded chunk keeps its instance arrays. Every few frames we work out what each chunk
// should show from its nearest point to the duck:
//   - trees as blobs when near, as billboards when far (they're 80 triangles vs 2);
//   - reeds, cattails and lilies near, and half of them out to twice as far (both halves
//     shrink away in the shader, so no pop);
//   - snags and towers always.
// Changes are applied nearest-first, a few per frame, so a fast dive doesn't stall a frame.
import * as THREE from 'three';
import { CHUNK, VIEW, TREE_MESH_DIST, DETAIL_DIST, DETAIL_FAR, DETAIL_FADE, CLOUD_CELL, CLOUD_VIEW, MAX_CHUNK_OPS, SWAMP } from './config.js';
import { INST, KINDS, DETAIL_KINDS, createSwampGen } from './swampgen.js';
import { makeGeoms } from './geoms.js';
import { makeKindMaterials } from './materials.js';
import { InstancePool } from './pools.js';
import { hashU, mulberry32, makePerlin, smoothstep, clamp } from './noise.js';

const FAR = [VIEW * 0.72, VIEW];
const DFADE = [DETAIL_DIST - DETAIL_FADE, DETAIL_DIST];
const DFADE_FAR = [DETAIL_FAR - DETAIL_FADE * 1.5, DETAIL_FAR];

export class World {
  constructor(scene, seed = SWAMP.seed) {
    this.scene = scene;
    this.seed = seed;
    this.geoms = makeGeoms();
    this.drift = { value: new THREE.Vector2() };
    const G = this.geoms;
    const P = (name, geo, o, B, n, mirror = true) => {
      const m = makeKindMaterials(o);
      const pool = new InstancePool(name, geo, { upright: m.upright, mirror: mirror ? m.mirror : null }, B, n);
      scene.add(pool.group);
      return pool;
    };
    this.pools = {
      treesMesh: P('treesMesh', G.treeBlob, { wob: 1, wind: 1, season: 'tree', far: FAR }, 128, 64),
      treesBB: P('treesBB', G.billboard, { wob: 1, wind: 1, season: 'tree', far: FAR, billboard: true }, 128, 256),
      bushes: P('bushes', G.bushBlob, { wob: 1, wind: 1, season: 'bush', fade: DFADE, far: FAR }, 512, 64),
      cattails: P('cattails', G.cattail, { wind: 1, season: 'bush', fade: DFADE, far: FAR }, 256, 32),
      lilies: P('lilies', G.lily, { season: 'bush', fade: DFADE, far: FAR }, 256, 48, false),
      bushesFar: P('bushesFar', G.bushBlob, { wob: 1, wind: 1, season: 'bush', fade: DFADE_FAR, far: FAR }, 512, 128),
      cattailsFar: P('cattailsFar', G.cattail, { wind: 1, season: 'bush', fade: DFADE_FAR, far: FAR }, 256, 64),
      liliesFar: P('liliesFar', G.lily, { season: 'bush', fade: DFADE_FAR, far: FAR }, 256, 96, false),
      dead0: P('dead0', G.dead0, { wind: 1, far: FAR }, 32, 128),
      dead1: P('dead1', G.dead1, { wind: 1, far: FAR }, 32, 128),
      towers: P('towers', G.tower, { far: FAR }, 4, 64),
      clouds: P('clouds', G.cloud, { wob: 1, far: [CLOUD_VIEW * 0.7, CLOUD_VIEW], lit: [0.62, 0.2, 0.32], drift: this.drift }, 32, 256),
    };
    this.chunks = new Map();
    this.cells = new Map();      // cloud cells
    this.gen = 0;
    this.ready = false;
    this.cal = null;
    this.stats = { chunks: 0, pending: 0, genMs: 0 };
    this.lastPlan = -1;
    this.plan = [];
    this.onReady = null;
    this.cloudN = makePerlin(seed + 555);
    this.startWorkers();
  }

  startWorkers() {
    const n = clamp((navigator.hardwareConcurrency || 4) - 2, 1, 3);
    this.workers = [];
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        w.busy = 0;
        w.onmessage = e => this.onMessage(w, e.data);
        w.onerror = e => console.error('worker error', e.message || e);
        w.postMessage({ type: 'init', seed: this.seed });
        this.workers.push(w);
      }
    } catch (e) {
      console.warn('No module workers; building chunks on the main thread', e);
      this.workers = [];
    }
    if (!this.workers.length) {
      this.local = createSwampGen(this.seed);
      this.cal = this.local.calibrate();
      this.ready = true;
      if (this.onReady) this.onReady();
    }
  }

  onMessage(w, m) {
    if (m.type === 'ready') {
      w.ready = true;
      if (!this.ready) { this.ready = true; this.cal = m.cal; if (this.onReady) this.onReady(); }
      return;
    }
    if (m.type === 'chunk') {
      w.busy--;
      if (m.gen !== this.gen) return;
      const c = this.chunks.get(m.ci + ',' + m.cj);
      if (!c || c.state !== 'pending') return;
      c.state = 'ready';
      c.arrays = m.arrays;
      c.towers = m.towers;
      this.stats.genMs = this.stats.genMs * 0.9 + m.ms * 0.1;
      this.lastPlan = -1;   // re-plan right away
    }
  }

  request(c) {
    c.state = 'pending';
    if (this.local) {
      const r = this.local.buildChunk(c.ci, c.cj);
      c.state = 'ready'; c.arrays = r.arrays; c.towers = r.towers;
      return;
    }
    let best = null;
    for (const w of this.workers) if (w.ready && (!best || w.busy < best.busy)) best = w;
    if (!best) { c.state = 'want'; return; }
    best.busy++;
    best.postMessage({ type: 'chunk', ci: c.ci, cj: c.cj, gen: this.gen });
  }

  inFlight() { let n = 0; for (const w of this.workers) n += w.busy; return n; }

  /** Nearest point of a chunk's box (0..top high) to p. */
  static boxDist(c, p, top) {
    const x0 = c.ci * CHUNK, z0 = c.cj * CHUNK;
    const dx = Math.max(x0 - p.x, 0, p.x - (x0 + CHUNK)), dz = Math.max(z0 - p.z, 0, p.z - (z0 + CHUNK));
    const dy = Math.max(0, p.y - top);
    return { xz: Math.hypot(dx, dz), d: Math.hypot(dx, dz, dy) };
  }

  update(pos, vel, dt, time) {
    if (!this.ready) return;
    this.drift.value.set(time * 1.2, time * 0.5);
    this.updateChunks(pos, vel);
    this.updateClouds(pos);
  }

  updateChunks(pos, vel) {
    // where we'll be in a couple of seconds: load toward that first
    const ahead = { x: pos.x + vel.x * 2.5, y: pos.y, z: pos.z + vel.z * 2.5 };
    const r = Math.ceil((VIEW + CHUNK) / CHUNK), ci0 = Math.floor(pos.x / CHUNK), cj0 = Math.floor(pos.z / CHUNK);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const ci = ci0 + a, cj = cj0 + b, key = ci + ',' + cj;
      if (this.chunks.has(key)) continue;
      const c = { ci, cj, key, state: 'want', arrays: null, h: {}, lod: { tree: null, detail: false, far: false, base: false } };
      if (World.boxDist(c, pos, 0).xz < VIEW) this.chunks.set(key, c);
    }
    // request: nearest to "ahead" first, a few in flight per worker
    const want = [];
    for (const c of this.chunks.values()) if (c.state === 'want') want.push(c);
    if (want.length) {
      for (const c of want) c.pri = World.boxDist(c, ahead, 0).xz + World.boxDist(c, pos, 0).xz * 0.5;
      want.sort((p, q) => p.pri - q.pri);
      const slots = this.local ? 2 : this.workers.length * 2 - this.inFlight();
      for (let k = 0; k < Math.min(slots, want.length); k++) this.request(want[k]);
    }
    // LOD diffs, nearest first, a few per frame
    let ops = 0;
    const todo = [];
    for (const c of this.chunks.values()) {
      const dTree = World.boxDist(c, pos, 25), dDet = World.boxDist(c, pos, 6);
      if (dTree.xz > VIEW + 64) { this.unload(c); continue; }
      if (c.state !== 'ready') continue;
      const want = { tree: dTree.d < TREE_MESH_DIST ? 'mesh' : 'bb', detail: dDet.d < DETAIL_DIST, far: dDet.d < DETAIL_FAR, base: true };
      if (this.needs(c, want)) todo.push({ c, want, d: dTree.d });
    }
    // Dropping detail is cheap and frees work, so do all of those first (well, up to 16);
    // then add detail nearest-first, a few per frame.
    const down = t => (t.c.lod.detail && !t.want.detail) || (t.c.lod.far && !t.want.far) || (t.c.lod.tree === 'mesh' && t.want.tree === 'bb');
    let downs = 0;
    for (const t of todo) {
      if (!t.c.lod.base || !down(t) || downs++ >= 16) continue;
      const l = t.c.lod;
      this.apply(t.c, { base: true, detail: l.detail && t.want.detail, far: l.far && t.want.far, tree: l.tree === 'mesh' && t.want.tree === 'bb' ? 'bb' : l.tree });
      t.done = !this.needs(t.c, t.want);
    }
    todo.sort((p, q) => p.d - q.d);
    for (const t of todo) {
      if (t.done) continue;
      if (ops++ >= MAX_CHUNK_OPS) break;
      this.apply(t.c, t.want);
    }
    let pending = 0;
    for (const c of this.chunks.values()) if (c.state !== 'ready') pending++;
    this.stats.chunks = this.chunks.size;
    this.stats.pending = pending + todo.length - Math.min(todo.length, MAX_CHUNK_OPS);
  }

  needs(c, want) { return want.tree !== c.lod.tree || want.detail !== c.lod.detail || want.far !== c.lod.far || !c.lod.base; }

  apply(c, want) {
    const A = c.arrays, P = this.pools, h = c.h;
    if (!c.lod.base) {
      h.dead0 = P.dead0.alloc(A.dead0); h.dead1 = P.dead1.alloc(A.dead1); h.towers = P.towers.alloc(A.towers);
      c.lod.base = true;
    }
    if (want.tree !== c.lod.tree) {
      if (h.trees) h.treePool.release(h.trees);
      h.treePool = want.tree === 'mesh' ? P.treesMesh : P.treesBB;
      h.trees = h.treePool.alloc(A.trees);
      c.lod.tree = want.tree;
    }
    for (const [tier, suffix] of [['detail', ''], ['far', 'Far']]) {
      if (want[tier] === c.lod[tier]) continue;
      for (const b of DETAIL_KINDS) {
        const k = b + suffix;
        if (want[tier]) h[k] = P[k].alloc(A[k]);
        else { P[k].release(h[k]); h[k] = null; }
      }
      c.lod[tier] = want[tier];
    }
  }

  unload(c) {
    const h = c.h, P = this.pools;
    if (h.trees) h.treePool.release(h.trees);
    for (const k of ['dead0', 'dead1', 'towers', ...DETAIL_KINDS, ...DETAIL_KINDS.map(b => b + 'Far')]) if (h[k]) P[k].release(h[k]);
    c.h = {};
    this.chunks.delete(c.key);
  }

  /** How many chunks near p are still missing (for the loading screen). */
  missingNear(p, dist) {
    let n = 0, total = 0;
    for (const c of this.chunks.values()) {
      if (World.boxDist(c, p, 0).xz > dist) continue;
      total++;
      if (c.state !== 'ready' || !c.lod.base) n++;
    }
    return { n, total };
  }

  // ── Trees: how deep inside a canopy is p (0 = clear, 1 = at the heart)? ──────
  canopyDepth(p) {
    if (p.y > 40) return 0;
    let best = 0;
    const ci0 = Math.floor(p.x / CHUNK), cj0 = Math.floor(p.z / CHUNK);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = this.chunks.get((ci0 + a) + ',' + (cj0 + b));
      if (!c || !c.arrays) continue;
      const T = c.arrays.trees;
      for (let k = 0; k < T.length; k += INST) {
        const dx = (p.x - T[k]) / T[k + 3], dz = (p.z - T[k + 2]) / T[k + 5];
        if (dx * dx + dz * dz > 1.3) continue;
        const dy = (p.y - T[k + 1]) / T[k + 4], q = dx * dx + dy * dy + dz * dz;
        if (q < 1) best = Math.max(best, 1 - q);
      }
    }
    return best;
  }

  // ── Clouds ─────────────────────────────────────────────────────────────────
  // Clusters of flat-bottomed blobs at 30–180 m, drifting slowly. Some cells are clear sky,
  // some cloudy (a low-frequency noise decides), so there are open stretches and cloud
  // fields to weave through.
  cloudCell(a, b) {
    const n = this.cloudN(a * 0.13 + 0.5, b * 0.13 + 0.5);
    const p = smoothstep(-0.35, 0.45, n) * 0.85;
    const rng = mulberry32((hashU(a, b, this.seed + 909) * 4294967296) >>> 0);
    const blobs = [], inst = [];
    if (rng() < p) {
      const low = rng() < 0.35;
      const cx = (a + 0.5 + (rng() - 0.5) * 0.6) * CLOUD_CELL, cz = (b + 0.5 + (rng() - 0.5) * 0.6) * CLOUD_CELL;
      const base = low ? 28 + rng() * 25 : 70 + rng() * 110;
      const R = (low ? 18 : 25) + rng() * (low ? 22 : 45);
      const nb = 6 + Math.floor(rng() * (low ? 6 : 12));
      const ang = rng() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      for (let k = 0; k < nb; k++) {
        const t = k === 0 ? 0 : Math.sqrt(rng());
        const ox = (rng() - 0.5) * 2 * R * 1.3 * t, oz = (rng() - 0.5) * 2 * R * 0.7 * t;
        const r = R * (0.32 + 0.3 * rng()) * (1.15 - 0.55 * t);
        const ry = r * (0.6 + 0.25 * rng());
        const x = cx + ox * ca - oz * sa, z = cz + ox * sa + oz * ca, y = base + ry * 0.45 + rng() * R * 0.15 * (1 - t);
        const g = 0.94 + 0.06 * rng();
        inst.push(x, y, z, r, ry, r, rng() * 6.28, 0, rng() * 100, 0.5, rng(), 0, g, g, g * 1.01, 1);
        blobs.push({ x, y, z, r, ry });
      }
    }
    return { a, b, blobs, data: new Float32Array(inst), h: null };
  }

  updateClouds(pos) {
    const d = this.drift.value, px = pos.x - d.x, pz = pos.z - d.y;
    const r = Math.ceil(CLOUD_VIEW / CLOUD_CELL) + 1, a0 = Math.floor(px / CLOUD_CELL), b0 = Math.floor(pz / CLOUD_CELL);
    let ops = 0;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const key = (a0 + a) + ',' + (b0 + b);
      if (this.cells.has(key)) continue;
      const cx = (a0 + a + 0.5) * CLOUD_CELL - px, cz = (b0 + b + 0.5) * CLOUD_CELL - pz;
      if (Math.hypot(cx, cz) > CLOUD_VIEW + CLOUD_CELL * 0.5) continue;
      if (ops++ > 4) continue;
      const c = this.cloudCell(a0 + a, b0 + b);
      c.h = this.pools.clouds.alloc(c.data);
      this.cells.set(key, c);
    }
    for (const [key, c] of this.cells) {
      const cx = (c.a + 0.5) * CLOUD_CELL - px, cz = (c.b + 0.5) * CLOUD_CELL - pz;
      if (Math.hypot(cx, cz) > CLOUD_VIEW + CLOUD_CELL * 1.5) { this.pools.clouds.release(c.h); this.cells.delete(key); }
    }
  }

  /** 0 outside clouds, up to 1 deep inside one. */
  cloudDepth(p) {
    const d = this.drift.value, px = p.x - d.x, pz = p.z - d.y;
    const a0 = Math.floor(px / CLOUD_CELL), b0 = Math.floor(pz / CLOUD_CELL);
    let best = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = this.cells.get((a0 + a) + ',' + (b0 + b));
      if (!c) continue;
      for (const o of c.blobs) {
        const dx = (px - o.x) / o.r, dy = (p.y - o.y) / o.ry, dz = (pz - o.z) / o.r, q = dx * dx + dy * dy + dz * dz;
        if (q < 1.2) best = Math.max(best, smoothstep(1.2, 0.5, q));
      }
    }
    return best;
  }

  /** Nearest cloud blob (for tests and screenshots). */
  nearestCloud(p) {
    const d = this.drift.value;
    let best = null, bd = Infinity;
    for (const c of this.cells.values()) for (const o of c.blobs) {
      const x = o.x + d.x, z = o.z + d.y, dd = Math.hypot(x - p.x, o.y - p.y, z - p.z);
      if (dd < bd) { bd = dd; best = { x, y: o.y, z, r: o.r, ry: o.ry, dist: dd }; }
    }
    return best;
  }

  drawStats() {
    let draws = 0, inst = 0;
    for (const p of Object.values(this.pools)) { if (p.used) draws += p.meshes.length; inst += p.live; }
    return { draws, inst };
  }
}
