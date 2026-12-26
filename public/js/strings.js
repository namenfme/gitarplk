/**
 * The six strings behind the words on the home page. Drawn like the lines of
 * a tab, but real enough to pluck: click one, or drag across to strum.
 */

const REST = 1e-3;

/**
 * @param {HTMLElement} hero where the pointer is followed
 * @param {HTMLCanvasElement} canvas six equal rows, one string in each
 * @param {(string: number, strength: number) => void} onPluck called for clicks and strums, 0 = top string
 */
export function heroStrings(hero, canvas, onPluck) {
  const strings = Array.from({ length: 6 }, () => ({ at: 0, start: 0, push: 0 }));
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d');
  let width = 0;
  let gap = 0;
  let frame = 0;
  let cuts = []; // where words stand on the strings

  function resize() {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    width = canvas.clientWidth;
    gap = canvas.clientHeight / 6;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    measure();
    draw();
  }

  /** The strings stop for the words, as the lines of a tab do for numbers. */
  function measure() {
    const box = canvas.getBoundingClientRect();
    const range = document.createRange();
    cuts = [...hero.querySelectorAll('[data-cut]')].map((el) => {
      range.selectNodeContents(el);
      const words = el.matches('span') ? range.getBoundingClientRect() : el.getBoundingClientRect();
      return [words.left - box.left - 10, words.top - box.top, words.width + 20, words.height];
    });
  }

  /** The first overtones of a string plucked at `at` (0..1), `age` seconds ago. */
  function bow(x, { at, push }, age) {
    let y = 0;
    for (let k = 1; k <= 5; k++) y += (Math.sin(k * Math.PI * at) * Math.sin(k * Math.PI * x) * Math.cos(2 * Math.PI * 7.5 * k * age) * Math.exp(-age * (1.6 + 1.1 * k))) / (k * k);
    return y * push;
  }

  function draw(now = performance.now()) {
    frame = 0;
    ctx.clearRect(0, 0, width, gap * 6);
    ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue('--string');
    let moving = false;
    strings.forEach((string, i) => {
      const y = Math.round(gap * (i + 0.5)) + 0.5;
      const age = (now - string.start) / 1000;
      const alive = string.push && Math.abs(string.push) * Math.exp(-age * 2.7) > REST * gap && !still.matches;
      ctx.lineWidth = 1 + i * 0.45; // the low strings are thicker
      ctx.beginPath();
      ctx.moveTo(0, y);
      if (alive) for (let x = 0; x <= width; x += 12) ctx.lineTo(x, y + bow(x / width, string, age));
      ctx.lineTo(width, y);
      ctx.stroke();
      if (alive) moving = true;
      else string.push = 0;
    });
    for (const cut of cuts) ctx.clearRect(...cut);
    if (moving) frame = requestAnimationFrame(draw);
  }

  function pluck(i, x, push) {
    strings[i] = { at: Math.min(0.95, Math.max(0.05, x / width)), start: performance.now(), push };
    if (!frame) frame = requestAnimationFrame(draw);
  }

  let last = null; // where the mouse was, in rows
  const place = (event) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, row: (event.clientY - box.top) / gap };
  };
  const free = (event) => !event.target.closest('a, button, input, label');

  hero.addEventListener('click', (event) => {
    if (!free(event) || hero.dataset.strummed) return;
    const { x, row } = place(event);
    const i = Math.floor(row);
    if (i < 0 || i > 5) return;
    pluck(i, x, gap * 0.22);
    onPluck(i, 0.8);
  });
  hero.addEventListener('pointerdown', () => {
    delete hero.dataset.strummed;
  });
  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !free(event)) {
      last = null;
      return;
    }
    const here = place(event);
    if (last) {
      const [from, to] = [last.row, here.row];
      for (let i = 0; i < 6; i++) {
        const line = i + 0.5;
        if ((from < line) === (to < line)) continue;
        const speed = Math.min(1, Math.abs(to - from) * 2.5);
        pluck(i, here.x, gap * (0.05 + 0.2 * speed) * Math.sign(to - from));
        if (event.buttons === 1) {
          hero.dataset.strummed = '1';
          onPluck(i, 0.45 + 0.4 * speed);
        }
      }
    }
    last = here;
  });
  hero.addEventListener('pointerleave', () => {
    last = null;
  });
  document.addEventListener('themechange', () => draw());
  document.fonts?.ready.then(resize);
  new ResizeObserver(resize).observe(canvas);
}
