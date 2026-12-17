// App host: shows a single-canvas page (a demo, a game) on one panel in VR.
//
// The page runs in a hidden same-origin <iframe> built from its own HTML, with
// a <base> so its relative files load, and a small shim that takes over
// requestAnimationFrame. The engine ticks that shim from its own frame loop,
// so the page keeps animating inside an immersive session (where the window's
// own animation frames stop). Its biggest <canvas> becomes a live texture.
//
// Input: the controller ray / mouse on the panel becomes mouse and pointer
// events at the same spot in the page; keys are forwarded as keyboard events.

import * as THREE from 'three';

const W = 1280, H = 720;

const SHIM = `<script>(function(){
  var q = [], id = 0;
  window.requestAnimationFrame = function (cb) { q.push([++id, cb]); return id; };
  window.cancelAnimationFrame = function (i) { for (var k = 0; k < q.length; k++) if (q[k][0] === i) { q.splice(k, 1); return; } };
  window.__vrTick = function (t) { var run = q; q = []; for (var k = 0; k < run.length; k++) { try { run[k][1](t); } catch (e) { console.error(e); } } };
})();<\/script>`;

export class AppHost {
  constructor({ onNavigate }) {
    this.onNavigate = onNavigate;
    this.iframe = null;
    this.canvas = null;
    this.tex = null;
    this.mat = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, side: THREE.DoubleSide, transparent: true });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.userData.app = this;
    this.aspect = 16 / 9;
    this.height = 1.15;
    this.status = 'idle'; // idle | loading | running | nocanvas
    this.lastHover = null;
    this.down = false;
  }

  async open(page) {
    this.close();
    this.status = 'loading';
    this.url = page.url;
    let html = page.html;
    if (!html) { const r = await fetch(page.url); html = await r.text(); }
    const base = `<base href="${page.url.replace(/"/g, '&quot;')}">`;
    const m = html.match(/^\s*<!doctype[^>]*>/i);
    html = m ? m[0] + base + SHIM + html.slice(m[0].length) : base + SHIM + html;

    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    Object.assign(f.style, { position: 'fixed', left: '0', top: '0', width: W + 'px', height: H + 'px', border: '0', zIndex: '-1', pointerEvents: 'none' });
    let first = true;
    f.addEventListener('load', () => {
      if (first) { first = false; return; }
      // The page navigated itself (a link inside it was clicked): follow it in VR.
      let href = null;
      try { href = f.contentWindow.location.href; } catch (e) { /* cross-origin */ }
      if (href && href !== 'about:srcdoc') this.onNavigate(href);
    });
    f.srcdoc = html;
    document.body.appendChild(f);
    this.iframe = f;
    this.openedAt = performance.now();
  }

  close() {
    if (this.iframe) { this.iframe.remove(); this.iframe = null; }
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    this.mat.map = null; this.mat.color.set(0x000000); this.mat.needsUpdate = true;
    this.canvas = null;
    this.status = 'idle';
  }

  get win() { try { return this.iframe && this.iframe.contentWindow; } catch (e) { return null; } }
  get doc() { try { return this.iframe && this.iframe.contentDocument; } catch (e) { return null; } }

  /** Call once per frame. */
  update(now) {
    const win = this.win;
    if (!win) return;
    if (win.__vrTick) win.__vrTick(now);
    // (Re)find the biggest canvas every half second: p5 and three.js make theirs late.
    if (!this.nextScan || now > this.nextScan) {
      this.nextScan = now + 500;
      const doc = this.doc;
      let best = null, area = 0;
      if (doc) doc.querySelectorAll('canvas').forEach((c) => { const a = c.width * c.height; if (a > area) { area = a; best = c; } });
      if (best && best !== this.canvas) this.attach(best);
      if (!best && this.status === 'loading' && now - this.openedAt > 2500) this.status = 'nocanvas';
    }
    if (this.canvas) {
      const a = this.canvas.width / Math.max(1, this.canvas.height);
      if (Math.abs(a - this.aspect) > 0.01) this.setAspect(a);
      this.tex.needsUpdate = true;
    }
  }

  attach(canvas) {
    if (this.tex) this.tex.dispose();
    this.canvas = canvas;
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    this.mat.map = this.tex; this.mat.color.set(0xffffff); this.mat.needsUpdate = true;
    this.status = 'running';
    this.setAspect(canvas.width / Math.max(1, canvas.height));
  }

  setAspect(a) {
    this.aspect = a;
    let h = this.height, w = h * a;
    if (w > 2.2) { w = 2.2; h = w / a; }
    this.mesh.scale.set(w, h, 1);
  }

  // ── Input ──

  /** Map a uv on the panel to a point in the page, and the element there. */
  at(uv) {
    const doc = this.doc;
    if (!doc || !this.canvas) return null;
    const r = this.canvas.getBoundingClientRect();
    const x = r.left + uv.x * r.width, y = r.top + (1 - uv.y) * r.height;
    return { x, y, el: doc.elementFromPoint(x, y) || this.canvas };
  }

  pointer(type, uv, buttons = 0) {
    const win = this.win, p = this.at(uv);
    if (!win || !p) return;
    const init = { clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, bubbles: true, cancelable: true, view: win, button: 0, buttons };
    const pType = { mousemove: 'pointermove', mousedown: 'pointerdown', mouseup: 'pointerup' }[type];
    if (pType && win.PointerEvent) p.el.dispatchEvent(new win.PointerEvent(pType, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    p.el.dispatchEvent(new win.MouseEvent(type, init));
    if (type === 'mouseup') p.el.dispatchEvent(new win.MouseEvent('click', init));
  }

  hover(uv) {
    if (!uv) { this.lastHover = null; return; }
    if (this.lastHover && Math.abs(this.lastHover.x - uv.x) < 0.001 && Math.abs(this.lastHover.y - uv.y) < 0.001) return;
    this.lastHover = uv.clone();
    this.pointer('mousemove', uv, this.down ? 1 : 0);
  }
  press(uv) { this.down = true; this.pointer('mousedown', uv, 1); }
  release(uv) { this.down = false; this.pointer('mouseup', uv, 0); }

  key(type, { key, code, keyCode }) {
    const win = this.win, doc = this.doc;
    if (!win || !doc) return;
    const ev = new win.KeyboardEvent(type, { key, code, bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
    Object.defineProperty(ev, 'which', { get: () => keyCode });
    (doc.activeElement || doc.body || doc).dispatchEvent(ev);
  }
}

/** Key descriptions for the controller → keyboard mapping. */
export const KEYS = {
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  Space: { key: ' ', code: 'Space', keyCode: 32 },
};
// Letter keys: KeyA … KeyZ
for (let c = 65; c <= 90; c++) {
  const ch = String.fromCharCode(c);
  KEYS['Key' + ch] = { key: ch.toLowerCase(), code: 'Key' + ch, keyCode: c };
}

export function keyFromEvent(e) {
  return { key: e.key, code: e.code, keyCode: e.keyCode };
}
