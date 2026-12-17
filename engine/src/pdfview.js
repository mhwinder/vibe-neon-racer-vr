// PDFs (the resumes) shown in VR: each page drawn by PDF.js onto its own panel,
// so a PDF reads like a short gallery on the drum instead of a download that
// throws you out of VR.

import { Panel } from './panels.js';

const PDFJS = new URL('../../vendor/pdfjs/', import.meta.url).href;
let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import(PDFJS + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  }
  return lib;
}

export const PAGE_H = 1.25;     // metres: a page as tall as a hero picture
const PX_PER_M = 1600;          // sharp enough to read when it's pulled in close
const MAX_PAGES = 12;

/**
 * Open a PDF from its bytes. Returns { count, pages: [{ panel, wM, hM, render() }] }:
 * blank page panels sized to each page, each filled in when render() is called.
 */
export async function openPdf(bytes) {
  const { getDocument } = await pdfjs();
  // PDF.js takes over the buffer it's given, so hand it a copy and keep ours for next time
  const doc = await getDocument({ data: bytes.slice(0), standardFontDataUrl: PDFJS + 'standard_fonts/' }).promise;
  const n = Math.min(doc.numPages, MAX_PAGES);
  const pages = [];
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const hM = PAGE_H, wM = PAGE_H * vp.width / vp.height;
    const panel = new Panel(wM, hM, { pxPerM: PX_PER_M, maxPx: 2048 });
    panel.draw((g, w, h) => { g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(0, 0, w, h); });
    let done = null;
    const render = () => done || (done = (async () => {
      const scale = panel.h / vp.height;
      const view = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = panel.w; c.height = panel.h;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: view }).promise;
      panel.draw((pg) => { pg.drawImage(c, 0, 0); });
      c.width = c.height = 1;
    })());
    pages.push({ panel, wM, hM, render });
  }
  return { count: doc.numPages, pages, close: () => doc.destroy() };
}
