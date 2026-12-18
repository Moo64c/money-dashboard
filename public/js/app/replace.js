// A file added again, downloaded later with more rows: replace the old one, after showing what changed.
import { day } from '../analyze.js';
import { bdi, h } from '../dom.js';
import { $, S, count, money } from './state.js';

const MONTH = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** What the two files are about, in a few words. */
function about(old) {
  const tx = old.result.tx, cards = [...new Set(tx.map(x => x.card).filter(Boolean))], months = [...new Set(tx.map(x => x.charge?.from).filter(Boolean))].sort();
  const ts = tx.map(x => x.t), span = `${day(Math.min(...ts))} to ${day(Math.max(...ts))}`;
  if (old.result.kind === 'card' || cards.length) return `${cards.length ? `Card ${cards.join(', ')}` : 'Card statement'}${months.length ? `, charged ${months.map(m => MONTH.format(m)).join(', ')}` : `, ${span}`}`;
  return `${old.result.account ? `Account ${old.result.account}` : 'Bank account'}, ${span}`;
}

const amount = x => money(x.amount, 2);
const when = x => `${day(x.t)}${x.pending ? ' (pending)' : ''}`;

function changes(d) {
  const rows = [
    ...d.changed.map(({ before: b, after: a }) => h('tr', {}, h('td', {}, bdi(b.desc)), h('td', {}, when(b)), h('td', { class: 'num' }, amount(b)), h('td', {}, a.t === b.t ? '' : day(a.t)), h('td', { class: 'num' }, a.amount === b.amount ? 'Same' : amount(a)))),
    ...d.gone.map(b => h('tr', {}, h('td', {}, bdi(b.desc)), h('td', {}, when(b)), h('td', { class: 'num' }, amount(b)), h('td', { colspan: 2 }, h('span', { class: 'tag' }, 'Gone')))),
  ];
  return rows.length > 0 && h('div', { class: 'scroll sample' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Payment'), h('th', {}, 'Was on'), h('th', { class: 'num' }, 'Was'), h('th', {}, 'Now on'), h('th', { class: 'num' }, 'Now'))), h('tbody', {}, rows)));
}

/**
 * offers: [{next, olds: [{old, diff}]}]. Asks which old files to replace and resolves with them
 * (none if the dialog is closed another way). notes: what else happened to the files just added.
 */
export function askReplace(offers, notes = []) {
  return new Promise(resolve => {
    const d = $('dialog'), pick = new Set(offers.flatMap(o => o.olds.map(q => q.old)));
    let chosen = new Set();
    d.onclose = () => resolve(chosen);
    const many = pick.size > 1;
    d.replaceChildren(h('h2', {}, many ? 'Newer downloads of files already here' : 'A newer download of a file already here'),
      h('p', { class: 'muted' }, 'Replacing keeps one copy of each payment, as the bank shows it now. Keeping both keeps rows that are gone, and counts a changed payment twice.'),
      ...notes.map(t => h('p', { class: 'muted' }, t)),
      ...offers.flatMap(({ next, olds }) => olds.map(({ old, diff: q }) => h('div', { class: 'file' },
        h(many ? 'label' : 'h3', { class: many && 'check' }, many && h('input', { type: 'checkbox', checked: true, onchange: e => (e.target.checked ? pick.add(old) : pick.delete(old)) }), 'Replace ', bdi(old.file), ' with ', bdi(next.file)),
        h('p', { class: 'muted' }, [about(old), count(q.same, 'row') + ' the same', `${q.added.length.toLocaleString('en')} added`, q.changed.length && `${q.changed.length.toLocaleString('en')} changed`, q.gone.length && `${q.gone.length.toLocaleString('en')} gone`].filter(Boolean).join(' · ')),
        changes(q),
        q.added.length > 0 && h('details', {}, h('summary', { class: 'muted' }, 'Added rows'), h('div', { class: 'scroll sample' }, h('table', {}, h('tbody', {}, q.added.slice(0, 50).map(x => h('tr', {}, h('td', {}, when(x)), h('td', {}, bdi(x.desc)), h('td', { class: 'num' }, amount(x))))))))))),
      h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, many ? 'Keep them all' : 'Keep both'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => { chosen = pick; d.close(); } }, 'Replace')));
    if (!d.open) d.showModal();
  });
}

/** One line for the toast afterwards. */
export function replacedText(offers, chosen) {
  const done = offers.flatMap(o => o.olds).filter(q => chosen.has(q.old));
  const n = k => done.reduce((s, q) => s + q.diff[k].length, 0);
  return `Replaced ${done.length === 1 ? done[0].old.file : count(done.length, 'file')}: ${[`${n('added')} rows added`, n('changed') && `${n('changed')} changed`, n('gone') && `${n('gone')} gone`].filter(Boolean).join(', ')}.`;
}
