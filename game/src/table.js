// ABYSS GLOW — table geometry, the single source of truth for physics and drawing.
// Every wall is a segment: the physics bounces the ball off these exact numbers and
// the renderer strokes them, so what you see on screen is what the ball hits.

export const W = 768;
export const H = 1024;
export const BALL_R = 13;

export const GRAVITY = 1450;   // the playfield is tilted; gravity pulls down the screen
export const MAX_SPEED = 2600; // px/s, keeps the ball inside the integrator's comfort zone
export const PLUNGE_SPEED = 1560;

// --- construction helpers -------------------------------------------------
function dome() {
  // half ellipse: left shoulder -> crown -> right shoulder
  const pts = [];
  const steps = 30;
  for (let i = 0; i <= steps; i++) {
    const t = Math.PI + (Math.PI * i) / steps;
    pts.push([384 + 356 * Math.cos(t), 290 + 192 * Math.sin(t)]);
  }
  return pts;
}

function chain(pts, kind) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    out.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], kind]);
  }
  return out;
}

// --- the walls ------------------------------------------------------------
export const WALLS = [
  ...chain(dome(), 'outer'),
  [28, 290, 28, 760, 'outer'],
  [28, 760, 187, 840, 'outer'],
  [215, 745, 215, 1000, 'outer'],
  [700, 290, 700, 940, 'lane'],
  [700, 760, 581, 834, 'outer'],
  [553, 745, 553, 1000, 'outer'],
  [740, 290, 740, 940, 'lane'],
  [700, 940, 740, 940, 'lane'],
  [150, 670, 150, 400, 'ramp'],
  [150, 400, 212, 344, 'ramp'],
  [215, 745, 285, 845, 'sling'],
  [285, 845, 215, 855, 'sling'],
  [553, 745, 483, 845, 'sling'],
  [483, 845, 553, 855, 'sling'],
  // The right trench ramp guide: a vertical rail that steers a ball coming
  // down the right channel into the ramp's mouth.
  [620, 670, 620, 410, 'ramp'],
  // Inlane guides: funnel a ball dropping beside a slingshot toward the base
  // of its flipper, closing the dead 40px gap between the sling wall and the
  // flipper pivot where a ball could fall straight past the flipper.
  [215, 855, 250, 868, 'outer'],
  [553, 855, 518, 868, 'outer'],
];

// --- the scoring objects --------------------------------------------------
export const BUMPERS = [
  { x: 300, y: 330, r: 40 },
  { x: 470, y: 330, r: 40 },
  { x: 385, y: 230, r: 40 },
];

export const POSTS = [
  { x: 215, y: 470, r: 18 },
  { x: 560, y: 600, r: 18 },
];

export const TARGETS = [
  { x: 432, y: 462, w: 76, h: 16, down: false },
  { x: 517, y: 462, w: 76, h: 16, down: false },
  { x: 588, y: 462, w: 48, h: 16, down: false },
];

export const FLIPPERS = [
  { side: 'left', px: 255, py: 870, len: 108, rest: 0.5, up: -0.52, angle: 0.5, omega: 0 },
  { side: 'right', px: 513, py: 870, len: 108, rest: Math.PI - 0.5, up: Math.PI + 0.52, angle: Math.PI - 0.5, omega: 0 },
];

// The thermal vent ramp: a ball moving up the left channel is caught and ridden
// along this path, scoring on the way out into the bumper field.
export const RAMP = {
  zone: { x0: 30, x1: 150, y0: 540, y1: 670 },
  path: [[90, 610], [90, 470], [118, 352], [206, 272], [318, 238]],
  exitSpeed: 1050,
  cooldown: 1.2,
};

// The trench current ramp: the mirror of the thermal vent on the right flank,
// rising from the right channel up into the bumper field (the second ramp).
export const RIGHT_RAMP = {
  // The capture zone keeps its full width (physics unchanged: a ball left of
  // the guide rail still rides the ramp — narrowing x0 to 628 was measured to
  // cut ramp rides 7->4 and collapse the audit 238600->63650, flip 9->1). The
  // drawn square is clipped to the channel instead (render.js drawRightRamp),
  // so the dashes no longer cross the rail at x=620. The path rides the
  // channel centre (660) so its glow clears the rail's glow on the left and
  // the lane wall on the right.
  zone: { x0: 575, x1: 695, y0: 540, y1: 670 },
  path: [[660, 610], [660, 470], [610, 352], [530, 272], [448, 238]],
  exitSpeed: 1020,
  cooldown: 1.2,
};

export const LANE = { x0: 706, y0: 860, spawnX: 720, spawnY: 927 };

// The Abyssal Guardian Post: a retractable luminous peg between the two
// flippers that blocks straight-down-the-middle drains while it is up
// (world.guardianUntil > world.t).
export const GUARDIAN_POST = { x: 384, y: 892, r: 14 };

// The Kraken Core: the living centrepiece of the table. Hitting it charges the
// kraken (0 → 1 → 2 → 3); the third charge unleashes the Pearl Multiball.
export const KRAKEN_CORE = { x: 384, y: 585, r: 34 };

// The Abyssal Turbine: a pass-through spinner at the mouth of the middle lane.
export const SPINNER = { x: 215, y: 560, r: 22 };

// The Skill Shot target at the top of the shooter lane exit.
export const SKILL_TARGET = { x: 645, y: 310, r: 20 };
