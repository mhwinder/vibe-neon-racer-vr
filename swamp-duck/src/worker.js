// Terrain worker: builds swamp chunks off the main thread so flying never hitches.
//   in:  { type: 'init', seed }            out: { type: 'ready', cal }
//   in:  { type: 'chunk', ci, cj, gen }    out: { type: 'chunk', gen, ci, cj, arrays, towers, ms }
import { createSwampGen, KINDS } from './swampgen.js';

let gen = null;
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    gen = createSwampGen(m.seed);
    const cal = gen.calibrate();
    self.postMessage({ type: 'ready', cal });
  } else if (m.type === 'chunk' && gen) {
    const c = gen.buildChunk(m.ci, m.cj);
    self.postMessage({ type: 'chunk', gen: m.gen, ...c }, KINDS.map(k => c.arrays[k].buffer));
  }
};
