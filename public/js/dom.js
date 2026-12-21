// Tiny DOM helpers. Text always goes in as text nodes: statements are untrusted input.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(4).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
  el.append(...kids.flat());
  return el;
}
/** Names may be right-to-left inside an English page. */
export const bdi = (t, cls) => h('bdi', { class: cls, title: cls ? t : null }, t);

const tip = () => document.getElementById('tip');
export function showTip(x, y, title, rows = []) {
  const t = tip();
  t.replaceChildren(h('div', { class: 't' }, bdi(title)), ...rows.map(r => h('div', { class: 'r' }, h('i', { style: { background: r.color || 'transparent' } }), h('span', {}, bdi(r.name)), h('b', {}, r.value))));
  t.hidden = false;
  if (!t.matches(':popover-open')) t.showPopover(); // above an open dialog too
  const b = t.getBoundingClientRect();
  t.style.left = `${Math.max(8, x + 16 + b.width > innerWidth ? x - b.width - 16 : x + 16)}px`;
  t.style.top = `${Math.max(8, Math.min(y - 12, innerHeight - b.height - 8))}px`;
}
export const hideTip = () => { const t = tip(); if (t.matches(':popover-open')) t.hidePopover(); t.hidden = true; };

let timer;
export function toast(text, action, run) {
  const t = document.getElementById('toast');
  t.replaceChildren(h('span', {}, text), action ? h('button', { class: 'link', onclick: () => { t.hidden = true; run(); } }, action) : '');
  t.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { t.hidden = true; }, action ? 9000 : 5000);
}
export function download(name, type, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
