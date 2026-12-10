// Corre un modo ?shot= del juego en Node (DOM stub) para verificar que los
// modos de captura/auditoría siguen funcionando tras tocar las reglas.
// Uso: node game/test/shot-run.mjs audit|play|start|end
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
const canvas = {
  width: 768, height: 1024,
  getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 768, height: 1024 }),
  addEventListener: () => {},
  setPointerCapture: () => {},
};
const shot = process.argv[2] || 'audit';
globalThis.window = { location: { search: `?shot=${shot}` }, addEventListener: () => {} };
globalThis.document = { getElementById: () => canvas };
globalThis.requestAnimationFrame = () => {};

const origLog = console.log;
console.log = (...a) => origLog('LOG:', ...a);
await import(new URL('../game/src/main.js', import.meta.url).href);
console.log = origLog;
console.log('SHOT:', shot, '| draw_frames_texts:', recorded.length, '| distinct:', [...new Set(recorded)].length);
