/** Entry point of the plain content pages (guide, admin sign-in, 404). */
import { initTheme } from './js/theme.js';

initTheme(document.getElementById('btn-theme'));
if (document.getElementById('admin-form')) import('./js/admin.js').then((admin) => admin.initAdminPage());
