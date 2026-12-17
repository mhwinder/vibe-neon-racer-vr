// Canvas-drawn panels: text columns, images, link icons, cards, buttons and the
// far-away link previews. Every panel is a flat plane with a CanvasTexture, so
// they all share one look and one clean-up path (Panel.dispose()).

import * as THREE from 'three';

export const PX_PER_M = 900;                 // canvas pixels per metre of panel
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
export const MONO = 'ui-monospace, Menlo, "DejaVu Sans Mono", monospace';

// chery-winder.com's look: translucent white cards with black text.
const CARD = 'rgba(255,255,255,0.62)';
const CARD_HOVER = 'rgba(255,255,255,0.85)';
const INK = '#111';
const INK_DIM = '#333';
const ACCENT = '#7733ff';

export class Panel {
  constructor(wM, hM, { pxPerM = PX_PER_M, maxPx = 2048 } = {}) {
    const s = Math.min(pxPerM, maxPx / Math.max(wM, hM));
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.max(4, Math.round(wM * s));
    this.canvas.height = Math.max(4, Math.round(hM * s));
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.tex.generateMipmaps = true;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wM, hM), this.mat);
    this.mesh.userData.panel = this;
    this.wM = wM; this.hM = hM;
  }
  get w() { return this.canvas.width; }
  get h() { return this.canvas.height; }
  /** Pixels per metre actually used. */
  get s() { return this.canvas.width / this.wM; }
  draw(fn) {
    const g = this.ctx;
    g.clearRect(0, 0, this.w, this.h);
    g.save(); fn(g, this.w, this.h, this.s); g.restore();
    this.tex.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose();
    this.canvas.width = this.canvas.height = 1;
  }
}

// ── Drawing helpers ──────────────────────────────────────────────────────────

export function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Draw an image cover-cropped into a rounded rect. */
export function drawCover(g, img, x, y, w, h, r, objectPosition = 'center') {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale, sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = objectPosition === 'top' ? 0 : (ih - sh) / 2;
  g.save();
  roundRect(g, x, y, w, h, r); g.clip();
  g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  g.restore();
}

function wrap(g, str, maxW) {
  const out = [];
  for (const para of String(str).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

function fitText(g, str, maxW, size, weight = '', font = FONT, min = 10) {
  let s = size;
  g.font = `${weight} ${s}px ${font}`;
  while (s > min && g.measureText(str).width > maxW) { s -= 1; g.font = `${weight} ${s}px ${font}`; }
  return s;
}

// ── Rich text: headings, paragraphs, list items, two-column rows ─────────────
// Blocks come from the page reader: {type:'h'|'h3'|'p'|'li'|'row', text, a, b}.

const TEXT = { size: 32, h: 46, h3: 36, line: 1.32, pad: 34, gap: 18 };

function blockLines(g, b, innerW) {
  const L = TEXT.line;
  switch (b.type) {
    case 'h':  g.font = `bold ${TEXT.h}px ${FONT}`;  return { lines: wrap(g, b.text, innerW), lh: TEXT.h * 1.2, font: g.font, after: 10 };
    case 'h3': g.font = `bold ${TEXT.h3}px ${FONT}`; return { lines: wrap(g, b.text, innerW), lh: TEXT.h3 * 1.25, font: g.font, after: 4 };
    case 'li': g.font = `${TEXT.size}px ${FONT}`;    return { lines: wrap(g, b.text, innerW - 34), lh: TEXT.size * L, font: g.font, indent: 34, bullet: true };
    case 'row': {
      g.font = `bold ${TEXT.size - 2}px ${FONT}`;
      const aW = innerW * 0.42;
      const a = wrap(g, b.a, aW - 12);
      g.font = `${TEXT.size - 2}px ${FONT}`;
      const bl = wrap(g, b.b, innerW - aW);
      return { row: true, a, b: bl, aW, lh: (TEXT.size - 2) * 1.28, rows: Math.max(a.length, bl.length) };
    }
    default:   g.font = `${TEXT.size}px ${FONT}`;    return { lines: wrap(g, b.text, innerW), lh: TEXT.size * L, font: g.font };
  }
}

function measureBlock(m) {
  if (m.row) return m.rows * m.lh + 10;
  return m.lines.length * m.lh + (m.after || 0);
}

/**
 * Split text blocks into columns that fit maxHm metres tall.
 * Returns [{blocks:[...], hM}] with each column's height in metres.
 */
export function paginate(blocks, wM, maxHm) {
  const g = document.createElement('canvas').getContext('2d');
  const s = PX_PER_M;
  const innerW = wM * s - TEXT.pad * 2;
  const maxH = maxHm * s - TEXT.pad * 2;
  const cols = [];
  let cur = [], h = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const m = blockLines(g, b, innerW);
    const bh = measureBlock(m) + TEXT.gap;
    // keep a heading with the block after it
    const isHead = b.type === 'h' || b.type === 'h3';
    const nextH = isHead && blocks[i + 1] ? measureBlock(blockLines(g, blocks[i + 1], innerW)) : 0;
    if (cur.length && h + bh + (isHead ? Math.min(nextH, maxH * 0.3) : 0) > maxH) { cols.push({ blocks: cur, h }); cur = []; h = 0; }
    if (bh > maxH && b.type === 'p') {
      // one very long paragraph: split it by lines
      const per = Math.max(1, Math.floor((maxH - h) / m.lh));
      const lines = m.lines;
      let idx = 0;
      while (idx < lines.length) {
        const room = cur.length ? Math.max(1, Math.floor((maxH - h) / m.lh)) : Math.floor(maxH / m.lh);
        const take = lines.slice(idx, idx + (room || per));
        cur.push({ type: 'p', text: take.join(' '), _lines: take });
        h += take.length * m.lh + TEXT.gap;
        idx += take.length;
        if (idx < lines.length) { cols.push({ blocks: cur, h }); cur = []; h = 0; }
      }
      continue;
    }
    cur.push(b); h += bh;
  }
  if (cur.length) cols.push({ blocks: cur, h });
  return cols.map((c) => ({ blocks: c.blocks, hM: Math.min(maxHm, (c.h - TEXT.gap + TEXT.pad * 2) / s) }));
}

export function textPanel(blocks, wM, hM) {
  const p = new Panel(wM, hM);
  p.draw((g, w, h, s) => {
    const k = s / PX_PER_M;
    g.scale(k, k);
    const W = w / k, H = h / k;
    g.fillStyle = CARD; roundRect(g, 0, 0, W, H, 18); g.fill();
    const innerW = W - TEXT.pad * 2;
    let y = TEXT.pad;
    g.textBaseline = 'top';
    for (const b of blocks) {
      const m = b._lines ? { lines: b._lines, lh: TEXT.size * TEXT.line, font: `${TEXT.size}px ${FONT}` } : blockLines(g, b, innerW);
      g.fillStyle = INK;
      if (m.row) {
        for (let r = 0; r < m.rows; r++) {
          g.font = `bold ${TEXT.size - 2}px ${FONT}`; if (m.a[r]) g.fillText(m.a[r], TEXT.pad, y + r * m.lh);
          g.font = `${TEXT.size - 2}px ${FONT}`; if (m.b[r]) g.fillText(m.b[r], TEXT.pad + m.aW, y + r * m.lh);
        }
        y += m.rows * m.lh + 4;
        g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(TEXT.pad, y, innerW, 2);
        y += 6 + TEXT.gap;
        continue;
      }
      g.font = m.font;
      if (m.bullet) { g.beginPath(); g.arc(TEXT.pad + 12, y + m.lh / 2, 5, 0, Math.PI * 2); g.fill(); }
      for (const line of m.lines) { g.fillText(line, TEXT.pad + (m.indent || 0), y); y += m.lh; }
      y += (m.after || 0) + TEXT.gap;
    }
  });
  return p;
}

export function titlePanel(text, wM, sub) {
  const hM = sub ? 0.3 : 0.2;
  const p = new Panel(wM, hM);
  p.draw((g, w, h) => {
    g.fillStyle = CARD; roundRect(g, 0, 0, w, h, 16); g.fill();
    g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = fitText(g, text, w - 60, 110, 'bold');
    g.font = `bold ${size}px ${FONT}`;
    g.fillText(text, w / 2, sub ? h * 0.38 : h / 2);
    if (sub) {
      const s2 = fitText(g, sub, w - 60, 40);
      g.font = `${s2}px ${FONT}`; g.fillStyle = INK_DIM;
      g.fillText(sub, w / 2, h * 0.78);
    }
  });
  return p;
}

/** A square image tile (or any aspect); `img` drawn later via setImage. */
export function imagePanel(wM, hM, { caption = '', radius = 0.05, objectPosition = 'center' } = {}) {
  const p = new Panel(wM, hM, { maxPx: 1024 });
  p.caption = caption; p.radius = radius; p.objectPosition = objectPosition;
  p.draw((g, w, h, s) => { g.fillStyle = 'rgba(255,255,255,0.25)'; roundRect(g, 0, 0, w, h, radius * s); g.fill(); });
  p.setImage = (img) => p.draw((g, w, h, s) => {
    drawCover(g, img, 0, 0, w, h, radius * s, p.objectPosition);
    if (p.caption) {
      const ch = Math.round(h * 0.13);
      g.save(); roundRect(g, 0, 0, w, h, radius * s); g.clip();
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, h - ch, w, ch); g.restore();
      g.fillStyle = '#fff'; g.textBaseline = 'middle';
      const size = fitText(g, p.caption, w - 30, Math.round(ch * 0.55));
      g.font = `${size}px ${FONT}`; g.fillText(p.caption, 16, h - ch / 2);
    }
  });
  return p;
}

/** Link icon: an icon image (or glyph) with a label under it, like a.tile_div. */
export function iconPanel(label, { glyph = '→', color = ACCENT, hover = false, img = null } = {}) {
  const wM = 0.3, hM = 0.36;
  const p = new Panel(wM, hM);
  p.redraw = (hv, image) => p.draw((g, w, h) => {
    g.fillStyle = hv ? CARD_HOVER : CARD; roundRect(g, 0, 0, w, h, 26); g.fill();
    const box = w * 0.62, bx = (w - box) / 2, by = w * 0.1;
    if (image) drawContain(g, image, bx, by, box, box);
    else {
      g.fillStyle = color; roundRect(g, bx, by, box, box, 30); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `bold ${Math.round(box * 0.5)}px ${FONT}`; g.fillText(glyph, w / 2, by + box / 2 + 4);
    }
    g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = fitText(g, label, w - 20, 40, 'bold');
    g.font = `bold ${size}px ${FONT}`; g.fillText(label, w / 2, h - (h - by - box) / 2);
  });
  p.redraw(hover, img);
  return p;
}

function drawContain(g, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.min(w / iw, h / ih);
  g.drawImage(img, x + (w - iw * s) / 2, y + (h - ih * s) / 2, iw * s, ih * s);
}

/** Photo card: picture plus name (the family cards and the hub's experiment tiles). */
export function cardPanel(title, { desc = '', wM = 0.5, imgAspect = 1, soon = false } = {}) {
  const imgH = wM / imgAspect;
  const textH = desc ? 0.2 : 0.11;
  const hM = imgH + textH;
  const p = new Panel(wM, hM);
  p.redraw = (hv, image) => p.draw((g, w, h, s) => {
    const r = 0.05 * s;
    g.globalAlpha = soon ? 0.75 : 1;
    g.fillStyle = hv ? CARD_HOVER : CARD; roundRect(g, 0, 0, w, h, r); g.fill();
    const ih = imgH * s;
    g.save(); roundRect(g, 0, 0, w, h, r); g.clip();
    if (image) drawCover(g, image, 0, 0, w, ih, 0, p.objectPosition);
    else {
      const gr = g.createLinearGradient(0, ih, w, 0); gr.addColorStop(0, '#FF4444'); gr.addColorStop(1, '#7733ff');
      g.fillStyle = gr; g.fillRect(0, 0, w, ih);
      if (soon) { g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${Math.round(ih * 0.13)}px ${FONT}`; g.fillText('COMING SOON', w / 2, ih / 2); }
    }
    g.restore();
    g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'top';
    const ts = fitText(g, title, w - 30, Math.round(0.065 * s), 'bold');
    g.font = `bold ${ts}px ${FONT}`; g.fillText(title, w / 2, ih + 0.02 * s);
    if (desc) {
      g.font = `${Math.round(0.03 * s)}px ${FONT}`; g.fillStyle = INK_DIM;
      const lines = wrap(g, desc, w - 40).slice(0, 3);
      lines.forEach((l, i) => g.fillText(l, w / 2, ih + 0.095 * s + i * 0.036 * s));
    }
  });
  p.redraw(false, null);
  return p;
}

/** A text button: used for link-list pages, LAUNCH and BACK. */
export function buttonPanel(label, { wM = 0.9, hM = 0.1, glyph = '', glyphColor = ACCENT, big = false, sub = '' } = {}) {
  const p = new Panel(wM, hM);
  p.redraw = (hv) => p.draw((g, w, h) => {
    if (big) {
      g.fillStyle = hv ? '#5a1fe0' : ACCENT; roundRect(g, 0, 0, w, h, h / 2); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const size = fitText(g, label, w - 40, Math.round(h * 0.5), 'bold');
      g.font = `bold ${size}px ${FONT}`; g.fillText(label, w / 2, h / 2 + 2);
      return;
    }
    g.fillStyle = hv ? CARD_HOVER : CARD; roundRect(g, 0, 0, w, h, h * 0.3); g.fill();
    let x = h * 0.25;
    if (glyph) {
      const bs = h * 0.7;
      g.fillStyle = glyphColor; roundRect(g, x, (h - bs) / 2, bs, bs, bs * 0.25); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `bold ${Math.round(bs * 0.55)}px ${FONT}`; g.fillText(glyph, x + bs / 2, h / 2 + 2);
      x += bs + h * 0.25;
    }
    g.fillStyle = INK; g.textAlign = 'left'; g.textBaseline = 'middle';
    const avail = w - x - h * 0.25;
    if (sub) {
      const size = fitText(g, label, avail, Math.round(h * 0.38), 'bold');
      g.font = `bold ${size}px ${FONT}`; g.fillText(label, x, h * 0.34);
      g.fillStyle = INK_DIM; const s2 = fitText(g, sub, avail, Math.round(h * 0.26));
      g.font = `${s2}px ${FONT}`; g.fillText(sub, x, h * 0.72);
    } else {
      const size = fitText(g, label, avail, Math.round(h * 0.45), 'bold');
      g.font = `bold ${size}px ${FONT}`; g.fillText(label, x, h / 2 + 1);
    }
  });
  p.redraw(false);
  return p;
}

/**
 * Simplified preview of the scene a link leads to: the destination's gradient,
 * its hero picture and its title, as a floating card far away.
 */
export function previewPanel(title, palette, { wM = 1.6, kind = 'page' } = {}) {
  const hM = wM * 0.8;
  const p = new Panel(wM, hM, { pxPerM: 400 });
  // title, palette and kind can be updated once the destination page has been read
  p.title = title; p.palette = palette; p.kind = kind;
  p.redraw = (image, hv) => p.draw((g, w, h) => {
    const { title, palette, kind } = p;
    const r = h * 0.08;
    const gr = g.createLinearGradient(0, h, w, 0);
    gr.addColorStop(0, palette[0]); gr.addColorStop(1, palette[1]);
    g.fillStyle = gr; roundRect(g, 0, 0, w, h, r); g.fill();
    // a ghost of the destination's layout: hero on the left, a text panel, two rows of pictures
    g.fillStyle = 'rgba(255,255,255,0.4)';
    roundRect(g, w * 0.6, h * 0.1, w * 0.13, h * 0.3, 6); g.fill();
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { roundRect(g, w * (0.76 + i * 0.11), h * (0.1 + j * 0.2), w * 0.09, h * 0.17, 5); g.fill(); }
    roundRect(g, w * 0.6, h * 0.46, w * 0.34, h * 0.24, 6); g.fill();
    const hb = { x: w * 0.05, y: h * 0.06, w: w * 0.5, h: h * 0.66 };
    if (image) drawCover(g, image, hb.x, hb.y, hb.w, hb.h, 14, 'top');
    else if (kind === 'pdf') {
      // a page: white sheet with lines of text
      const pw = h * 0.5, px = (w - pw) / 2, py = h * 0.07, ph = pw * 1.29;
      g.fillStyle = '#fff'; roundRect(g, px, py, pw, ph, 6); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < 9; i++) g.fillRect(px + pw * 0.12, py + ph * (0.12 + i * 0.085), pw * (i % 3 === 0 ? 0.45 : 0.76), ph * 0.03);
    } else if (kind === 'app') {
      g.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(g, w * 0.08, h * 0.08, w * 0.84, h * 0.62, 12); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${Math.round(h * 0.28)}px ${FONT}`; g.fillText('◆', w / 2, h * 0.4);
    } else { roundRect(g, hb.x, hb.y, hb.w, hb.h, 14); g.fill(); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 10;
    const size = fitText(g, title, w - 40, Math.round(h * 0.13), 'bold');
    g.font = `bold ${size}px ${FONT}`; g.fillText(title, w / 2, h * 0.86);
    g.shadowBlur = 0;
    if (hv) { g.strokeStyle = '#fff'; g.lineWidth = 8; roundRect(g, 4, 4, w - 8, h - 8, r); g.stroke(); }
  });
  p.redraw(null, false);
  return p;
}

/** A plain message panel (loading, errors, "open in browser"). */
export function messagePanel(title, body, wM = 1.2) {
  const blocks = [{ type: 'h', text: title }, ...(body ? [{ type: 'p', text: body }] : [])];
  const cols = paginate(blocks, wM, 1.2);
  return textPanel(cols[0].blocks, wM, cols[0].hM);
}
