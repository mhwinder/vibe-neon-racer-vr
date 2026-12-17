// Procedural sound, no files: wind that rises with speed, flap whumps, splashes, a quack, and
// leaves rustling when you clip a treetop.
export class Audio {
  constructor() { this.ok = false; }

  init() {
    if (this.ok) { this.ctx.resume(); return; }
    try {
      const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(ctx.destination);
      const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      // wind bed
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 400; this.windF.Q.value = 0.7;
      this.windG = ctx.createGain(); this.windG.gain.value = 0;
      src.connect(this.windF).connect(this.windG).connect(this.master); src.start();
      // leaves
      const src2 = ctx.createBufferSource(); src2.buffer = buf; src2.loop = true; src2.playbackRate.value = 0.7;
      this.leafF = ctx.createBiquadFilter(); this.leafF.type = 'highpass'; this.leafF.frequency.value = 2500;
      this.leafG = ctx.createGain(); this.leafG.gain.value = 0;
      src2.connect(this.leafF).connect(this.leafG).connect(this.master); src2.start();
      this.ok = true;
    } catch (e) { console.warn('No audio', e); }
  }

  tick(speed, canopy, cloud) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const w = Math.min(1, Math.max(0, (speed - 2) / 35));
    this.windG.gain.setTargetAtTime(0.03 + w * w * 0.45 + cloud * 0.05, t, 0.15);
    this.windF.frequency.setTargetAtTime(250 + speed * 28, t, 0.2);
    this.leafG.gain.setTargetAtTime(canopy > 0 ? 0.15 + canopy * 0.4 : 0, t, 0.05);
  }

  burst(dur, f0, f1, gain, type = 'lowpass', q = 0.8) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  flap() { this.burst(0.22, 900, 180, 0.35); }
  splash(s) { this.burst(0.25 + s * 0.6, 3000, 250, 0.25 + s * 0.5, 'lowpass', 0.5); this.burst(0.12, 6000, 1500, 0.1 + s * 0.15, 'highpass'); }

  quack() {
    if (!this.ok) return;
    const ctx = this.ctx;
    for (const [dt, p] of [[0, 1], [0.2, 0.92]]) {
      const t = ctx.currentTime + dt;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(520 * p, t); o.frequency.exponentialRampToValueAtTime(260 * p, t + 0.16);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 1100; f1.Q.value = 4;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 2400; f2.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      o.connect(f1).connect(g); o.connect(f2).connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 0.2);
    }
  }
}
