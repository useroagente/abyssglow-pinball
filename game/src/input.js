// ABYSS GLOW — input. Keyboard first, mouse second: hold either to work a flipper.
//
// The plunger is manual now (mejora 2): holding Space (or the middle of the
// table) charges the shot and releasing fires it. Enter still plunges at once
// for players who just want the ball in play.

const kb = { left: false, right: false, plunge: false };
const ms = { left: false, right: false, plunge: false };
const queue = { start: false, launch: false, release: false, nudge: 0 };

export function heldLeft() { return kb.left || ms.left; }
export function heldRight() { return kb.right || ms.right; }

// Is the hand on the plunger right now? Charging only happens while this is
// true, so an untouched ball still takes the automatic launch.
export function heldPlunge() { return kb.plunge || ms.plunge; }

// One release edge per keyup/pointerup: a tap shorter than a frame still
// fires (with the charge it managed to build, floored at the soft plunge).
export function takePlungeRelease() {
  const v = queue.release;
  queue.release = false;
  return v;
}

// One sideways cabinet shove per keypress, signed: -1 left, +1 right.
// Edge-triggered (the keydown guard below drops e.repeat), so holding the
// keys cannot machine-gun the tilt meter.
export function takeNudge() {
  const v = queue.nudge;
  queue.nudge = 0;
  return v;
}

export function takeStart() {
  const v = queue.start;
  queue.start = false;
  return v;
}

export function takeLaunch() {
  const v = queue.launch;
  queue.launch = false;
  return v;
}

export function bindInput(canvas) {
  const flip = (side, down) => {
    if (side === 'left') kb.left = down;
    else kb.right = down;
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        // Shift + side = nudge the cabinet instead of working the flipper.
        if (e.shiftKey) { queue.nudge = -1; e.preventDefault(); break; }
        flip('left', true); e.preventDefault(); break;
      case 'ArrowRight':
      case 'KeyD':
        if (e.shiftKey) { queue.nudge = 1; e.preventDefault(); break; }
        flip('right', true); e.preventDefault(); break;
      case 'ArrowUp':
      case 'ArrowDown':
      case 'KeyW':
      case 'KeyS':
        // Shift + up/down (or W/S) = central nudge: a straight-up shove that
        // saves a ball heading straight down the middle between the flippers.
        if (e.shiftKey) { queue.nudge = 2; e.preventDefault(); }
        break;
      case 'Space':
        // Shift+Space nudges the cabinet straight up (central save); plain
        // Space is the plunger.
        if (e.shiftKey) { queue.nudge = 2; e.preventDefault(); break; }
        // Hold to charge the plunger; the keyup below releases it.
        kb.plunge = true; queue.start = true; e.preventDefault(); break;
      case 'Enter':
        // Impatient plunge: full power, no charging.
        queue.start = true; queue.launch = true; e.preventDefault(); break;
      default: break;
    }
  });

  window.addEventListener('keyup', (e) => {
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA': flip('left', false); break;
      case 'ArrowRight':
      case 'KeyD': flip('right', false); break;
      case 'Space':
        if (kb.plunge) queue.release = true;
        kb.plunge = false;
        break;
      default: break;
    }
  });

  // Mouse: left third of the table works the left flipper, right third the right
  // one, the middle charges the plunger (release fires it).
  const zone = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    if (x < canvas.width / 3) return 'left';
    if (x > (canvas.width * 2) / 3) return 'right';
    return 'mid';
  };

  // The mouse zone where the press STARTED: releasing later must clear that
  // same flipper, never the zone under the cursor at release time (otherwise
  // a drag out of a third leaves the flipper stuck until the next click).
  let activeZone = null;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    const z = zone(e);
    activeZone = z;
    if (z === 'mid') { queue.start = true; ms.plunge = true; }
    else ms[z] = true;
    e.preventDefault();
  });

  const release = (e) => {
    const z = activeZone;
    activeZone = null;
    if (z === 'mid') {
      if (ms.plunge) queue.release = true;
      ms.plunge = false;
    } else if (z) {
      ms[z] = false;
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => {
    ms.left = false; ms.right = false; ms.plunge = false;
    activeZone = null;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
