// Asking anyone outside this computer: never, until you allow it here, and never again once you switch it off.
// Every such request goes through ask() below. There is no other one in the page.
import { $, S } from './state.js';
import { h } from '../dom.js';
import { inBrowser } from '../store.js';
import { changeAccounts } from './choices.js';
import { renderTop } from './frame.js';
import { wanted } from './live.js';

export const canAsk = !inBrowser; // the GitHub Pages copy has no container to ask through
/** Where the published copy sends you for live prices: how to run the dashboard on your own computer. */
export const runLocally = () => h('a', { href: 'https://github.com/Moo64c/money-dashboard#readme', target: '_blank', rel: 'noopener noreferrer' }, 'How to run it on your computer');
export const isAllowed = () => canAsk && S.rules.accounts?.outside === true;

let running = new AbortController();
// Other tabs of the dashboard stop too.
const tabs = new BroadcastChannel('dashboard-outside');
tabs.onmessage = () => { if (S.rules.accounts) S.rules.accounts.outside = false; stop(); renderTop(); };
function stop() { running.abort(new Error('outside requests were switched off')); running = new AbortController(); }

/** The one way out: a question to the container, which passes it on (nginx.conf). */
export async function ask(path) {
  if (!isAllowed()) throw new Error('outside requests are off');
  const r = await fetch(path, { cache: 'no-store', signal: AbortSignal.any([running.signal, AbortSignal.timeout(20000)]) });
  if (!r.ok) throw Object.assign(new Error(`${path.split('?')[0]}: ${r.status}`), { status: r.status });
  return r.json();
}

export function blockOutside() {
  stop();
  changeAccounts(c => { c.outside = false; }, 'Outside requests are off. Nothing is asked for any more.');
  tabs.postMessage('off');
}

/** Says what would be sent and to whom, and asks. Resolves to whether you allowed it. */
export function allowOutside() {
  if (isAllowed()) return Promise.resolve(true);
  return new Promise(done => {
    const d = $('dialog'), now = wanted();
    let yes = false;
    d.onclose = () => { d.onclose = null; if (yes) changeAccounts(c => { c.outside = true; }, 'Outside requests are on.'); done(yes); };
    const row = (who, what, why) => h('tr', { class: 'row' }, h('td', {}, who), h('td', {}, what), h('td', {}, why));
    d.replaceChildren(h('form', { class: 'asking', onsubmit: e => { e.preventDefault(); yes = true; d.close(); } },
      h('h2', {}, 'Allow requests outside the dashboard?'),
      h('p', {}, 'Nothing leaves this computer unless you allow it here. Live prices and price graphs need these requests:'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['To', 'What is sent', 'For'].map(t => h('th', {}, t)))), h('tbody', {},
        row('Yahoo Finance', 'The tickers of everything you hold', 'Today’s prices and the exchange rate'),
        row('Yahoo Finance', 'The ticker of a holding, when you open it', 'Its price graph'),
        row('Israel’s Central Bureau of Statistics', 'Nothing about you', 'The price index, for inflation')))),
      now.length > 0 && h('p', {}, 'Tickers it would send now: ', h('bdi', {}, now.filter(s => !s.endsWith('=X')).join(', ') || 'none'), '.'),
      h('p', {}, 'They also see your internet address, as any website does. Never sent: quantities, amounts, names, account numbers or your files.'),
      h('p', { class: 'muted' }, 'They are asked when you open the Investments tab or a holding, and at most every 15 minutes while it is open. You can switch this off at the top of the page at any time.'),
      h('footer', {}, h('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => d.close() }, 'Keep everything here'), h('button', { class: 'btn primary' }, 'Allow'))));
    if (!d.open) d.showModal();
    d.querySelector('[autofocus]').focus();
  });
}

/** The switch at the top of the page. */
export const outsideSwitch = () => canAsk && h('button', { type: 'button', class: 'btn switch', role: 'switch', 'aria-checked': String(isAllowed()), title: isAllowed() ? 'Yahoo Finance and the statistics bureau are asked for prices. Click to stop.' : 'Nothing is sent outside this computer. Click to see what would be, and allow it.', onclick: () => (isAllowed() ? blockOutside() : allowOutside()) }, 'Outside requests: ', h('b', {}, isAllowed() ? 'on' : 'off'));
