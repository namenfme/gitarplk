/**
 * Light and dark designs. The page starts in the saved choice or, if there
 * is none, the system's (an inline script in the <head> sets data-theme
 * before the first paint). The button flips between the two and remembers
 * the choice; without a saved choice the page follows system changes live.
 *
 * Canvas tabs pick the change up through a 'themechange' event on document
 * (see engine/sheet/sheet.js).
 */

const KEY = 'gitarplk.theme';

export function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function setTheme(theme, { save = true } = {}) {
  document.documentElement.setAttribute('data-theme', theme);
  if (save) {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
  }
  document.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
}

/** Wires the switch button and the system preference. */
export function initTheme(button) {
  const render = () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    if (button) {
      button.setAttribute('aria-label', `Switch to ${next} theme`);
      button.title = `Switch to ${next} theme`;
    }
    const meta = document.querySelectorAll('meta[name="theme-color"]');
    const color = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
    meta.forEach((m) => {
      if (color) m.setAttribute('content', color);
      m.removeAttribute('media');
    });
  };
  if (button) {
    button.addEventListener('click', () => {
      setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
      render();
    });
  }
  const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  if (media && media.addEventListener) {
    media.addEventListener('change', (event) => {
      let saved = null;
      try {
        saved = localStorage.getItem(KEY);
      } catch {
        /* ignore */
      }
      if (saved === 'light' || saved === 'dark') return;
      setTheme(event.matches ? 'light' : 'dark', { save: false });
      render();
    });
  }
  render();
}
