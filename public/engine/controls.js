/**
 * Keyboard, mouse and touch.
 *
 *   Space play/pause · ← → bar · ↑ ↓ speed · L loop · Shift + ← → loop size
 *   M metronome · Home start · + − size of the sheet · Esc end the loop
 *
 *   Click or tap      moves the cursor (and the music, if it plays)
 *   Drag              loops the bars under it
 *   Shift + click     stretches the loop to that bar
 *   Hold (touch)      loops the bar; keep dragging to add bars
 *   Pinch, Ctrl+wheel size of the sheet
 *   Loop edges        drag, or focus one and use ← →
 */

const EDGE_ZONE = 70; // px from the window's edge where dragging scrolls

let clicked = null; // the last button pressed with the mouse or a finger

/**
 * Space presses a button that was reached with the Tab key. A button clicked
 * with the mouse keeps the focus too, but then Space is meant for the music.
 * (:focus-visible cannot tell the two apart: any key press turns it on.)
 */
export function reachedByKey(el) {
  const button = el && el.closest && el.closest('button, a, summary');
  return Boolean(button) && button !== clicked;
}

export function bindKeys(player, { enabled = () => true } = {}) {
  document.addEventListener('pointerdown', (event) => {
    clicked = event.target.closest('button, a, summary');
  }, { capture: true });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') clicked = null;
  }, { capture: true });

  document.addEventListener('keydown', (event) => {
    if (!player.song || !enabled() || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const el = event.target;
    const field = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    if (field && !(el.type === 'range' && event.key === ' ')) return;
    if (event.key === 'Enter' || (event.key === ' ' && reachedByKey(el) && !el.closest('[data-play]'))) return;

    const { loop } = player;
    const actions = {
      ' ': () => player.toggle(),
      l: () => player.toggleLoop(),
      m: () => player.setMetronome(!player.metronome),
      ArrowRight: () => (event.shiftKey ? player.setLoop(loop ? { from: loop.from, to: loop.to + 1 } : { from: player.barAt(), to: player.barAt() }) : player.stepBar(1)),
      ArrowLeft: () => (event.shiftKey ? loop && player.setLoop({ from: loop.from, to: Math.max(loop.from, loop.to - 1) }) : player.stepBar(-1)),
      ArrowUp: () => player.setSpeed(player.speed + 0.05),
      ArrowDown: () => player.setSpeed(player.speed - 0.05),
      Home: () => player.seek(0),
      '+': () => player.setZoom(player.sheet.zoom + 0.1),
      '=': () => player.setZoom(player.sheet.zoom + 0.1),
      '-': () => player.setZoom(player.sheet.zoom - 0.1),
      Escape: loop ? () => player.setLoop(null) : null,
    };
    const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    event.preventDefault();
    // A button clicked with the mouse still has the focus: some browsers would
    // press it again when Space comes up.
    if (event.key === ' ' && el && el.closest && el.closest('button')) el.blur();
    action();
  });
}

export function bindSheet(player, { onTap } = {}) {
  const { sheet } = player;
  const { host } = sheet;
  const fingers = new Map();
  let press = null; // { hit, x, y, touch, timer, mode: 'press' | 'loop' }
  let pinch = null;

  const extend = (from, x, y) => {
    const { top, bottom } = sheet.insets();
    const hit = sheet.hitTest(x, Math.max(top + 4, Math.min(window.innerHeight - bottom - 4, y)));
    if (hit && (!player.loop || Math.min(from, hit.mi) !== player.loop.from || Math.max(from, hit.mi) !== player.loop.to)) player.setLoop({ from, to: hit.mi });
  };

  // Dragging near the top or bottom scrolls, so a loop can span pages.
  let drag = null;
  const autoScroll = () => {
    if (!drag) return;
    const { top, bottom } = sheet.insets();
    const over = drag.y < top + EDGE_ZONE ? drag.y - top - EDGE_ZONE : Math.max(0, drag.y - (window.innerHeight - bottom - EDGE_ZONE));
    if (over) {
      window.scrollBy(0, over * 0.16);
      drag.move();
    }
    requestAnimationFrame(autoScroll);
  };
  const startDrag = (y, move) => {
    drag = { y, move };
    player.letRead(1e9);
    requestAnimationFrame(autoScroll);
  };
  const endDrag = () => {
    drag = null;
    player.letRead(1200);
  };

  const cancel = () => {
    if (press) clearTimeout(press.timer);
    if (press && press.mode === 'loop') endDrag();
    press = null;
  };

  host.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.sheet-edge') || event.button > 0 || !player.song) return;
    fingers.set(event.pointerId, event);
    if (fingers.size === 2) {
      cancel();
      const [a, b] = [...fingers.values()];
      pinch = { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom: sheet.zoom };
      return;
    }
    const hit = sheet.hitTest(event.clientX, event.clientY);
    if (!hit) return;
    const touch = event.pointerType !== 'mouse';
    press = { hit, x: event.clientX, y: event.clientY, touch, mode: 'press' };
    if (touch) {
      press.timer = setTimeout(() => {
        press.mode = 'loop';
        if (navigator.vibrate) navigator.vibrate(12);
        player.setLoop({ from: hit.mi, to: hit.mi });
        startDrag(press.y, () => {});
      }, 420);
    }
  });

  window.addEventListener('pointermove', (event) => {
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, event);
    if (pinch && fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const zoom = (pinch.zoom * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) / pinch.distance;
      if (Math.abs(zoom - sheet.zoom) > 0.03) player.setZoom(zoom);
      return;
    }
    if (!press) return;
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (press.mode === 'press' && moved > 8) {
      if (press.touch) return cancel(); // the finger scrolls the page
      press.mode = 'loop';
      startDrag(event.clientY, () => {});
    }
    if (press.mode === 'loop' && moved > 8) {
      const from = press.hit.mi;
      const move = () => extend(from, event.clientX, drag.y);
      drag.y = event.clientY;
      drag.move = move;
      move();
    }
    return undefined;
  });
  // While a loop is drawn with a finger, the page must not scroll with it.
  host.addEventListener('touchmove', (event) => {
    if ((press && press.mode === 'loop') || pinch) event.preventDefault();
  }, { passive: false });

  const release = (event) => {
    fingers.delete(event.pointerId);
    if (fingers.size < 2) pinch = null;
    if (!press) return;
    const { hit, mode } = press;
    cancel();
    if (event.type === 'pointercancel' || mode === 'loop') return;
    if (event.shiftKey) player.setLoop({ from: player.loop ? player.loop.from : player.barAt(), to: hit.mi });
    else if (!onTap || onTap(hit, event) !== true) player.seekTo(hit.mi, hit.tick);
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  host.addEventListener('contextmenu', (event) => {
    if (press || (player.loop && matchMedia('(pointer: coarse)').matches)) event.preventDefault();
  });

  for (const edge of sheet.edges) {
    const side = edge.dataset.edge;
    const other = side === 'from' ? 'to' : 'from';
    edge.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      edge.setPointerCapture(event.pointerId);
      const fixed = player.loop[other];
      const move = (x, y) => extend(fixed, x, y);
      startDrag(event.clientY, () => {});
      const onMove = (e) => {
        drag.y = e.clientY;
        drag.move = () => move(e.clientX, drag.y);
        drag.move();
      };
      edge.addEventListener('pointermove', onMove);
      const done = () => {
        edge.removeEventListener('pointermove', onMove);
        edge.removeEventListener('pointerup', done);
        edge.removeEventListener('pointercancel', done);
        endDrag();
      };
      edge.addEventListener('pointerup', done);
      edge.addEventListener('pointercancel', done);
    });
    edge.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step || !player.loop) return;
      event.preventDefault();
      event.stopPropagation();
      const next = { ...player.loop, [side]: player.loop[side] + step };
      if (next.from <= next.to) player.setLoop(next);
    });
  }

  // Trackpad pinch arrives as ctrl + wheel.
  host.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    player.setZoom(sheet.zoom * Math.exp(-event.deltaY / 300));
  }, { passive: false });
  for (const type of ['wheel', 'touchmove']) window.addEventListener(type, () => player.letRead(), { passive: true });
}
