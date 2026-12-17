// Page reader: fetch an ordinary web page and pick out what the VR layout needs.
//
// It understands chery-winder.com's template (div.body_div, p.my_text,
// a.grid_div, a.tile_div, div.grid_div, div.link_div) and the sandbox's own
// pages (data-vr="hub" / data-vr="about" with data-vr hints on each part).
//
// Page kinds:
//   content  – a page with a body_div / data-vr root: laid out on the drum
//   app      – no content root but has a canvas or scripts: shown on one panel
//   browser  – anything else: opened in the normal browser

export const DEFAULT_PALETTE = ['#2222ff', '#ccccff']; // site_style.css body gradient
const BACKGROUNDS = ['animated_bg.js', 'breeze_bg.js', 'bouncing_box.js', 'index_bg.js', 'aqua_bg.js'];

// Pages VR doesn't try to show: their links stay, marked "Opens in the browser",
// and following one leaves VR for the normal browser.
const SKIP = [
  /\/archive\/undergrad\//,   // the old college website and the UNH Wildlife Society site
];
// Sites with an identical copy on GitHub Pages. Links and pictures pointing at
// them are read from the copy instead, so they stay inside VR and the pictures
// load (Dreamhost doesn't let other sites use its images).
const MIRRORS = [
  ['https://www.chery-winder.com/', 'https://mhwinder.github.io/chery-winder.com/'],
  ['http://www.chery-winder.com/', 'https://mhwinder.github.io/chery-winder.com/'],
  ['https://chery-winder.com/', 'https://mhwinder.github.io/chery-winder.com/'],
];
export function mirror(url) {
  if (!url) return url;
  for (const [from, to] of MIRRORS) if (url.startsWith(from)) return to + url.slice(from.length);
  return url;
}

export function skipped(href) { return SKIP.some((re) => re.test(String(href || ''))); }

const cache = new Map(); // url -> Promise<page>

export function sameOrigin(url) {
  try { return new URL(url, location.href).origin === location.origin; } catch (e) { return false; }
}

/** What following a link means, before fetching it. */
export function linkKind(href) {
  let u;
  try { u = new URL(href, location.href); } catch (e) { return 'browser'; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'browser';
  if (/\.(zip|png|jpe?g|gif|svg|mp4|webm)$/i.test(u.pathname)) return 'browser';
  if (!sameOrigin(u.href)) return 'browser';      // PDFs elsewhere too: we can't read them
  if (/\.pdf$/i.test(u.pathname) && !skipped(u.href)) return 'page';   // shown in VR (pdfview.js)
  if (skipped(u.href)) return 'browser';
  return 'page';
}

export function read(url) {
  url = new URL(url, location.href).href.split('#')[0];
  if (!cache.has(url)) {
    const p = fetchPage(url).catch((e) => ({ url, kind: 'browser', error: String(e && e.message || e), title: url }));
    cache.set(url, p);
    if (cache.size > 60) cache.delete(cache.keys().next().value);
  }
  return cache.get(url);
}

async function fetchPage(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (/pdf/i.test(type) || /\.pdf$/i.test(new URL(url).pathname)) {
    const title = decodeURIComponent(new URL(url).pathname.split('/').pop()).replace(/\.pdf$/i, '');
    return { url, kind: 'pdf', title, heading: { title, sub: '' }, data: await res.arrayBuffer(), bg: { script: null, palette: DEFAULT_PALETTE } };
  }
  if (!/html/i.test(type)) return { url, kind: 'browser', title: url.split('/').pop() };
  const html = await res.text();
  const finalUrl = res.url || url;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return parse(doc, finalUrl, html);
}

export function parse(doc, url, html = '') {
  const abs = (h) => { try { return mirror(new URL(h, url).href); } catch (e) { return null; } };
  const page = {
    url, html,
    title: clean(doc.title) || url.split('/').pop(),
    kind: 'content',
    bg: readBackground(doc, abs),
    heading: null, hero: null, text: [], launch: null,
    cards: [], icons: [], sections: [], extraLinks: [], gallery: null, backHref: null,
  };

  let root = doc.querySelector('[data-vr="hub"], [data-vr="about"]') || doc.querySelector('.body_div');
  // Older pages (the archive's 2021–2023 mhwinder.com pages) put their content
  // straight in <body> over a background canvas. Read those as content when
  // there's more than a demo's one-line caption: links, or a few paragraphs.
  const legacy = !root && !!page.bg.script && doc.body && (doc.body.querySelector('a[href]') || doc.body.querySelectorAll('p').length >= 2);
  if (legacy) root = doc.body;
  if (!root) {
    page.kind = (doc.querySelector('canvas') || doc.querySelector('script')) ? 'app' : 'browser';
    return page;
  }

  const used = new Set();
  const take = (el) => { used.add(el); el.querySelectorAll('*').forEach((c) => used.add(c)); return el; };
  const isUsed = (el) => used.has(el);

  // Back link (sandbox pages)
  const back = root.querySelector('[data-vr="back"]');
  if (back) { page.backHref = abs(back.getAttribute('href')); take(back.closest('.nav') || back); }

  // Title and tagline
  const h1 = root.querySelector('[data-vr="title"]') || root.querySelector('h1');
  const tag = root.querySelector('[data-vr="tagline"]');
  if (h1 && !h1.closest('.link_div')) {
    page.heading = { title: clean(textOf(h1)), sub: tag ? clean(textOf(tag)) : '' };
    take(h1); if (tag) take(tag);
  } else page.heading = { title: page.title, sub: '' };

  // Hero: data-vr="hero", or the first picture that's a direct child of the root
  const heroEl = root.querySelector('[data-vr="hero"]') ||
    [...root.children].find((c) => c.tagName === 'IMG') ||
    (legacy ? root.querySelector('div > img') : null);
  if (heroEl) {
    page.hero = { src: abs(heroEl.getAttribute('src')), alt: heroEl.getAttribute('alt') || '', objectPosition: objPos(heroEl), wide: heroEl.matches('[data-vr="hero"]') };
    take(heroEl);
  }

  // Launch button (sandbox about pages)
  const launch = root.querySelector('[data-vr="launch"]');
  if (launch) { page.launch = { href: abs(launch.getAttribute('href')), label: clean(textOf(launch)) || 'LAUNCH' }; take(launch); }

  // Cards: a.grid_div (family pictures) and a.xp_tile / data-vr="experiment" (hub tiles)
  root.querySelectorAll('a.grid_div, a.xp_tile, [data-vr="experiment"], [data-vr="experiment-soon"]').forEach((a) => {
    if (isUsed(a)) return;
    const img = a.querySelector('img');
    const hub = a.matches('.xp_tile, [data-vr^="experiment"]');
    page.cards.push({
      href: a.tagName === 'A' ? abs(a.getAttribute('href')) : null,
      title: clean(textOf(a.querySelector('h2, h3') || a)),
      desc: hub ? clean(textOf(a.querySelector('p') || doc.createElement('p'))) : '',
      src: img ? abs(img.getAttribute('src')) : null,
      objectPosition: img ? objPos(img) : 'center',
      aspect: hub ? 16 / 9 : 1,
      soon: a.matches('.soon, [data-vr="experiment-soon"]'),
    });
    take(a);
  });

  // Link icons: a.tile_div (and the older pages' a.tile)
  root.querySelectorAll('a.tile_div, a.tile').forEach((a) => {
    if (isUsed(a)) return;
    const img = a.querySelector('img');
    page.icons.push({ href: abs(a.getAttribute('href')), label: clean(textOf(a.querySelector('h2') || a)), src: img ? abs(img.getAttribute('src')) : null });
    take(a);
  });

  // Link lists: div.link_div with h1 section headings
  root.querySelectorAll('.link_div').forEach((ld) => {
    let sec = null;
    for (const node of ld.childNodes) {
      if (node.nodeType === 1 && /^H[1-3]$/.test(node.tagName)) { sec = { heading: clean(textOf(node)), links: [] }; page.sections.push(sec); continue; }
      if (node.nodeType === 1 && node.tagName === 'A') {
        if (!sec) { sec = { heading: '', links: [] }; page.sections.push(sec); }
        const href = abs(node.getAttribute('href'));
        sec.links.push({ href, label: clean(textOf(node)), note: '' });
        continue;
      }
      if (node.nodeType === 3 && sec && sec.links.length) {
        const t = clean(node.textContent).replace(/^[-–—]\s*/, '');
        if (t) { const l = sec.links[sec.links.length - 1]; l.note = (l.note ? l.note + ' ' : '') + t; }
      }
    }
    take(ld);
  });

  // Gallery: div.grid_div pictures (square) or data-vr="gallery" figures
  const galSec = root.querySelector('[data-vr="gallery"]');
  if (galSec) {
    const items = [...galSec.querySelectorAll('img')].map((img) => {
      const fig = img.closest('figure');
      const cap = fig && fig.querySelector('figcaption');
      return { src: abs(img.getAttribute('src')), caption: cap ? clean(textOf(cap)) : '', objectPosition: objPos(img) };
    });
    if (items.length) page.gallery = { aspect: 16 / 9, items };
    take(galSec);
  } else {
    const items = [...root.querySelectorAll('div.grid_div img')].map((img) => ({ src: abs(img.getAttribute('src')), caption: '', objectPosition: objPos(img) }));
    root.querySelectorAll('div.grid_div').forEach(take);
    if (items.length) page.gallery = { aspect: 1, items };
  }
  if (legacy && !page.gallery) {
    const items = [...root.querySelectorAll('img')].filter((img) => !isUsed(img)).map((img) => ({ src: abs(img.getAttribute('src')), caption: img.getAttribute('alt') || '', objectPosition: objPos(img) }));
    if (items.length) page.gallery = { aspect: 4 / 3, items };
  }

  // Text: p.my_text, data-vr text sections, then any other paragraphs
  const textEls = root.querySelectorAll('[data-vr="intro"], [data-vr="description"], [data-vr="controls"], [data-vr="requirements"], [data-vr="build"], p.my_text, section, p');
  textEls.forEach((el) => {
    if (isUsed(el)) return;
    // a line that is only links ("Source on GitHub · chery-winder.com") becomes link buttons instead
    let rest = textOf(el);
    el.querySelectorAll('a').forEach((a) => { rest = rest.replace(textOf(a), ''); });
    if (el.querySelector('a') && !/[a-z0-9]/i.test(rest)) { take(el); return; }
    const blocks = blocksOf(el);
    if (blocks.length) page.text.push(...blocks);
    take(el);
  });

  // Remaining links in the root (e.g. "Source on GitHub")
  root.querySelectorAll('a[href]').forEach((a) => {
    const href = abs(a.getAttribute('href'));
    if (!href || page.extraLinks.some((l) => l.href === href)) return;
    if (isUsed(a) && !a.closest('[data-vr="build"], .build, p, section')) return;
    if (a.closest('.link_div, a.tile_div, a.grid_div, .xp_tile')) return;
    if (a.matches('[data-vr="back"], [data-vr="launch"], [data-vr="enter-vr"]')) return;
    page.extraLinks.push({ href, label: clean(textOf(a)) });
  });

  return page;
}

function readBackground(doc, abs) {
  let script = null;
  for (const s of doc.querySelectorAll('script[src]')) {
    const name = (abs(s.getAttribute('src')) || '').split('?')[0].split('/').pop();
    if (BACKGROUNDS.includes(name)) { script = name; break; }
  }
  const style = (doc.body && doc.body.getAttribute('style')) || '';
  const m = style.match(/linear-gradient\(([^;]*)\)/i);
  let palette = DEFAULT_PALETTE;
  if (m) {
    const cols = m[1].match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi);
    if (cols && cols.length >= 2) palette = [cols[0], cols[cols.length - 1]];
  }
  return { script, palette };
}

function objPos(el) {
  const st = (el.getAttribute('style') || '') + ' ' + (el.className || '');
  return /object-position:\s*top/i.test(st) ? 'top' : 'center';
}

function clean(s) { return String(s || '').replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').trim(); }

/** Text with <br> as line breaks and block elements as paragraph breaks. */
export function textOf(el) {
  if (!el) return '';
  let out = '';
  const walk = (n) => {
    if (n.nodeType === 3) { out += n.textContent.replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    const t = n.tagName;
    if (t === 'BR') { out += '\n'; return; }
    if (t === 'SCRIPT' || t === 'STYLE') return;
    const block = /^(P|DIV|H[1-6]|LI|TR|SECTION|UL|OL|TABLE|FIGURE)$/.test(t);
    if (block) out += '\n';
    n.childNodes.forEach(walk);
    if (block) out += '\n';
  };
  walk(el);
  return out;
}

/** Turn a text element into rich-text blocks for the text panels. */
function blocksOf(el) {
  const blocks = [];
  const para = (s) => {
    for (const p of clean(s).split(/\n{2,}/)) {
      const t = p.replace(/\n/g, ' ').trim();
      if (t) blocks.push({ type: 'p', text: t });
    }
  };
  if (el.tagName === 'P' || !el.querySelector('h2, h3, table, ul, ol, p')) { para(textOf(el)); return blocks; }
  for (const c of el.children) {
    const t = c.tagName;
    if (t === 'H2') blocks.push({ type: 'h', text: clean(textOf(c)) });
    else if (t === 'H3') blocks.push({ type: 'h3', text: clean(textOf(c)) });
    else if (t === 'TABLE') c.querySelectorAll('tr').forEach((tr) => {
      const td = tr.querySelectorAll('td, th');
      if (td.length >= 2) blocks.push({ type: 'row', a: clean(textOf(td[0])).replace(/\n/g, ' '), b: clean(textOf(td[1])).replace(/\n/g, ' ') });
      else if (td.length) para(textOf(td[0]));
    });
    else if (t === 'UL' || t === 'OL') c.querySelectorAll('li').forEach((li) => blocks.push({ type: 'li', text: clean(textOf(li)).replace(/\n/g, ' ') }));
    else if (t === 'DIV' && c.classList.contains('gallery')) continue;
    else para(textOf(c));
  }
  return blocks;
}

/** Icon glyph and colour for a link, chosen from its URL. */
export function linkStyle(href) {
  const u = String(href || '').toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return { glyph: '▶', color: '#e62117', sub: 'YouTube' };
  if (u.includes('github.com')) return { glyph: '⌥', color: '#24292f', sub: 'GitHub' };
  if (u.includes('linkedin.com')) return { glyph: 'in', color: '#0a66c2', sub: 'LinkedIn' };
  if (u.includes('itch.io')) return { glyph: '◈', color: '#fa5c5c', sub: 'itch.io' };
  if (/\.pdf($|\?)/.test(u)) return { glyph: '▤', color: '#c0392b', sub: 'PDF' };
  if (!sameOrigin(href) || skipped(href)) return { glyph: '↗', color: '#555', sub: 'Opens in the browser' };
  if (/\/javascript\/|\/canvas\/|\/vibes\//.test(u)) return { glyph: '◆', color: '#7733ff', sub: '' };
  return { glyph: '→', color: '#7733ff', sub: '' };
}
