// Runs the bundled language model. Gets short texts from the page, returns a category for each.
// It loads model files from where the page came from, nowhere else; the server has no way to receive anything.
// Paths are relative, so it works at the root (the container) and in a folder (GitHub Pages).
import { env, pipeline } from '../vendor/transformers.min.js';

// The library treats a full address as remote and refuses it, so the model's folder is given as a path.
const VENDOR = new URL('../vendor/', import.meta.url);

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = VENDOR.pathname;
env.useBrowserCache = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = VENDOR.href;
env.backends.onnx.wasm.numThreads = 1;

const ready = Promise.all([
  pipeline('feature-extraction', 'minilm-2c4055b', { dtype: 'q8', device: 'wasm' }),
  fetch(new URL('head.json', import.meta.url)).then(r => r.json()),
]);

function decide({ classes, size, weights }, v) {
  const z = classes.map((_, c) => { const o = c * (size + 1); let s = weights[o + size]; for (let d = 0; d < size; d++) s += weights[o + d] * v[d]; return s; });
  const top = Math.max(...z), e = z.map(x => Math.exp(x - top)), b = z.indexOf(top);
  return classes[b] === 'none' ? null : { cat: classes[b], p: 1 / e.reduce((a, x) => a + x) };
}

onmessage = async ({ data: texts }) => {
  try {
    const [model, head] = await ready;
    const queue = [...texts].sort((a, b) => a.length - b.length); // similar lengths batch well
    const answers = [];
    for (let i = 0; i < queue.length; i += 16) {
      const batch = queue.slice(i, i + 16), t = await model(batch, { pooling: 'mean', normalize: true });
      batch.forEach((text, k) => answers.push([text, decide(head, t.data.subarray(k * head.size, (k + 1) * head.size))]));
      postMessage({ done: answers.length, total: queue.length });
    }
    postMessage({ answers });
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};
