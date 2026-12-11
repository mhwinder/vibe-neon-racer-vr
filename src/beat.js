// The beat: visuals pulse with the music's kick drum. When audio isn't running
// (or before the first click) an internal clock at the same tempo keeps time.

export const BPM = 118;

export const Beat = {
  level: 0,     // 1 on a kick, decays fast
  count: 0,     // kicks so far
  bar: 0,       // 0..1 sawtooth over each bar (4 beats)
  next: 0,
  listeners: [],
  on(fn) { this.listeners.push(fn); },
};

export function updateBeat(dt, audio, now) {
  let hits = 0;
  if (audio && audio.ok) hits = audio.pollKicks();
  else if (now >= Beat.next) { hits = 1; Beat.next = now + 60 / BPM; }
  Beat.level *= Math.exp(-dt * 7);
  for (let i = 0; i < hits; i++) {
    Beat.level = 1;
    Beat.count++;
    for (const f of Beat.listeners) f(Beat.count);
  }
  Beat.bar = ((Beat.count % 4) + (1 - Beat.level)) / 4;
}
