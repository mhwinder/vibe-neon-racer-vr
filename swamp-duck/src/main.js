// SWAMP DUCK: bootstrap and frame loop.
import * as THREE from 'three';
import { BUILD, FLY, COMFORT, LOOK, CLOUD_VIEW, SWAMP } from './config.js';
import { World } from './world.js';
import { Duck, Pilot } from './flight.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Wings, DuckModel } from './body.js';
import { Ripples, Vignette, Panel, textLines } from './fx.js';
import { U, makeSkyMaterial, makeWaterMaterial } from './materials.js';
import { clamp } from './noise.js';

const params = new URLSearchParams(location.search);
const _v = new THREE.Vector3(), _e = new THREE.Euler();

const HELP = [
  '# SWAMP DUCK',
  'Flap your arms to fly: fast downstrokes',
  'Lower one wing to turn that way',
  'Tilt both wrists up to climb, down to dive',
  'Hold the grips (or bring hands in) to tuck and dive',
  'Glide down onto the water to land; flap to take off',
  'Stick: steer and pitch · trigger: flap · right stick: paddle',
  'A / X quack · B recenter · Y stats',
];

class Game {
  constructor() {
    const canvas = document.getElementById('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shots') });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local');
    this.renderer.xr.setFoveation(1);
    // ?fb=0.8 renders VR at 80% resolution (trade sharpness for frame rate)
    if (params.has('fb')) this.renderer.xr.setFramebufferScaleFactor(clamp(parseFloat(params.get('fb')) || 1, 0.2, 1.5));
    this.renderer.setClearColor(new THREE.Color(LOOK.sky));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 4000);
    this.rig = new THREE.Group();
    this.rig.add(this.camera);
    this.scene.add(this.rig);

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), makeSkyMaterial());
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(2 * CLOUD_VIEW, 2 * CLOUD_VIEW).rotateX(-Math.PI / 2), makeWaterMaterial(LOOK.waterTint));
    this.water.renderOrder = 1; this.water.frustumCulled = false;
    this.scene.add(this.water);

    const seed = params.has('seed') ? parseInt(params.get('seed'), 10) || SWAMP.seed : SWAMP.seed;
    this.world = new World(this.scene, seed);
    this.duck = new Duck();
    if (params.get('start') === 'water') { this.duck.pos.y = FLY.eye; this.duck.vel.set(0, 0, 0); }
    this.pilot = new Pilot();
    this.input = new Input(this.renderer, this.rig, canvas);
    this.audio = new Audio();
    this.wings = new Wings(this.rig);
    this.model = new DuckModel(this.scene);
    this.ripples = new Ripples(this.scene);
    this.vignette = new Vignette(this.camera);

    this.hud = new Panel(512, 128, 0.24, 0.06);
    this.hud.mesh.position.set(0, -0.16, -0.6);
    this.hud.mesh.visible = false;
    this.camera.add(this.hud.mesh);
    this.help = new Panel(1024, 520, 1.3, 0.66);
    this.help.draw((g, w, h) => textLines(g, w, h, HELP));
    this.help.mesh.visible = false;
    this.rig.add(this.help.mesh);
    this.loading = new Panel(512, 96, 0.5, 0.094);
    this.loading.mesh.position.set(0, 0, -1);
    this.loading.mesh.visible = false;
    this.camera.add(this.loading.mesh);

    this.head0 = new THREE.Vector3();
    this.bodyYaw = 0;
    this.chase = !params.has('fp');
    this.showStats = params.has('stats');
    this.started = false;
    this.playing = false;
    this.frozen = params.has('freeze');
    this.time = 0;
    this.last = performance.now();
    this.fps = 0; this.fpsAcc = 0; this.fpsN = 0;
    this.xrFrames = 0;
    this.helpT = 0; this.strokes = 0;
    this.wakeT = 0;
    this.cloud = 0;

    this.setupDom();
    window.addEventListener('resize', () => this.onResize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  get xr() { return this.renderer.xr.isPresenting; }

  recenter() {
    this.head0.copy(this.camera.position);
    _e.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.bodyYaw = _e.y;
    this.pilot.bodyYaw = this.bodyYaw;
    // the help card sits ahead of where you now face
    const c = Math.cos(this.bodyYaw), s = Math.sin(this.bodyYaw);
    this.help.mesh.position.set(this.head0.x - s * 1.6, this.head0.y - 0.05, this.head0.z - c * 1.6);
    this.help.mesh.rotation.set(0, this.bodyYaw, 0);
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    U.uTime.value = this.time;
    const xr = this.xr, inp = this.input;
    inp.update();
    if (xr) { if (this.xrFrames++ === 2) this.recenter(); } else this.xrFrames = 0;

    // buttons
    const L = inp.left, R = inp.right;
    if (L.aPressed || R.aPressed || inp.keyPressed('KeyQ')) this.audio.quack();
    if (R.bPressed) this.recenter();
    if (L.bPressed || inp.keyPressed('KeyF')) this.showStats = !this.showStats;
    if (inp.keyPressed('KeyC')) this.chase = !this.chase;
    if (inp.keyPressed('KeyN')) { const u = new URL(location.href); u.searchParams.set('seed', String((Math.random() * 1e5) | 0)); location.href = u.toString(); }

    const head = xr ? this.camera.position : this.head0;
    const ctl = this.pilot.update(dt, inp, head, xr);

    // hold still until the swamp round you is grown
    if (!this.started && this.world.ready) {
      const m = this.world.missingNear(this.duck.pos, 300);
      if (m.total > 0 && m.n === 0) { this.started = true; this.setStatus(null); }
      else this.setStatus(`Growing the swamp… ${m.total - m.n}/${m.total}`);
    }
    // fly only once you've picked VR or desktop (the swamp grows behind the start card meanwhile)
    if (this.started && this.playing && !this.frozen) this.duck.step(dt, ctl, this.world);
    this.world.update(this.duck.pos, this.duck.vel, dt, this.time);
    this.feedback(dt, ctl);

    // place the rig so your resting head is the duck's eye
    const ry = this.duck.yaw - (xr ? this.bodyYaw : 0);
    this.rig.rotation.set(0, ry, 0);
    _v.copy(xr ? this.head0 : new THREE.Vector3()).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ry);
    this.rig.position.copy(this.duck.pos).sub(_v);
    if (!xr) this.placeDesktopCamera();
    this.rig.updateMatrixWorld(true);
    this.camera.getWorldPosition(_v);

    // clouds: white out when you're in one
    const cd = this.world.cloudDepth(_v);
    this.cloud += (cd - this.cloud) * Math.min(1, dt * 5);
    U.uCloudFog.value = this.cloud * 0.92;
    this.sky.position.copy(_v);
    this.water.position.set(_v.x, 0, _v.z);

    this.wings.update(this.camera.position, this.bodyYaw, inp, xr);
    this.model.update(dt, this.duck, this.pilot, !xr && this.chase);
    this.ripples.update(dt);
    this.vignette.update(dt, xr ? COMFORT.vignette * clamp(Math.abs(this.duck.yawRate || 0) / 1.1, 0, 1) : 0);
    this.audio.tick(this.duck.speed(), this.duck.canopy, this.cloud);
    this.updateHelp(dt);
    this.updateStats(dt);
    this.renderer.render(this.scene, this.camera);
    inp.endFrame();
  }

  placeDesktopCamera() {
    const cam = this.camera, lk = this.input.look;
    if (this.chase) {
      const back = this.duck.onWater ? 3.2 : 5.5, up = this.duck.onWater ? 1.0 : 1.6;
      const c = Math.cos(lk.yaw), s = Math.sin(lk.yaw), cp = Math.cos(lk.pitch * 0.8), sp = Math.sin(lk.pitch * 0.8);
      cam.position.set(s * back * cp, up - sp * back, c * back * cp);
      this.rig.updateMatrixWorld(true);
      cam.lookAt(_v.copy(this.duck.pos).add(new THREE.Vector3(0, 0.4, 0)));
    } else {
      cam.position.set(0, 0, 0);
      cam.rotation.set(lk.pitch, lk.yaw, 0, 'YXZ');
    }
  }

  feedback(dt, ctl) {
    const d = this.duck, L = this.input.left, R = this.input.right;
    if (this.pilot.strokeStart) {
      this.audio.flap();
      L.pulse(0.25, 25); R.pulse(0.25, 25);
      this.strokes++;
      if (d.onWater) this.ripples.spawn(d.pos.x, d.pos.z, 1.2, 1.2);
    }
    for (const e of d.events) {
      if (e.type === 'splash') {
        this.audio.splash(e.strength);
        L.pulse(0.4 + e.strength * 0.5, 90, true); R.pulse(0.4 + e.strength * 0.5, 90, true);
        for (let k = 0; k < 3; k++) this.ripples.spawn(d.pos.x, d.pos.z, 1 + k * 0.9 + e.strength * 2, 1.6 + k * 0.5);
      } else if (e.type === 'takeoff') {
        this.ripples.spawn(d.pos.x, d.pos.z, 1.5, 1.4);
      }
    }
    d.events.length = 0;
    if (d.canopy > 0) { L.pulse(0.15 + d.canopy * 0.4, 30); R.pulse(0.15 + d.canopy * 0.4, 30); }
    if (d.onWater) {
      const sp = Math.hypot(d.vel.x, d.vel.z);
      this.wakeT -= dt * (0.6 + sp);
      if (this.wakeT < 0 && sp > 0.4) { this.wakeT = 1.2; this.ripples.spawn(d.pos.x, d.pos.z, 0.6, 1.8); }
    }
  }

  updateHelp(dt) {
    if (!this.xr) { this.help.mesh.visible = false; return; }
    if (this.started) this.helpT += dt;
    this.help.mesh.visible = this.helpT < 25 && this.strokes < 6;
  }

  setStatus(text) {
    this.statusText = text;
    const el = document.getElementById('loading');
    if (el) { el.textContent = text || ''; el.style.display = text ? 'block' : 'none'; }
    this.loading.mesh.visible = !!text && this.xr;
    if (text && this.xr && this.loading.lastText !== text) {
      this.loading.lastText = text;
      this.loading.draw((g, w, h) => textLines(g, w, h, [text], { top: 60, size: 30 }));
    }
  }

  updateStats(dt) {
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc < 0.5) return;
    this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0;
    const d = this.duck, info = this.renderer.info.render, ws = this.world.stats;
    const l1 = `${this.fps.toFixed(0)} fps · ${(d.speed() * 3.6).toFixed(0)} km/h · ${d.pos.y.toFixed(0)} m${d.onWater ? ' · floating' : ''} · flap ${this.pilot.lastStroke.toFixed(1)}`;
    const st = this.world.drawStats();
    const l2 = `${info.calls} draws · ${Math.round(st.inst / 1000)}k things · ${ws.chunks} chunks${ws.pending ? ' (' + ws.pending + ' to do)' : ''}`;
    this.hud.mesh.visible = this.showStats && this.xr;
    if (this.hud.mesh.visible) this.hud.draw((g, w, h) => textLines(g, w, h, [l1, l2], { top: 50, size: 24, lh: 40 }));
    const dom = document.getElementById('hud');
    if (dom) { dom.style.display = this.showStats ? 'block' : 'none'; dom.textContent = `${l1}\n${l2}`; }
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  setupDom() {
    const overlay = document.getElementById('overlay');
    const vrBtn = document.getElementById('enter-vr');
    const deskBtn = document.getElementById('enter-desktop');
    const status = document.getElementById('xr-status');
    document.getElementById('build').textContent = BUILD;
    const show = v => { overlay.classList.toggle('hidden', !v); document.body.classList.toggle('playing', !v); this.playing = !v; };
    if (params.has('play')) show(false);
    deskBtn.addEventListener('click', () => { this.audio.init(); show(false); });

    if (!navigator.xr) {
      vrBtn.disabled = true;
      status.textContent = 'WebXR isn’t available here. Open this page in the Meta Quest browser (HTTPS or localhost).';
      return;
    }
    navigator.xr.isSessionSupported('immersive-vr').then(ok => {
      vrBtn.disabled = !ok;
      status.textContent = ok ? 'Headset ready. Sit or stand with room to spread your arms, then ENTER VR.' : 'This browser can’t do immersive VR. Try the Quest browser.';
    }).catch(() => { vrBtn.disabled = true; });

    vrBtn.addEventListener('click', async () => {
      this.audio.init();
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
        await this.renderer.xr.setSession(session);
        show(false);
        this.xrFrames = 0;
        this.helpT = 0; this.strokes = 0;
        session.addEventListener('end', () => {
          show(true);
          this.camera.position.set(0, 0, 0);
          this.camera.rotation.set(0, 0, 0);
          this.head0.set(0, 0, 0); this.bodyYaw = 0; this.pilot.bodyYaw = 0;
        });
      } catch (e) {
        console.error(e);
        status.textContent = 'Could not start VR: ' + e.message;
      }
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    const g = window.game = new Game();
    // for tests and screenshots
    window.__duck = {
      game: g, duck: g.duck, world: g.world, pilot: g.pilot,
      get started() { return g.started; },
      setPose(x, y, z, yaw = 0, speed = 0) {
        g.duck.pos.set(x, y, z); g.duck.yaw = yaw; g.duck.pitch = 0;
        g.duck.vel.set(-Math.sin(yaw) * speed, 0, -Math.cos(yaw) * speed);
      },
      freeze(v = true) { g.frozen = v; },
      look(yaw, pitch) { g.input.look.yaw = yaw; g.input.look.pitch = pitch; },
      chase(v) { g.chase = v; },
    };
  } catch (e) {
    console.error(e);
    const s = document.getElementById('xr-status');
    if (s) s.textContent = 'Startup error: ' + e.message;
  }
});
