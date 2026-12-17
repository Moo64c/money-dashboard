// Starts the dashboard and connects the page’s events.
import { hideTip } from './dom.js';
import * as files from './files.js';
import * as store from './store.js';
import { addFiles, loadSaved, refreshSaved, restoreFiles } from './app/data.js';
import { render } from './app/frame.js';
import { unlock } from './app/lock.js';
import { TITLE, buildReport } from './app/pdf.js';
import { $, S } from './app/state.js';

// Shown inside another site's frame, clicks could be steered. GitHub Pages cannot forbid that itself.
if (window.top !== window.self) { document.body.textContent = 'This dashboard does not work inside another page. Open it directly.'; throw new Error('framed'); }

// Until the password is given, nothing is read, and a dropped file must not open in the browser instead.
$('file').addEventListener('change', e => { if (!S.open) return; const list = [...e.target.files]; e.target.value = ''; addFiles(list); });
let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; if (S.open) $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('drop').hidden = true; if (S.open) addFiles([...e.dataTransfer.files]); });
addEventListener('beforeprint', buildReport);
addEventListener('afterprint', () => { document.title = TITLE; });
addEventListener('scroll', hideTip, { passive: true });
addEventListener('beforeunload', e => { if (S.unsaved) e.preventDefault(); });
store.onChange(() => { if (S.open && !S.guest) refreshSaved(); });
files.onChange(() => { if (!S.open || S.guest || S.sheets.some(x => x.demo)) return; const d = $('dialog'); d.onclose = null; d.close(); restoreFiles(); });
addEventListener('visibilitychange', () => { if (!document.hidden && S.open && !S.guest) refreshSaved(); });

const { guest } = await unlock();
S.open = true;
if (guest) { S.guest = true; S.kept = S.saving = false; render(); } else { await loadSaved(); await restoreFiles(); }
