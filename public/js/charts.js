// Hand-drawn SVG charts. Every chart shares one hover model: snap to a column, list every series.
import { partLabel } from './analyze.js';
import { h, s, bdi, showTip, hideTip } from './dom.js';

function niceMax(v) {
  if (v <= 0) return { max: 1, step: 1 };
  const raw = v / 4, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw);
  return { max: Math.ceil(v / step - 1e-9) * step, step };
}
const roundedBottom = (x, y, w, ht, r) => { r = Math.min(r, w / 2, ht); return `M${x},${y}V${y + ht - r}q0,${r} ${r},${r}h${w - 2 * r}q${r},0 ${r},${-r}V${y}z`; };
const roundedTop = (x, y, w, ht, r) => { r = Math.min(r, w / 2, ht); return `M${x},${y + ht}V${y + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y + ht}z`; };

/**
 * columns: [{label, tick, partial?, running?}], series: [{id, name, color, values, width?, soft?}]
 * A partial column (markPartial in analyze.js) is drawn lighter, and a line into it dashed; `soft` marks such points in one series only.
 * `likely` is what the last column, still running, will probably come to (likelyEnd in analyze.js).
 * kind: 'stack' | 'share' | 'lines'. `line` overlays one series as a line on a stack.
 * `down` is stacked below zero. `shade` tints columns, `selected` outlines one, `labels` are written on the columns, `tip` replaces the hover rows.
 */
export function plot({ columns, series, kind = 'stack', line, fmt, axis, onPick, height = 280, endLabels, total = true, name, down = [], shade, selected = -1, labels, tip, likely }) {
  const box = h('div', { style: { 'min-height': `${height}px` } }); // keeps the page from jumping while it is redrawn
  const draw = () => {
    const W = Math.max(280, box.clientWidth || 800), n = columns.length;
    const left = 52, right = endLabels ? 56 : 8, top = 10, bottom = 26, H = height;
    const iw = W - left - right, ih = H - top - bottom, band = iw / n;
    const totals = columns.map((_, i) => series.reduce((a, x) => a + (x.values[i] || 0), 0));
    const peak = kind === 'share' ? 1 : kind === 'lines' ? Math.max(...series.flatMap(x => x.values.filter(v => v !== null)), 0) : Math.max(...totals, ...(line ? line.values : [0]));
    const depth = kind === 'share' ? 0 : -Math.min(0, ...columns.map((_, i) => -down.reduce((a, x) => a + (x.values[i] || 0), 0)), ...(line ? line.values : []), ...(kind === 'lines' ? series.flatMap(x => x.values) : []));
    const { step } = kind === 'share' ? { step: 0.25 } : niceMax(peak + depth), up = Math.ceil(peak / step - 1e-9), low = Math.ceil(depth / step - 1e-9);
    const max = (up || (low ? 0 : 1)) * step, min = -low * step;
    const X = i => left + band * (i + 0.5), Y = v => top + ih - ((v - min) / (max - min)) * ih;
    const g = [];
    shade?.forEach((on, i) => { if (on) g.push(s('rect', { x: left + band * i, y: top, width: band, height: ih, fill: 'var(--bad)', 'fill-opacity': 0.1 })); });
    if (selected >= 0) g.push(s('rect', { x: left + band * selected + 0.75, y: top - 4, width: Math.max(3, band - 1.5), height: ih + 8, rx: 5, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.5 }));
    for (let k = Math.round(min / step); k * step <= max + step / 2; k++) {
      const v = k * step;
      g.push(s('line', { class: v ? 'grid' : 'axis', x1: left, x2: W - right, y1: Math.round(Y(v)) + 0.5, y2: Math.round(Y(v)) + 0.5 }));
      g.push(s('text', { x: left - 8, y: Y(v) + 4, 'text-anchor': 'end' }, kind === 'share' ? `${Math.round(v * 100)}%` : axis(v)));
    }
    // Thin out x labels until they fit; year labels win over months.
    const widest = Math.max(...columns.map(c => c.tick.length)) * 7 + 8;
    let every = Math.max(1, Math.ceil(widest / band));
    const anchor = Math.max(0, columns.findIndex(c => /^\d{4}$/.test(c.tick)));
    if (columns.some(c => /^\d{4}$/.test(c.tick)) && columns.some(c => /^[A-Z]/.test(c.tick))) every = [1, 2, 3, 4, 6, 12].find(k => k >= every) || 12;
    columns.forEach((c, i) => { if ((((i - anchor) % every) + every) % every === 0) g.push(s('text', { x: X(i), y: H - 6, 'text-anchor': 'middle' }, c.tick)); });

    const hover = s('rect', { x: 0, y: top, width: band, height: ih, fill: 'currentColor', 'fill-opacity': 0.05, visibility: 'hidden' });
    g.push(hover);
    const dots = [], part = i => Boolean(columns[i]?.partial);
    const path = (values, color, width, soft = part) => {
      let d = '', dashed = '', pen = false;
      values.forEach((v, i) => {
        if (v === null) { pen = false; return; }
        const at = `${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
        if (pen && (soft(i) || soft(i - 1))) dashed += `M${X(i - 1).toFixed(1)},${Y(values[i - 1]).toFixed(1)}L${at}`;
        d += `${pen && !soft(i) && !soft(i - 1) ? 'L' : 'M'}${at}`; pen = true;
      });
      const only = values.filter(v => v !== null).length === 1 && values.findIndex(v => v !== null);
      if (only !== false) g.push(s('circle', { cx: X(only), cy: Y(values[only]), r: 4.5, fill: color, 'fill-opacity': soft(only) ? 0.45 : 1 }));
      const pen0 = { fill: 'none', stroke: color, 'stroke-width': width || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
      g.push(s('path', { d, ...pen0 }));
      if (dashed) g.push(s('path', { d: dashed, ...pen0, 'stroke-dasharray': '3 5' }));
    };
    const ring = (values, color, i) => values[i] !== null && values[i] !== undefined && dots.push(s('circle', { cx: X(i), cy: Y(values[i]), r: 4.5, fill: color, stroke: 'var(--surface)', 'stroke-width': 2 }));

    if (kind === 'lines') {
      for (const x of [...series].reverse()) path(x.values, x.color, x.width, x.soft ? i => x.soft.has(i) : part);
      if (endLabels) {
        const ends = series.map(x => { const i = x.values.findLastIndex(v => v !== null); return i < 0 ? null : { x, i, y: Y(x.values[i]) + 4 }; }).filter(Boolean);
        for (const e of ends) if (!ends.some(o => o !== e && o.i === e.i && Math.abs(o.y - e.y) < 14 && series.indexOf(o.x) < series.indexOf(e.x))) g.push(s('text', { x: X(e.i) + 8, y: e.y }, e.x.name));
      }
    } else {
      const bw = Math.max(2, Math.min(24, band * 0.72));
      columns.forEach((_, i) => {
        let acc = 0;
        const parts = series.filter(x => x.values[i] > 0), light = part(i) ? { 'fill-opacity': 0.45 } : {};
        parts.forEach((x, k) => {
          const v = kind === 'share' ? x.values[i] / totals[i] : x.values[i];
          const y1 = Y(acc + v), full = Y(acc) - y1, gap = k && full > 3 ? 2 : 0;
          if (full >= 0.5) g.push(s('path', { d: k === parts.length - 1 ? roundedTop(X(i) - bw / 2, y1, bw, full - gap, 4) : `M${X(i) - bw / 2},${y1}h${bw}v${full - gap}h${-bw}z`, fill: x.color, ...light }));
          acc += v;
        });
        let deep = 0;
        const under = down.filter(x => x.values[i] > 0);
        under.forEach((x, k) => {
          const y0 = Y(-deep), full = Y(-deep - x.values[i]) - y0, gap = k && full > 3 ? 2 : 0;
          if (full >= 0.5) g.push(s('path', { d: k === under.length - 1 ? roundedBottom(X(i) - bw / 2, y0 + gap, bw, full - gap, 4) : `M${X(i) - bw / 2},${y0 + gap}h${bw}v${full - gap}h${-bw}z`, fill: x.color, ...light }));
          deep += x.values[i];
        });
        const text = labels?.(i) ?? (columns[i].running && kind === 'stack' && acc > 0 ? 'so far' : null);
        if (text && band >= text.length * 7 + 6) g.push(s('text', { x: X(i), y: deep > acc ? Y(-deep) + 14 : Y(acc) - 5, 'text-anchor': 'middle' }, text));
      });
      if (line && kind === 'stack') path(line.values, line.color, 2);
    }

    const layer = s('g', {});
    const hit = s('rect', { class: 'hit', x: left, y: 0, width: iw, height: H, fill: 'transparent' });
    const svg = s('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0, 'aria-label': `${name}. Use the arrow keys to read values, or switch to the table.`, ...(onPick ? { 'data-pick': '' } : {}) }, g, layer, hit);
    let at = -1;
    const focus = (i, cx, cy) => {
      at = Math.max(0, Math.min(n - 1, i));
      hover.setAttribute('x', left + band * at);
      hover.setAttribute('visibility', 'visible');
      dots.length = 0;
      if (kind === 'lines') series.forEach(x => ring(x.values, x.color, at));
      if (line && kind === 'stack') ring(line.values, line.color, at);
      layer.replaceChildren(...dots);
      const rows = [...series].reverse().filter(x => x.values[at]).map(x => ({ color: x.color, name: x.name, value: fmt(x.values[at]) + (kind === 'share' ? ` · ${Math.round(x.values[at] / totals[at] * 100)}%` : '') }));
      if (kind === 'lines') rows.reverse();
      if (line) rows.unshift({ color: line.color, name: line.name, value: fmt(line.values[at]) });
      if (total && kind !== 'lines' && series.length > 1) rows.push({ name: 'Total', value: fmt(totals[at]) });
      if (tip) rows.splice(0, rows.length, ...tip(at));
      if (!rows.length) rows.push({ name: 'Nothing', value: fmt(0) });
      const c = columns[at];
      if (c.running && likely && kind !== 'share') rows.push({ name: 'Likely by the end', value: fmt(likely) });
      const r = svg.getBoundingClientRect();
      showTip(cx ?? r.left + X(at) * r.width / W, cy ?? r.top + 40, partLabel(c), rows);
    };
    const leave = () => { hover.setAttribute('visibility', 'hidden'); layer.replaceChildren(); hideTip(); };
    const index = e => { const r = svg.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) * W / r.width - left) / band); };
    hit.addEventListener('pointermove', e => focus(index(e), e.clientX, e.clientY));
    hit.addEventListener('pointerleave', leave);
    svg.addEventListener('blur', leave);
    if (onPick) hit.addEventListener('click', e => { hideTip(); onPick(columns[Math.max(0, Math.min(n - 1, index(e)))]); });
    svg.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); focus(at < 0 ? n - 1 : at + (e.key === 'ArrowRight' ? 1 : -1)); }
      else if (e.key === 'Enter' && onPick && at >= 0) { hideTip(); onPick(columns[at]); }
      else if (e.key === 'Escape') leave();
    });
    box.replaceChildren(svg);
  };
  let width = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== width) { width = w; draw(); } }).observe(box);
  return box;
}

/**
 * One price over time: points [{t, price}], drawn by date, on a scale that need not start at zero. marks [{t, price,
 * shape: 'up' | 'down' | 'dot', color, name, value, more: [{name, value}]}] are put on it; level is a dashed line across.
 */
export function priceChart({ points, marks = [], level = null, fmt, axis, name, height = 300 }) {
  const box = h('div', { style: { 'min-height': `${height}px` } }), DAY = 864e5, few = points.length <= 40;
  const date = (t, o) => new Date(t).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
  const draw = () => {
    const W = Math.max(280, box.clientWidth || 800), H = height, left = 58, right = 12, top = 12, bottom = 26, iw = W - left - right, ih = H - top - bottom;
    const t0 = Math.min(points[0].t, ...marks.map(m => m.t)), t1 = Math.max(points.at(-1).t, ...marks.map(m => m.t)), prices = [...points, ...marks].map(p => p.price).concat(level ?? []);
    const low = Math.min(...prices), high = Math.max(...prices), { step } = niceMax(Math.max(high - low, high * 0.02)), min = Math.floor(low / step + 1e-9) * step, max = Math.max(min + step, Math.ceil(high / step - 1e-9) * step);
    const X = t => left + (t - t0) / Math.max(DAY, t1 - t0) * iw, Y = v => top + ih - (v - min) / (max - min) * ih, g = [];
    for (let k = 0; min + k * step <= max + step / 2; k++) {
      const v = min + k * step, y = Math.round(Y(v)) + 0.5;
      g.push(s('line', { class: 'grid', x1: left, x2: W - right, y1: y, y2: y }), s('text', { x: left - 8, y: y + 4, 'text-anchor': 'end' }, step < 100 ? fmt(v) : axis(v)));
    }
    const label = (t, text) => { const x = X(t); if (x >= left + 10 && x <= W - right - 14) g.push(s('text', { x, y: H - 6, 'text-anchor': 'middle' }, text)); }, room = Math.max(2, Math.floor(iw / 70));
    if (t1 - t0 < 80 * DAY) { const every = Math.max(1, Math.ceil((t1 - t0) / DAY / room)); for (let t = t0; t <= t1; t += every * DAY) label(t, date(t, { day: 'numeric', month: 'short' })); }
    else {
      const a = new Date(t0), months = (t1 - t0) / DAY / 30.4, every = [1, 2, 3, 6, 12, 24].find(k => months / k <= room) ?? 24;
      for (let y = a.getUTCFullYear(), m = 0, t; (t = Date.UTC(y, m)) <= t1; m += every) if (t >= t0) label(t, new Date(t).getUTCMonth() ? date(t, { month: 'short' }) : String(new Date(t).getUTCFullYear()));
    }
    if (level !== null) g.push(s('line', { x1: left, x2: W - right, y1: Y(level), y2: Y(level), stroke: 'var(--ink-2)', 'stroke-width': 1.5, 'stroke-dasharray': '5 5' }));
    g.push(s('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.price).toFixed(1)}`).join(''), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    if (few) for (const p of points) g.push(s('circle', { cx: X(p.t), cy: Y(p.price), r: 3.5, fill: 'var(--s1)' }));
    const sign = m => { const x = X(m.t), y = Y(m.price), k = m.shape === 'up' ? -1 : 1; return m.shape === 'dot' ? s('circle', { class: 'sign dot', cx: x, cy: y, r: 4.5, fill: m.color, stroke: 'var(--surface)', 'stroke-width': 1.5 }) : s('path', { class: `sign ${m.shape}`, d: `M${x},${y + 8 * k}L${x - 7.5},${y - 5.5 * k}h15z`, fill: m.color, stroke: 'var(--surface)', 'stroke-width': 2, 'paint-order': 'stroke' }); };
    g.push(...[...marks].sort((a, b) => (b.shape === 'dot') - (a.shape === 'dot')).map(sign));
    const layer = s('g', {}), hit = s('rect', { x: left - 8, y: 0, width: iw + 16, height: H, fill: 'transparent' });
    const svg = s('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0, 'aria-label': `${name}. Use the arrow keys to go through ${marks.length ? 'what you did with it, which is also in the table below' : 'the prices'}.` }, g, layer, hit);
    const nearest = t => points.reduce((a, p) => (Math.abs(p.t - t) < Math.abs(a.t - t) ? p : a));
    const show = (t, cx, cy) => {
      const here = marks.filter(m => Math.abs(X(m.t) - X(t)) < 7), m0 = here.length ? here.reduce((a, m) => (Math.abs(m.t - t) < Math.abs(a.t - t) ? m : a)) : null, p = nearest(m0 ? m0.t : t), at = m0 ? m0.t : p.t, same = here.filter(m => m.t === at);
      layer.replaceChildren(s('line', { x1: X(at), x2: X(at), y1: top, y2: top + ih, stroke: 'var(--axis)' }), ...(Math.abs(p.t - at) <= 4 * DAY ? [s('circle', { cx: X(p.t), cy: Y(p.price), r: 4.5, fill: 'var(--s1)', stroke: 'var(--surface)', 'stroke-width': 2 })] : []), ...same.map(sign));
      const r = svg.getBoundingClientRect(), rows = same.flatMap(m => [{ color: m.color, name: m.name, value: m.value }, ...(m.more ?? [])]);
      if (Math.abs(p.t - at) <= 4 * DAY) rows.push({ color: 'var(--s1)', name: 'Price', value: fmt(p.price) });
      showTip(cx ?? r.left + X(at) * r.width / W, cy ?? r.top + 40, date(at, { day: 'numeric', month: 'short', year: 'numeric' }), rows);
    };
    const leave = () => { layer.replaceChildren(); hideTip(); };
    hit.addEventListener('pointermove', e => { const r = svg.getBoundingClientRect(); show(t0 + ((e.clientX - r.left) * W / r.width - left) / iw * (t1 - t0), e.clientX, e.clientY); });
    hit.addEventListener('pointerleave', leave); svg.addEventListener('blur', leave);
    const stops = [...new Set((marks.length ? marks : points).map(m => m.t))].sort((a, b) => a - b);
    let k = stops.length;
    svg.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); k = Math.max(0, Math.min(stops.length - 1, k + (e.key === 'ArrowRight' ? 1 : -1))); show(stops[k]); } });
    box.replaceChildren(svg);
  };
  let width = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== width) { width = w; draw(); } }).observe(box);
  return box;
}

/**
 * The split of one total: parts [{id, name, color, total}]. Every part is also in the list beside it, with its amount,
 * so nothing has to be read off an angle. onPick(id) makes parts clickable; "others" never is.
 */
export function pie({ parts, fmt, onPick, name }) {
  const all = parts.reduce((a, p) => a + p.total, 0), last = p => p.id === '~rest' || p.id === 'other';
  const list = parts.filter(p => p.total > 0).sort((a, b) => last(a) - last(b) || b.total - a.total);
  const R = 100, r = 64, at = (a, d) => `${(Math.sin(a) * d).toFixed(3)},${(-Math.cos(a) * d).toFixed(3)}`;
  const share = p => { const v = p.total / all * 100; return v < 1 ? '<1%' : `${Math.round(v)}%`; };
  const head = h('span', { class: 'muted' }), figure = h('strong'), note = h('span', { class: 'muted' });
  const marks = [], rows = [];
  const show = i => {
    const p = list[i];
    head.replaceChildren(p ? bdi(p.name) : 'Total'); figure.textContent = fmt(p ? p.total : all); note.textContent = p ? share(p) : '';
    marks.forEach((m, k) => m.classList.toggle('dim', Boolean(p) && k !== i)); rows.forEach((m, k) => m.classList.toggle('on', k === i));
  };
  let a = 0;
  list.forEach((p, i) => {
    const b = a + p.total / all * 2 * Math.PI, big = b - a > Math.PI ? 1 : 0, go = onPick && p.id !== '~rest' ? () => onPick(p.id) : null;
    const d = list.length === 1 ? `M0,${-R}A${R},${R} 0 1 1 0,${R}A${R},${R} 0 1 1 0,${-R}M0,${-r}A${r},${r} 0 1 0 0,${r}A${r},${r} 0 1 0 0,${-r}z` : `M${at(a, R)}A${R},${R} 0 ${big} 1 ${at(b, R)}L${at(b, r)}A${r},${r} 0 ${big} 0 ${at(a, r)}z`;
    marks.push(s('path', { d, fill: p.color, class: go ? 'go' : '', onpointerenter: () => show(i), onpointerleave: () => show(-1), ...(go ? { onclick: go } : {}) }));
    rows.push(h(go ? 'button' : 'div', { ...(go ? { type: 'button', onclick: go, onfocus: () => show(i), onblur: () => show(-1) } : {}), class: 'slice', onpointerenter: () => show(i), onpointerleave: () => show(-1) },
      h('i', { class: 'sw', style: { background: p.color } }), h('span', { class: 'nm' }, bdi(p.name)), h('span', { class: 'num muted' }, share(p)), h('span', { class: 'num' }, fmt(p.total))));
    a = b;
  });
  show(-1);
  return h('div', { class: 'pie' }, h('div', { class: 'ring' }, s('svg', { viewBox: '-101 -101 202 202', role: 'img', 'aria-label': `${name}. The amounts are in the list that follows.` }, marks), h('div', { class: 'hole' }, head, figure, note)), h('div', { class: 'slices' }, rows));
}

export function legend(series, { toggle, hidden, lines } = {}) {
  return h('div', { class: 'legend' }, series.map(x => {
    const body = [h('i', { class: lines || x.line ? 'ln' : 'sw', style: { background: x.color } }), bdi(x.name)];
    return toggle ? h('button', { type: 'button', 'aria-pressed': String(!hidden.has(x.id)), title: 'Show or hide', onclick: () => toggle(x.id) }, body) : h('span', { class: 'k' }, body);
  }));
}

export function sparkline(values, label) {
  const W = 84, H = 22, max = Math.max(...values) || 1, bw = W / values.length;
  return s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label }, values.map((v, i) => {
    const ht = v ? Math.max(2, v / max * H) : 0;
    return s('rect', { x: i * bw + 1, y: H - ht, width: Math.max(1, bw - 2), height: ht, rx: 1, fill: i === values.length - 1 ? 'var(--s1)' : 'var(--soft)' });
  }));
}
