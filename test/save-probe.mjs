// Probe de comportamiento del ball save (8 s) — ejecuta el juego real en Node
// con un DOM stub, sin tocar los flipper, y cuenta cuántos drains se salvan.
// Uso: node game/test/save-probe.mjs [segundos-simulados]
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

const fire = (type, code) => (listeners[type] || []).forEach((fn) => fn({ code, repeat: false, preventDefault() {} }));

// Arranca la partida (Space) y NO pulsa ningún flipper en todo el run.
fire('keydown', 'Space');
fire('keyup', 'Space');

const SECONDS = Number(process.argv[2]) || 240; // la gracia de auto-lanzamiento + el guardian central alargan la partida
const DT_MS = 1000 / 60;
let now = 0;
const savedCount = () => recorded.filter((s, i) => s === 'SAVED!' && recorded[i - 1] !== 'SAVED!').length;
const lostCount = () => recorded.filter((s, i) => /BALLS? LEFT/.test(s) && !/BALLS? LEFT/.test(recorded[i - 1] || '')).length;
const overCount = () => recorded.filter((s) => s.includes('ABYSS TAKES')).length;

for (let i = 0; i < SECONDS * 60; i++) {
  now += DT_MS;
  const cb = rafCb; rafCb = null;
  if (cb) cb(now);
  if (overCount() > 0) break;
}

console.log(JSON.stringify({
  sim_seconds: Math.round(now / 1000),
  saved: savedCount(),
  balls_lost: lostCount(),
  game_over: overCount() > 0,
  popups: recorded.slice(-12),
  first: recorded.slice(0, 25),
  distinct: [...new Set(recorded)].slice(0, 30),
}, null, 1));
