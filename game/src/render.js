// ABYSS GLOW — rendering: everything the player sees, drawn from table.js so the
// art and the physics share one geometry. Nothing is loaded: no images, no web
// fonts, no network — every pixel is painted here from the numbers the ball
// bounces off. draw(ctx, world, game) is the only entry point; `world` is the
// physics state, `game` is the rules state main.js owns.

import {
  W, H, WALLS, BUMPERS, POSTS, TARGETS, FLIPPERS, RAMP, LANE,
} from './table.js';

const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
const BUMPER_COLORS = ['#59f2ff', '#ff6ad5', '#ffd166'];

// Wall kinds as [under-stroke (depth), lit stroke (the rail you read)].
const WALL_STYLE = {
  outer: ['#08222f', '#7fe9ff'],
  lane: ['#072b28', '#43e6c4'],
  ramp: ['#33240f', '#ffb45e'],
  sling: ['#34102a', '#ff5ea8'],
};

// A seeded drift of plankton motes: the abyss breathes, but the same way on
// every run, so a screenshot can be reproduced from its seed.
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let motes = null;
function ensureMotes(seed) {
  if (motes !== null) return;
  const rnd = mulberry32(seed * 7919 + 17);
  motes = [];
  for (let i = 0; i < 70; i++) {
    motes.push({
      x: rnd() * W,
      y: rnd() * (H + 60),
      r: 0.8 + rnd() * 2.2,
      sp: 6 + rnd() * 18,
      a: 0.05 + rnd() * 0.18,
    });
  }
}

// Small letterspaced caption used across the HUD.
function label(ctx, text, x, y, align, color) {
  ctx.save();
  ctx.font = `700 11px ${FONT}`;
  try { ctx.letterSpacing = '2px'; } catch (err) { /* older engines */ }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawBackground(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#051524');
  g.addColorStop(0.5, '#020d18');
  g.addColorStop(1, '#01060d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // cold light falling from the surface far above
  const glow = ctx.createRadialGradient(384, 30, 10, 384, 30, 560);
  glow.addColorStop(0, 'rgba(70,180,235,0.15)');
  glow.addColorStop(1, 'rgba(70,180,235,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const span = H + 60;
  ctx.fillStyle = '#9fe4ff';
  for (const m of motes) {
    const y = (((m.y - t * m.sp) % span) + span) % span;
    ctx.globalAlpha = m.a * (0.6 + 0.4 * Math.sin(t * 1.7 + m.x));
    ctx.beginPath();
    ctx.arc(m.x, y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// The thermal vent: the mouth on the lower left and the hot line the ball rides
// up into the bumper field.
function drawVent(ctx, t) {
  const z = RAMP.zone;
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.lineDashOffset = -t * 24;
  ctx.strokeStyle = 'rgba(255,180,94,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(RAMP.path[0][0], RAMP.path[0][1]);
  for (let i = 1; i < RAMP.path.length; i++) ctx.lineTo(RAMP.path[i][0], RAMP.path[i][1]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#ffb45e';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = 'rgba(255,180,94,0.32)';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffd9a0';
  ctx.lineWidth = 3;
  ctx.stroke();

  // running lights climbing the ramp
  ctx.setLineDash([14, 28]);
  ctx.lineDashOffset = -t * 90;
  ctx.strokeStyle = 'rgba(255,244,220,0.8)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawWalls(ctx, game) {
  ctx.lineCap = 'round';
  for (const s of WALLS) {
    const style = WALL_STYLE[s[4]] || WALL_STYLE.outer;
    const hot = s[4] === 'sling' ? game.flash.sling : 0;
    ctx.beginPath();
    ctx.moveTo(s[0], s[1]);
    ctx.lineTo(s[2], s[3]);
    ctx.strokeStyle = style[0];
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.shadowColor = style[1];
    ctx.shadowBlur = 8 + 20 * hot;
    ctx.strokeStyle = style[1];
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (hot > 0) {
      ctx.globalAlpha = hot;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function drawPosts(ctx) {
  for (const p of POSTS) {
    ctx.fillStyle = '#06202e';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2f7fa0';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,230,255,0.5)';
    ctx.beginPath();
    ctx.arc(p.x - 4, p.y - 5, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBumpers(ctx, game) {
  BUMPERS.forEach((b, i) => {
    const f = game.flash.bumpers[i] || 0;
    const c = BUMPER_COLORS[i];
    ctx.save();
    const g = ctx.createRadialGradient(b.x - 10, b.y - 12, 4, b.x, b.y, b.r);
    g.addColorStop(0, '#e9fdff');
    g.addColorStop(0.35, c);
    g.addColorStop(1, '#062031');
    ctx.shadowColor = c;
    ctx.shadowBlur = 12 + 26 * f;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = `rgba(255,255,255,${0.45 + 0.55 * f})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r - 2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(4,16,26,0.85)';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 9, 0, Math.PI * 2);
    ctx.fill();

    if (f > 0) {
      ctx.fillStyle = `rgba(255,255,255,${f * 0.85})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 10 + 18 * f, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

// The vent bank: three drop targets across the middle of the table. Up they
// glow as targets; down they are a dashed ghost the ball sails over.
function drawTargets(ctx, game) {
  TARGETS.forEach((tg, i) => {
    const x = tg.x - tg.w / 2;
    const y = tg.y - tg.h / 2;
    const f = game.flash.targets[i] || 0;
    if (!tg.down) {
      ctx.save();
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 10 + 18 * f;
      ctx.fillStyle = f > 0 ? '#fff6dd' : '#ffdd94';
      ctx.beginPath();
      ctx.roundRect(x, y, tg.w, tg.h, 4);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(60,32,4,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, tg.w, tg.h, 4);
      ctx.stroke();
      ctx.fillStyle = 'rgba(90,50,6,0.85)';
      for (let k = 0; k < 3; k++) ctx.fillRect(x + 14 + k * 22, y + tg.h / 2 - 1.5, 12, 3);
    } else {
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(255,209,102,0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, tg.w, tg.h);
      ctx.restore();
    }
  });
}

function drawFlippers(ctx, game) {
  for (const f of FLIPPERS) {
    const held = f.side === 'left' ? game.held.left : game.held.right;
    const tipX = f.px + Math.cos(f.angle) * f.len;
    const tipY = f.py + Math.sin(f.angle) * f.len;
    const c = f.side === 'left' ? '#6ee7ff' : '#ff9ad5';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = c;
    ctx.shadowBlur = held ? 22 : 10;
    ctx.strokeStyle = '#04121d';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(f.px, f.py);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = held ? '#ffffff' : c;
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(f.px, f.py);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.fillStyle = '#0a2635';
    ctx.beginPath();
    ctx.arc(f.px, f.py, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = c;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }
}

function drawBall(ctx, world) {
  const b = world.ball;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > 120) {
    for (let k = 3; k >= 1; k--) {
      const off = k * 0.011;
      ctx.fillStyle = `rgba(160,232,255,${0.1 / k})`;
      ctx.beginPath();
      ctx.arc(b.x - b.vx * off, b.y - b.vy * off, b.r * (1 - k * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.save();
  ctx.shadowColor = '#bfefff';
  ctx.shadowBlur = 18;
  const g = ctx.createRadialGradient(b.x - 4, b.y - 5, 2, b.x, b.y, b.r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.5, '#cfeeff');
  g.addColorStop(1, '#5fb8e6');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(b.x - 4, b.y - 5, 3.4, 0, Math.PI * 2);
  ctx.fill();
}

// A pulsing arrow over the plunger lane while the ball waits for its launch.
function drawPlungeHint(ctx, world, t) {
  if (world.mode !== 'lane') return;
  const a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * 6));
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = '#7fe9ff';
  ctx.fillStyle = '#7fe9ff';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const y = LANE.spawnY - 58;
  ctx.beginPath();
  ctx.moveTo(LANE.spawnX, y + 24);
  ctx.lineTo(LANE.spawnX, y - 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(LANE.spawnX - 9, y - 2);
  ctx.lineTo(LANE.spawnX, y - 16);
  ctx.lineTo(LANE.spawnX + 9, y - 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHUD(ctx, world, game) {
  ctx.save();
  ctx.fillStyle = 'rgba(3,12,22,0.78)';
  ctx.strokeStyle = 'rgba(90,200,255,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(12, 8, W - 24, 80, 14);
  ctx.fill();
  ctx.stroke();

  label(ctx, 'SCORE', 30, 32, 'left', '#6fb6d9');
  ctx.fillStyle = '#eaf9ff';
  ctx.font = `700 32px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(game.score.toLocaleString('en-US'), 30, 72);

  label(ctx, 'MULT', W - 30, 32, 'right', '#6fb6d9');
  ctx.fillStyle = '#ffd166';
  ctx.font = `700 32px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.shadowColor = '#ffd166';
  ctx.shadowBlur = 12;
  ctx.fillText(`×${game.mult}`, W - 30, 72);
  ctx.shadowBlur = 0;

  label(ctx, 'VENT BANK', 384, 30, 'center', '#6fb6d9');
  for (let i = 0; i < 3; i++) {
    const x = 354 + i * 30;
    const y = 58;
    const lit = i < game.bank;
    if (lit) {
      ctx.shadowColor = '#59f2ff';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#8ff4ff';
    } else {
      ctx.fillStyle = 'rgba(60,120,150,0.25)';
    }
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = lit ? '#ffffff' : 'rgba(120,200,230,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();

  // The pearls (balls left) rest in the dead water at the bottom-left corner.
  ctx.save();
  label(ctx, 'BALLS', 34, 906, 'left', '#6fb6d9');
  for (let i = 0; i < 3; i++) {
    const x = 46 + i * 32;
    const y = 942;
    if (i < game.balls) {
      const g = ctx.createRadialGradient(x - 3, y - 4, 1, x, y, 11);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#8fd4f2');
      ctx.shadowColor = '#bfefff';
      ctx.shadowBlur = 10;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.strokeStyle = 'rgba(140,200,230,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  // The 8-second ball save, mirrored in the dead water at the bottom-right.
  const save = Math.max(0, world.saveUntil - world.t);
  if (save > 0 && game.state === 'play') {
    ctx.save();
    const w = 130;
    const h = 44;
    const x = 630 - w / 2;
    const y = 942 - h / 2;
    ctx.fillStyle = 'rgba(6,40,26,0.85)';
    ctx.strokeStyle = '#7dffb0';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#7dffb0';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#7dffb0';
    ctx.font = `700 17px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`SAVE ${save.toFixed(1)}s`, 630, 943);
    ctx.restore();
  }
}

function drawPopups(ctx, game) {
  for (const p of game.popups) {
    const k = p.age / p.life;
    if (k >= 1) continue;
    const alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${p.big ? 30 : 21}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = p.color || '#ffe9a8';
    ctx.fillText(p.text, p.x, p.y - p.age * 46);
    ctx.restore();
  }
}

function drawStart(ctx, game, t) {
  ctx.save();
  ctx.fillStyle = 'rgba(1,6,13,0.74)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.shadowColor = '#59f2ff';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#dffaff';
  ctx.font = `700 62px ${FONT}`;
  try { ctx.letterSpacing = '4px'; } catch (err) { /* older engines */ }
  ctx.fillText('ABYSS GLOW', 384, 380);
  try { ctx.letterSpacing = '0px'; } catch (err) { /* older engines */ }
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#8fd8ff';
  ctx.font = `400 20px ${FONT}`;
  ctx.fillText('deep-sea pinball · vent · bank · plunge', 384, 434);

  if (Math.sin(t * 4) > -0.55) {
    ctx.fillStyle = '#ffd166';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText('PRESS SPACE TO DIVE', 384, 540);
  }

  ctx.fillStyle = 'rgba(210,240,255,0.85)';
  ctx.font = `400 16px ${FONT}`;
  ctx.fillText('A / ←  left flipper      D / →  right flipper      hold Space: charge, release: plunge', 384, 612);
  ctx.fillText('Enter instant full plunge · Shift + ←/→  nudge — three fast nudges and you TILT', 384, 646);
  ctx.fillText('Drop all three vent targets to bank: bonus score and × up to ×5', 384, 680);
  ctx.fillText('The thermal vent catches a ball on the left and rides it into the bumpers', 384, 714);
  ctx.restore();
}

function drawOver(ctx, game, t) {
  ctx.save();
  ctx.fillStyle = 'rgba(1,6,13,0.8)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.shadowColor = '#ff6ad5';
  ctx.shadowBlur = 26;
  ctx.fillStyle = '#ffd9ee';
  ctx.font = `700 56px ${FONT}`;
  try { ctx.letterSpacing = '3px'; } catch (err) { /* older engines */ }
  ctx.fillText('GAME OVER', 384, 400);
  try { ctx.letterSpacing = '0px'; } catch (err) { /* older engines */ }
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#8fd8ff';
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText('FINAL SCORE', 384, 468);
  ctx.fillStyle = '#ffd166';
  ctx.font = `700 52px ${FONT}`;
  ctx.shadowColor = '#ffd166';
  ctx.shadowBlur = 18;
  ctx.fillText(game.score.toLocaleString('en-US'), 384, 520);
  ctx.shadowBlur = 0;

  ctx.fillStyle = 'rgba(210,240,255,0.85)';
  ctx.font = `400 17px ${FONT}`;
  ctx.fillText(`reached ×${game.mult} · banked ${game.banked} vent${game.banked === 1 ? '' : 's'}`, 384, 572);

  if (Math.sin(t * 4) > -0.55) {
    ctx.fillStyle = '#ffd166';
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText('PRESS SPACE TO DIVE AGAIN', 384, 636);
  }
  ctx.restore();
}

// The machine is tilted: dead flippers until the ball drains.
function drawTiltBanner(ctx) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff2d6f';
  ctx.shadowBlur = 30;
  ctx.fillStyle = '#ff8fa8';
  ctx.font = `700 76px ${FONT}`;
  ctx.fillText('TILT!', 384, 500);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,214,226,0.92)';
  ctx.font = `400 18px ${FONT}`;
  ctx.fillText('flippers are dead · the ball drains · no scoring', 384, 556);
  ctx.restore();
}

// How close the next shove is to tilting the machine: a small meter above
// the ball-save box, hidden until the player has actually nudged.
function drawTiltMeter(ctx, world) {
  const charge = world.tiltCharge || 0;
  if (world.tilted || charge < 0.02) return;
  const hot = charge > 0.66;
  ctx.save();
  label(ctx, 'TILT', 695, 886, 'right', hot ? '#ff8fa8' : '#ffd166');
  const x = 565;
  const y = 894;
  const w = 130;
  const h = 10;
  ctx.fillStyle = 'rgba(14,6,14,0.85)';
  ctx.strokeStyle = hot ? 'rgba(255,120,160,0.85)' : 'rgba(255,209,102,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = hot ? '#ff5e8a' : '#ffd166';
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 2, (w - 4) * Math.min(1, charge), h - 4, 3);
  ctx.fill();
  ctx.restore();
}

// Manual plunger (mejora 2): how hard the next release will fire, drawn as a
// bar beside the shooter lane while the player holds the plunger down.
function drawPlungeCharge(ctx, world, game) {
  const charge = game.plungeCharge || 0;
  if (world.mode !== 'lane' || game.state !== 'play' || charge < 0.02) return;
  const x = 748;
  const y = 742;
  const w = 12;
  const h = 200;
  ctx.save();
  label(ctx, 'PWR', x + w / 2, y - 8, 'center', '#7fe9ff');
  ctx.fillStyle = 'rgba(4,14,22,0.85)';
  ctx.strokeStyle = 'rgba(127,233,255,0.6)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fill();
  ctx.stroke();
  const fill = (h - 4) * Math.min(1, charge);
  ctx.fillStyle = charge > 0.98 ? '#ffe9a8' : '#7fe9ff';
  ctx.beginPath();
  ctx.roundRect(x + 2, y + h - 2 - fill, w - 4, fill, 3);
  ctx.fill();
  ctx.restore();
}

/** Paint one full frame: ambience, table, ball, HUD, then any overlay. */
export function draw(ctx, world, game) {
  const t = world.t;
  ensureMotes(game.seed);
  ctx.clearRect(0, 0, W, H);
  // A nudge shakes the whole cabinet — camera included. The base fill keeps
  // the shake from revealing cleared pixels at the edges.
  const shake = world.shake || 0;
  const shaking = shake > 0.01;
  if (shaking) {
    ctx.fillStyle = '#01060d';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(
      Math.sin(t * 62) * (world.shakeDir || 1) * shake * 7,
      Math.cos(t * 47) * shake * 2.5,
    );
  }
  drawBackground(ctx, t);
  drawVent(ctx, t);
  drawWalls(ctx, game);
  drawPosts(ctx);
  drawBumpers(ctx, game);
  drawTargets(ctx, game);
  drawFlippers(ctx, game);
  drawBall(ctx, world);
  drawPlungeHint(ctx, world, t);
  drawPlungeCharge(ctx, world, game);
  drawHUD(ctx, world, game);
  drawPopups(ctx, game);
  if (game.state === 'start') drawStart(ctx, game, t);
  else if (game.state === 'over') drawOver(ctx, game, t);
  else if (world.tilted) drawTiltBanner(ctx);
  drawTiltMeter(ctx, world);
  if (shaking) ctx.restore();
}
