// ABYSS GLOW — sound. Everything here is synthesised in the browser with
// oscillators and noise buffers: no audio files, nothing loaded from anywhere.

let ctx = null;

function audio() {
  if (ctx === null) {
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      ctx = Ctor ? new Ctor() : false;
    } catch (err) {
      ctx = false;
    }
  }
  if (ctx && ctx.state === 'suspended') {
    try { ctx.resume(); } catch (err) { /* gesture still pending */ }
  }
  return ctx || null;
}

function tone(freq, dur, type, gain, slideTo, delay) {
  const ac = audio();
  if (!ac) return;
  try {
    const t0 = ac.currentTime + (delay || 0);
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  } catch (err) { /* audio is a garnish, never a gate */ }
}

function bubble(base) {
  tone(base, 0.16, 'sine', 0.1, base * 2.4, 0);
  tone(base * 1.5, 0.1, 'sine', 0.05, base * 3, 0.05);
}

export const sfx = {
  bumper() { tone(660, 0.14, 'triangle', 0.13, 1320); tone(990, 0.1, 'sine', 0.06, 1980, 0.02); },
  sling() { tone(420, 0.09, 'square', 0.06, 760); },
  target() { tone(880, 0.1, 'triangle', 0.1, 660); },
  ramp() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'sine', 0.09, f * 1.5, i * 0.09)); },
  wall() { tone(220, 0.05, 'sine', 0.035, 160); },
  flip() { tone(150, 0.05, 'square', 0.045, 90); },
  launch() { tone(180, 0.35, 'sawtooth', 0.07, 900); bubble(700); },
  save() { [784, 988, 1175].forEach((f, i) => tone(f, 0.14, 'sine', 0.09, f, i * 0.07)); },
  drain() { tone(300, 0.7, 'sine', 0.11, 70); bubble(320); },
  mult() { [659, 880, 1175, 1568].forEach((f, i) => tone(f, 0.2, 'triangle', 0.1, f, i * 0.08)); },
  jackpot() { [784, 988, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.24, 'sawtooth', 0.1, f, i * 0.06)); },
  spinner() { tone(1200, 0.08, 'square', 0.06, 1800); tone(1600, 0.06, 'triangle', 0.05, 2400, 0.03); },
  nudge() { tone(96, 0.16, 'sine', 0.14, 54); tone(150, 0.09, 'triangle', 0.06, 90, 0.02); },
  // Combo chain: a rising 4-note sting so chained shots feel (and sound) like
  // a streak, distinct from the softer ramp/save motifs.
  combo() { [523, 659, 880, 1319].forEach((f, i) => tone(f, 0.12, 'square', 0.07, f * 1.25, i * 0.05)); },
  tilt() { tone(140, 0.55, 'square', 0.08, 62); tone(70, 0.7, 'sawtooth', 0.06, 40, 0.05); },
  over() { [523, 440, 349, 262].forEach((f, i) => tone(f, 0.34, 'triangle', 0.1, f * 0.75, i * 0.16)); },
  start() { [392, 523, 659, 880].forEach((f, i) => tone(f, 0.22, 'sine', 0.09, f, i * 0.07)); },
};
