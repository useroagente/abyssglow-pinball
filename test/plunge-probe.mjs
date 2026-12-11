// Probe del plunger a mano (mejora 2, E388) — ejecuta el juego real en Node
// con un DOM stub (mismo patrón que nudge-probe.mjs) y verifica:
//   A) con la mano en el plunger el saque automático NO dispara (se posterga)
//   B) soltar el plunger dispara con la carga acumulada (potencia variable)
//   C) un saque flojo vuelve al carril SIN costar una bola (relane)
//   D) un balón que nadie toca sigue saliendo solo y a potencia completa
// Uso: node game/test/plunge-probe.mjs
import { PLUNGE_SPEED } from '../game/src/table.js';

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

const W = () => globalThis.__abyss.world();
const G = () => globalThis.__abyss.game();

const fire = (type, ev) => (listeners[type] || []).forEach((fn) =>
  fn(Object.assign({ repeat: false, preventDefault() {} }, ev)));
const hold = () => fire('keydown', { code: 'Space' });
const letGo = () => fire('keyup', { code: 'Space' });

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
const has = (re) => recorded.some((s) => re.test(s));
const power = () => Math.abs(W().ball.vy) / PLUNGE_SPEED;

const result = {};

// --- arranque: Space arranca la partida con la mano ya en el plunger -----
// Pitfall E388: soltar Space justo tras arrancar YA es un saque válido
// (y sin tocar el plunger antes sale a potencia completa), así que la
// prueba arranca con la mano apretada y no suelta hasta la sección B.
hold();
run(1); // frame de arranque: newGame() con la mano aún apretada
result.started = G().state === 'play' && W().mode === 'lane';
result.no_early_launch = W().mode === 'lane'; // sin soltar, nada dispara

// --- A) la mano en el plunger posterga el saque automático ----------------
run(90); // 1,5 s < grace de auto-lanzamiento (5 s): sin soltar, nada sale
result.auto_postponed_while_held = W().mode === 'lane';
result.charging = G().plungeCharge > 0.5;

// --- B) soltar dispara con la carga (aquí ya cargado al 100 %) -------------
letGo();
run(3);
result.release_launches = W().mode === 'play';
const fullPower = power();
result.full_charge_power = fullPower > 0.85 && fullPower < 1.15;

// --- esperar a que la bola drene para probar el siguiente saque -----------
let drained = false;
for (let i = 0; i < 60 * 60 && !drained; i++) { run(1); drained = W().mode === 'lane'; }
result.drain_back_to_lane = drained;
if (drained) {
  const ballsBefore = G().balls;
  recorded.length = 0;

  // --- C) saque flojo: tap -> potencia mínima -> vuelve al carril ----------
  hold();
  run(15); // 0,25 s de carga (< 0,9 s: queda flojo)
  const weakCharge = G().plungeCharge;
  letGo();
  run(3);
  result.weak_release_launches = W().mode === 'play';
  result.weak_is_weaker = weakCharge > 0.05 && weakCharge < 0.5
    && power() < 0.65 && power() < fullPower * 0.75;

  let relane = false;
  for (let i = 0; i < 60 * 8 && !relane; i++) { run(1); relane = W().mode === 'lane'; }
  result.weak_returns_to_cradle = relane;
  result.cradle_popup = has(/BACK TO THE CRADLE/);
  result.no_ball_lost_on_soft_plunge = G().balls === ballsBefore;

  // --- D) nadie lo toca: el saque automático sale solo y a tope -----------
  const ballsBeforeAuto = G().balls;
  let autoLaunch = false;
  // La gracia de auto-lanzamiento es de 5 s: esperar de sobra (8 s) para que
  // un balón que nadie toca salga solo y a tope.
  for (let i = 0; i < 60 * 8 && !autoLaunch; i++) { run(1); autoLaunch = W().mode === 'play'; }
  result.auto_launches_untouched = autoLaunch;
  result.auto_full_power = autoLaunch && power() > 0.85 && power() < 1.15;
  result.no_ball_lost_waiting = G().balls === ballsBeforeAuto;
}

result.frames_total = frames;
result.sim_seconds = Math.round(now / 1000);
result.ok = result.started && result.no_early_launch && result.auto_postponed_while_held
  && result.charging && result.release_launches && result.full_charge_power
  && result.drain_back_to_lane && result.weak_release_launches && result.weak_is_weaker
  && result.weak_returns_to_cradle && result.cradle_popup && result.no_ball_lost_on_soft_plunge
  && result.auto_launches_untouched && result.auto_full_power && result.no_ball_lost_waiting;
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);
