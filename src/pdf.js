// Lectura (pdf.js) y exportación (pdf-lib). Todo ocurre en el navegador.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, rgb, degrees, BlendMode, PDFTextField, PDFCheckBox } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import caveatUrl from '@fontsource/caveat/files/caveat-latin-600-normal.woff?url';
import { getBlob } from './db.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const BASE = import.meta.env.BASE_URL;
const OPTS = { cMapUrl: BASE + 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: BASE + 'pdfjs/standard_fonts/' };

const cache = new Map(); // fileKey -> Promise<PDFDocumentProxy>
export function loadPdf(fileKey) {
  if (!cache.has(fileKey)) {
    cache.set(fileKey, (async () => {
      const blob = await getBlob(fileKey);
      if (!blob) throw new Error('No encontramos el archivo en este dispositivo');
      const data = new Uint8Array(await blob.arrayBuffer());
      return pdfjs.getDocument({ data, ...OPTS }).promise;
    })().catch(e => { cache.delete(fileKey); throw e; }));
  }
  return cache.get(fileKey);
}

// Lee un PDF nuevo: número de páginas, tamaño y campos de formulario.
export async function inspectPdf(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), ...OPTS }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    pages.push({ n: i - 1, w: vp.width, h: vp.height, r0: p.rotate || 0 });
  }
  let fields = [];
  try { fields = await readFields(bytes, pages); } catch (e) { console.warn('Formulario no legible', e); }
  await doc.destroy();
  return { pages, fields };
}

// Campos AcroForm con su rectángulo en coordenadas de pantalla (% de la página).
async function readFields(bytes, pages) {
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const form = pdf.getForm();
  const pageRefs = pdf.getPages().map(p => p.ref);
  const out = [];
  for (const f of form.getFields()) {
    const type = f instanceof PDFTextField ? 'text' : f instanceof PDFCheckBox ? 'check' : null;
    if (!type) continue;
    for (const w of f.acroField.getWidgets()) {
      const pref = w.P();
      let pi = pref ? pageRefs.findIndex(r => r === pref || r.toString() === pref.toString()) : -1;
      if (pi < 0) {
        const wref = pdf.context.getObjectRef(w.dict);
        pi = wref ? pdf.getPages().findIndex(p => { const a = p.node.Annots(); return a && a.asArray().some(x => x.toString() === wref.toString()); }) : -1;
      }
      if (pi < 0) continue;
      const pg = pdf.getPage(pi), { width: W, height: H } = pg.getSize();
      if (pages[pi].r0) continue; // páginas giradas de origen: sin campos por ahora
      const r = w.getRectangle();
      const value = type === 'text' ? (f.getText() || '') : f.isChecked();
      out.push({ name: f.getName(), type, page: pi, x: r.x / W * 100, y: (H - r.y - r.height) / H * 100, w: r.width / W * 100, h: r.height / H * 100, value, multi: type === 'text' && f.isMultiline() });
    }
  }
  return out;
}

// Pinta una página de PDF en un canvas al ancho indicado (px CSS).
export async function renderPdfPage(fileKey, n, canvas, cssWidth) {
  const doc = await loadPdf(fileKey);
  const page = await doc.getPage(n + 1);
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const scale = cssWidth / base.width * dpr;
  const vp = page.getViewport({ scale });
  canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
  const task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp });
  canvas._task = task;
  await task.promise;
}

export async function pageText(fileKey, n) {
  const doc = await loadPdf(fileKey);
  const page = await doc.getPage(n + 1);
  const tc = await page.getTextContent();
  return tc.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n').trim();
}

const hex = h => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
import { TXT_COLOR, PEN_COLOR, TXT_K, PEN_K } from './consts.js';

// Convierte un punto de pantalla (u,v en 0..1, origen arriba-izquierda) al espacio PDF sin girar.
function mapPt(u, v, r0, W, H) {
  switch (r0) {
    case 90: return [v * W, u * H];
    case 180: return [(1 - u) * W, v * H];
    case 270: return [(1 - v) * W, (1 - u) * H];
    default: return [u * W, (1 - v) * H];
  }
}

async function bytesOfDataUrl(url) { return new Uint8Array(await (await fetch(url)).arrayBuffer()); }

// Construye el PDF final con páginas, anotaciones, firmas y campos.
export async function exportPdf(d) {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const helv = await out.embedFont(StandardFonts.Helvetica);
  let caveat = null;
  const getCaveat = async () => caveat || (caveat = await out.embedFont(await (await fetch(caveatUrl)).arrayBuffer()));
  const srcs = new Map();
  const getSrc = async key => {
    if (!srcs.has(key)) {
      const bytes = new Uint8Array(await (await getBlob(key)).arrayBuffer());
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      if (key === d.file && d.fields && d.fields.length) {
        try {
          const form = src.getForm();
          for (const f of d.fields) {
            const v = d.values?.[f.name];
            if (v === undefined) continue;
            if (f.type === 'text') form.getTextField(f.name).setText(String(v));
            else if (f.type === 'check') v ? form.getCheckBox(f.name).check() : form.getCheckBox(f.name).uncheck();
          }
          form.flatten();
        } catch (e) { console.warn('No se pudo rellenar el formulario', e); }
      }
      srcs.set(key, src);
    }
    return srcs.get(key);
  };
  const imgCache = new Map();
  const embedImg = async src => {
    if (imgCache.has(src)) return imgCache.get(src);
    const bytes = src.startsWith('data:') ? await bytesOfDataUrl(src) : new Uint8Array(await (await getBlob(src)).arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    const im = isPng ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    imgCache.set(src, im); return im;
  };

  for (const p of d.pages) {
    let page, r0 = 0;
    if (p.type === 'pdf') {
      const src = await getSrc(p.file);
      [page] = await out.copyPages(src, [p.n]);
      out.addPage(page);
      r0 = ((page.getRotation().angle % 360) + 360) % 360;
    } else if (p.type === 'img') {
      page = out.addPage([p.w, p.h]);
      const im = await embedImg(p.blob);
      page.drawImage(im, { x: 0, y: 0, width: p.w, height: p.h });
    } else {
      page = out.addPage([p.w, p.h]);
    }
    const { width: W, height: H } = page.getSize();
    const dW = r0 % 180 ? H : W, dH = r0 % 180 ? W : H; // tamaño tal como se ve
    for (const n of p.ann || []) {
      if (n.t === 'hl') {
        const [x, y] = mapPt(n.x / 100, (n.y + n.h) / 100, r0, W, H);
        page.drawRectangle({ x, y, width: n.w / 100 * dW, height: n.h / 100 * dH, rotate: degrees(r0), color: n.c ? hex(n.c) : rgb(1, .84, .04), opacity: .45, blendMode: BlendMode.Multiply });
      } else if (n.t === 'pen') {
        const pts = n.pts.map(q => mapPt(q[0] / 100, q[1] / 100, r0, W, H));
        const path = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(2) + ' ' + (H - q[1]).toFixed(2)).join(' ');
        page.drawSvgPath(path, { x: 0, y: H, borderColor: hex(n.c || PEN_COLOR), borderWidth: PEN_K * dW, borderLineCap: 1 });
      } else if (n.t === 'sig' || n.t === 'img') {
        const im = await embedImg(n.src);
        const w = n.w / 100 * dW, h = w * im.height / im.width;
        const hv = h / dH; // alto en fracción de pantalla
        const [x, y] = mapPt(n.x / 100, n.y / 100 + hv, r0, W, H);
        page.drawImage(im, { x, y, width: w, height: h, rotate: degrees(r0) });
      } else if (n.t === 'txt' && n.v && n.v.trim()) {
        const font = n.f === 'hand' ? await getCaveat() : helv;
        const size = TXT_K * dW * (n.s || 1);
        const lines = n.v.split('\n');
        lines.forEach((line, i) => {
          const top = n.y / 100 * dH + size * (1.2 * i + 0.95);
          const [x, y] = mapPt(n.x / 100, top / dH, r0, W, H);
          try { page.drawText(line, { x, y, size, font, color: hex(n.c || TXT_COLOR), rotate: degrees(r0) }); }
          catch { page.drawText(line.replace(/[^\x20-\x7EÀ-ÿ€]/g, '?'), { x, y, size, font, color: hex(n.c || TXT_COLOR), rotate: degrees(r0) }); }
        });
      }
    }
    if (p.rot) page.setRotation(degrees((r0 + p.rot) % 360));
  }
  out.setTitle(d.name.replace(/\.pdf$/i, ''));
  out.setProducer('docs by and');
  out.setCreator('docs by and');
  return out.save();
}

// Primera página como miniatura (dataURL JPEG pequeño).
export async function thumbOfPdf(fileKey, n = 0) {
  const c = document.createElement('canvas');
  await renderPdfPage(fileKey, n, c, 120);
  return c.toDataURL('image/jpeg', .7);
}
