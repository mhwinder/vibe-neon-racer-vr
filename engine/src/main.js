// VR site engine: reads ordinary web pages and shows them as a drum of panels
// around you, inside a VR environment chosen from the page's background.
//
//   ?page=<url>   the page to open (default: the sandbox hub)
//
// Content pages scroll sideways: rotate the drum with the thumbstick, by
// gripping and dragging, or with the mouse. Links to other pages show a small
// preview of where they go, far away above the link; picking one fades this
// page out and zooms that preview in. Single-canvas pages (demos, games) run on
// one panel in front of you, keeping the environment you came from.

import * as THREE from 'three';
import { read, linkKind, DEFAULT_PALETTE } from './reader.js';
import { buildLayout, L } from './layout.js';
import { buttonPanel, messagePanel, titlePanel, textPanel, paginate } from './panels.js';
import { layoutFor, legendRows } from './controls.js';
import { openPdf, PAGE_H } from './pdfview.js';
import { environmentFor, hasEnvironment } from './environments/index.js';
import { AppHost, KEYS, keyFromEvent } from './apphost.js';

const EYE_DESKTOP = 1.5;
const VISIBLE_A = 2.55;   // radians either side of front before a panel is hidden
const FADE_A = 2.05;      // start fading here
const LOAD_A = 1.9;       // start loading pictures inside this angle
const FADE_OUT = 0.4, FADE_IN = 0.45, ZOOM = 0.85;

// ── Renderer, scene, camera ──────────────────────────────────────────────────
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(0, EYE_DESKTOP, 0);
camera.rotation.order = 'YXZ';
scene.add(camera);

const stage = new THREE.Group();   // everything page-related, at eye height
stage.position.y = EYE_DESKTOP;
scene.add(stage);
const drum = new THREE.Group();    // panels that rotate with the drum
const fixed = new THREE.Group();   // panels that stay in front (back button, app panel)
stage.add(drum, fixed);

// Fade-to-black sphere around the head
const fadeMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false });
const fadeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), fadeMat);
fadeMesh.renderOrder = 1000;
camera.add(fadeMesh);
let fade = 0, fadeTarget = 0;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ── Environment ──────────────────────────────────────────────────────────────
let envFactory = null, env = null;
function useEnvironment(bg) {
  const palette = (bg && bg.palette) || DEFAULT_PALETTE;
  const f = environmentFor(bg && bg.script);
  if (f !== envFactory) {
    if (env) env.dispose();
    envFactory = f; env = f(scene, { palette });
  } else env.setPalette(palette);
}

// ── Fixed UI ─────────────────────────────────────────────────────────────────
const backBtn = buttonPanel('◀  BACK', { wM: 0.42, hM: 0.11, glyph: '', big: false });
const backItem = { panel: backBtn, mesh: backBtn.mesh, action: { type: 'back' }, redraw: backBtn.redraw, fixed: true };
backBtn.mesh.position.set(0, -1.0, -2.0);
backBtn.mesh.rotation.x = -Math.atan2(1.0, 2.0); // tilt up to face you
fixed.add(backBtn.mesh);

const app = new AppHost({ onNavigate: (href) => navigate(href) });
app.mesh.position.set(0, 0.05, -2.0);
app.mesh.visible = false;
fixed.add(app.mesh);
let appTitle = null, appOpenBtn = null, appLegend = null, statusPanel = null;

function setStatus(title, body) {
  if (statusPanel) { fixed.remove(statusPanel.mesh); statusPanel.dispose(); statusPanel = null; }
  if (!title) return;
  statusPanel = messagePanel(title, body, 1.2);
  statusPanel.mesh.position.set(0, 0.1, -1.9);
  statusPanel.mesh.renderOrder = 50;
  fixed.add(statusPanel.mesh);
}

// ── View state ───────────────────────────────────────────────────────────────
let view = null;          // { page, items, previews, minX, maxX, kind }
let scroll = 0, scrollVel = 0, scrollTarget = null;
let viewAlpha = 1;        // page fade
let busy = false;         // a navigation is in progress
let zoom = null;          // { pv, a0, r0, y0, t } a link preview flying in
let current = null;       // current page URL
let stack = loadStack();  // back history

function loadStack() { try { return JSON.parse(sessionStorage.getItem('vrEngine.stack') || '[]'); } catch (e) { return []; } }
function saveStack() { try { sessionStorage.setItem('vrEngine.stack', JSON.stringify(stack.slice(-30))); } catch (e) { /* ignore */ } }

function teardown(v, { keep = null } = {}) {
  if (!v) return;
  for (const it of [...v.items, ...v.previews]) {
    if (it === keep) continue;
    it.dead = true;
    if (it.mesh.parent) it.mesh.parent.remove(it.mesh);
    it.panel.dispose();
  }
  if (v.kind === 'pdf') { v.closed = true; if (v.doc) v.doc.close(); }
  if (v.kind === 'app' || v.kind === 'environment') {
    releaseAllKeys();
    app.close(); app.mesh.visible = false;
    for (const p of [appTitle, appOpenBtn, appLegend]) if (p) { fixed.remove(p.mesh); p.dispose(); }
    appTitle = appOpenBtn = appLegend = null;
  }
}

function show(page) {
  if (page.kind === 'app' && hasEnvironment(page.bg && page.bg.script)) {
    // A background's own demo page (breeze_bg.html, aqua_bg.html, ...): switch to its
    // VR environment instead of showing the flat original on a panel.
    backBtn.mesh.position.x = -0.3;
    useEnvironment(page.bg);
    view = { page, kind: 'environment', items: [], previews: [], minX: 0, maxX: 0 };
    appTitle = titlePanel(page.title || 'Background', 1.2);
    appTitle.mesh.position.set(0, -0.62, -2.05);
    appTitle.mesh.rotation.x = -Math.atan2(0.62, 2.05);
    fixed.add(appTitle.mesh);
    appOpenBtn = buttonPanel('The original', { wM: 0.5, hM: 0.1, glyph: '↗', glyphColor: '#555' });
    appOpenBtn.mesh.position.set(0.5, -1.0, -1.98);
    appOpenBtn.mesh.rotation.x = -Math.atan2(1.0, 2.0);
    fixed.add(appOpenBtn.mesh);
    view.items.push({ panel: appOpenBtn, mesh: appOpenBtn.mesh, action: { type: 'browser', href: page.url }, redraw: appOpenBtn.redraw, fixed: true });
    scroll = 0; scrollVel = 0;
    return;
  }
  if (page.kind === 'app') {
    if (!env) useEnvironment(null); // opened straight onto a demo: use the default environment
    view = { page, kind: 'app', items: [], previews: [], minX: 0, maxX: 0, controls: layoutFor(page.url) };
    // The controller legend, to the right of the panel and turned towards you
    const rows = legendRows(view.controls).map(([a, b]) => ({ type: 'row', a, b }));
    const legendBlocks = [{ type: 'h3', text: 'Controls' }, ...rows];
    const col = paginate(legendBlocks, 0.62, 1.2)[0];
    appLegend = textPanel(col.blocks, 0.62, col.hM);
    appLegend.mesh.position.set(1.55, -0.1, -1.45);
    appLegend.mesh.rotation.y = -0.85;
    fixed.add(appLegend.mesh);
    app.open(page).catch((e) => setStatus('Could not open this page', String(e.message || e)));
    app.mesh.visible = true;
    appTitle = titlePanel(page.title || 'Demo', 1.4);
    appTitle.mesh.position.set(0, 0.82, -2.05);
    fixed.add(appTitle.mesh);
    appOpenBtn = buttonPanel('Open in browser', { wM: 0.5, hM: 0.1, glyph: '↗', glyphColor: '#555' });
    appOpenBtn.mesh.position.set(0.5, -1.0, -1.98);
    appOpenBtn.mesh.rotation.x = -Math.atan2(1.0, 2.0);
    backBtn.mesh.position.x = -0.3;
    fixed.add(appOpenBtn.mesh);
    view.items.push({ panel: appOpenBtn, mesh: appOpenBtn.mesh, action: { type: 'browser', href: page.url }, redraw: appOpenBtn.redraw, fixed: true, ownedByApp: true });
    scroll = 0; scrollVel = 0;
    return;
  }
  if (page.kind === 'pdf') return showPdf(page);
  backBtn.mesh.position.x = 0;
  useEnvironment(page.bg);
  const lay = buildLayout(page);
  view = { page, kind: 'content', ...lay };
  for (const it of lay.items) drum.add(it.mesh);
  for (const pv of lay.previews) { drum.add(pv.mesh); loadPreview(pv); }
  scroll = 0; scrollVel = 0; scrollTarget = null;
}

// ── Navigation ───────────────────────────────────────────────────────────────

async function navigate(href, { push = true, from = null } = {}) {
  if (busy) return;
  if (linkKind(href) !== 'page') return exitTo(href);
  busy = true;
  setStatus(null);
  const pagePromise = read(href);

  // Fade this page out; if a preview was picked, fly it in.
  const t0 = performance.now();
  if (from && from.preview && !from.preview.dead) {
    const pv = from.preview;
    zoom = { pv, a0: (pv.x - scroll) / L.R, r0: L.FAR_R, y0: pv.y, t: 0 };
  }
  const slow = setTimeout(() => setStatus('Loading…', ''), 900);
  const page = await pagePromise;
  const waited = (performance.now() - t0) / 1000;
  await sleep(Math.max(0, Math.max(FADE_OUT, zoom ? ZOOM : 0) - waited) * 1000);
  clearTimeout(slow);
  setStatus(null);

  if (page.kind === 'browser') { busy = false; zoom = null; viewAlpha = 1; return exitTo(page.url); }

  try {
    if (push && current && current !== page.url) { stack.push(current); saveStack(); }
    const keep = zoom ? zoom.pv : null;
    teardown(view, { keep });
    current = page.url;
    const u = new URL(location.href);
    u.searchParams.set('page', current);
    history.replaceState(null, '', u);
    show(page);
    updateBackButton();
    viewAlpha = 0;
    if (keep) zoom.leaving = true;
  } catch (e) {
    // Never leave the view faded out and locked: say what went wrong instead.
    console.error(e);
    zoom = null; viewAlpha = 1;
    setStatus('Could not show this page', String(e && e.message || e));
  } finally {
    busy = false;
  }
}

// A PDF (the resumes): its pages side by side on the drum, keeping the environment
// of the page you came from. Pick a page to pull it in close to read; pick it again
// to send it back.
function showPdf(page) {
  if (!env) useEnvironment(null);
  backBtn.mesh.position.x = 0;
  const v = view = { page, kind: 'pdf', items: [], previews: [], minX: 0, maxX: 0 };
  const addItem = (panel, x, y, action = null) => {
    const it = { panel, mesh: panel.mesh, x, y, w: panel.wM, h: panel.hM, action };
    v.items.push(it); drum.add(panel.mesh);
    return it;
  };
  const title = titlePanel(page.title, Math.min(2.2, 0.4 + page.title.length * 0.042));
  addItem(title, 0, L.CENTER_Y + PAGE_H / 2 + 0.16);
  scroll = 0; scrollVel = 0; scrollTarget = null;
  openPdf(page.data).then(async (doc) => {
    if (v.closed) { doc.pages.forEach((pg) => pg.panel.dispose()); doc.close(); return; }
    v.doc = doc;
    let x = 0;
    doc.pages.forEach((pg, i) => {
      if (i) x += doc.pages[i - 1].wM / 2 + 0.12 + pg.wM / 2;
      const it = addItem(pg.panel, x, L.CENTER_Y, { type: 'zoom' });
      it.zoom = 0; it.zoomTo = 0;
    });
    v.maxX = x;
    for (const pg of doc.pages) { if (v.closed) return; await pg.render(); }
  }).catch((e) => { if (!v.closed) setStatus('Could not open this PDF', String(e && e.message || e)); });
}

function back() {
  if (busy) return;
  if (stack.length) { const prev = stack.pop(); saveStack(); return navigate(prev, { push: false }); }
  if (view && view.page.backHref) return navigate(view.page.backHref, { push: false });
}

function updateBackButton() {
  backBtn.mesh.visible = stack.length > 0 || !!(view && view.page.backHref);
}

async function exitTo(href) {
  fadeTarget = 1;
  await sleep(350);
  const session = renderer.xr.getSession();
  if (session) { try { await session.end(); } catch (e) { /* already ended */ } }
  location.href = href;
  // If we're still here a moment later (a download, or a page that didn't load),
  // lift the fade so coming back into VR isn't a black screen.
  setTimeout(() => { fadeTarget = 0; }, 1500);
}
// Coming back to this page with the browser's Back button can restore it exactly
// as it was left, faded to black for the exit: lift the fade.
window.addEventListener('pageshow', () => { fadeTarget = 0; fade = 0; });

function activate(it) {
  if (!it || !it.action) return;
  const a = it.action;
  if (a.type === 'back') return back();
  if (a.type === 'zoom') {
    const on = !it.zoomTo;
    for (const o of view.items) if (o.zoomTo) o.zoomTo = 0;
    it.zoomTo = on ? 1 : 0;
    if (on) scrollTarget = it.x;
    return;
  }
  if (a.type === 'page') return navigate(a.href, { from: it.owner || it });
  // A Launch into this engine (chery-winder.com in VR) stays in VR.
  const inner = engineTarget(a.href);
  if (inner) return navigate(inner, { from: it.owner || it });
  return exitTo(a.href); // browser, launch
}

// If href opens this engine, the page it would open; otherwise null.
function engineTarget(href) {
  try {
    const u = new URL(href, location.href);
    const here = new URL('./', location.href);
    if (u.origin !== here.origin || !(u.pathname === here.pathname || u.pathname === here.pathname + 'index.html')) return null;
    return new URL(u.searchParams.get('page') || '../index.html', u.href).href;
  } catch { return null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Pictures and previews ────────────────────────────────────────────────────

const imgQueue = []; let imgActive = 0;
function loadImage(src) {
  return new Promise((resolve, reject) => { imgQueue.push({ src, resolve, reject }); pump(); });
}
function pump() {
  while (imgActive < 4 && imgQueue.length) {
    const job = imgQueue.shift(); imgActive++;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => { imgActive--; job.resolve(img); pump(); };
    img.onerror = () => { imgActive--; job.reject(new Error('image ' + job.src)); pump(); };
    img.src = job.src;
  }
}

function loadItemImage(it) {
  it.loading = true;
  loadImage(it.lazySrc).then((img) => {
    if (it.dead) return;
    it.img = img;
    if (it.panel.setImage) it.panel.setImage(img); else if (it.redraw) it.redraw(!!it.hovered, img);
  }).catch(() => { /* leave the placeholder */ });
}

async function loadPreview(pv) {
  const page = await read(pv.href);
  if (pv.dead) return;
  if (page.kind === 'browser') { pv.mesh.visible = false; pv.disabled = true; return; }
  pv.panel.title = (page.heading && page.heading.title) || page.title;
  pv.panel.palette = (page.bg && page.bg.palette) || DEFAULT_PALETTE;
  pv.panel.kind = page.kind;
  pv.panel.redraw(null, false);
  if (page.hero && page.hero.src) loadImage(page.hero.src).then((img) => { if (!pv.dead) { pv.img = img; pv.panel.redraw(img, !!pv.hovered); } }).catch(() => {});
}


// ── Input ────────────────────────────────────────────────────────────────────

const raycaster = new THREE.Raycaster();
const tmpM = new THREE.Matrix4();
const pointers = []; // { id, ray, hit, hovered, ctrl, source, grip, ... }

// Mouse
const mouse = { id: 'mouse', ndc: new THREE.Vector2(), inside: false, down: false, dragged: 0, button: 0, hovered: null, hit: null };
let yaw = 0, pitch = 0;
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  mouse.inside = true;
  if (!mouse.down) return;
  mouse.dragged += Math.abs(e.movementX) + Math.abs(e.movementY);
  if (view && view.kind === 'app' && mouse.onApp) return;
  if (mouse.button === 2) { yaw -= e.movementX * 0.004; pitch -= e.movementY * 0.004; }
  else { scroll -= e.movementX / 320; scrollVel = -e.movementX / 320 * 60; pitch -= e.movementY * 0.003; }
  pitch = Math.max(-1.2, Math.min(1.2, pitch));
});
canvas.addEventListener('pointerleave', () => { mouse.inside = false; });
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  mouse.down = true; mouse.button = e.button; mouse.dragged = 0;
  mouse.onApp = !!(mouse.hit && mouse.hit.object === app.mesh);
  if (mouse.onApp && e.button === 0) app.press(mouse.hit.uv);
});
canvas.addEventListener('pointerup', (e) => {
  if (mouse.onApp && e.button === 0 && mouse.hit && mouse.hit.object === app.mesh) app.release(mouse.hit.uv);
  else if (mouse.onApp && e.button === 0) app.release(new THREE.Vector2(0.5, 0.5));
  else if (e.button === 0 && mouse.dragged < 6) activate(mouse.hovered);
  mouse.down = false; mouse.onApp = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); scrollVel += (e.deltaY + e.deltaX) * 0.012; }, { passive: false });

const keysDown = new Set();
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { back(); return; }
  if (view && view.kind === 'app') { if (!e.repeat) app.key('keydown', keyFromEvent(e)); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); return; }
  if (e.code === 'Backspace') { back(); e.preventDefault(); return; }
  keysDown.add(e.code);
});
window.addEventListener('keyup', (e) => {
  if (view && view.kind === 'app') { app.key('keyup', keyFromEvent(e)); return; }
  keysDown.delete(e.code);
});
window.addEventListener('blur', () => keysDown.clear());

// Controllers
function rayLine() {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  return { line, dot };
}
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  scene.add(ctrl);
  const vis = rayLine();
  ctrl.add(vis.line); scene.add(vis.dot); vis.line.visible = vis.dot.visible = false;
  const p = { id: 'ctrl' + i, ctrl, vis, source: null, hovered: null, hit: null, grip: null, keys: new Set(), btn: [] };
  ctrl.addEventListener('connected', (e) => { if (e.data && !e.data.hand) { p.source = e.data; vis.line.visible = true; } });
  ctrl.addEventListener('disconnected', () => { p.source = null; vis.line.visible = vis.dot.visible = false; });
  ctrl.addEventListener('selectstart', () => {
    p.selectOn = p.hovered;
    if (p.hovered) return;                 // an on-screen button: pressed on release
    if (handLayout(p).trigger) return;     // the trigger is a key in this demo (see pollGamepads)
    if (p.hit && p.hit.object === app.mesh) { p.onApp = true; app.press(p.hit.uv); }
  });
  ctrl.addEventListener('selectend', () => {
    if (p.onApp) { app.release(p.hit && p.hit.object === app.mesh ? p.hit.uv : new THREE.Vector2(0.5, 0.5)); p.onApp = false; return; }
    if (p.hovered && p.hovered === p.selectOn) activate(p.hovered);
    p.selectOn = null;
  });
  ctrl.addEventListener('squeezestart', () => { p.grip = { az: azimuth(ctrl), lastT: performance.now() }; });
  ctrl.addEventListener('squeezeend', () => { p.grip = null; });
  pointers.push(p);
}
function azimuth(obj) {
  obj.getWorldPosition(tmpV);
  return Math.atan2(tmpV.x - stage.position.x, -(tmpV.z - stage.position.z));
}
const tmpV = new THREE.Vector3();

function pollGamepads(dt) {
  let stick = 0;
  for (const p of pointers) {
    const gp = p.source && p.source.gamepad;
    if (!gp) continue;
    const ax = gp.axes.length > 2 ? gp.axes[2] : 0, ay = gp.axes.length > 3 ? gp.axes[3] : 0;
    const pressed = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const edge = (i) => { const now = pressed(i), was = !!p.btn[i]; p.btn[i] = now; return now && !was; };
    const bPress = edge(5), aPress = edge(4);
    if (view && view.kind === 'app') {
      // The demo's controller layout (controls.js). B/Y is always back; pointing at an
      // on-screen button, the trigger or A/X presses it instead of the demo's keys.
      const h = handLayout(p);
      const onUi = !!p.hovered;
      const want = new Set();
      if (h.stick) {
        if (ax < -0.5 && h.stick.left) want.add(h.stick.left);
        if (ax > 0.5 && h.stick.right) want.add(h.stick.right);
        if (ay < -0.5 && h.stick.up) want.add(h.stick.up);
        if (ay > 0.5 && h.stick.down) want.add(h.stick.down);
      }
      if (h.a && pressed(4) && !(onUi || p.aOnUi)) want.add(h.a);
      if (h.trigger && pressed(0) && !(onUi || p.selectOn)) want.add(h.trigger);
      if (h.grip && pressed(1)) want.add(h.grip);
      for (const k of [...p.keys]) if (!want.has(k)) setKey(p, k, false);
      for (const k of want) setKey(p, k, true);
      if (aPress && onUi) { p.aOnUi = true; activate(p.hovered); }
      if (!pressed(4)) p.aOnUi = false;
      if (bPress) back();
      continue;
    }
    for (const k of [...p.keys]) setKey(p, k, false);
    if (Math.abs(ax) > 0.2) stick += (ax - Math.sign(ax) * 0.2) / 0.8;
    if (bPress) back();
    if (aPress && p.hovered) activate(p.hovered);
    // grip and drag the drum
    if (p.grip) {
      const az = azimuth(p.ctrl);
      let d = az - p.grip.az; if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      p.grip.az = az;
      scroll -= d * L.R * 1.6;
      scrollVel = dt > 0 ? -d * L.R * 1.6 / dt : 0;
    }
  }
  if (stick) scrollVel = stick * 2.2;
}
// Keys held for the demo, counted across both hands so one hand letting go of a
// key the other still holds doesn't release it.
const held = new Map();
function setKey(p, name, on) {
  if (!KEYS[name]) return;
  if (on && !p.keys.has(name)) {
    p.keys.add(name);
    const n = (held.get(name) || 0) + 1; held.set(name, n);
    if (n === 1) app.key('keydown', KEYS[name]);
  } else if (!on && p.keys.has(name)) {
    p.keys.delete(name);
    const n = (held.get(name) || 1) - 1;
    if (n <= 0) { held.delete(name); app.key('keyup', KEYS[name]); } else held.set(name, n);
  }
}
function releaseAllKeys() { for (const p of pointers) for (const k of [...p.keys]) setKey(p, k, false); }
function handLayout(p) {
  if (!view || view.kind !== 'app' || !view.controls) return {};
  const hand = p.source && p.source.handedness === 'left' ? 'left' : 'right';
  return view.controls.hands[hand] || {};
}

// ── Frame loop ───────────────────────────────────────────────────────────────

let last = performance.now(), time = 0, placedHead = false;
const interactive = [];

function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  const xr = renderer.xr.isPresenting;

  // Stage at head height in VR
  if (xr && !placedHead) {
    const cam = renderer.xr.getCamera();
    cam.getWorldPosition(tmpV);
    if (tmpV.y > 0.3) { stage.position.y = tmpV.y; placedHead = true; }
  }
  if (!xr) { camera.rotation.set(pitch, yaw, 0); }

  // Drum scrolling
  pollGamepads(dt);
  if (!xr && view && view.kind === 'content') {
    const k = (keysDown.has('ArrowRight') || keysDown.has('KeyD') ? 1 : 0) - (keysDown.has('ArrowLeft') || keysDown.has('KeyA') ? 1 : 0);
    if (k) scrollVel = k * 2.2;
  }
  const dragging = mouse.down && mouse.button === 0 || pointers.some((p) => p.grip);
  if (dragging || Math.abs(scrollVel) > 0.3) scrollTarget = null;
  if (scrollTarget !== null && !dragging) {
    scroll += (scrollTarget - scroll) * Math.min(1, dt * 6);
    if (Math.abs(scrollTarget - scroll) < 0.002) scrollTarget = null;
  }
  if (!dragging) {
    scroll += scrollVel * dt;
    scrollVel *= Math.pow(0.04, dt);
  }
  if (view) {
    const lo = view.minX, hi = view.maxX;
    if (scroll < lo) { scroll += (lo - scroll) * Math.min(1, dt * 8); if (scrollVel < 0) scrollVel *= 0.5; }
    if (scroll > hi) { scroll += (hi - scroll) * Math.min(1, dt * 8); if (scrollVel > 0) scrollVel *= 0.5; }
  }

  // Page fade
  if (!busy && viewAlpha < 1) viewAlpha = Math.min(1, viewAlpha + dt / FADE_IN);
  if (busy) viewAlpha = Math.max(0, viewAlpha - dt / FADE_OUT);

  // Place panels around the drum
  interactive.length = 0;
  if (view) {
    for (const it of view.items) {
      if (it.fixed) { it.mesh.material.opacity = viewAlpha; if (it.action) interactive.push(it.mesh); it.mesh.userData.item = it; continue; }
      const a = (it.x - scroll) / L.R;
      if (it.zoomTo !== undefined) it.zoom += (it.zoomTo - it.zoom) * Math.min(1, dt * 6);
      placeOnDrum(it.mesh, a, L.R - (it.hovered ? 0.04 : 0) - (it.zoom || 0) * (L.R - 1.3), it.y);
      const vis = Math.abs(a) < VISIBLE_A;
      it.mesh.visible = vis;
      const edge = Math.abs(a) > FADE_A ? 1 - (Math.abs(a) - FADE_A) / (VISIBLE_A - FADE_A) : 1;
      it.mesh.material.opacity = Math.max(0, edge) * viewAlpha;
      const s = it.hovered ? 1.05 : 1; it.mesh.scale.set(s, s, 1);
      if (vis && it.lazySrc && !it.loading && Math.abs(a) < LOAD_A) loadItemImage(it);
      it.mesh.userData.item = it;
      if (vis && it.action && viewAlpha > 0.5) interactive.push(it.mesh);
    }
    for (const pv of view.previews) {
      if (pv === (zoom && zoom.pv) || pv.disabled) continue;
      const a = (pv.x - scroll) / L.R;
      placeOnDrum(pv.mesh, a, L.FAR_R, pv.y + Math.sin(time * 0.8 + pv.phase) * 0.12);
      pv.mesh.visible = Math.abs(a) < 1.6;
      pv.mesh.material.opacity = viewAlpha * (pv.hovered || (pv.owner && pv.owner.hovered) ? 1 : 0.85);
      const s = pv.hovered || (pv.owner && pv.owner.hovered) ? 1.12 : 1; pv.mesh.scale.set(s, s, 1);
      pv.mesh.userData.item = pv;
      if (pv.mesh.visible && viewAlpha > 0.5) interactive.push(pv.mesh);
    }
  }
  // A link preview flying in
  if (zoom) {
    zoom.t = Math.min(1, zoom.t + dt / ZOOM);
    const k = 1 - Math.pow(1 - zoom.t, 3);
    const pv = zoom.pv;
    placeOnDrum(pv.mesh, zoom.a0 * (1 - k), L.FAR_R + (1.9 - L.FAR_R) * k, zoom.y0 + (0.05 - zoom.y0) * k);
    pv.mesh.scale.set(1, 1, 1);
    if (zoom.leaving) {
      pv.mesh.material.opacity = Math.max(0, 1 - viewAlpha * 1.4);
      if (viewAlpha >= 1) { if (pv.mesh.parent) pv.mesh.parent.remove(pv.mesh); pv.panel.dispose(); pv.dead = true; zoom = null; }
    } else pv.mesh.material.opacity = 1;
  }
  if (backBtn.mesh.visible) interactive.push(backBtn.mesh);
  backBtn.mesh.userData.item = backItem;
  if (app.mesh.visible) interactive.push(app.mesh);
  app.mat.opacity = viewAlpha;
  if (appTitle) appTitle.mat.opacity = viewAlpha;

  // Pointers
  updatePointer(mouse, !xr && mouse.inside ? (() => { raycaster.setFromCamera(mouse.ndc, camera); return raycaster; })() : null);
  for (const p of pointers) {
    if (!xr || !p.source) { if (p.hovered) setHover(p, null); p.vis.dot.visible = false; continue; }
    tmpM.identity().extractRotation(p.ctrl.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(p.ctrl.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpM);
    updatePointer(p, raycaster);
    const len = p.hit ? p.hit.distance : 3;
    p.vis.line.scale.z = len;
    p.vis.dot.visible = !!p.hit;
    if (p.hit) p.vis.dot.position.copy(p.hit.point);
  }

  // App panel
  if (view && view.kind === 'app') {
    app.update(now);
    if (app.status === 'nocanvas' && !statusPanel) setStatus('This page has no canvas to show', 'It\u2019s made of page elements rather than a canvas, so it can\u2019t be shown on a panel. Use “Open in browser” below, or BACK.');
  }

  // Environment
  if (env) env.update(dt, time, envPointers(xr), stage.position);

  // Fade to black
  fade += (fadeTarget - fade) * Math.min(1, dt * 8);
  fadeMat.opacity = fade; fadeMesh.visible = fade > 0.002;

  renderer.render(scene, camera);
}

// Pointer rays for the environment: where each one points and whether its trigger is held.
const envRays = [{ id: 'mouse', origin: new THREE.Vector3(), dir: new THREE.Vector3() }, ...[0, 1].map((i) => ({ id: 'ctrl' + i, origin: new THREE.Vector3(), dir: new THREE.Vector3() }))];
function envPointers(xr) {
  const out = [];
  if (!xr && mouse.inside) {
    raycaster.setFromCamera(mouse.ndc, camera);
    const r = envRays[0];
    r.origin.copy(raycaster.ray.origin); r.dir.copy(raycaster.ray.direction);
    r.pressed = mouse.down && mouse.button === 0 && !mouse.onApp;
    out.push(r);
  }
  if (xr) pointers.forEach((p, i) => {
    if (!p.source) return;
    const r = envRays[i + 1];
    tmpM.identity().extractRotation(p.ctrl.matrixWorld);
    r.origin.setFromMatrixPosition(p.ctrl.matrixWorld);
    r.dir.set(0, 0, -1).applyMatrix4(tmpM);
    const gp = p.source.gamepad;
    r.pressed = !!(gp && gp.buttons[0] && gp.buttons[0].pressed);
    out.push(r);
  });
  return out;
}

function placeOnDrum(mesh, a, r, y) {
  mesh.position.set(Math.sin(a) * r, y, -Math.cos(a) * r);
  mesh.rotation.set(0, -a, 0);
}

function updatePointer(p, ray) {
  let hit = null;
  if (ray) {
    const hits = ray.intersectObjects(interactive, false);
    hit = hits.find((h) => h.object.visible) || null;
  }
  p.hit = hit;
  if (hit && hit.object === app.mesh) {
    if (p.hovered) setHover(p, null);
    app.hover(hit.uv);
    return;
  }
  setHover(p, hit ? hit.object.userData.item : null);
}

function setHover(p, it) {
  if (p.hovered === it) return;
  if (p.hovered) { p.hovered.hovered = false; if (p.hovered.redraw) p.hovered.redraw(false, p.hovered.img); if (p.hovered.far) p.hovered.panel.redraw(p.hovered.img, false); }
  p.hovered = it;
  if (it) {
    it.hovered = true;
    if (it.redraw) it.redraw(true, it.img);
    if (it.far) it.panel.redraw(it.img, true);
    const gp = p.source && p.source.gamepad;
    try { if (gp && gp.hapticActuators && gp.hapticActuators[0]) gp.hapticActuators[0].pulse(0.15, 20); } catch (e) { /* no haptics */ }
  }
  canvas.style.cursor = mouse.hovered || (mouse.hit && mouse.hit.object === app.mesh) ? 'pointer' : 'grab';
}

renderer.setAnimationLoop(frame);

// ── Start ────────────────────────────────────────────────────────────────────

const overlay = document.getElementById('overlay');
const status = document.getElementById('xr-status');
const vrBtn = document.getElementById('enter-vr');
const deskBtn = document.getElementById('enter-desktop');
const exitLink = document.getElementById('exit-2d');

const params = new URLSearchParams(location.search);
const startUrl = new URL(params.get('page') || '../index.html', location.href).href;
exitLink.href = startUrl;

if (!navigator.xr) {
  vrBtn.disabled = true;
  status.textContent = 'WebXR isn’t available here. Use the Meta Quest Browser, or explore on the desktop.';
} else {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    vrBtn.disabled = !ok;
    status.textContent = ok ? 'Headset ready.' : 'This browser can’t do immersive VR. Explore on the desktop instead.';
  }).catch(() => { vrBtn.disabled = true; });
}

vrBtn.addEventListener('click', async () => {
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    await renderer.xr.setSession(session);
    placedHead = false;
    fadeTarget = 0; fade = 0;   // never start a session faded out
    overlay.classList.add('hidden');
    session.addEventListener('end', () => {
      overlay.classList.remove('hidden');
      stage.position.y = EYE_DESKTOP;
      camera.position.set(0, EYE_DESKTOP, 0);
    });
  } catch (e) {
    console.error(e);
    status.textContent = 'Could not start VR: ' + e.message;
  }
});
deskBtn.addEventListener('click', () => { overlay.classList.add('hidden'); document.body.classList.add('desktop'); });

// Keep the current page in the link back to the 2D site
const hudLink = document.getElementById('exit-2d-hud');
setInterval(() => { if (current) exitLink.href = hudLink.href = current; }, 1000);

current = null;
navigate(startUrl, { push: false });

// For tests and debugging
window.__engine = { get env() { return env; }, get backButton() { return backBtn.mesh; }, get fade() { return fade; }, get fadeTarget() { return fadeTarget; }, get view() { return view; }, get scroll() { return scroll; }, set scroll(v) { scroll = v; scrollVel = 0; }, navigate, back, get busy() { return busy; }, app, activate, get stack() { return stack; } };
