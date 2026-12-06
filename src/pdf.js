// Lectura (pdf.js) y exportación (pdf-lib). Todo ocurre en el navegador.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, rgb, degrees, BlendMode, PDFTextField, PDFCheckBox, pushGraphicsState, popGraphicsState, setTextRenderingMode, setCharacterSqueeze, TextRenderingMode } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { fontBytes, FONTS } from './fonts.js';
const FONT_OK = id => !!FONTS[id];
import { getBlob } from './db.js';
import { removeTextIn } from './pdfclean.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const BASE = import.meta.env.BASE_URL;
const OPTS = { cMapUrl: BASE + 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: BASE + 'pdfjs/standard_fonts/', fontExtraProperties: true };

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

// Líneas de texto de una página con su posición, tamaño y letra (todo en fracciones del tamaño visible).
export async function pageLines(fileKey, n) {
  const doc = await loadPdf(fileKey);
  const page = await doc.getPage(n + 1);
  const vp = page.getViewport({ scale: 1 });
  await page.getOperatorList(); // carga las letras en commonObjs
  const tc = await page.getTextContent();
  const W = vp.width, H = vp.height, items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const t = pdfjs.Util.transform(vp.transform, it.transform);
    const fh = Math.hypot(t[2], t[3]), ang = Math.atan2(t[1], t[0]) * 180 / Math.PI;
    if (Math.abs(ang) > 1) continue; // de momento solo texto horizontal
    const st = tc.styles[it.fontName] || {};
    let font = null; try { font = page.commonObjs.get(it.fontName); } catch { }
    const asc = st.ascent || .8, desc = Math.abs(st.descent || -.2);
    items.push({ str: it.str, x: t[4], y: t[5], w: it.width, fh, asc, desc, fontRef: it.fontName, ux0: it.transform[4], ux1: it.transform[4] + it.width, uy: it.transform[5], uh: Math.hypot(it.transform[2], it.transform[3]),
      name: font?.name || st.fontFamily || '', fallback: font?.fallbackName || st.fontFamily || '', bold: !!(font?.bold || font?.black), italic: !!font?.italic });
  }
  // agrupar en líneas
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    const l = lines.find(l => Math.abs(l.y - it.y) < it.fh * .35 && it.x >= l.x1 - it.fh * .6 && it.x - l.x1 < it.fh * 2.2 && Math.abs(l.fh - it.fh) < it.fh * .25 && l.fontRef === it.fontRef);
    if (l) { l.str += (it.x - l.x1 > it.fh * .12 && !/\s$/.test(l.str) ? ' ' : '') + it.str; l.x1 = Math.max(l.x1, it.x + it.w); l.ux0 = Math.min(l.ux0, it.ux0); l.ux1 = Math.max(l.ux1, it.ux1); }
    else lines.push({ ...it, x1: it.x + it.w });
  }
  return { W, H, lines: lines.map(l => ({ text: l.str.replace(/\s+$/, ''), x0: l.x / W, x1: l.x1 / W, y0: (l.y - l.fh * l.asc) / H, y1: (l.y + l.fh * l.desc) / H, bx: l.x / W, by: l.y / H, fs: l.fh / W, name: l.name, fallback: l.fallback, bold: l.bold, italic: l.italic, fontRef: l.fontRef, ub: [l.ux0, l.uy - l.uh * l.desc, l.ux1, l.uy + l.uh * l.asc] })) };
}

// Bytes de la letra incrustada en el PDF (tal como la prepara pdf.js), si está disponible.
export async function embeddedFont(fileKey, n, fontRef) {
  const doc = await loadPdf(fileKey); const page = await doc.getPage(n + 1);
  await page.getOperatorList();
  try { const f = page.commonObjs.get(fontRef); return f && f.data && !f.isType3Font ? f.data : null; } catch { return null; }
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

// Construye el PDF final con páginas, anotaciones, firmas, campos y textos editados.
// Pinta una página completa en un canvas (para tachar de verdad o comprimir fuerte).
async function rasterPage(p, pxWidth) {
  const c = document.createElement('canvas');
  if (p.type === 'pdf') { await renderPdfPage(p.file, p.n, c, pxWidth / Math.min(window.devicePixelRatio || 1, 2.5)); return c; }
  c.width = Math.round(pxWidth); c.height = Math.round(pxWidth * p.h / p.w);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (p.type === 'img') { const b = await getBlob(p.blob); const bm = await createImageBitmap(b); x.drawImage(bm, 0, 0, c.width, c.height); bm.close && bm.close(); }
  return c;
}
const toBlob = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
const inside = (l, rs) => rs.some(r => l.x0 < r.x + r.w && l.x1 > r.x && l.y0 < r.y + r.h && l.y1 > r.y);
// el centro de la línea cae en una zona de texto cambiado
const under = (l, rs) => rs.some(r => { const cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2; return cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h; });
const ocrWords = (p, hide) => (p.ocr ? p.ocr.lines.flatMap(l => l.words.length ? l.words : [{ t: l.text, b: l.b }]).filter(w => !hide({ x0: w.b[0], y0: w.b[1], x1: w.b[2], y1: w.b[3] })) : [])
  // texto nuevo pintado dentro de fotos: también buscable
  .concat((p.ann || []).filter(n => n.t === 'repl' && n.raster && n.v && n.line).map(n => ({ t: n.v, b: [n.line.x0, n.line.y0, n.line.x1, n.line.y1] })));

// opts: { compress: 'none'|'light'|'strong', password: '' }
export async function exportPdf(d, opts = {}) {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const helv = await out.embedFont(StandardFonts.Helvetica);
  const fontCache = new Map();
  const getFont = async id => {
    if (!fontCache.has(id)) fontCache.set(id, (async () => {
      const buf = id.startsWith('emb:') ? await (await getBlob(id.slice(4))).arrayBuffer() : await fontBytes(id === 'hand' ? 'caveat-600-normal' : id);
      return out.embedFont(buf, { subset: true });
    })());
    return fontCache.get(id);
  };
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
  const embedBytes = async bytes => (bytes[0] === 0x89 && bytes[1] === 0x50) ? out.embedPng(bytes) : out.embedJpg(bytes);
  const embedImg = async src => {
    if (imgCache.has(src)) return imgCache.get(src);
    const bytes = src.startsWith('data:') ? await bytesOfDataUrl(src) : new Uint8Array(await (await getBlob(src)).arrayBuffer());
    const im = await embedBytes(bytes); imgCache.set(src, im); return im;
  };
  // Texto invisible (para poder buscar y copiar) sobre páginas que son imagen.
  const invisible = (page, words, dW, dH) => {
    if (!words.length) return;
    page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible));
    for (const w of words) {
      const t = w.t.replace(/[^\x20-\x7E\xA0-\xFF€]/g, ' ').trim(); if (!t) continue;
      const h = (w.b[3] - w.b[1]) * dH, size = Math.max(1, h * .82), tw = helv.widthOfTextAtSize(t, size);
      const want = (w.b[2] - w.b[0]) * dW;
      page.pushOperators(setCharacterSqueeze(Math.max(10, Math.min(400, tw ? want / tw * 100 : 100))));
      try { page.drawText(t, { x: w.b[0] * dW, y: dH - w.b[3] * dH + h * .18, size, font: helv }); } catch { }
    }
    page.pushOperators(setCharacterSqueeze(100), popGraphicsState());
  };

  for (const p of d.pages) {
    let page, r0 = 0;
    const anns = p.ann || [];
    const redacts = anns.filter(n => n.t === 'redact').map(n => ({ x: n.x / 100, y: n.y / 100, w: n.w / 100, h: n.h / 100 }));
    const raster = redacts.length || opts.compress === 'strong';
    const covers = anns.filter(n => n.t === 'repl' && n.cover !== false).map(n => ({ x: n.x0, y: n.y0, w: n.x1 - n.x0, h: n.y1 - n.y0 }));
    const hide = l => inside(l, redacts) || under(l, covers);
    if (raster) {
      const strong = opts.compress === 'strong';
      const c = await rasterPage(p, strong ? Math.min(1240, p.w * 1.55) : Math.min(2480, p.w * 2.8));
      const x = c.getContext('2d'); x.fillStyle = '#000';
      for (const r of redacts) x.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
      const im = await embedBytes(new Uint8Array(await (await toBlob(c, strong ? .55 : .85)).arrayBuffer()));
      page = out.addPage([p.w, p.h]);
      page.drawImage(im, { x: 0, y: 0, width: p.w, height: p.h });
      // conservar el texto buscable, salvo lo tachado
      let words = [];
      if (p.type === 'pdf') { try { const pl = await pageLines(p.file, p.n); words = pl.lines.filter(l => !hide(l)).map(l => ({ t: l.text, b: [l.x0, l.y0, l.x1, l.y1] })); } catch { } }
      words = words.concat(ocrWords(p, hide));
      invisible(page, words, p.w, p.h);
    } else if (p.type === 'pdf') {
      const src = await getSrc(p.file);
      [page] = await out.copyPages(src, [p.n]);
      out.addPage(page);
      r0 = ((page.getRotation().angle % 360) + 360) % 360;
      // quitar del PDF el texto original que el usuario ha cambiado
      const ubs = anns.filter(n => n.t === 'repl' && n.cover !== false && n.line && n.line.ub).map(n => n.line.ub);
      if (ubs.length) { try { removeTextIn(out, page, ubs); } catch (e) { console.warn('No se pudo quitar el texto original', e); } }
      if (p.ocr) invisible(page, ocrWords(p, hide), page.getWidth(), page.getHeight());
    } else if (p.type === 'img') {
      page = out.addPage([p.w, p.h]);
      let im;
      if (opts.compress === 'light') {
        const c = await rasterPage(p, Math.min(1600, p.w * 2.2));
        im = await embedBytes(new Uint8Array(await (await toBlob(c, .66)).arrayBuffer()));
      } else im = await embedImg(p.blob);
      page.drawImage(im, { x: 0, y: 0, width: p.w, height: p.h });
      if (p.ocr) invisible(page, ocrWords(p, hide), p.w, p.h);
    } else {
      page = out.addPage([p.w, p.h]);
    }
    const { width: W, height: H } = page.getSize();
    const dW = r0 % 180 ? H : W, dH = r0 % 180 ? W : H; // tamaño tal como se ve
    for (const n of anns) {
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
        const [x, y] = mapPt(n.x / 100, n.y / 100 + h / dH, r0, W, H);
        page.drawImage(im, { x, y, width: w, height: h, rotate: degrees(r0) });
      } else if (n.t === 'txt' && n.v && n.v.trim()) {
        const font = n.f === 'hand' ? await getFont('hand') : helv;
        const size = TXT_K * dW * (n.s || 1);
        n.v.split('\n').forEach((line, i) => {
          const top = n.y / 100 * dH + size * (1.2 * i + 0.95);
          const [x, y] = mapPt(n.x / 100, top / dH, r0, W, H);
          try { page.drawText(line, { x, y, size, font, color: hex(n.c || TXT_COLOR), rotate: degrees(r0) }); }
          catch { page.drawText(line.replace(/[^\x20-\x7EÀ-ÿ€]/g, '?'), { x, y, size, font, color: hex(n.c || TXT_COLOR), rotate: degrees(r0) }); }
        });
      } else if (n.t === 'repl') {
        // Tapar el texto original y escribir el nuevo con la letra elegida.
        if (n.cover !== false) {
          const cw = (n.x1 - n.x0) * dW, ch = (n.y1 - n.y0) * dH;
          const [x, y] = mapPt(n.x0, n.y1, r0, W, H);
          if (n.patch) page.drawImage(await embedImg(n.patch), { x, y, width: cw, height: ch, rotate: degrees(r0) });
          else page.drawRectangle({ x, y, width: cw, height: ch, color: hex(n.bg || '#ffffff'), rotate: degrees(r0) });
        }
        if (n.v && !n.raster) {
          const [x, y] = mapPt(n.bx, n.by, r0, W, H);
          const o = { x, y, size: n.fs * dW, color: hex(n.color || '#000000'), rotate: degrees(r0 - (n.ang || 0)) };
          // si la letra original del PDF falla al incrustarse, usamos la equivalente
          try {
            const font = await getFont(n.font);
            if (!n.font.startsWith('emb:')) page.drawText(n.v, { ...o, font });
            else {
              // las letras sacadas del PDF a veces no traen el espacio: escribimos palabra a palabra
              const alt = await getFont(n.alt && FONT_OK(n.alt) ? n.alt : 'arimo-400-normal'), sw = alt.widthOfTextAtSize(' ', o.size);
              const th = (r0 - (n.ang || 0)) * Math.PI / 180; let adv = 0;
              for (const w of n.v.split(' ')) { if (w) page.drawText(w, { ...o, x: x + Math.cos(th) * adv, y: y + Math.sin(th) * adv, font }); adv += font.widthOfTextAtSize(w, o.size) + sw; }
            }
          }
          catch (e) { console.warn('Letra de reserva', e); page.drawText(n.v, { ...o, font: await getFont(n.alt && FONT_OK(n.alt) ? n.alt : 'arimo-400-normal') }); }
        }
      }
    }
    if (p.rot) page.setRotation(degrees((r0 + p.rot) % 360));
  }
  out.setTitle(d.name.replace(/\.pdf$/i, ''));
  out.setProducer('docs by and');
  out.setCreator('docs by and');
  if (opts.password) out.encrypt({ userPassword: opts.password, ownerPassword: opts.password, permissions: { printing: 'highResolution', copying: true, modifying: true, annotating: true, fillingForms: true } });
  return out.save({ useObjectStreams: true });
}

// Primera página como miniatura (dataURL JPEG pequeño).
export async function thumbOfPdf(fileKey, n = 0) {
  const c = document.createElement('canvas');
  await renderPdfPage(fileKey, n, c, 120);
  return c.toDataURL('image/jpeg', .7);
}
