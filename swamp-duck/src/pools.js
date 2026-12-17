// Instance pools: one big instance buffer per kind of thing (trees, reeds, clouds...), shared by
// every loaded chunk, so the whole world draws in two calls per kind (upright + mirrored)
// instead of two per kind per chunk. Chunks take fixed-size blocks; freeing a block zeroes it
// (the shader skips zero-scale instances) and only the changed blocks are re-uploaded.
import * as THREE from 'three';
import { INST } from './swampgen.js';

export class InstancePool {
  constructor(name, base, mats, blockSize, blocks = 16) {
    this.name = name;
    this.base = base;
    this.B = blockSize;
    this.cap = blocks;
    this.array = new Float32Array(this.cap * this.B * INST);
    this.free = new Set();
    this.used = 0;             // blocks in use, counting holes below the top
    this.live = 0;             // instances actually stored
    this.group = new THREE.Group();
    this.meshes = [];
    this.geo = this.makeGeometry();
    for (const m of [mats.upright, mats.mirror]) {
      if (!m) continue;
      const mesh = new THREE.Mesh(this.geo, m);
      mesh.frustumCulled = false;
      mesh.name = name + (m === mats.mirror ? ':mirror' : '');
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  makeGeometry() {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(this.base.index);
    for (const k in this.base.attributes) g.setAttribute(k, this.base.attributes[k]);
    const ib = new THREE.InstancedInterleavedBuffer(this.array, INST, 1);
    ib.setUsage(THREE.DynamicDrawUsage);
    this.ib = ib;
    g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(ib, 3, 0));
    g.setAttribute('iScale', new THREE.InterleavedBufferAttribute(ib, 3, 3));
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(ib, 4, 6));
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(ib, 2, 10));
    g.setAttribute('iC', new THREE.InterleavedBufferAttribute(ib, 4, 12));
    g.instanceCount = this.used * this.B;
    return g;
  }

  grow(needBlocks) {
    const cap = Math.max(Math.ceil(this.cap * 1.5), needBlocks);
    const arr = new Float32Array(cap * this.B * INST);
    arr.set(this.array);
    this.array = arr;
    this.cap = cap;
    const old = this.geo;
    this.geo = this.makeGeometry();
    for (const m of this.meshes) m.geometry = this.geo;
    // Free the old instance buffer on the GPU without dropping the shared shape buffers.
    for (const k in this.base.attributes) old.deleteAttribute(k);
    old.setIndex(null);
    old.dispose();
  }

  takeBlock() {
    if (this.free.size) {
      let best = Infinity;
      for (const b of this.free) if (b < best) best = b;
      this.free.delete(best);
      return best;
    }
    if (this.used >= this.cap) this.grow(this.used + 1);
    return this.used++;
  }

  /** Store instances; returns a handle (block list) for release(). */
  alloc(data) {
    const n = data.length / INST;
    if (!n) return null;
    const nb = Math.ceil(n / this.B), blocks = [];
    for (let k = 0; k < nb; k++) blocks.push(this.takeBlock());
    const stride = this.B * INST;
    for (let k = 0; k < nb; k++) {
      const start = blocks[k] * stride, src = data.subarray(k * stride, Math.min(data.length, (k + 1) * stride));
      this.array.fill(0, start, start + stride);
      this.array.set(src, start);
      this.ib.addUpdateRange(start, stride);
    }
    this.ib.needsUpdate = true;
    this.geo.instanceCount = this.used * this.B;
    this.live += n;
    return { blocks, n };
  }

  release(h) {
    if (!h) return;
    const stride = this.B * INST;
    for (const b of h.blocks) {
      this.array.fill(0, b * stride, (b + 1) * stride);
      this.ib.addUpdateRange(b * stride, stride);
      this.free.add(b);
    }
    this.ib.needsUpdate = true;
    while (this.used > 0 && this.free.has(this.used - 1)) { this.free.delete(this.used - 1); this.used--; }
    this.geo.instanceCount = this.used * this.B;
    this.live -= h.n;
  }
}
