// Drum layout: a page becomes a horizontal strip wrapped around the viewer.
//
//   [ hero ]  [ title / text columns / links (centred in front of you) ]  [ pictures, 2 tall, → ]
//
// The regular site scrolls vertically; here the strip scrolls left to right by
// rotating the drum. Positions are in metres along the strip (x) and up from
// eye height (y). Stage turns x into an angle around the drum.

import { textPanel, titlePanel, imagePanel, iconPanel, cardPanel, buttonPanel, previewPanel, paginate } from './panels.js';
import { linkKind, linkStyle } from './reader.js';

export const L = {
  R: 2.5,             // drum radius (m)
  FAR_R: 9,           // radius of the link previews
  GAP: 0.06,          // gap between neighbouring panels
  GROUP_GAP: 0.16,    // gap between hero, centre group and gallery
  COL_W: 0.95,        // text column width
  COL_MAX_H: 1.05,    // text column max height
  HERO_H: 1.25,
  CELL_H: 0.68,       // gallery picture height (2 rows)
  CENTER_Y: -0.05,    // centre of the middle group, relative to eye height
};

/** Action for a link: navigate inside VR, or leave VR for the browser. */
export function actionFor(href, { launch = false } = {}) {
  if (!href) return null;
  if (launch) return { type: 'launch', href };
  return { type: linkKind(href) === 'page' ? 'page' : 'browser', href };
}

export function buildLayout(page) {
  const items = [];
  const rows = []; // centre group rows: { items:[{item,w,h}], h }

  const add = (item) => { items.push(item); return item; };
  const row = (els, gap = L.GAP) => {
    if (!els.length) return;
    rows.push({ els, gap, w: els.reduce((s, e) => s + e.w, 0) + gap * (els.length - 1), h: Math.max(...els.map((e) => e.h)) });
  };
  const wrapRows = (els, maxW, gap = L.GAP) => {
    let cur = [], w = 0;
    for (const e of els) {
      if (cur.length && w + gap + e.w > maxW) { row(cur, gap); cur = []; w = 0; }
      w += (cur.length ? gap : 0) + e.w; cur.push(e);
    }
    row(cur, gap);
  };

  // ── Centre group ──
  const centre = [];
  // Launch button (sandbox about pages)
  if (page.launch) {
    const p = buttonPanel(page.launch.label, { wM: 0.62, hM: 0.15, big: true });
    centre.push(['launch', [mk(p, actionFor(page.launch.href, { launch: true }), { redraw: p.redraw })]]);
  }
  // Text columns
  if (page.text.length) {
    const cols = paginate(page.text, L.COL_W, L.COL_MAX_H);
    centre.push(['text', cols.map((c) => mk(textPanel(c.blocks, L.COL_W, c.hM), null))]);
  }
  // Cards: family pictures / hub tiles
  if (page.cards.length) {
    const hub = page.cards.some((c) => c.aspect > 1.2);
    const els = page.cards.map((c) => {
      const p = cardPanel(c.title, { desc: c.desc, wM: hub ? 0.7 : 0.42, imgAspect: c.aspect, soon: c.soon });
      p.objectPosition = c.objectPosition;
      const it = mk(p, c.soon ? null : actionFor(c.href), { redraw: p.redraw, lazySrc: c.src, previewOf: c.href, title: c.title });
      return it;
    });
    centre.push(['cards', els]);
  }
  // Link icons
  if (page.icons.length) {
    centre.push(['icons', page.icons.map((ic) => {
      const st = linkStyle(ic.href);
      const p = iconPanel(ic.label, st);
      return mk(p, actionFor(ic.href), { redraw: p.redraw, lazySrc: ic.src, previewOf: ic.href, title: ic.label });
    })]);
  }
  // Link-list sections: a column of buttons per section
  if (page.sections.length) {
    const els = page.sections.map((sec) => {
      const btns = sec.links.map((l) => {
        const st = linkStyle(l.href);
        const p = buttonPanel(l.label, { wM: 0.95, hM: l.note ? 0.13 : 0.1, glyph: st.glyph, glyphColor: st.color, sub: l.note || st.sub });
        return mk(p, actionFor(l.href), { redraw: p.redraw });
      });
      const head = sec.heading ? mk(titlePanel(sec.heading, 0.95), null) : null;
      return { column: true, head, btns, w: 0.95, h: (head ? head.h + L.GAP : 0) + btns.reduce((s, b) => s + b.h + 0.025, 0) };
    });
    centre.push(['sections', els]);
  }
  // Remaining links
  if (page.extraLinks.length) {
    centre.push(['extra', page.extraLinks.map((l) => {
      const st = linkStyle(l.href);
      const p = buttonPanel(l.label || st.sub || 'Link', { wM: 0.62, hM: 0.09, glyph: st.glyph, glyphColor: st.color });
      return mk(p, actionFor(l.href), { redraw: p.redraw });
    })]);
  }

  // Lay the centre rows out
  const maxW = 2.6;
  for (const [kind, els] of centre) {
    if (kind === 'text' || kind === 'sections') row(els, L.GAP * 1.5);
    else if (kind === 'cards') wrapRows(els, maxW, 0.05);
    else wrapRows(els, maxW, kind === 'icons' ? 0.05 : L.GAP);
  }
  const contentW = rows.length ? Math.max(...rows.map((r) => r.w)) : 1.2;
  const titleW = Math.min(2.4, Math.max(1.3, contentW));
  if (page.heading && page.heading.title) {
    const t = mk(titlePanel(page.heading.title, titleW, page.heading.sub), null);
    rows.unshift({ els: [t], gap: 0, w: titleW, h: t.h });
  }
  const groupW = Math.max(titleW, contentW);
  const rowGap = 0.07;
  const totalH = rows.reduce((s, r) => s + r.h, 0) + rowGap * (rows.length - 1);
  let top = L.CENTER_Y + totalH / 2;
  for (const r of rows) {
    let x = -r.w / 2;
    for (const e of r.els) {
      if (e.column) {
        // a section column: heading then buttons, top-aligned
        let y = top;
        if (e.head) { place(e.head, x + e.w / 2, y - e.head.h / 2); y -= e.head.h + L.GAP; }
        for (const b of e.btns) { place(b, x + e.w / 2, y - b.h / 2); y -= b.h + 0.025; }
      } else {
        place(e, x + e.w / 2, top - e.h / 2); // top-aligned within the row
      }
      x += e.w + r.gap;
    }
    top -= r.h + rowGap;
  }
  function place(it, x, y) { it.x = x; it.y = y; add(it); }

  // ── Hero to the left ──
  let left = -groupW / 2, right = groupW / 2;
  if (page.hero && page.hero.src) {
    const aspect = page.hero.wide ? 16 / 9 : 1; // sandbox heroes are 16:9; chery-winder crops to squares
    const h = aspect > 1 ? L.HERO_H * 0.8 : L.HERO_H;
    const w = h * aspect;
    const p = imagePanel(w, h, { radius: 0.06, objectPosition: page.hero.objectPosition });
    const it = mk(p, null, { lazySrc: page.hero.src, image: true });
    it.x = left - L.GROUP_GAP - w / 2; it.y = L.CENTER_Y;
    add(it); left = it.x - w / 2;
  }

  // ── Gallery to the right: two pictures tall ──
  if (page.gallery) {
    const { aspect, items: pics } = page.gallery;
    const h = L.CELL_H, w = h * aspect;
    pics.forEach((pic, i) => {
      const col = Math.floor(i / 2), r = i % 2;
      const p = imagePanel(w, h, { caption: pic.caption, radius: 0.04, objectPosition: pic.objectPosition });
      const it = mk(p, null, { lazySrc: pic.src, image: true });
      it.x = right + L.GROUP_GAP + w / 2 + col * (w + L.GAP);
      it.y = L.CENTER_Y + (r === 0 ? 1 : -1) * (h + L.GAP) / 2;
      add(it);
    });
    right = right + L.GROUP_GAP + Math.ceil(pics.length / 2) * (w + L.GAP) - L.GAP;
  }

  // ── Link previews, far away above each card / icon that leads to another page ──
  const previews = [];
  items.filter((it) => it.previewOf && it.action && it.action.type === 'page').forEach((it, i) => {
    const pv = previewPanel(it.title || '', ['#444', '#999'], { wM: 1.7 });
    previews.push({ panel: pv, mesh: pv.mesh, w: pv.wM, h: pv.hM, x: it.x, y: 3.6 + (i % 2) * 0.9, far: true, action: it.action, href: it.previewOf, owner: it, phase: i * 1.3 });
    it.preview = previews[previews.length - 1];
  });

  const xs = items.map((it) => it.x);
  return { items, previews, minX: Math.min(...xs, 0), maxX: Math.max(...xs, 0), left, right };
}

function mk(panel, action, extra = {}) {
  return { panel, mesh: panel.mesh, w: panel.wM, h: panel.hM, x: 0, y: 0, action, ...extra };
}
