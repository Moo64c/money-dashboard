// A PDF's text with its place on the page, by Mozilla's pdf.js (vendor/pdfjs, loaded only when a PDF is added).
// The file is handed over as bytes, so nothing is fetched and nothing leaves the page.
import { reading } from './broker.js';
import { ReadError } from './readers.js';

const LIB = new URL('../vendor/pdfjs/', import.meta.url);
const HEBREW = /[\u05D0-\u05EA]/;

/**
 * bytes -> one list of {x, right, top, bottom, text} per page, Hebrew as it is drawn (left to right), as broker.js wants it.
 * password(wrong) is called when the file needs one, and gives it, or null to give up. lib is for tests.
 */
export async function readPdf(bytes, password, lib) {
  if (!lib) {
    try { lib = await import(new URL('pdf.min.mjs', LIB).href); } catch (e) { console.error(e); throw new ReadError('The PDF reader could not be loaded. Rebuild the container, then try again.'); }
    lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', LIB).href;
  }
  const task = lib.getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false, useWasm: false, enableXfa: false, verbosity: 0 });
  let gaveUp = false;
  task.onPassword = async (answer, reason) => {
    const pw = await password(reason === lib.PasswordResponses.INCORRECT_PASSWORD);
    if (pw === null) { gaveUp = true; task.destroy(); } else answer(pw);
  };
  try {
    const pdf = await task.promise, pages = [];
    if (pdf.numPages > 300) throw new ReadError('This PDF has too many pages to be a monthly report.');
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n), view = page.getViewport({ scale: 1 }).transform, { items } = await page.getTextContent();
      pages.push(items.flatMap(i => wordsIn(i, lib.Util.transform(view, i.transform))));
      page.cleanup();
    }
    return pages;
  } catch (e) {
    if (gaveUp) throw new ReadError('Not opened, because it needs its password.');
    if (e instanceof ReadError) throw e;
    console.error(e);
    throw new ReadError('This PDF could not be read. It may be damaged.');
  } finally { task.destroy(); }
}

/** One run of text -> its words. pdf.js gives Hebrew in reading order; the first and last word keep their exact edges. */
function wordsIn({ str, width }, [, , c, d, x, y]) {
  if (!str?.trim()) return [];
  const tall = Math.hypot(c, d), drawn = HEBREW.test(str) ? reading(str) : str, one = width / drawn.length;
  return [...drawn.matchAll(/\S+/g)].map(m => ({ x: x + m.index * one, right: x + (m.index + m[0].length) * one, top: y - tall, bottom: y + tall * 0.3, text: m[0] }));
}
