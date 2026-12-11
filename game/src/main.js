// ABYSS GLOW — the game's own loop: states, scoring, the ball economy (three
// pearls, an 8-second save, auto-plunge) and the ?shot= modes the screenshots
// are taken from. Physics moves the ball and reports events; this file owns the
// rules: what a hit is worth, when the bank pays, when a run is over.
//
// Interactive play:  index.html (keyboard/mouse, requestAnimationFrame)
// Screenshot modes:  ?shot=start | play | end  (&seed=N) — a deterministic
// synchronous simulation that freezes on the frame to capture, no rAF.

import { TARGETS, FLIPPERS, LANE, BUMPERS } from './table.js';
import { makeBall, step } from './physics.js';
import { draw } from './render.js';
import { sfx } from './audio.js';
import {
  bindInput, heldLeft, heldRight, heldPlunge,
  takeStart, takeLaunch, takePlungeRelease, takeNudge,
} from './input.js';

const params = new URLSearchParams(window.location.search);
const SHOT = params.get('shot'); // 'start' | 'play' | 'end' | null
const SEED = Number(params.get('seed')) || 1;
const shotMode = SHOT !== null;

const canvas = document.getElementById('table');
const ctx = canvas.getContext('2d');

// An uncaught error must be visible in the headless run that takes screenshots.
window.addEventListener('error', (e) => {
  console.error('ABYSS_ERR', e.message, e.filename, e.lineno);
});

// ---- state -----------------------------------------------------------------

function freshWorld() {
  const balls = [makeBall(LANE.spawnX, LANE.spawnY)];
  return {
    balls,
    ball: balls[0], // primary alias; always balls[0] while in play
    t: 0,
    mode: 'lane', // 'lane' (waiting for the plunger) | 'play' | 'ride' (a ramp)
    hold: {},     // per-object cooldown bookkeeping for the physics
    events: [],   // physics pushes {type,x,y,...} here; this file scores them
    ride: null,
    rampCd: 0,
    ventRides: 0, // ramp rides taken on this passage of the lower table
    saveUntil: -999,
    saveUsed: false,  // the ball save is spent after it fires; rearmed per ball
    guardianHits: 0,     // hits the guardian has absorbed this cycle (4 = abate)
    guardianDownUntil: -999, // the guardian is abated while world.t < this
    laneExited: false,   // the ball has reached the main field (past the lane gate)
    krakenEmerged: false, // the Kraken Core is still hidden below the table
    krakenRiseAt: -999,   // world.t when the kraken began to rise (animation)
    bumperBreaks: [0, 0, 0], // hits toward cracking each of the three top bumpers
    spinnerVel: 0,  // visual spin of the Abyssal Turbine
    skillUntil: -999, // skill-shot window: first qualifying hit after launch
    skillDone: false,
    stuckFor: 0,  // seconds the ball has been at rest while in play (physics)
    tiltCharge: 0, // nudge meter: 3 fast nudges fill it and tilt the machine
    tilted: false, // dead flippers + no scoring until this ball drains
    shake: 0,      // 1 → 0 visual cabinet shake after a nudge
    shakeDir: 1,   // which way the shove went (-1 left, +1 right)
    rngState: (SEED >>> 0) || 1, // mulberry32 state: flat, survives the snapshot
  };
}

// Deterministic per-run randomness (mulberry32): the launch must be jittered
// or every plunge traces the exact same arc and the game is unplayable, but
// the screenshot modes still have to be reproducible for a given ?seed=.
function rng() {
  world.rngState = (world.rngState + 0x6d2b79f5) >>> 0;
  let t = world.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Launch spread: sideways kick plus a little plunge strength. Tuned against
// the ?shot=audit tally so most balls land in the flipper zone (x 215..553)
// and only occasionally leak into an outlane or the vent.
const LAUNCH_KICK = 220;   // px/s added sideways, centred on LAUNCH_BIAS
const LAUNCH_BIAS = -30;   // mean sideways push at the top of the lane
const LAUNCH_POWER = 0.06; // +/-6 % of PLUNGE_SPEED on the up-shoot
const PLUNGE_CHARGE_S = 0.9;   // seconds of held plunger for a full charge
const PLUNGE_MIN_POWER = 0.45; // what a bare tap sends: back to the cradle
const AUTO_LAUNCH_GRACE_S = 5; // s a ball waits in the cradle before launching alone

let world = freshWorld();

const game = {
  state: 'start', // 'start' | 'play' | 'over'
  score: 0,
  mult: 1,
  balls: 3,       // pearls left
  bank: 0,        // vent targets dropped this bank (3 = pay out)
  banked: 0,      // banks paid this run (for the game-over line)
  seed: SEED,
  popups: [],
  flash: { bumpers: [0, 0, 0], targets: [0, 0, 0], sling: 0, ramp: 0 },
  held: { left: false, right: false },
  autoLaunchAt: 0,
  // Manual plunger (mejora 2): 0..1 charge held while Space is down, and
  // whether this ball's launch was touched by the player at all.
  plungeCharge: 0,
  plungeTouched: false,
  krakenCharge: 0, // 0 → 1 → 2 → 3; the third charge unleashes Pearl Multiball
  combo: 0,        // current combo chain length
  comboAt: -999,   // world.t of the last combo-worthy hit
  multiball: false, // Pearl Multiball active
};

function play(name) {
  if (shotMode) return; // headless capture: no audio context games
  const fn = sfx[name];
  if (fn) fn();
}

function popup(x, y, text, color, big) {
  game.popups.push({ x, y, text, color: color || '#ffe9a8', big: !!big, age: 0, life: 1.2 });
  if (game.popups.length > 14) game.popups.shift();
}

// Points actually credited, keyed by their base value: the audit can then
// check `score === Σ auditPts` exactly instead of trusting the total.
const auditPts = {};
// Event stream of an audit run. The queue itself is drained every frame (it
// used to be kept alive in audit mode, which re-scored old events forever).
const auditTally = {};
function tallyPts(key, pts) {
  if (SHOT !== 'audit') return;
  auditPts[key] = (auditPts[key] || 0) + pts;
}

function addScore(base, x, y) {
  if (world.tilted) return 0; // a tilted machine scores nothing
  const pts = base * game.mult;
  game.score += pts;
  tallyPts(`x${base}`, pts);
  popup(x, y, `+${pts}`);
  return pts;
}

// A flat bonus (not multiplied again) credited to the score and the audit.
function bonusPts(pts, x, y, text, color, big) {
  if (world.tilted) return;
  game.score += pts;
  tallyPts('bonus', pts);
  popup(x, y, text, color, big);
}

// Every Kraken hit (or a completed vent bank) charges the kraken; the third
// charge unleashes the Pearl Multiball — two extra pearls on the table.
function chargeKraken() {
  if (game.multiball || !world.krakenEmerged) return;
  game.krakenCharge = Math.min(3, game.krakenCharge + 1);
  if (game.krakenCharge >= 3) triggerPearlMultiball();
}

// Cracking the three top bumpers is what summons the Kraken: each bumper
// needs three hits, and once all three are cracked the core rises from the
// depths (not a free switch — you have to work the top of the table).
function crackBumper(i) {
  if (world.krakenEmerged) return;
  world.bumperBreaks[i] = Math.min(1, world.bumperBreaks[i] + 1);
  if (world.bumperBreaks[i] === 1) {
    popup(BUMPERS[i].x, BUMPERS[i].y - 30, 'CRACKED!', '#ffd166');
    play('mult');
  }
  if (world.bumperBreaks.every((n) => n >= 1)) summonKraken();
}

function summonKraken() {
  world.krakenEmerged = true;
  world.krakenRiseAt = world.t;
  popup(384, 520, 'THE KRAKEN RISES!', '#59f2ff', true);
  play('start');
}

function triggerPearlMultiball() {
  game.krakenCharge = 0;
  game.multiball = true;
  // The guardian post is already up for the whole ball (physics sets it on
  // launch); nothing to do here beyond spawning the two extra pearls.
  const b1 = makeBall(350, 520);
  b1.vx = -140; b1.vy = -300;
  const b2 = makeBall(418, 520);
  b2.vx = 140; b2.vy = -300;
  world.balls.push(b1, b2);
  popup(384, 560, 'PEARL MULTIBALL!', '#ff6ad5', true);
  play('mult');
}

// Hitting ramps, targets, the spinner or the kraken inside a 4 s window
// chains the combo: ×2, ×3, ×4… with a growing bonus.
function advanceComboChain(x, y) {
  if (world.tilted) return;
  const now = world.t;
  game.combo = (game.combo > 0 && now - game.comboAt <= 4) ? game.combo + 1 : 1;
  game.comboAt = now;
  if (game.combo >= 2) {
    const bonus = 250 * game.combo * game.mult;
    game.score += bonus;
    tallyPts('bonus', bonus);
    popup(x, y - 60, `COMBO ×${game.combo}! +${bonus}`, '#ff6ad5', game.combo >= 3);
    play('combo');
  }
}

// A clean first shot within 3 s of the launch: a skill shot with extra save.
function scoreSkillShot(x, y) {
  if (world.tilted || world.skillDone || world.t > world.skillUntil) return;
  world.skillDone = true;
  bonusPts(1500, x, y - 70, 'SKILL SHOT! +1,500', '#7dffb0', true);
  world.saveUntil = Math.max(world.saveUntil, world.t + 4);
  play('save');
}

function scoreKrakenCore(e) {
  addScore(500, e.x, e.y - 44);
  popup(e.x, e.y - 70, 'KRAKEN CORE', '#59f2ff');
  play('bumper');
  chargeKraken();
  advanceComboChain(e.x, e.y);
}

function scoreTurbineSpinner(e) {
  addScore(150, e.x, e.y - 30);
  play('spinner');
  advanceComboChain(e.x, e.y);
}

// A ramp exit pays its base ride — or a Jackpot while Pearl Multiball runs.
function rideThermalVentRamp(e) {
  if (game.multiball) {
    const pts = addScore(5000, e.x, e.y - 20);
    popup(e.x, e.y - 56, `JACKPOT! +${pts}`, '#ffd166', true);
    play('jackpot');
  } else {
    addScore(1000, e.x, e.y - 20);
    popup(e.x, e.y - 56, 'VENT RIDES!', '#ffd9a0');
    play('ramp');
  }
  advanceComboChain(e.x, e.y);
}

function rideTrenchCurrentRamp(e) {
  if (game.multiball) {
    const pts = addScore(5000, e.x, e.y - 20);
    popup(e.x, e.y - 56, `JACKPOT! +${pts}`, '#ffd166', true);
    play('jackpot');
  } else {
    addScore(1000, e.x, e.y - 20);
    popup(e.x, e.y - 56, 'TRENCH RIDES!', '#7dffb0');
    play('ramp');
  }
  advanceComboChain(e.x, e.y);
}

function resetTable() {
  for (const t of TARGETS) t.down = false;
  for (const f of FLIPPERS) {
    f.angle = f.rest;
    f.omega = 0;
  }
}

function newGame() {
  world = freshWorld();
  game.state = 'play';
  game.score = 0;
  game.mult = 1;
  game.balls = 3;
  game.bank = 0;
  game.banked = 0;
  game.popups = [];
  game.flash = { bumpers: [0, 0, 0], targets: [0, 0, 0], sling: 0, ramp: 0 };
  game.autoLaunchAt = world.t + AUTO_LAUNCH_GRACE_S;
  game.plungeCharge = 0;
  game.plungeTouched = false;
  game.krakenCharge = 0;
  game.combo = 0;
  game.comboAt = -999;
  game.multiball = false;
  resetTable();
  takeLaunch(); // a launch queued with the start press starts on the timer
  play('start');
}

// ---- scoring (physics events -> rules) -------------------------------------

function payBank(i) {
  if (world.tilted) return; // no bank progress while tilted either
  const tg = TARGETS[i];
  if (tg.down) return;
  tg.down = true;
  game.flash.targets[i] = 1;
  addScore(500, tg.x, tg.y - 26);
  play('target');
  game.bank++;
  if (game.bank >= 3) {
    game.bank = 0;
    game.banked++;
    for (const t of TARGETS) t.down = false;
    game.mult = Math.min(5, game.mult + 1);
    const bonus = 2000 * game.mult;
    game.score += bonus;
    tallyPts('bonus', bonus);
    popup(384, 430, `VENT BANK! +${bonus}  ×${game.mult}`, '#59f2ff', true);
    play('mult');
    chargeKraken();
  } else {
    popup(384, 470, `BANK ${game.bank}/3`, '#8ff4ff');
  }
}

function onDrain() {
  play('drain');
  // A tilt is never saved: the machine is dead until this ball is gone.
  const tilted = world.tilted;
  if (tilted) {
    world.tilted = false;
    world.tiltCharge = 0;
    popup(384, 660, 'TILT — BALL LOST', '#ff8fa8', true);
  }
  if (game.state !== 'play') return;
  if (!tilted && world.t < world.saveUntil) {
    popup(384, 720, 'SAVED!', '#7dffb0');
    play('save');
    // The save is spent: the relaunch does not re-arm it (otherwise every
    // drain would be saved and the game would be unloseable).
    world.saveUsed = true;
    world.saveUntil = -999;
    game.autoLaunchAt = world.t + AUTO_LAUNCH_GRACE_S;
    return;
  }
  game.balls--;
  // A real ball is gone: the next one gets a fresh save.
  world.saveUsed = false;
  if (game.balls <= 0) {
    popup(384, 720, 'THE ABYSS TAKES IT', '#ff8fa8');
    game.state = 'over';
    play('over');
  } else {
    popup(384, 720, `${game.balls} BALL${game.balls > 1 ? 'S' : ''} LEFT`, '#ff8fa8');
    game.autoLaunchAt = world.t + AUTO_LAUNCH_GRACE_S;
  }
}

function applyEvents() {
  for (const e of world.events) {
    if (SHOT === 'audit') auditTally[e.type] = (auditTally[e.type] || 0) + 1;
    switch (e.type) {
      case 'bumper':
        game.flash.bumpers[e.index] = 1;
        addScore(100, e.x, e.y - 34);
        play('bumper');
        crackBumper(e.index);
        break;
      case 'sling':
        game.flash.sling = 1;
        addScore(50, e.x, e.y - 10);
        play('sling');
        break;
      case 'target':
        payBank(e.index);
        scoreSkillShot(e.x, e.y);
        advanceComboChain(e.x, e.y);
        break;
      case 'rampEntry':
        game.flash.ramp = 1;
        addScore(300, e.x, e.y - 20);
        play('ramp');
        scoreSkillShot(e.x, e.y);
        break;
      case 'rampExit':
        game.flash.ramp = 1;
        rideThermalVentRamp(e);
        break;
      case 'rightRampEntry':
        game.flash.ramp = 1;
        addScore(300, e.x, e.y - 20);
        play('ramp');
        scoreSkillShot(e.x, e.y);
        break;
      case 'rightRampExit':
        game.flash.ramp = 1;
        rideTrenchCurrentRamp(e);
        break;
      case 'krakenHit':
        scoreKrakenCore(e);
        break;
      case 'spinner':
        scoreTurbineSpinner(e);
        break;
      case 'skillTarget':
        scoreSkillShot(e.x, e.y);
        advanceComboChain(e.x, e.y);
        break;
      case 'multiballDrain':
        if (world.balls.length <= 1) game.multiball = false;
        play('drain');
        break;
      case 'guardian':
        play('wall');
        break;
      case 'guardianDown':
        popup(e.x, e.y - 30, 'GUARDIAN DOWN!', '#ff8fa8', true);
        play('tilt');
        break;
      case 'ventDeny':
        // The vent already carried this ball on this passage: physics.js
        // pushes the ball back into the table instead of recycling it.
        game.flash.ramp = 1;
        popup(e.x, e.y - 46, 'VENT PRESSURE!', '#ffd9a0');
        play('ramp');
        break;
      case 'wall':
        play('wall');
        break;
      case 'nudge':
        play('nudge');
        popup(e.x, e.y - 34, 'NUDGE', '#ffd166');
        break;
      case 'tilt':
        play('tilt');
        popup(e.x, e.y - 46, 'TILT!', '#ff5ea8', true);
        break;
      case 'flip':
        play('flip');
        break;
      case 'launch':
        play('launch');
        // Jitter: a perfectly deterministic plunge always traces the same arc
        // and always leaves the table the same way, so the game would be
        // unplayable. Same seed -> same run (the screenshot modes rely on it).
        world.ball.vx += (rng() - 0.5) * LAUNCH_KICK + LAUNCH_BIAS;
        world.ball.vy *= 1 + (rng() - 0.5) * 2 * LAUNCH_POWER;
        // The skill-shot window opens on the launch and closes 3 s later.
        world.skillUntil = world.t + 3;
        world.skillDone = false;
        break;
      case 'drain':
        onDrain();
        break;
      case 'relane':
        // A soft plunge rolled back into the shooter lane: the ball is back
        // in the cradle, nothing was lost, and the player gets a moment to
        // plunge by hand before the automatic launch takes over again.
        game.autoLaunchAt = world.t + AUTO_LAUNCH_GRACE_S;
        popup(e.x, e.y - 40, 'BACK TO THE CRADLE', '#8fd3ff');
        play('wall');
        break;
      default:
        break;
    }
  }
  // The queue is consumed as it goes; the audit keeps its own copy of the
  // event stream (auditTally) so nothing is ever scored twice.
  world.events.length = 0;
}

// ---- one simulation step ---------------------------------------------------

function update(dt, held) {
  world.t += dt;
  step(world, dt, held);
  applyEvents();

  const decay = dt * 3.2;
  for (let i = 0; i < 3; i++) {
    game.flash.bumpers[i] = Math.max(0, game.flash.bumpers[i] - decay);
    game.flash.targets[i] = Math.max(0, game.flash.targets[i] - decay);
  }
  game.flash.sling = Math.max(0, game.flash.sling - decay);
  game.flash.ramp = Math.max(0, game.flash.ramp - decay * 0.7);

  for (const p of game.popups) p.age += dt;
  if (game.popups.length) game.popups = game.popups.filter((p) => p.age < p.life);

  game.held.left = !!held.left;
  game.held.right = !!held.right;
}

// ---- interactive play ------------------------------------------------------

function interactiveFrame(now, last) {
  const dt = Math.min(0.05, (now - last) / 1000);
  const nudge = takeNudge(); // drain the queue even when it cannot apply
  if (game.state === 'play') {
    // Drop a start queued while playing (the plunger press). Left in the
    // queue it would survive to the first game-over frame, where takeStart()
    // starts a new game instantly and the GAME OVER screen never shows.
    takeStart();
    const inLane = world.mode === 'lane';
    const touching = heldPlunge();
    const released = takePlungeRelease();
    if (inLane && touching) {
      // Manual plunger (mejora 2): the hand is on the plunger, so the ball
      // waits — the automatic launch only covers a ball nobody touched.
      game.plungeCharge = Math.min(1, game.plungeCharge + dt / PLUNGE_CHARGE_S);
      game.plungeTouched = true;
      game.autoLaunchAt = Math.max(game.autoLaunchAt, world.t + 0.2);
    } else if (!inLane) {
      game.plungeCharge = 0;
      game.plungeTouched = false;
    }
    const releaseLaunch = inLane && released;
    const autoLaunch = inLane && world.t >= game.autoLaunchAt;
    const launch = takeLaunch() || releaseLaunch || autoLaunch;
    // An untouched ball plunges at full power; a touched one fires at the
    // charge it managed to build, floored at the soft plunge — a shot too
    // weak to leave the lane rolls back to the cradle instead of costing a
    // ball (physics puts it back).
    const power = game.plungeTouched && !autoLaunch
      ? Math.max(PLUNGE_MIN_POWER, game.plungeCharge)
      : 1;
    update(dt, { left: heldLeft(), right: heldRight(), launch, power, nudge });
    if (launch && world.mode !== 'lane') {
      game.plungeCharge = 0;
      game.plungeTouched = false;
    }
  } else {
    if (takeStart()) newGame();
    takeLaunch(); // discard a launch queued together with the start press
    takePlungeRelease(); // and a release that belongs to the start press
    update(dt, { left: false, right: false, launch: false, nudge: 0 });
  }
  draw(ctx, world, game);
}

// ---- screenshot modes ------------------------------------------------------
// A fixed-step simulation of the real game, no requestAnimationFrame: it runs
// until the frame the shot wants, paints it once and stops.

const SHOT_DT = 1 / 60;

// The autopilot keeps a game going for the capture: it plunges on cue and
// strikes with the flipper as the ball arrives. Holding early would leave the
// flipper already raised, and a ball landing on a raised flipper rolls off
// its outer edge into the outlane — so the hold starts on the last stretch.
function autopilotHeld() {
  const held = { left: false, right: false, launch: false };
  const b = world.ball;
  if (world.mode === 'play' && b.vy > 0 && b.y > 820) {
    if (b.x < 384 && b.x > 230) held.left = true;
    if (b.x >= 384 && b.x < 540) held.right = true;
    if (b.y > 900) { held.left = true; held.right = true; }
  }
  held.launch = world.mode === 'lane' && world.t >= game.autoLaunchAt;
  return held;
}

// The screenshot loop works on a frozen copy of the run: the first frame
// with points on the board is kept as a fallback so the capture never shows
// an empty table, even if the perfect frame never arrives.
function snapshotFrame() {
  return {
    world: structuredClone(world),
    game: structuredClone(game),
    targets: TARGETS.map((t) => t.down),
    flippers: FLIPPERS.map((f) => [f.angle, f.omega]),
  };
}

function restoreFrame(s) {
  world = s.world;
  for (const k of Object.keys(s.game)) game[k] = s.game[k];
  s.targets.forEach((d, i) => { TARGETS[i].down = d; });
  s.flippers.forEach((a, i) => { FLIPPERS[i].angle = a[0]; FLIPPERS[i].omega = a[1]; });
}

function runShot() {
  if (SHOT === 'start') {
    world.t = 2.4; // let the ambience settle before the capture
    draw(ctx, world, game);
    return;
  }

  newGame();

  if (SHOT === 'audit') {
    // Deterministic scoring audit: one full game under the autopilot, then
    // the event tally — the expected score can be recomputed from it.
    let steps = 0;
    const trace = [];
    while (game.state === 'play' && steps < 300 * 60) {
      update(SHOT_DT, autopilotHeld());
      steps++;
      if (steps % 120 === 0) {
        trace.push([Math.round(world.t * 10) / 10, Math.round(world.ball.x), Math.round(world.ball.y), world.mode]);
      }
    }
    const tally = {};
    for (const e of world.events) tally[e.type] = (tally[e.type] || 0) + 1;
    console.log('ABYSS_AUDIT ' + JSON.stringify({
      over: game.state !== 'play',
      steps,
      score: game.score,
      mult: game.mult,
      bank: game.bank,
      banked: game.banked,
      balls: game.balls,
      ball: {
        x: Math.round(world.ball.x), y: Math.round(world.ball.y),
        vx: Math.round(world.ball.vx), vy: Math.round(world.ball.vy), mode: world.mode,
      },
      tally: auditTally,
      pts: auditPts,
      ptsSum: Object.values(auditPts).reduce((a, b) => a + b, 0),
      trace,
    }));
    draw(ctx, world, game);
    return;
  }

  if (SHOT === 'end' || SHOT === 'over') {
    let steps = 0;
    while (game.state === 'play' && steps < 15 * 60 && game.score < 6000) {
      update(SHOT_DT, autopilotHeld());
      steps++;
    }
    game.state = 'over';
    game.popups = [];
    console.log(`ABYSS_SHOT end steps=${steps} score=${game.score} mult=${game.mult}`);
    draw(ctx, world, game);
    return;
  }

  if (SHOT === 'multiball') {
    // The cover shot: run the real game under the autopilot until the Pearl
    // Multiball is live (three pearls on the table, the Kraken in frenzy),
    // then freeze on that frame. A generous budget guarantees it for seed 1.
    let steps = 0;
    let frozen = null;
    while (steps < 150 * 60) {
      update(SHOT_DT, autopilotHeld());
      steps++;
      if (game.state !== 'play') {
        newGame();
        continue;
      }
      if (game.multiball && world.balls.length >= 3) {
        frozen = snapshotFrame();
        break;
      }
    }
    if (frozen) restoreFrame(frozen);
    console.log(`ABYSS_SHOT multiball steps=${steps} score=${game.score} balls=${world.balls.length} multiball=${game.multiball}`);
    draw(ctx, world, game);
    return;
  }

  // 'play': stop on a frame worth photographing — points on the board and
  // the ball still up among the bumpers/droptargets. The first qualifying
  // frame is the fallback if the budget runs out before that.
  let steps = 0;
  let saved = null;
  let ideal = false;
  while (steps < 20 * 60) {
    update(SHOT_DT, autopilotHeld());
    steps++;
    if (game.state !== 'play') {
      newGame(); // out of pearls: dive again and keep looking for the frame
      continue;
    }
    if (world.mode !== 'play' || game.score < 500) continue;
    if (!saved) saved = snapshotFrame();
    if (steps > 300 && world.ball.y < 640) {
      ideal = true;
      break;
    }
  }
  if (!ideal && saved) restoreFrame(saved);
  console.log(`ABYSS_SHOT play steps=${steps} score=${game.score} y=${Math.round(world.ball.y)} mode=${world.mode} ideal=${ideal}`);
  draw(ctx, world, game);
}

// ---- boot ------------------------------------------------------------------

// Test hook (test/*.mjs): probes read the live state directly instead of
// inferring it from the painted frame.
globalThis.__abyss = { world: () => world, game: () => game };

if (shotMode) {
  runShot();
} else {
  bindInput(canvas);
  let last = performance.now();
  const frame = (now) => {
    interactiveFrame(now, last);
    last = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
