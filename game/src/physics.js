// ABYSS GLOW — physics: the ball against the table's own geometry.
//
// table.js is the single source of truth: the ball bounces off exactly the
// segments the renderer strokes, and every scoring hit is reported back as an
// event ({ type, x, y }) that main.js turns into points and sound. Nothing
// here decides a score; it only moves the ball and says what happened.

import {
  W, H, BALL_R, GRAVITY, MAX_SPEED, PLUNGE_SPEED,
  WALLS, BUMPERS, POSTS, TARGETS, FLIPPERS, RAMP, RIGHT_RAMP, LANE,
  GUARDIAN_POST, KRAKEN_CORE, SPINNER, SKILL_TARGET,
} from './table.js';

// Restitution by wall kind: the outer rail eats the ball's speed, the
// slings give a little extra back, the vent channel plays it soft.
const BOUNCE = { outer: 0.58, lane: 0.56, ramp: 0.5, sling: 1.04 };

const FLIPPER_R = 10;    // half thickness of a flipper
const FLIP_UP = 26;      // rad/s while held — the snap
const FLIP_DOWN = 15;    // rad/s when let go
const SLING_KICK = 320;  // px/s a slingshot adds along its normal
const BUMPER_KICK = 560; // px/s a bumper adds along its normal
const HOLD = 0.12;       // s a scoring object stays quiet after firing
const RIDE_SPEED = 780;  // px/s along the vent ramp path
const SETTLE = 30;       // px/s below which a contact stops bouncing
const GRIP = 0.003;      // tangential drag per sub-step against a rail
const NUDGE_KICK = 300;  // px/s one nudge adds sideways
const NUDGE_LIFT = 110;  // px/s the shove gives the ball upward
const TILT_COST = 0.36;  // tilt meter filled per nudge (3 fast ones = TILT)
const TILT_DECAY = 0.28; // meter units per second the player earns back
const SHAKE_DECAY = 5;   // 1/s — the cabinet settles in ~0.2 s

// The vent carries a ball at most ONCE per passage of the lower table.
// Without this guard the ball can recycle itself: the ride drops it at
// (318,238) into the bumper field, it comes back down the left channel
// ~0.45 s later, and if it lingers in RAMP.zone until rampCd (1.2 s)
// expires — a nudge, a graze off a wall — it is caught again and the whole
// ride repeats. Nothing in that loop ever reaches the flippers, so the
// player cannot touch the ball and it never drains (probe:
// game/test/vent-probe.mjs measured 12 rides in a row).
const VENT_RIDE_LIMIT = 1; // rides before the vent declines the ball
const VENT_REARM_Y = 800;  // below this line the ball reached the flippers
const VENT_PUSH_X = 560;   // px/s sideways the declined ball is shoved with
const VENT_PUSH_Y = 480;   // px/s down — back into the table, not the ride

// The two ramps as polylines with cumulative length, so a ride can be walked
// at a constant speed in either direction. Each ride names its ramp.
const RAMPS = { left: RAMP, right: RIGHT_RAMP };
function buildRide(ramp) {
  const segs = [];
  let total = 0;
  for (let i = 0; i + 1 < ramp.path.length; i++) {
    const [x0, y0] = ramp.path[i];
    const [x1, y1] = ramp.path[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    segs.push({ x0, y0, x1, y1, len, at: total });
    total += len;
  }
  return { segs, total };
}
const RIDES = { left: buildRide(RAMP), right: buildRide(RIGHT_RAMP) };

export function makeBall(x, y) {
  return { x, y, vx: 0, vy: 0, r: BALL_R };
}

// True once per HOLD seconds for a given object key: stops a bumper that is
// being grazed from firing a dozen times in a row.
function fire(world, key, now) {
  const last = world.hold[key];
  if (last !== undefined && now - last < HOLD) return false;
  world.hold[key] = now;
  return true;
}

// Closest point on a segment to (px, py), with its parameter t in [0, 1].
function closest(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return [x1 + t * dx, y1 + t * dy];
}

// Reflect the ball off a contact: push it out of the surface, take the normal
// component of the incoming velocity, give back (1 + restitution) of it.
function reflect(ball, nx, ny, cx, cy, restitution, drag) {
  ball.x = cx + nx * ball.r;
  ball.y = cy + ny * ball.r;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn >= 0) return 0;
  if (vn > -SETTLE) {
    // resting contact: kill the approach so the ball settles instead of jitter
    ball.vx -= vn * nx;
    ball.vy -= vn * ny;
    return 0;
  }
  ball.vx -= (1 + restitution) * vn * nx;
  ball.vy -= (1 + restitution) * vn * ny;
  const tx = -ny;
  const ty = nx;
  const vt = ball.vx * tx + ball.vy * ty;
  ball.vx -= vt * drag * tx;
  ball.vy -= vt * drag * ty;
  return -vn;
}

function hitSegment(ball, seg, kind, world, now) {
  const [cx, cy] = closest(ball.x, ball.y, seg[0], seg[1], seg[2], seg[3]);
  let nx = ball.x - cx;
  let ny = ball.y - cy;
  let d = Math.hypot(nx, ny);
  if (d >= ball.r) return;
  if (d < 1e-6) {
    const sx = seg[2] - seg[0];
    const sy = seg[3] - seg[1];
    const l = Math.hypot(sx, sy) || 1;
    nx = -sy / l;
    ny = sx / l;
    d = 0;
  } else {
    nx /= d;
    ny /= d;
  }
  const speed = reflect(ball, nx, ny, cx, cy, BOUNCE[kind] ?? 0.6, GRIP);
  if (speed < 60) return;
  if (kind === 'sling') {
    ball.vx += nx * SLING_KICK;
    ball.vy += ny * SLING_KICK;
    if (fire(world, `sling${seg[0]}${seg[1]}`, now)) {
      world.events.push({ type: 'sling', x: cx, y: cy });
    }
  } else if (speed > 260 && fire(world, `wall${Math.round(cx)}${Math.round(cy)}`, now)) {
    world.events.push({ type: 'wall', x: cx, y: cy });
  }
}

function hitCircle(ball, obj, key, restitution, kick, world, now, type) {
  let nx = ball.x - obj.x;
  let ny = ball.y - obj.y;
  const min = ball.r + obj.r;
  let d = Math.hypot(nx, ny);
  if (d >= min) return false;
  if (d < 1e-6) {
    nx = 0;
    ny = -1;
    d = 0;
  } else {
    nx /= d;
    ny /= d;
  }
  reflect(ball, nx, ny, obj.x + nx * (d || obj.r), obj.y + ny * (d || obj.r), restitution, GRIP);
  if (kick > 0) {
    ball.vx += nx * kick;
    ball.vy += ny * kick;
  }
  if (type && fire(world, key, now)) {
    world.events.push({ type, x: obj.x, y: obj.y, index: obj.index });
  }
  return true;
}

function hitTarget(ball, target) {
  const hx = target.w / 2;
  const hy = target.h / 2;
  const cx = Math.max(target.x - hx, Math.min(ball.x, target.x + hx));
  const cy = Math.max(target.y - hy, Math.min(ball.y, target.y + hy));
  let nx = ball.x - cx;
  let ny = ball.y - cy;
  let d = Math.hypot(nx, ny);
  if (d > ball.r) return false;
  if (d < 1e-6) {
    nx = 0;
    ny = -1;
    d = 0;
  } else {
    nx /= d;
    ny /= d;
  }
  const speed = reflect(ball, nx, ny, cx, cy, 0.72, GRIP);
  return speed >= 0;
}

function hitFlipper(ball, f, world, now) {
  const tipX = f.px + Math.cos(f.angle) * f.len;
  const tipY = f.py + Math.sin(f.angle) * f.len;
  const [cx, cy] = closest(ball.x, ball.y, f.px, f.py, tipX, tipY);
  let nx = ball.x - cx;
  let ny = ball.y - cy;
  const min = ball.r + FLIPPER_R;
  let d = Math.hypot(nx, ny);
  if (d >= min) return;
  if (d < 1e-6) {
    nx = 0;
    ny = -1;
    d = 0;
  } else {
    nx /= d;
    ny /= d;
  }
  ball.x = cx + nx * min;
  ball.y = cy + ny * min;

  // The flipper's own surface moves with omega, and that is what throws the
  // ball: the contact point's velocity is omega x (contact - pivot).
  const rx = cx - f.px;
  const ry = cy - f.py;
  const svx = -f.omega * ry;
  const svy = f.omega * rx;
  const rvx = ball.vx - svx;
  const rvy = ball.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return;
  if (vn > -SETTLE) {
    ball.vx = svx + (rvx - vn * nx) * 0.4;
    ball.vy = svy + (rvy - vn * ny) * 0.4;
    return;
  }
  const e = 0.42;
  ball.vx -= (1 + e) * vn * nx;
  ball.vy -= (1 + e) * vn * ny;
  const tx = -ny;
  const ty = nx;
  const vt = (ball.vx - svx) * tx + (ball.vy - svy) * ty;
  ball.vx -= vt * 0.02 * tx;
  ball.vy -= vt * 0.02 * ty;
  if (-vn > 220 && fire(world, 'flip', now)) {
    world.events.push({ type: 'flip', x: cx, y: cy });
  }
}

// Walk the ball along a ramp path, then fire it out into the bumpers.
function rideStep(world, dt) {
  const ride = world.ride;
  const ramp = RAMPS[ride.ramp];
  const RIDE = RIDES[ride.ramp];
  ride.s += RIDE_SPEED * dt;
  if (ride.s >= RIDE.total) {
    const last = RIDE.segs[RIDE.segs.length - 1];
    const dirx = (last.x1 - last.x0) / last.len;
    const diry = (last.y1 - last.y0) / last.len;
    world.ball.x = last.x1;
    world.ball.y = last.y1;
    world.ball.vx = dirx * ramp.exitSpeed;
    world.ball.vy = diry * ramp.exitSpeed;
    world.ride = null;
    world.mode = 'play';
    world.events.push({
      type: ride.ramp === 'left' ? 'rampExit' : 'rightRampExit',
      x: last.x1, y: last.y1,
    });
    return;
  }
  let seg = RIDE.segs[0];
  for (const s of RIDE.segs) {
    if (ride.s <= s.at + s.len) {
      seg = s;
      break;
    }
  }
  const t = (ride.s - seg.at) / seg.len;
  world.ball.x = seg.x0 + (seg.x1 - seg.x0) * t;
  world.ball.y = seg.y0 + (seg.y1 - seg.y0) * t;
  world.ball.vx = 0;
  world.ball.vy = 0;
}

function inZone(ball, zone) {
  return ball.x >= zone.x0 && ball.x <= zone.x1 && ball.y >= zone.y0 && ball.y <= zone.y1;
}

// Integrate one ball through one sub-step: gravity, walls, scoring objects,
// flippers, the guardian post, the kraken core, the spinner and the skill-shot
// target. Every ball in world.balls runs through here; only the primary ball
// is ever caught by a ramp ride afterwards.
function integrateBall(world, ball, h, now) {
  ball.vy += GRAVITY * h;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > MAX_SPEED) {
    ball.vx = (ball.vx / speed) * MAX_SPEED;
    ball.vy = (ball.vy / speed) * MAX_SPEED;
  }
  ball.x += ball.vx * h;
  ball.y += ball.vy * h;

  for (const seg of WALLS) hitSegment(ball, seg, seg[4], world, now);

  for (let b = 0; b < BUMPERS.length; b++) {
    // A shallow copy carries the index: never mutate the exported BUMPERS
    // array (physics runs 480 Hz and must not scribble on table geometry).
    const bumper = { ...BUMPERS[b], index: b };
    hitCircle(ball, bumper, `bumper${b}`, 0.88, BUMPER_KICK, world, now, 'bumper');
  }
  for (let p = 0; p < POSTS.length; p++) {
    hitCircle(ball, POSTS[p], `post${p}`, 0.74, 0, world, now, null);
  }
  for (let t = 0; t < TARGETS.length; t++) {
    const target = TARGETS[t];
    if (target.down) continue;
    if (hitTarget(ball, target) && fire(world, `target${t}`, now)) {
      world.events.push({ type: 'target', x: target.x, y: target.y, index: t });
    }
  }
  for (const f of FLIPPERS) hitFlipper(ball, f, world, now);

  // The Abyssal Guardian Post: up unless recently abated. It holds the first
  // hits (4), then retracts for 5 s — while down it saves nothing.
  if (world.guardianDownUntil <= now) {
    const hit = hitCircle(ball, GUARDIAN_POST, 'guardian', 0.85, 240, world, now, null);
    if (hit && fire(world, 'guardianHit', now)) {
      world.guardianHits = (world.guardianHits || 0) + 1;
      world.events.push({ type: 'guardian', x: GUARDIAN_POST.x, y: GUARDIAN_POST.y });
      if (world.guardianHits >= 4) {
        world.guardianHits = 0;
        world.guardianDownUntil = now + 5; // abate for 5 s
        world.events.push({ type: 'guardianDown', x: GUARDIAN_POST.x, y: GUARDIAN_POST.y });
      }
    }
  }

  // The Kraken Core: a solid bumper in the centre of the table, hidden below
  // until the three top bumpers are cracked and it rises.
  if (world.krakenEmerged) {
    hitCircle(ball, KRAKEN_CORE, 'kraken', 0.85, 420, world, now, 'krakenHit');
  }

  // The Abyssal Turbine: a pass-through sensor (no bounce) that reads speed.
  if (Math.hypot(ball.x - SPINNER.x, ball.y - SPINNER.y) < ball.r + SPINNER.r) {
    world.spinnerVel = Math.min(40, (world.spinnerVel || 0) + speed * 0.02);
    if (fire(world, 'spinner', now)) {
      world.events.push({ type: 'spinner', x: SPINNER.x, y: SPINNER.y });
    }
  }

  // The Skill Shot target at the shooter-lane exit.
  hitCircle(ball, SKILL_TARGET, 'skillTarget', 0.8, 0, world, now, 'skillTarget');
}

// Advance the world by dt seconds. `held` is { left, right, launch }.
export function step(world, dt, held) {
  const now = world.t;
  world.rampCd = Math.max(0, world.rampCd - dt);
  if (world.spinnerVel > 0) world.spinnerVel = Math.max(0, world.spinnerVel - 8 * dt);

  // The tilt meter breathes: nudges fill it, time gives it back. The visual
  // shake decays here too, so render.js only has to read it.
  if (world.tiltCharge > 0 && !world.tilted) {
    world.tiltCharge = Math.max(0, world.tiltCharge - TILT_DECAY * dt);
  }
  if (world.shake > 0) world.shake = Math.max(0, world.shake - SHAKE_DECAY * dt);

  // Flippers move on wall-clock time; the ball then meets where they are.
  // A tilted machine has dead flippers: they droop back to rest and stay
  // there until the ball drains.
  for (const f of FLIPPERS) {
    const up = !world.tilted && (f.side === 'left' ? held.left : held.right);
    const target = up ? f.up : f.rest;
    const speed = up ? FLIP_UP : FLIP_DOWN;
    const delta = target - f.angle;
    const move = Math.sign(delta) * Math.min(Math.abs(delta), speed * dt);
    f.angle += move;
    f.omega = dt > 0 ? move / dt : 0;
  }

  // The plunger lane: the ball waits in its cradle until it is launched.
  if (world.mode === 'lane') {
    // A new ball (drain, relane or cradle) starts a fresh vent passage.
    world.ventRides = 0;
    world.balls = [world.balls[0]]; // multiball extras are gone once we are back in the cradle
    world.ball = world.balls[0];
    const ball = world.ball;
    ball.x = LANE.spawnX;
    ball.y = LANE.spawnY;
    ball.vx = 0;
    ball.vy = 0;
    if (held.launch) {
      // Manual plunger (mejora 2): the caller says how hard the shot is
      // (0..1 of PLUNGE_SPEED). Nothing named defaults to full power, so the
      // screenshot autopilot keeps plunging exactly as it always did.
      const power = typeof held.power === 'number' ? held.power : 1;
      ball.vy = -PLUNGE_SPEED * power;
      world.mode = 'play';
      // One ball save per ball: the 8-second window arms on the first plunge
      // only. Re-arming on every relaunch made the save infinite — a player
      // who never touched the flippers could drain forever and never lose a
      // ball (probe: 120 s, 0 balls lost).
      if (!world.saveUsed) {
        world.saveUntil = now + 8;
      }
      // The Abyssal Guardian Post rises for the new ball: it holds the first
      // few hits, then abates 5 s and rises again (see integrateBall).
      world.guardianDownUntil = -999;
      world.guardianHits = 0;
      world.laneExited = false; // a fresh launch has not cleared the gate yet
      world.events.push({ type: 'launch', x: ball.x, y: ball.y });
    }
    return;
  }

  if (world.mode === 'ride') {
    rideStep(world, dt);
    return;
  }

  // Nudge: one shove of the cabinet per keypress (Shift + arrow, edge-triggered
  // in input.js). It moves every ball in play; the lane and the ride return
  // above. Each shove feeds the tilt meter; a full meter tilts the machine.
  if (held.nudge && !world.tilted) {
    const primary = world.ball;
    for (const b of world.balls) {
      if (held.nudge === 2) {
        // Central nudge (Shift+↑/↓): a pure vertical lift with a small steer
        // to break the dead-center symmetry.
        b.vy -= NUDGE_LIFT * 1.8;
        b.vx += (b.x < 384 ? -90 : 90);
      } else {
        b.vx += held.nudge * NUDGE_KICK;
        b.vy -= NUDGE_LIFT;
      }
    }
    world.shakeDir = held.nudge === 2 ? (primary.x < 384 ? -1 : 1) : held.nudge;
    world.tiltCharge = Math.min(1, world.tiltCharge + TILT_COST);
    world.shake = 1;
    world.events.push({ type: 'nudge', x: primary.x, y: primary.y, dir: held.nudge });
    if (world.tiltCharge >= 1) {
      world.tilted = true;
      world.events.push({ type: 'tilt', x: primary.x, y: primary.y });
    }
  }

  // Sub-steps keep a fast ball from tunnelling through a thin target. Every
  // ball in play is integrated, then the primary ball alone may be caught by
  // a ramp (multiball extras just bounce off the walls).
  const total = Math.min(dt, 1 / 30);
  const n = Math.max(1, Math.ceil(total / (1 / 480)));
  const h = total / n;
  for (let i = 0; i < n; i++) {
    for (const b of world.balls) integrateBall(world, b, h, now);

    const ball = world.ball;
    // One-way gate at the shooter-lane mouth: once the ball has reached the
    // main field it cannot fall back down the lane — a descending ball is
    // bounced back up-left into play instead of re-entering the launch zone.
    if (world.mode === 'play') {
      if (!world.laneExited && ball.x < 690) world.laneExited = true;
      if (world.laneExited && ball.vy > 0 && ball.x > 694 && ball.y < 880) {
        ball.vy = -Math.max(150, Math.abs(ball.vy) * 0.5);
        ball.vx = -Math.abs(ball.vx) - 150;
        ball.x = Math.min(ball.x, 693 - ball.r);
        if (fire(world, 'laneGate', now)) {
          world.events.push({ type: 'laneGate', x: ball.x, y: ball.y });
        }
      }
    }
    if (world.mode === 'play' && world.rampCd <= 0) {
      // Left thermal vent: a ball in the lower channel is caught and ridden up.
      if (inZone(ball, RAMP.zone)) {
        if ((world.ventRides || 0) >= VENT_RIDE_LIMIT) {
          // Declined: already carried this ball on this passage.
          world.rampCd = RAMP.cooldown;
          ball.vx += VENT_PUSH_X;
          ball.vy += VENT_PUSH_Y;
          world.events.push({ type: 'ventDeny', x: ball.x, y: ball.y });
        } else {
          world.ventRides = (world.ventRides || 0) + 1;
          world.mode = 'ride';
          world.ride = { s: 0, ramp: 'left' };
          world.rampCd = RAMP.cooldown;
          world.events.push({ type: 'rampEntry', x: ball.x, y: ball.y });
          return;
        }
      }
      // Right trench ramp: the mirror ride on the right flank.
      if (inZone(ball, RIGHT_RAMP.zone)) {
        if ((world.ventRides || 0) >= VENT_RIDE_LIMIT) {
          world.rampCd = RIGHT_RAMP.cooldown;
          ball.vx -= VENT_PUSH_X;
          ball.vy += VENT_PUSH_Y;
          world.events.push({ type: 'trenchDeny', x: ball.x, y: ball.y });
        } else {
          world.ventRides = (world.ventRides || 0) + 1;
          world.mode = 'ride';
          world.ride = { s: 0, ramp: 'right' };
          world.rampCd = RIGHT_RAMP.cooldown;
          world.events.push({ type: 'rightRampEntry', x: ball.x, y: ball.y });
          return;
        }
      }
    }
  }

  // Reaching the lower table (the flipper mouth) is real progress: the ramps
  // may carry the ball again on the next passage down a side channel.
  if (world.mode === 'play' && world.ball.y > VENT_REARM_Y
      && world.ball.x > 215 && world.ball.x < 553) {
    world.ventRides = 0;
  }

  // Anything that leaves the table drains. A multiball extra just vanishes;
  // only the last ball left costs a real ball and returns to the cradle.
  for (let i = world.balls.length - 1; i >= 0; i--) {
    const b = world.balls[i];
    if (b.y > H + 40 || b.x < -40 || b.x > W + 40 ||
        !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      if (world.balls.length > 1) {
        world.balls.splice(i, 1);
        world.events.push({ type: 'multiballDrain', x: b.x, y: b.y });
      } else {
        b.x = LANE.spawnX;
        b.y = LANE.spawnY;
        b.vx = 0;
        b.vy = 0;
        world.mode = 'lane';
        world.ride = null;
        world.stuckFor = 0;
        world.events.push({ type: 'drain', x: W / 2, y: H - 30 });
      }
    }
  }
  world.ball = world.balls[0];

  // Safety net (E355): a ball that stops dead while in play — wedged into a
  // corner of the geometry, or resting on the plunger lane floor where no
  // rule would ever move it again — is drained instead of freezing the game
  // forever. Resting contacts are legitimate for a moment (SETTLE kills the
  // approach velocity), so the threshold is 2.5 s of near-zero speed.
  if (world.mode === 'play') {
    const ball = world.ball;
    // A soft plunge (or an unlucky bounce off the dome) can leave the ball
    // back in the shooter lane. Real tables have a one-way gate there, so the
    // ball goes to the cradle for another try instead of being lost: 0.6 s of
    // rest inside the lane box and it is re-spawned, no drain, no ball spent.
    const inLaneBox = ball.x > 694 && ball.x < 746 && ball.y > 880;
    const still = Math.hypot(ball.vx, ball.vy) < 40;
    if (inLaneBox && still) {
      world.laneFor = (world.laneFor || 0) + dt;
      if (world.laneFor > 0.6) {
        ball.x = LANE.spawnX;
        ball.y = LANE.spawnY;
        ball.vx = 0;
        ball.vy = 0;
        world.mode = 'lane';
        world.ride = null;
        world.laneFor = 0;
        world.stuckFor = 0;
        world.events.push({ type: 'relane', x: ball.x, y: ball.y });
        return;
      }
    } else {
      world.laneFor = 0;
    }
    world.stuckFor = still ? (world.stuckFor || 0) + dt : 0;
    if (world.stuckFor > 2.5) {
      ball.x = LANE.spawnX;
      ball.y = LANE.spawnY;
      ball.vx = 0;
      ball.vy = 0;
      world.mode = 'lane';
      world.ride = null;
      world.stuckFor = 0;
      world.events.push({ type: 'drain', x: W / 2, y: H - 30 });
    }
  } else {
    world.stuckFor = 0;
  }
}
