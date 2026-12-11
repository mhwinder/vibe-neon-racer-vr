// 100% procedural Web Audio: two panned jet voices, wind, impacts, tunnelling
// static, whooshes, beeps — plus a tiny synthwave groove. No asset files.

export class Audio {
  constructor() {
    this.ctx = null;
    this.musicOn = true;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Shared noise buffer.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.jets = [-0.75, 0.75].map((pan) => this.makeJet(pan));

    // Wind rush that grows with speed.
    const wn = ctx.createBufferSource();
    wn.buffer = this.noise; wn.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.Q.value = 0.7; this.windFilter.frequency.value = 400;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    wn.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wn.start();

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 18000;
    this.musicFilter.Q.value = 0.9;
    this.musicGain.connect(this.musicFilter).connect(this.master);
    this.kicks = [];
    this.nextNote = 0;
    this.step = 0;
  }

  makeJet(pan) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 60;
    const osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 30;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const nGain = ctx.createGain(); nGain.gain.value = 0.35;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 300; filter.Q.value = 4;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const panner = ctx.createStereoPanner(); panner.pan.value = pan;
    const o2g = ctx.createGain(); o2g.gain.value = 0.4;
    osc.connect(filter); osc2.connect(o2g).connect(filter); n.connect(nGain).connect(filter);
    filter.connect(gain).connect(panner).connect(this.master);
    osc.start(); osc2.start(); n.start();
    return { osc, osc2, filter, gain };
  }

  get ok() { return !!this.ctx; }
  get now() { return this.ctx.currentTime; }

  /** Continuous engine sound. thrust in [-1, 1], speed in m/s. */
  setEngines(tL, tR, speed, active) {
    if (!this.ok) return;
    const t = this.now;
    [tL, tR].forEach((th, i) => {
      const j = this.jets[i];
      const a = active ? Math.abs(th) : 0;
      j.gain.gain.setTargetAtTime(0.05 + a * 0.22 * (active ? 1 : 0) + (active ? 0.02 : -0.05), t, 0.05);
      const f = 45 + speed * 2.2 + a * 70;
      j.osc.frequency.setTargetAtTime(f, t, 0.08);
      j.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
      j.filter.frequency.setTargetAtTime(180 + a * 1600 + speed * 18, t, 0.06);
    });
    this.windGain.gain.setTargetAtTime(active ? Math.min(0.35, speed / 120) : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(300 + speed * 30, t, 0.2);
  }

  silenceEngines() { this.setEngines(0, 0, 0, false); }

  env(node, peak, attack, decay) {
    const t = this.now;
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  tone(type, f0, f1, peak, attack, decay, pan = 0) {
    if (!this.ok) return;
    const ctx = this.ctx, t = this.now;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + attack + decay);
    const g = ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = pan;
    o.connect(g).connect(p).connect(this.master);
    this.env(g, peak, attack, decay);
    o.start(t); o.stop(t + attack + decay + 0.05);
  }

  burst(freq, q, peak, attack, decay, pan = 0, type = 'bandpass', sweepTo = null) {
    if (!this.ok) return;
    const ctx = this.ctx, t = this.now;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
    const g = ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = pan;
    s.connect(f).connect(g).connect(p).connect(this.master);
    this.env(g, peak, attack, decay);
    s.start(t, Math.random()); s.stop(t + attack + decay + 0.05);
  }

  impact(strength = 1, pan = 0) {
    this.burst(900, 1.2, 0.5 * strength, 0.003, 0.25, pan);
    this.tone('square', 180, 60, 0.18 * strength, 0.003, 0.18, pan);
  }
  tunnel() {
    this.tone('sine', 900, 40, 0.3, 0.01, 0.9);
    this.burst(3000, 0.4, 0.35, 0.05, 0.8, 0, 'highpass');
  }
  retrack() { this.tone('triangle', 220, 660, 0.18, 0.01, 0.35); }
  whoosh(pan) { this.burst(1600, 1.5, 0.22, 0.04, 0.3, pan, 'bandpass', 300); }
  beep(hi = false) { this.tone('square', hi ? 880 : 440, hi ? 880 : 440, 0.18, 0.005, hi ? 0.5 : 0.18); }
  boost() { this.tone('sawtooth', 200, 1200, 0.2, 0.02, 0.6); this.burst(2000, 0.6, 0.3, 0.02, 0.5, 0, 'bandpass', 6000); }
  eject() { this.tone('sawtooth', 120, 1600, 0.25, 0.05, 1.1); this.burst(800, 0.5, 0.45, 0.02, 1.2, 0, 'bandpass', 5000); }
  dive() { this.tone('sawtooth', 1400, 90, 0.22, 0.05, 1.0); this.burst(5000, 0.5, 0.4, 0.05, 1.0, 0, 'bandpass', 400); }
  lap() { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone('square', f, f, 0.12, 0.005, 0.2), i * 90)); }
  record() { [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => this.tone('square', f, f, 0.14, 0.005, 0.3), i * 110)); }
  ui() { this.tone('square', 1200, 1500, 0.07, 0.002, 0.05); }
  error() { this.tone('square', 160, 110, 0.15, 0.005, 0.25); }

  // ── Groove ──────────────────────────────────────────────
  setMusic(on, level = 0.22) {
    if (!this.ok) return;
    this.musicGain.gain.setTargetAtTime(on && this.musicOn ? level : 0, this.now, 0.4);
  }

  tickMusic() {
    if (!this.ok) return;
    const ctx = this.ctx;
    const spb = 60 / 118 / 4;
    if (this.nextNote < ctx.currentTime) this.nextNote = ctx.currentTime + 0.05;
    while (this.nextNote < ctx.currentTime + 0.2) {
      const st = this.step % 64;
      const t = this.nextNote;
      const roots = [45, 45, 41, 43];
      const root = roots[Math.floor(st / 16)];
      const arp = [0, 12, 7, 12, 3, 12, 7, 15];
      const note = root + arp[st % 8];
      this.musicNote(note, t, spb * 0.9, 'sawtooth', st % 2 ? 0.07 : 0.11);
      if (st % 4 === 0) this.kick(t);
      if (st % 4 === 2) this.hat(t);
      if (st % 8 === 4) this.snare(t);
      this.nextNote += spb;
      this.step++;
    }
  }

  musicNote(midi, t, dur, type, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(300, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.musicGain);
    o.start(t); o.stop(t + dur + 0.02);
  }
  /** How many scheduled kicks have actually sounded since the last poll. */
  pollKicks() {
    const now = this.ctx.currentTime;
    let n = 0;
    while (this.kicks.length && this.kicks[0] <= now) { this.kicks.shift(); n++; }
    return Math.min(n, 2);
  }

  /** Muffle the music (Hz). Used while hovering in the sky and while tunnelling. */
  setMuffle(hz, tau = 0.25) {
    if (!this.ok) return;
    this.musicFilter.frequency.setTargetAtTime(hz, this.now, tau);
  }

  /** Underwater-then-back sweep for quantum tunnelling. */
  muffleSweep() {
    if (!this.ok) return;
    const f = this.musicFilter.frequency, t = this.now;
    f.cancelScheduledValues(t);
    f.setValueAtTime(f.value, t);
    f.exponentialRampToValueAtTime(260, t + 0.15);
    f.setTargetAtTime(18000, t + 0.7, 0.35);
  }

  /** Big sub drop for GO and new records. */
  drop() {
    this.tone('sine', 110, 32, 0.55, 0.01, 1.2);
    this.burst(400, 0.4, 0.35, 0.01, 0.9, 0, 'lowpass', 60);
  }

  /** Rising noise swell (countdown). */
  riser(dur = 3) {
    if (!this.ok) return;
    const ctx = this.ctx, t = this.now;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    s.connect(f).connect(g).connect(this.master);
    s.start(t); s.stop(t + dur + 0.1);
  }

  /** Shimmering arpeggio sparkle for fireworks. */
  sparkle() {
    [1318, 1568, 1976, 2637].forEach((f, i) => setTimeout(() => this.tone('triangle', f, f * 1.01, 0.06, 0.002, 0.25, (i % 2 ? 0.5 : -0.5)), i * 45));
  }

  kick(t) {
    this.kicks.push(t);
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(this.musicGain); o.start(t); o.stop(t + 0.3);
  }
  hat(t) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    s.connect(f).connect(g).connect(this.musicGain); s.start(t, Math.random()); s.stop(t + 0.06);
  }
  snare(t) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    s.connect(f).connect(g).connect(this.musicGain); s.start(t, Math.random()); s.stop(t + 0.2);
  }
}
