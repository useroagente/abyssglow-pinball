// ABYSS GLOW — input. Keyboard first, mouse second: hold either to work a flipper.

const kb = { left: false, right: false };
const ms = { left: false, right: false };
const queue = { start: false, launch: false, nudge: 0 };

export function heldLeft() { return kb.left || ms.left; }
export function heldRight() { return kb.right || ms.right; }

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
      case 'Space':
        queue.launch = true; queue.start = true; e.preventDefault(); break;
      case 'Enter':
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
      default: break;
    }
  });

  // Mouse: left third of the table works the left flipper, right third the right
  // one, the middle launches or starts the dive.
  const zone = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    if (x < canvas.width / 3) return 'left';
    if (x > (canvas.width * 2) / 3) return 'right';
    return 'mid';
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    const z = zone(e);
    if (z === 'mid') { queue.start = true; queue.launch = true; }
    else ms[z] = true;
    e.preventDefault();
  });

  const release = (e) => {
    const z = zone(e);
    if (z !== 'mid') ms[z] = false;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => { ms.left = false; ms.right = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
