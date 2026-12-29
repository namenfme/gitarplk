/** Entry point of a song's page with its settings. */
import { initTheme } from './theme.js';
import { initPegs } from './pegs.js';

initTheme(document.getElementById('btn-theme'));
window.__gitarplk = { engine: initPegs() }; // for the browser checks in scripts/
