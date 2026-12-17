// Teaches the bundled sentence model our categories and writes public/js/head.json.
//   cd model && npm install && npm run train
// Learns from phrases.txt plus the keyword list. heldout.txt is only ever used for scoring.
import { readFileSync, writeFileSync } from 'node:fs';
import { pipeline } from '@huggingface/transformers';
import * as L from '../public/js/lexicon.js';
import { enrich } from '../public/js/enrich.js';

const here = f => new URL(f, import.meta.url);
const NOT_LEARNED = new Set(['cards', 'people', 'cash', 'own', 'other']);
const held = readFileSync(here('heldout.txt'), 'utf8').trim().split('\n').map(l => { const [cat, lang, text] = l.split('|'); return { cat, lang, text }; });
const secret = new Set(held.map(x => x.text.toLowerCase()));

const rows = readFileSync(here('phrases.txt'), 'utf8').trim().split('\n').flatMap(l => { const i = l.indexOf(':'); return l.slice(i + 1).split(';').map(t => ({ text: t.trim(), cat: l.slice(0, i), weight: 3 })); });
for (const m of [L.outWords, L.brands]) for (const e of [...m.exact.values(), ...m.stem.values(), ...[...m.phrase.values()].flat(), ...m.loose])
  if (!NOT_LEARNED.has(e.value.cat) && e.key.length > 2) rows.push({ text: e.key, cat: e.value.cat, weight: e.value.brand ? 0.5 : 1 });
const train = rows.filter(r => !secret.has(r.text.toLowerCase()));
const classes = [...new Set(train.map(r => r.cat))];

const model = await pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', { revision: '2c4055b12046f11709e9df2c122e59ffbdc2f900', dtype: 'q8' });
async function embed(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 32) { const t = await model(texts.slice(i, i + 32), { pooling: 'mean', normalize: true }); const [n, d] = t.dims; for (let j = 0; j < n; j++) out.push(t.data.slice(j * d, j * d + d)); }
  return out;
}

const C = classes.length;
function predict(W, x) {
  const D = x.length, z = new Float64Array(C);
  for (let c = 0; c < C; c++) { let s = W[c * (D + 1) + D]; for (let d = 0; d < D; d++) s += W[c * (D + 1) + d] * x[d]; z[c] = s; }
  const top = Math.max(...z), e = z.map(v => Math.exp(v - top)), total = e.reduce((a, b) => a + b);
  return e.map(v => v / total);
}
/** Softmax regression with Adam. Seeded, so the same input gives the same file. */
function fit(X, y, w, { epochs = 60, rate = 0.01, decay = 1e-4 } = {}) {
  const D = X[0].length, W = new Float32Array(C * (D + 1)), m = new Float32Array(W.length), v = new Float32Array(W.length), order = X.map((_, i) => i);
  let seed = 1, step = 0;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let ep = 0; ep < epochs; ep++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (let b = 0; b < order.length; b += 64) {
      const batch = order.slice(b, b + 64), G = new Float32Array(W.length);
      for (const i of batch) { const p = predict(W, X[i]); for (let c = 0; c < C; c++) { const g = (p[c] - (c === y[i] ? 1 : 0)) * w[i] / batch.length, o = c * (D + 1); for (let d = 0; d < D; d++) G[o + d] += g * X[i][d]; G[o + D] += g; } }
      step++;
      for (let k = 0; k < W.length; k++) { const g = G[k] + decay * W[k]; m[k] = 0.9 * m[k] + 0.1 * g; v[k] = 0.999 * v[k] + 0.001 * g * g; W[k] -= rate * (1 - ep / epochs) * (m[k] / (1 - 0.9 ** step)) / (Math.sqrt(v[k] / (1 - 0.999 ** step)) + 1e-8); }
    }
  }
  return W;
}

const X = await embed(train.map(r => r.text)), y = train.map(r => classes.indexOf(r.cat));
const mass = classes.map((_, c) => train.reduce((s, r, i) => s + (y[i] === c ? r.weight : 0), 0)), mean = mass.reduce((a, b) => a + b) / C;
const W = fit(X, y, train.map((r, i) => r.weight * Math.sqrt(mean / mass[y[i]])));
writeFileSync(here('../public/js/head.json'), JSON.stringify({ classes, size: X[0].length, weights: [...W].map(v => +v.toFixed(3)) }));

// Score the whole pipeline, the way the dashboard uses it: the text is a comment on a vague movement.
const answers = new Map();
for (const [i, e] of (await embed(held.map(x => x.text))).entries()) { const p = predict(W, e), b = p.indexOf(Math.max(...p)); answers.set(held[i].text, { cat: classes[b], p: p[b] }); }
const read = t => { const a = answers.get(t); return a && a.cat !== 'none' ? a : null; };
const run = fn => enrich(held.map(x => ({ t: 0, amount: -50, desc: 'קניה באינטרנט', details: '', memo: x.text, type: '', bankCategory: '', ref: '', balance: null })), undefined, fn).tx;
for (const [name, fn] of [['keywords only', () => null], ['with model', read]]) {
  const tx = run(fn);
  for (const lang of ['he', 'en', 'mix']) {
    const s = { right: 0, wrong: 0, open: 0, invented: 0 };
    let n = 0;
    held.forEach((x, i) => { if (x.lang !== lang) return; const got = tx[i].cat; if (x.cat === 'none') { if (got !== 'other') s.invented++; return; } n++; s[got === x.cat ? 'right' : got === 'other' ? 'open' : 'wrong']++; });
    console.log(name.padEnd(14), lang.padEnd(4), `right ${s.right}/${n}`, `wrong ${s.wrong}`, `left for review ${s.open}`, `invented ${s.invented}`);
  }
  if (process.env.SHOW && fn === read) held.forEach((x, i) => { const g = tx[i].cat; if (g !== (x.cat === 'none' ? 'other' : x.cat) && g !== 'other') console.log('   ', x.text, '|', x.cat, '>', g, '|', tx[i].why); });
}
