// Reconocimiento de texto (OCR) en el navegador con Tesseract.
// La primera vez descarga el motor y los idiomas (español + inglés); después quedan en caché.
import { createWorker } from 'tesseract.js';

let worker = null, busy = Promise.resolve();
let progressCb = null;
async function getWorker() {
  // Todo se sirve desde nuestro dominio (scripts/copy-pdfjs.mjs): sin CDN y funciona sin conexión tras la primera vez.
  const base = location.origin + import.meta.env.BASE_URL + 'tesseract/';
  if (!worker) worker = createWorker(['spa', 'eng'], 1, {
    workerPath: base + 'worker.min.js', corePath: base, langPath: base + 'lang', workerBlobURL: false,
    logger: m => { if (progressCb && m.status) progressCb(m); }
  }).catch(e => { worker = null; throw e; });
  return worker;
}

// source: canvas o imagen. Devuelve { w, h, lines:[{ text, b:[x0,y0,x1,y1] (0..1), base:[x0,y0,x1,y1] (0..1), conf, words:[{t,b}] }] }
export function recognize(source, onProgress) {
  const run = async () => {
    progressCb = onProgress || null;
    const w = await getWorker();
    const W = source.naturalWidth || source.width, H = source.naturalHeight || source.height;
    const { data } = await w.recognize(source, {}, { blocks: true, text: true });
    progressCb = null;
    const n = b => [b.x0 / W, b.y0 / H, b.x1 / W, b.y1 / H];
    const lines = [];
    for (const bl of data.blocks || []) for (const pa of bl.paragraphs || []) for (const li of pa.lines || []) {
      const text = (li.text || '').replace(/\s+$/, '');
      if (!text.trim() || li.confidence < 25) continue;
      const bs = li.baseline && li.baseline.has_baseline !== false ? li.baseline : { x0: li.bbox.x0, y0: li.bbox.y1, x1: li.bbox.x1, y1: li.bbox.y1 };
      lines.push({ text, b: n(li.bbox), base: n(bs), conf: Math.round(li.confidence), words: (li.words || []).map(wd => ({ t: wd.text, b: n(wd.bbox) })) });
    }
    return { w: W, h: H, lines, text: lines.map(l => l.text).join('\n') };
  };
  const p = busy.then(run, run); busy = p.catch(() => { }); return p;
}

export async function terminate() { if (worker) { (await worker).terminate(); worker = null; } }
