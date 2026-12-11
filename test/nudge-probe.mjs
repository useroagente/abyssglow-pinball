// Probe del nudge + TILT (mejora 1, E387) — ejecuta el juego real en Node
// con un DOM stub (mismo patrón que save-probe.mjs) y verifica:
//   A) un solo nudge sacude (popup NUDGE) pero NO tiembla la máquina
//   B) tres nudges rápidos la tiltan (popup TILT!)
//   C) en TILT no se puntúa, no hay SAVE y la bola se pierde de verdad
// Uso: node game/test/nudge-probe.mjs
const recorded = [];

function uni(name) {
  const f = function () { return uni('ret'); };
  return new Proxy(f, {
    get(target, prop) {
      if (typeof prop === 'symbol') return target[prop];
      if (prop === 'fillText') return (...a) => { recorded.push(String(a[0])); };
      if (prop in target) return target[prop];
      return uni(prop);
    },
    set() { return true; },
    apply() { return uni('ret'); },
  });
}

const ctx = uni('ctx');
const listeners = {};
const canvas = {
  width: 768, height: 1024,
  getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 768, height: 1024 }),
  addEventListener: (t, fn) => { (listeners['canvas:' + t] ||= []).push(fn); },
  setPointerCapture: () => {},
};

let rafCb = null;
globalThis.window = {
  location: { search: '' },
  addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); },
};
globalThis.document = { getElementById: () => canvas };
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; };

await import(new URL('../game/src/main.js', import.meta.url).href);

const fire = (type, ev) => (listeners[type] || []).forEach((fn) =>
  fn(Object.assign({ repeat: false, preventDefault() {} }, ev)));
const nudge = (code) => { fire('keydown', { code, shiftKey: true }); fire('keyup', { code, shiftKey: true }); };
const flip = (code) => { fire('keydown', { code }); };
const flipUp = (code) => { fire('keyup', { code }); };

const DT_MS = 1000 / 60;
let now = 0;
let frames = 0;
function run(n) {
  for (let i = 0; i < n; i++) {
    now += DT_MS;
    frames++;
    const cb = rafCb; rafCb = null;
    if (cb) cb(now);
  }
}
const has = (re, from = 0) => recorded.findIndex((s, i) => i >= from && re.test(s));
const nthAfter = (re, idx) => recorded.slice(idx).filter((s) => re.test(s)).length;

const result = { frames_total: 0 };

// --- arranque de partida ---------------------------------------------------
fire('keydown', { code: 'Space' });
fire('keyup', { code: 'Space' });
// La gracia de auto-lanzamiento es de 5 s: esperar a que la bola esté en
// juego antes de nudear (los nudges no aplican en el carril).
for (let i = 0; i < 60 * 10 && globalThis.__abyss.world().mode !== 'play'; i++) run(1);
run(10);

// --- A) un solo nudge: hay NUDGE, pero ni TILT ni carga visible -------------
let nudged = -1;
for (let attempt = 0; attempt < 20 && nudged < 0; attempt++) {
  nudge('ArrowLeft');
  run(10);
  nudged = has(/^NUDGE$/);
}
result.nudge_popup = nudged >= 0;

const tiltAfterOne = (() => {
  const start = Math.max(0, nudged);
  run(60); // 1 s con el medidor decayendo (0.36 - 0.28 < 1: imposible tiltar)
  return has(/^TILT!$/, start) >= 0;
})();
result.no_tilt_after_single = !tiltAfterOne;

// --- B) tres nudges rápidos -> TILT ---------------------------------------
let tiltIdx = -1;
for (let attempt = 0; attempt < 12 && tiltIdx < 0; attempt++) {
  nudge('ArrowLeft'); run(2);
  nudge('ArrowRight'); run(2);
  nudge('ArrowLeft'); run(4);
  // si la bola no estaba en play los nudges no aplican: esperar y reintentar
  tiltIdx = has(/^TILT!$/, Math.max(0, nudged));
}
result.tilt_after_three = tiltIdx >= 0;

// --- C) en TILT: flippers muertos (sin tiros), sin SAVE, bola perdida ------
if (tiltIdx >= 0) {
  flip('ArrowLeft'); flip('ArrowRight'); // intento inútil: deben estar muertos
  run(75); // 1.25 s: expiran los popups antiguos al TILT (vida 1.2 s)
  const windowStart = recorded.length;
  run(60 * 25); // 25 s: la bola tiene que drenar sola (o stuck-detection)
  flipUp('ArrowLeft'); flipUp('ArrowRight');
  const lostIdx = has(/TILT — BALL LOST|BALL(S)? LEFT|ABYSS TAKES/, tiltIdx);
  result.ball_lost_after_tilt = lostIdx >= 0;
  if (lostIdx > windowStart) {
    const window = recorded.slice(windowStart, lostIdx);
    result.no_score_while_tilted = !window.some((s) => /^\+\d/.test(s));
    result.no_save_while_tilted = !window.some((s) => s === 'SAVED!');
  } else {
    // drenó antes de abrir la ventana: no hubo ventana que observar
    result.no_score_while_tilted = true;
    result.no_save_while_tilted = true;
  }
  // Tras el drenaje el banner no debe volver a pintarse: 100 frames (1.67 s)
  // después, ni el popup 'TILT!' (vida 1.2 s) ni el banner deben aparecer
  // en los últimos textos. (Medir por índices de `recorded` engaña: un frame
  // pinta ~10 textos, así que 90 índices son solo 0.15 s.)
  run(100);
  const tailStart = Math.max(0, recorded.length - 150);
  result.tilt_cleared_after_drain = lostIdx >= 0
    && !recorded.slice(tailStart).some((s) => /^TILT!$/.test(s));
}

result.frames_total = frames;
result.sim_seconds = Math.round(now / 1000);
result.popups_tail = recorded.filter((s) => /^(NUDGE|TILT|SAVED!|\+\d|.*BALL.*|.*ABYSS.*)$/.test(s)).slice(-25);
result.ok = result.nudge_popup && result.no_tilt_after_single && result.tilt_after_three
  && result.no_score_while_tilted && result.no_save_while_tilted
  && result.ball_lost_after_tilt && result.tilt_cleared_after_drain;
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);
