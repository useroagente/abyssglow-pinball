// Probe del bucle del thermal vent (hilo 202612091908) — ejecuta el juego
// real en Node con un DOM stub (mismo patrón que plunge-probe.mjs) y mide si
// la bola puede ciclar para siempre
//   canal izquierdo (RAMP.zone) -> ride -> bumpers -> canal izquierdo ...
// sin llegar nunca a los flippers ni drenar.
//
// El bug se reportó JUGANDO, así que el probe simula a un jugador (saque con
// Space, flippers cuando la bola baja, algún nudge) en vez de dejar la bola
// morir sola en tres drenajes. Con la bola viva minutos, el ciclo es
// alcanzable: salir del vent por (318,238), rebotar en los bumpers, caer por
// el hombro izquierdo de la cúpula hasta el canal… y si rampCd (1,2 s) ya
// caducó, volver a ser capturada. La bola nunca baja por el centro, así que
// los flippers no sirven de nada y el jugador no puede salir de ahí.
//
// Métricas:
//   vent_entries        — veces que la bola fue capturada por el vent
//   vent_denied         — veces que el vent la rechazó (ya la había llevado)
//   max_cycles          — máximo de rides consecutivas SIN haber visitado la
//                         zona de flippers ni drenado entre medias
//   flipper_visits      — la bola llegó a la zona de flippers (progreso real)
//   drains              — bolas perdidas (play -> lane)
//   ok                  — ciclos acotados (<= 1, el tope del fix) Y la bola
//                         terminó drenando o en la zona de flippers, y el
//                         mecanismo responde: declina la 2ª captura y se
//                         rearma al llegar a los flippers
//
// Uso: node game/test/vent-probe.mjs                  -> barrido de 12 seeds
//       node game/test/vent-probe.mjs [seg] [seed]    -> una partida
// La seed cambia el jitter del saque (rng mulberry32 de main.js), así que
// cada seed traza una partida distinta: el bucle depende de dónde caiga la
// bola tras salir del vent.
const SECONDS = Number(process.argv[2]) || 60;
const SEED = Number(process.argv[3]) || 1;
const INPUT = (process.argv[4] || 'input') !== 'idle';
const recorded = [];

// --- barrido: el bug depende de la seed, una sola partida no basta ---------
// Seeds escogidas de un barrido de 240: incluyen las que más ciclan (30 y 20
// llegaron a 12 y 11 rides seguidos sin llegar a los flippers ni drenar) y
// algunas que no ciclan, para que el probe falle si el fix solo funciona en
// el caso fácil.
if (process.argv.length <= 2) {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const self = fileURLToPath(import.meta.url);
  const seeds = [1, 2, 5, 11, 16, 20, 30, 35, 41, 48, 52, 60];
  const runs = [];
  for (const seed of seeds) {
    const r = spawnSync(process.execPath, [self, '120', String(seed)], { encoding: 'utf8' });
    let parsed = null;
    try { parsed = JSON.parse(r.stdout); } catch { /* se reporta abajo */ }
    runs.push(parsed && parsed.seed === seed ? parsed
      : { seed, ok: false, error: (r.stderr || r.stdout || '').slice(0, 300) });
  }
  const summary = {
    mode: 'sweep',
    seconds_per_seed: 120,
    seeds,
    runs: runs.map((r) => ({
      seed: r.seed, ok: r.ok, sim_seconds: r.sim_seconds,
      vent_entries: r.vent_entries, vent_denied: r.vent_denied,
      max_cycles: r.max_cycles, drains: r.drains,
      flipper_visits: r.flipper_visits, error: r.error,
    })),
    worst_max_cycles: Math.max(...runs.map((r) => r.max_cycles ?? 99)),
    total_vent_entries: runs.reduce((a, r) => a + (r.vent_entries || 0), 0),
    total_vent_denied: runs.reduce((a, r) => a + (r.vent_denied || 0), 0),
    all_ok: runs.every((r) => r.ok === true),
  };
  summary.ok = summary.all_ok;
  console.log(JSON.stringify(summary, null, 1));
  process.exit(summary.ok ? 0 : 1);
}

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
  location: { search: SEED === 1 ? '' : `?seed=${SEED}` },
  addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); },
};
globalThis.document = { getElementById: () => canvas };
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; };

await import(new URL('../game/src/main.js', import.meta.url).href);

const W = () => globalThis.__abyss.world();
const G = () => globalThis.__abyss.game();

const fire = (type, ev) => (listeners[type] || []).forEach((fn) =>
  fn(Object.assign({ repeat: false, preventDefault() {} }, ev)));

// --- conteo de eventos: la cola de physics se vacía cada frame, así que se
// envuelve con un Proxy antes de que main.js la consuma --------------------
const tally = {};
function arm(w) {
  if (w.__probeArmed) return;
  const raw = w.events;
  w.events = new Proxy(raw, {
    get(target, prop, recv) {
      if (prop === 'push') {
        return (...items) => {
          for (const it of items) tally[it.type] = (tally[it.type] || 0) + 1;
          return Reflect.apply(Array.prototype.push, target, items);
        };
      }
      return Reflect.get(target, prop, recv);
    },
  });
  w.__probeArmed = true;
}

const DT_MS = 1000 / 60;
let now = 0;
let frames = 0;
let playerEnabled = INPUT; // se apaga durante el chequeo escenificado
function run(n) {
  for (let i = 0; i < n; i++) {
    now += DT_MS;
    frames++;
    if (playerEnabled) player();
    arm(W());
    const cb = rafCb; rafCb = null;
    if (cb) cb(now);
  }
}

// --- un jugador de teclado, humano y determinista --------------------------
// Space mantiene el plunger cargado y lo suelta; los flippers se aprietan
// cuando la bola baja hacia ellos; de vez en cuando un nudge (Shift+flecha).
const key = (code, down, extra) => fire(down ? 'keydown' : 'keyup',
  Object.assign({ code }, extra));
const held = { ArrowLeft: false, ArrowRight: false, Space: false };
function setKey(code, down) {
  if (held[code] === down) return;
  held[code] = down;
  key(code, down);
}
let flipHold = 0;
let plungeHold = 0;
let nudgeAt = 0; // cadencia del nudge anti-outlane (1 por 1,2 s)
function player() {
  const w = W();
  const b = w.ball;

  // Saque: cargar ~0,85 s (casi la carga completa, PLUNGE_CHARGE_S=0,9) y
  // soltar — un pulgar humano que quiere mandar la bola al campo de bumpers
  if (w.mode === 'lane' && G().state === 'play') {
    setKey('Space', true);
    if (++plungeHold > 51) { setKey('Space', false); plungeHold = 0; }
  } else {
    plungeHold = 0;
    setKey('Space', false);
  }

  // Flippers: misma política que el autopilot de los modos ?shot= de
  // main.js (se mantienen partidas vivas en el audit de 180 s): gatillo
  // cuando la bola desciende hacia la boca, y los dos si ya está muy abajo.
  const down = w.mode === 'play' && b.vy > 0 && b.y > 820;
  const left = down && b.x < 384 && b.x > 230;
  const right = down && b.x >= 384 && b.x < 540;
  const both = down && b.y > 900;
  setKey('ArrowLeft', left || both);
  setKey('ArrowRight', right || both);

  // Nudge "anti-outlane": la bola baja por el canal izquierdo hacia la
  // garganta y el jugador la empuja a la derecha para devolverla al campo
  // (Shift+→). Cadencia 1,2 s: el medidor de tilt gana 0,36 por sacudida y
  // se vacía a 0,28/s, así que a este ritmo se lenta pero no se tiltia.
  if (w.mode === 'play' && b.x < 215 && b.y > 600 && b.vy > 0
      && now / 1000 >= nudgeAt) {
    nudgeAt = now / 1000 + 1.2;
    key('ArrowRight', true, { shiftKey: true });
    key('ArrowRight', false, { shiftKey: true });
  }
}

// Zona de flippers: entre las dos guías, por debajo de los targets
// (x 215..553 es el campo de juego entre las paredes de salida, y >= 800
// es ya la boca de los flippers). Llegar aquí ES progreso.
const inFlipperZone = (b) => b.y >= 800 && b.x >= 215 && b.x <= 553;
// El canal izquierdo tal y como lo define RAMP.zone (table.js).
const inVentZone = (b) => b.x >= 30 && b.x <= 150 && b.y >= 540 && b.y <= 670;

// --- arranque: Space arranca la partida y nadie toca nada más --------------
fire('keydown', { code: 'Space' });
fire('keyup', { code: 'Space' });

let prevMode = W().mode;
let prevZone = inFlipperZone(W().ball);
let prevVentZone = false;
let zoneArrivals = 0;   // veces que la bola entró en el canal (con o sin captura)
let zoneMissed = 0;     // ... con rampCd todavía activo: el vent la dejó pasar
let lastExitAt = -1;     // instante de la última salida del ramp
const retTimes = [];     // segundos entre la salida y el siguiente contacto
let missedAt = -1;       // instante en que el vent dejó pasar una bola
const afterMissed = [];  // qué le pasa a esa bola después (¿drenaje, bucle?)
let cycles = 0;
let maxCycles = 0;
let flipperVisits = 0;
let drains = 0;
let launches = 0;
const trace = [];
const ballTrack = [];

for (let i = 0; i < SECONDS * 60; i++) {
  run(1);
  const w = W();
  const b = w.ball;
  const mode = w.mode;
  const wasMode = prevMode; // capturado ANTES de actualizarlo el bloque siguiente

  if (mode !== prevMode) {
    if (mode === 'ride') {
      cycles++;
      maxCycles = Math.max(maxCycles, cycles);
      if (trace.length < 40) {
        trace.push({ t: +(now / 1000).toFixed(2), ev: 'vent', x: Math.round(b.x), y: Math.round(b.y), cycles });
      }
    } else if (prevMode === 'ride' && mode === 'play') {
      if (trace.length < 40) {
        trace.push({ t: +(now / 1000).toFixed(2), ev: 'exit', x: Math.round(b.x), y: Math.round(b.y) });
      }
    } else if (prevMode === 'play' && mode === 'lane') {
      drains++;
      cycles = 0; // una bola perdida corta la racha: hay progreso real
      if (trace.length < 40) trace.push({ t: +(now / 1000).toFixed(2), ev: 'lane' });
    } else if (prevMode === 'lane' && mode === 'play') {
      launches++;
      cycles = 0;
    }
    prevMode = mode;
  }

  const zone = mode === 'play' && inFlipperZone(b);
  if (zone && !prevZone) {
    flipperVisits++;
    cycles = 0; // llegó a los flippers: esa racha de vent quedó resuelta
    if (trace.length < 40) trace.push({ t: +(now / 1000).toFixed(2), ev: 'flippers', x: Math.round(b.x), y: Math.round(b.y) });
  }
  const vZone = mode === 'play' && inVentZone(b);
  if (vZone && !prevVentZone) {
    zoneArrivals++;
    if (w.rampCd > 0) { zoneMissed++; missedAt = now / 1000; }
    if (lastExitAt >= 0 && retTimes.length < 200) {
      retTimes.push(+(now / 1000 - lastExitAt).toFixed(2));
    }
  }
  prevVentZone = vZone;
  if (mode === 'ride' && wasMode !== 'ride') lastExitAt = -1;
  if (wasMode === 'ride' && mode === 'play') lastExitAt = now / 1000;

  prevZone = zone;

  // ¿Qué pasa con una bola que el vent dejó pasar?
  if (missedAt >= 0) {
    const dtm = +(now / 1000 - missedAt).toFixed(2);
    let what = null;
    if (mode === 'ride') what = 'capturada';
    else if (wasMode === 'play' && mode === 'lane') what = 'drenada';
    else if (mode === 'play' && inFlipperZone(b)) what = 'flippers';
    else if (dtm > 6) what = 'sin_drenar_6s';
    if (what) { afterMissed.push(`+${dtm}s ${what}`); missedAt = -1; }
  }

  if (process.env.TRACE && frames % 30 === 0 && ballTrack.length < 240) {
    ballTrack.push(`${Math.round(now / 1000)}s ${mode} ${Math.round(b.x)},${Math.round(b.y)} v${Math.round(Math.hypot(b.vx, b.vy))}`);
  }

  if (G().state === 'over') break;
}

const ball = W().ball;

// --- chequeo escenificado del mecanismo (sin input del jugador) ------------
// El bucle libre de arriba demuestra el síntoma; este tramo demuestra las
// tres reglas del fix colocando la bola a mano:
//   1) la primera captura sirve (la bola sube por el ride),
//   2) una segunda captura sin progreso se declina (VENT RIDE_LIMIT),
//   3) llegar a la zona de flippers rearma el vent.
playerEnabled = INPUT; // el jugador saca la bola del carril si hace falta
for (let i = 0; i < 60 * 15 && !(G().state === 'play' && W().mode === 'play'); i++) {
  if (G().state !== 'play') { fire('keydown', { code: 'Space' }); fire('keyup', { code: 'Space' }); }
  run(1);
}
playerEnabled = false;
const staged = { live_game: G().state === 'play' && W().mode === 'play' };
if (staged.live_game) {
  const put = (x, y) => {
    const w = W();
    w.ball.x = x; w.ball.y = y; w.ball.vx = 0; w.ball.vy = 0;
    w.rampCd = 0;
  };
  W().ventRides = 0; // estado conocido de partida
  put(90, 600); run(1);
  staged.first_ride = W().mode === 'ride';
  for (let i = 0; i < 60 * 3 && W().mode === 'ride'; i++) run(1); // esperar la salida
  put(90, 600); run(1);
  staged.second_denied = W().mode === 'play' && (tally.ventDeny || 0) > 0;
  put(384, 860); run(1); // progreso: la bola en la boca de los flippers
  staged.rearm_at_flippers = W().ventRides === 0;
  put(90, 600); run(1);
  staged.third_ride_after_progress = W().mode === 'ride';
}

const result = {
  sim_seconds: Math.round(now / 1000),
  frames,
  seed: SEED,
  vent_entries: tally.rampEntry || 0,
  vent_exits: tally.rampExit || 0,
  vent_denied: tally.ventDeny || 0,
  drains,
  relanes: tally.relane || 0,
  launches,
  bumper_hits: tally.bumper || 0,
  flipper_visits: flipperVisits,
  max_cycles: maxCycles,
  zone_arrivals: zoneArrivals,
  zone_missed_rampcd: zoneMissed,
  return_after_exit: retTimes,
  after_missed: afterMissed,
  final_mode: W().mode,
  final_ball: { x: Math.round(ball.x), y: Math.round(ball.y) },
  in_flipper_zone_now: W().mode === 'play' && inFlipperZone(ball),
  game_over: G().state === 'over',
  // Un bucle es: varias rides seguidas al vent sin visitar los flippers ni
  // drenar. Con el fix la racha no puede pasar de 1.
  looped: maxCycles >= 2,
  staged,
  trace,
};

// El requisito: en NINGÚN caso la bola cicla vent->bumpers->vent sin
// progreso. VENT_RIDE_LIMIT=1 en physics.js: un solo ride por bajada por la
// mesa; una segunda captura sin haber tocado los flippers ni drenar se
// declina y la bola vuelve al campo. Sin entrada al vent el probe también
// tiene que pasar: no hay bucle que acotar, así que la condición es
// "ciclos acotados Y progreso Y mecanismo funcionando".
const MAX_VENT_CYCLES = 1;
result.ok = result.max_cycles <= MAX_VENT_CYCLES
  && (result.drains > 0 || result.flipper_visits > 0)
  && staged.live_game && staged.first_ride && staged.second_denied
  && staged.rearm_at_flippers && staged.third_ride_after_progress;
result.input = INPUT ? 'input' : 'idle';
if (process.env.TRACE) result.ball_track = ballTrack;

console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);
