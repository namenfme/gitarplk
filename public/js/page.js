/** Entry point of the plain pages: guide, artist, admin sign-in, 404. */
import { initTheme } from './theme.js';

initTheme(document.getElementById('btn-theme'));
if (document.getElementById('sign-in-error')) import('./admin.js').then((admin) => admin.initSignInPage());
