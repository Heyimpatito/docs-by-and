// Funciones avanzadas del editor: OCR, cambiar texto con la misma letra (PDF y fotos),
// tachar de verdad, exportar con compresión y contraseña, Word y PDF protegidos.
// main.js solo llama a: init, pageLayers, mount, sub/after, exportSheet, unlockPdf, convertWord, drawOnCanvas.
import './features.css';
import { I, esc, toast, stamp, sheet, closeSheet, confirmar, download } from './ui.js';
import * as db from './db.js';
import { FONTS, loadFont, fontFromName, sampleColors, matchFont } from './fonts.js';
const PDF = () => import('./pdf.js');
const OCR = () => import('./ocr.js');
const WORD = () => import('./word.js');

let A; // utilidades de main.js
export function init(app) { A = app; document.addEventListener('click', onClick); }

/* ---------- letras ---------- */
const fam = id => id && id.startsWith('emb:') ? 'dba-emb-' + id.slice(4) : 'dba-' + (FONTS[id] ? id : 'arimo-400-normal');
const embLoaded = new Map();
function ensureFont(id) {
  if (!id) return Promise.resolve();
  if (!id.startsWith('emb:')) return loadFont(id);
  const k = id.slice(4);
  if (!embLoaded.has(k)) embLoaded.set(k, db.getBlob(k).then(async b => { const ff = new FontFace(fam(id), await b.arrayBuffer()); await ff.load(); document.fonts.add(ff); }).catch(e => console.warn('Letra del PDF no disponible', e)));
  return embLoaded.get(k);
}
const fkFonts = new Map();
function fkFont(key) {
  if (!fkFonts.has(key)) fkFonts.set(key, (async () => { const fk = (await import('@cantoo/fontkit')).default; const b = await db.getBlob(key); return fk.create(new Uint8Array(await b.arrayBuffer())); })().catch(() => null));
  return fkFonts.get(key);
}
const covers = (fk, text) => !!fk && [...text].every(ch => /\s/.test(ch) || (fk.hasGlyphForCodePoint(ch.codePointAt(0)) && fk.glyphForCodePoint(ch.codePointAt(0)).advanceWidth > 0));
const embKeys = new Map(); // fichero:letra -> clave del blob

/* ---------- capas sobre la página ---------- */
const pct = v => (v * 100).toFixed(3) + '%';
const box = (x0, y0, x1, y1) => 'left:' + pct(x0) + ';top:' + pct(y0) + ';width:' + pct(x1 - x0) + ';height:' + pct(y1 - y0);
const overlap = (l, n) => { const w = Math.min(l.x1, n.x1) - Math.max(l.x0, n.x0), h = Math.min(l.y1, n.y1) - Math.max(l.y0, n.y0); return w > 0 && h > 0 ? w * h / Math.max(1e-6, (l.x1 - l.x0) * (l.y1 - l.y0)) : 0; };

export function pageLayers(p, i) {
  const anns = (p.ann || []).filter(n => n.t === 'repl' || n.t === 'redact');
  const W = 1000, H = Math.round(1000 * p.h / p.w);
  let out = '';
  if (anns.length) out += '<svg class="fxs" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + anns.filter(n => n.t === 'repl').map(n => svgRepl(n, W, H)).join('') + anns.filter(n => n.t === 'redact').map(n => '<rect x="' + n.x / 100 * W + '" y="' + n.y / 100 * H + '" width="' + n.w / 100 * W + '" height="' + n.h / 100 * H + '" fill="#000"/>').join('') + '</svg>';
  const tool = A.S.tool;
  if (tool === 'edit' || tool === 'redact') out += '<div class="fx fx-' + tool + '" data-fx="' + i + '">' + (tool === 'redact' ? anns.filter(n => n.t === 'redact').map(n => '<button class="ered" data-ered="' + n.id + '" aria-label="Quitar tachado" style="' + box(n.x / 100, n.y / 100, (n.x + n.w) / 100, (n.y + n.h) / 100) + '"></button>').join('') : '') + '</div>';
  return out;
}
function svgRepl(n, W, H) {
  let s = '';
  if (n.cover !== false) {
    const a = 'x="' + n.x0 * W + '" y="' + n.y0 * H + '" width="' + (n.x1 - n.x0) * W + '" height="' + (n.y1 - n.y0) * H + '"';
    s += n.patch ? '<image href="' + n.patch + '" ' + a + ' preserveAspectRatio="none"/>' : '<rect ' + a + ' fill="' + (n.bg || '#fff') + '"/>';
  }
  if (n.v && !n.raster) {
    const bx = n.bx * W, by = n.by * H;
    s += '<text x="' + bx + '" y="' + by + '" font-size="' + n.fs * W + '" font-family="' + fam(n.font) + '" fill="' + (n.color || '#000') + '"' + (n.ang ? ' transform="rotate(' + n.ang + ' ' + bx + ' ' + by + ')"' : '') + ' style="white-space:pre">' + esc(n.v) + '</text>';
  }
  return s;
}

/* ---------- al montar el editor ---------- */
let gen = 0;
export async function mount() {
  const S = A.S, d = S.d; if (!d) return;
  const g = ++gen;
  d.pages.forEach(p => (p.ann || []).forEach(n => { if (n.t === 'repl') ensureFont(n.font); }));
  if (S.tool === 'redact') document.querySelectorAll('.fx[data-fx]').forEach(bindRedact);
  if (S.tool !== 'edit') return;
  const need = [];
  for (let i = 0; i < d.pages.length; i++) {
    const p = d.pages[i];
    const L = await linesOf(p).catch(() => []);
    if (g !== gen) return;
    if (!L.length && p.type !== 'blank' && !p.ocr) need.push(i);
    fillEdit(i, L);
  }
  if (need.length && !ocrRunning && !ocrFailed) { if (await ocrPages(need) && g === gen) A.render(); }
  else if (!document.querySelector('.fx .eline') && !ocrRunning) toast('No encontramos texto en este documento.');
}
const lineCache = new Map();
async function linesOf(p) {
  const key = p.id + ':' + (p.ocr ? 'o' : 'p');
  if (lineCache.has(key)) return lineCache.get(key);
  let L = [];
  if (p.type === 'pdf') L = (await (await PDF()).pageLines(p.file, p.n)).lines.map(l => ({ ...l, src: 'pdf' }));
  if (!L.length && p.ocr) L = p.ocr.lines.map(ocrLine);
  lineCache.set(key, L); return L;
}
function ocrLine(l) {
  const [x0, y0, x1, y1] = l.b, base = l.base || [x0, y1, x1, y1];
  const dx = base[2] - base[0], slope = dx ? (base[3] - base[1]) / dx : 0;
  return { text: l.text, x0, y0, x1, y1, bx: x0, by: base[1] + slope * (x0 - base[0]), slope, src: 'ocr' };
}
function fillEdit(i, L) {
  const el = document.querySelector('.fx[data-fx="' + i + '"]'); if (!el) return;
  const reps = (A.S.d.pages[i].ann || []).filter(n => n.t === 'repl');
  el._lines = L;
  el.innerHTML = L.map((l, j) => reps.some(n => overlap(l, n) > .5) ? '' : '<button class="eline" data-eline="' + i + ':' + j + '" style="' + box(l.x0, l.y0, l.x1, l.y1) + '" aria-label="Cambiar: ' + esc(l.text) + '"></button>').join('') +
    reps.map(n => '<button class="eline on" data-erepl="' + n.id + '" style="' + box(Math.min(n.x0, n.bx), n.y0, n.x1, n.y1) + '" aria-label="Editar cambio: ' + esc(n.v) + '"></button>').join('');
}
function onClick(e) {
  const t = e.target.closest('[data-eline],[data-erepl],[data-ered]'); if (!t) return;
  if (t.dataset.eline) { const [i, j] = t.dataset.eline.split(':').map(Number); editLine(i, t.closest('.fx')._lines[j]); }
  else if (t.dataset.erepl) editLine(null, null, +t.dataset.erepl);
  else if (t.dataset.ered) { const id = +t.dataset.ered; confirmar('¿Quitar este tachado?', 'Lo que había debajo volverá a verse en el documento.', 'Quitar', () => removeAnn(id)); }
}
function removeAnn(id) { const [p] = A.findAnn(id); if (!p) return; A.snap(); p.ann = p.ann.filter(a => a.id !== id); A.save(); A.render(); }

/* ---------- tachar ---------- */
function bindRedact(fx) {
  const i = +fx.dataset.fx, pg = fx.closest('.page'); let dr = null;
  fx.addEventListener('pointerdown', e => {
    if (e.target.closest('[data-ered]')) return;
    dr = { s: A.pt(e, pg), el: document.createElement('div') }; dr.el.className = 'redraw'; fx.append(dr.el);
    fx.setPointerCapture(e.pointerId); e.preventDefault();
  });
  fx.addEventListener('pointermove', e => {
    if (!dr) return; const p = A.pt(e, pg), x = Math.min(p[0], dr.s[0]), y = Math.min(p[1], dr.s[1]);
    dr.r = [x, y, Math.abs(p[0] - dr.s[0]), Math.abs(p[1] - dr.s[1])];
    Object.assign(dr.el.style, { left: x + '%', top: y + '%', width: dr.r[2] + '%', height: dr.r[3] + '%' });
  });
  const up = () => {
    if (!dr) return; const r = dr.r; dr.el.remove(); dr = null;
    if (r && r[2] > .8 && r[3] > .4) { A.addAnn(i, { t: 'redact', x: r[0], y: r[1], w: r[2], h: r[3] }); A.render(); toast('Tachado. Al exportar se borra de verdad.', 'ok', ['Deshacer', A.undo]); }
  };
  fx.addEventListener('pointerup', up); fx.addEventListener('pointercancel', up);
}

/* ---------- página como imagen (para analizar y OCR) ---------- */
const rasters = new Map();
function raster(p) {
  if (rasters.has(p.id)) return rasters.get(p.id);
  const pr = (async () => {
    const c = document.createElement('canvas');
    if (p.type === 'pdf') { const dpr = Math.min(window.devicePixelRatio || 1, 2.5); await (await PDF()).renderPdfPage(p.file, p.n, c, 2000 / dpr); }
    else if (p.type === 'img') { const b = await db.getBlob(p.blob); const bm = await createImageBitmap(b); c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); bm.close && bm.close(); }
    else { c.width = 1000; c.height = Math.round(1000 * p.h / p.w); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
    return c;
  })();
  rasters.set(p.id, pr); if (rasters.size > 3) rasters.delete(rasters.keys().next().value);
  pr.catch(() => rasters.delete(p.id));
  return pr;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function cut(R, x, y, w, h) {
  x = clamp(Math.floor(x), 0, R.width - 1); y = clamp(Math.floor(y), 0, R.height - 1);
  w = clamp(Math.ceil(w), 1, R.width - x); h = clamp(Math.ceil(h), 1, R.height - y);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(R, x, y, w, h, 0, 0, w, h); return c;
}
// Quita solo las letras de la línea y rellena esos píxeles con el papel de alrededor.
// Lo que no es tinta se queda tal cual, así el parche no tiene bordes.
// R: página en píxeles; box: zona del parche (px); lb: caja de la línea (px).
// Devuelve { canvas, ink: color de la tinta, blur }.
function eraseInk(R, box, lb) {
  const W = R.width, H = R.height, ctx = R.getContext('2d', { willReadFrequently: true });
  const x0 = clamp(Math.floor(box[0]), 0, W - 1), y0 = clamp(Math.floor(box[1]), 0, H - 1), x1 = clamp(Math.ceil(box[2]), x0 + 1, W), y1 = clamp(Math.ceil(box[3]), y0 + 1, H);
  const w = x1 - x0, h = y1 - y0, img = ctx.getImageData(x0, y0, w, h), d = img.data, n = w * h;
  const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  // la línea dentro del parche (+2 px)
  const lx0 = clamp(Math.floor(lb[0] - x0 - 2), 0, w), lx1 = clamp(Math.ceil(lb[2] - x0 + 2), 0, w), ly0 = clamp(Math.floor(lb[1] - y0 - 2), 0, h), ly1 = clamp(Math.ceil(lb[3] - y0 + 2), 0, h);
  // papel local: luminancia clara de cada columna (percentil alto), suavizada
  const paper = new Float32Array(w);
  for (let x = 0; x < w; x++) { const col = []; for (let y = 0; y < h; y++) col.push(L[y * w + x]); col.sort((a, b) => a - b); paper[x] = col[Math.floor(col.length * .8)]; }
  const pap = new Float32Array(w); for (let x = 0; x < w; x++) { let t = 0, c = 0; for (let k = -12; k <= 12; k++) { const xx = x + k; if (xx >= 0 && xx < w) { t += paper[xx]; c++; } } pap[x] = t / c; }
  // contraste tinta/papel dentro de la línea -> umbral de Otsu sobre la diferencia
  const hist = new Array(256).fill(0); let tot = 0;
  for (let y = ly0; y < ly1; y++) for (let x = lx0; x < lx1; x++) { hist[clamp(Math.round(pap[x] - L[y * w + x]), 0, 255)]++; tot++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, thr = 40;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = tot - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; thr = t; } }
  thr = Math.max(14, thr * .55); // incluye el borde suave de las letras
  const m = new Uint8Array(n);
  for (let y = ly0; y < ly1; y++) for (let x = lx0; x < lx1; x++) if (pap[x] - L[y * w + x] > thr) m[y * w + x] = 1;
  // tinta: media de los píxeles más oscuros; nitidez: cuánto borde suave hay
  const inkPx = []; let core = 0, soft = 0, maxd = 0;
  for (let i = 0; i < n; i++) if (m[i]) { const dd = pap[i % w] - L[i]; inkPx.push([dd, i]); if (dd > maxd) maxd = dd; }
  for (const [dd] of inkPx) { if (dd > maxd * .8) core++; else soft++; }
  inkPx.sort((a, b) => b[0] - a[0]);
  const top = inkPx.slice(0, Math.max(1, Math.floor(inkPx.length * .15)));
  const ink = inkPx.length ? '#' + [0, 1, 2].map(c => Math.round(top.reduce((t, q) => t + d[q[1] * 4 + c], 0) / top.length).toString(16).padStart(2, '0')).join('') : '#222222';
  // ensanchar la máscara para no dejar halo
  const r = Math.max(1, Math.round((lb[3] - lb[1]) * .05));
  const mk = m.slice();
  for (let k = 0; k < r; k++) { const src = mk.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!src[i] && (src[i - 1] || src[i + 1] || src[i - w] || src[i + w])) mk[i] = 1; } }
  // ruido del papel (desviación de los píxeles conocidos respecto a su vecino)
  let nv = 0, nc = 0; for (let i = w + 1; i < n; i += 7) if (!mk[i] && !mk[i - 1]) { const dv = L[i] - L[i - 1]; nv += dv * dv; nc++; }
  const noise = Math.min(8, Math.sqrt(nc ? nv / nc / 2 : 4));
  // relleno: mezcla de interpolación vertical y horizontal entre los píxeles conocidos más cercanos
  const out = new Uint8ClampedArray(d);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!mk[i]) continue;
    let u = y, dn = y, l = x, rr = x;
    while (u >= 0 && mk[u * w + x]) u--; while (dn < h && mk[dn * w + x]) dn++;
    while (l >= 0 && mk[y * w + l]) l--; while (rr < w && mk[y * w + rr]) rr++;
    const gauss = (Math.random() + Math.random() + Math.random() - 1.5) * noise;
    for (let c = 0; c < 3; c++) {
      let vs = 0, vw = 0;
      if (u >= 0 && dn < h) { const t = (y - u) / (dn - u), wv = 1 / (dn - u); vs += (d[(u * w + x) * 4 + c] * (1 - t) + d[(dn * w + x) * 4 + c] * t) * wv; vw += wv; }
      else if (u >= 0 || dn < h) { const yy = u >= 0 ? u : dn, wv = .5 / Math.abs(yy - y); vs += d[(yy * w + x) * 4 + c] * wv; vw += wv; }
      if (l >= 0 && rr < w) { const t = (x - l) / (rr - l), wh = 1 / (rr - l); vs += (d[(y * w + l) * 4 + c] * (1 - t) + d[(y * w + rr) * 4 + c] * t) * wh; vw += wh; }
      else if (l >= 0 || rr < w) { const xx = l >= 0 ? l : rr, wh = .5 / Math.abs(xx - x); vs += d[(y * w + xx) * 4 + c] * wh; vw += wh; }
      out[i * 4 + c] = (vw ? vs / vw : pap[x]) + gauss;
    }
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
  const lh = lb[3] - lb[1];
  return { canvas: c, ink, blur: clamp(soft / Math.max(1, core) * lh * .012, .3, 1.8) };
}
// Escribe el texto nuevo dentro del parche, con la misma nitidez y grano que la foto.
const bgCache = new Map();
async function renderLine(an, v, font, k, color) {
  if (!bgCache.has(an.bgPatch)) bgCache.set(an.bgPatch, await imgOf(an.bgPatch));
  const bg = bgCache.get(an.bgPatch), c = document.createElement('canvas'); c.width = bg.width; c.height = bg.height;
  const x = c.getContext('2d'); x.drawImage(bg, 0, 0);
  if (v) {
    await ensureFont(font);
    const px = an.fs * k * an.rw, f = px + 'px "' + fam(font) + '"';
    x.font = f; const lb = x.measureText(v).actualBoundingBoxLeft || 0;
    x.save(); x.filter = 'blur(' + an.blur.toFixed(2) + 'px)'; x.fillStyle = color; x.font = f;
    x.translate(an.bx * an.rw - an.px0 + lb, an.by * an.rh - an.py0); if (an.ang) x.rotate(an.ang * Math.PI / 180);
    x.fillText(v, 0, 0); x.restore();
  }
  return c.toDataURL('image/jpeg', .94);
}

/* ---------- analizar una línea: letra, tamaño, color y fondo ---------- */
async function analyse(p, line) {
  const R = await raster(p), W = R.width, H = R.height, ctx = R.getContext('2d', { willReadFrequently: true });
  const lx = line.x0 * W, ly = line.y0 * H, lw = (line.x1 - line.x0) * W, lh = (line.y1 - line.y0) * H;
  const col = sampleColors(ctx, lx - lh * .2, ly - lh * .2, lw + lh * .4, lh * 1.4);
  const crop = cut(R, lx, ly, lw, lh);
  const an = { color: col.ink, bg: col.bg, crop: cut(R, lx - lh * .4, ly - lh * .4, lw + lh * .8, lh * 1.8).toDataURL('image/jpeg', .85), ang: 0, bx: line.bx, by: line.by };
  if (line.src === 'pdf') {
    an.font = fontFromName(line.name, line.fallback, line);
    const nm = (line.name || '').replace(/^[A-Z]{6}\+/, '');
    an.pdfName = nm;
    const known = /arial|helv|times|calibri|cambria|courier|mono|georgia|garamond|verdana|tahoma|segoe|roman|serif|sans|arimo|tinos|carlito|caladea|cousine|liberation|dejavu|nimbus/i.test(nm);
    if (!known && line.text.trim().length > 2) { try { an.fonts = (await matchFont(crop, line.text, col.bgRgb || [255, 255, 255])).slice(0, 3); an.font = an.fonts[0].id; } catch { } }
    an.fs = line.fs;
    const px = line.fs * .08, py = line.fs * .08 * p.w / p.h;
    an.box = [line.x0 - px, line.y0 - py, line.x1 + px, line.y1 + py];
    try {
      const k = p.file + ':' + line.fontRef;
      if (!embKeys.has(k)) embKeys.set(k, (async () => { const data = await (await PDF()).embeddedFont(p.file, p.n, line.fontRef); return data ? db.putBlob(new Blob([data], { type: 'font/otf' })) : null; })().catch(() => null));
      const key = await embKeys.get(k);
      if (key) { const fk = await fkFont(key); if (covers(fk, line.text)) an.emb = 'emb:' + key; }
    } catch { }
  } else {
    an.fonts = (await matchFont(crop, line.text, col.bgRgb || [255, 255, 255])).slice(0, 3);
    const best = an.fonts[0];
    an.font = best.id; an.fs = (best.sizeH ? best.sizeH * .7 + best.size * .3 : best.size) / W;
    an.ang = Math.atan((line.slope || 0) * p.h / p.w) * 180 / Math.PI;
    const px = lh * .5 / W, py = lh * .35 / H;
    // a la derecha dejamos sitio por si el texto nuevo es más largo (fuera de la línea no se toca nada)
    an.box = [line.x0 - px, line.y0 - py, line.x1 + Math.max(px * 2.5, (line.x1 - line.x0) * .6), line.y1 + py];
    an.box[0] = Math.max(0, an.box[0]); an.box[1] = Math.max(0, an.box[1]); an.box[2] = Math.min(1, an.box[2]); an.box[3] = Math.min(1, an.box[3]);
    const er = eraseInk(R, [an.box[0] * W, an.box[1] * H, an.box[2] * W, an.box[3] * H], [lx, ly, lx + lw, ly + lh]);
    an.bgPatch = er.canvas.toDataURL('image/jpeg', .95); an.color = er.ink; an.blur = er.blur;
    an.rw = W; an.rh = H; an.px0 = Math.floor(an.box[0] * W); an.py0 = Math.floor(an.box[1] * H);
    // el parche cubre exactamente los píxeles enteros que se han rellenado
    an.box = [an.px0 / W, an.py0 / H, (an.px0 + er.canvas.width) / W, (an.py0 + er.canvas.height) / H];
    an.raster = true;
  }
  return an;
}

async function editLine(i, line, replId) {
  const d = A.S.d; let n = null, p;
  if (replId) { [p, n] = A.findAnn(replId); if (!n) return; i = d.pages.indexOf(p); line = n.line; }
  else p = d.pages[i];
  let an = n && n.an;
  if (an && line.src === 'ocr' && !an.bgPatch) an = null; // cambios de la versión anterior: se vuelven a analizar
  if (!an) {
    const busy = A.toastBusy('Buscando la letra más parecida…');
    try { an = await analyse(p, line); } catch (e) { console.error(e); toast('No se pudo analizar esta línea: ' + e.message, 'warn'); return; } finally { busy(); }
  }
  await Promise.all([ensureFont(an.font), an.emb && ensureFont(an.emb)]);
  const fk = an.emb ? await fkFont(an.emb.slice(4)) : null;
  const st = { v: n ? n.v : line.text, font: n ? n.font : (an.emb || an.font), k: n ? (n.k || 1) : 1, color: n ? n.color : an.color, cover: n ? n.cover !== false : true };
  const opts = (an.emb ? [[an.emb, 'Letra original del PDF']] : []).concat(Object.keys(FONTS).map(id => [id, FONTS[id].label + (id === an.font ? ' · la más parecida' : '')]));
  const lbl = id => id.startsWith('emb:') ? 'la letra original del PDF' : FONTS[id].label;
  const why = an.emb ? 'Usamos la letra original que viene dentro del PDF.' : an.pdfName && !an.fonts ? 'El PDF usa «' + esc(an.pdfName) + '». La equivalente es ' + lbl(an.font) + '.' : an.fonts ? 'La más parecida a la de la imagen es ' + lbl(an.font) + '.' : '';
  sheet('<h2>' + (n ? 'Editar el cambio' : 'Cambiar texto') + '</h2>' +
    '<figure class="fxorig"><img src="' + an.crop + '" alt="Texto original"><figcaption class="note">Original' + (line.src === 'ocr' ? ' · leído de la imagen' : '') + '</figcaption></figure>' +
    '<label class="fl">Texto nuevo<input id="fxT" value="' + esc(st.v) + '" autocomplete="off" spellcheck="true"></label>' +
    (an.raster ? '<figure class="fxorig"><img id="fxImg" src="' + (n && n.patch || an.bgPatch) + '" alt="Cómo quedará"><figcaption class="note">Así quedará en la foto</figcaption></figure>' : '<div class="fxprev" id="fxP" style="background:' + an.bg + '" aria-hidden="true"><span></span></div>') +
    '<label class="fl">Letra<select id="fxF">' + opts.map(o => '<option value="' + o[0] + '"' + (o[0] === st.font ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></label>' +
    '<p class="note" id="fxN" style="margin:-4px 0 0">' + why + '</p>' +
    '<div class="row" style="align-items:end"><label class="fl" style="flex:1">Tamaño<input type="range" id="fxS" min="70" max="140" value="' + Math.round(st.k * 100) + '" style="height:auto;border:0;padding:0;accent-color:var(--acc)"></label><label class="fl" style="flex:0 0 auto">Color<span class="fxcol" id="fxSw" style="background:' + st.color + '"><input type="color" id="fxC" value="' + st.color + '" aria-label="Color del texto"></span></label></div>' +
    (an.raster ? '' : '<label class="fxtgl"><input type="checkbox" id="fxCov"' + (st.cover ? ' checked' : '') + '>Borrar el texto original</label>') +
    '<div class="row">' + (n ? '<button class="btn s" id="fxDel">' + I('trash', 'width:18px;height:18px') + 'Deshacer cambio</button>' : '') + '<button class="btn p" id="fxOk">' + I('check', 'width:18px;height:18px') + 'Aplicar</button></div>', s => {
      const T = s.querySelector('#fxT'), F = s.querySelector('#fxF'), P = s.querySelector('#fxP span'), N = s.querySelector('#fxN'), mc = document.createElement('canvas').getContext('2d');
      const im = s.querySelector('#fxImg'); let rt = 0, rq = 0;
      const paint = () => {
        if (im) { clearTimeout(rt); rt = setTimeout(async () => { const q = ++rq, u = await renderLine(an, T.value, st.font, st.k, st.color); if (q === rq) im.src = u; }, 90); return; }
        P.textContent = T.value || ' '; P.style.fontFamily = '"' + fam(st.font) + '"'; P.style.color = st.color;
        mc.font = '26px "' + fam(st.font) + '"'; const room = (P.parentElement.clientWidth || 300) - 30, w = mc.measureText(T.value).width;
        P.style.fontSize = Math.max(11, Math.min(26 * st.k, w ? 26 * room / w : 26)).toFixed(1) + 'px';
      };
      const N0 = N.innerHTML;
      // aviso si el texto nuevo es bastante más largo que el hueco original
      const fits = () => { mc.font = an.fs * st.k * 1000 + 'px "' + fam(st.font) + '"'; return mc.measureText(T.value).width <= (an.box[2] - an.box[0]) * 1000 * 1.04; };
      const check = () => {
        if (st.font.startsWith('emb:') && !covers(fk, T.value)) { st.font = an.font; F.value = st.font; ensureFont(st.font).then(check); N.textContent = 'La letra original del PDF no trae todos estos caracteres. Usamos ' + lbl(an.font) + ', la más parecida.'; return paint(); }
        N.innerHTML = fits() ? N0 : N0 + ' <b style="color:var(--sig-ink)">El texto nuevo es más largo que el original y puede tapar lo que hay a la derecha.</b>';
        paint();
      };
      T.addEventListener('input', () => { st.v = T.value; check(); });
      F.addEventListener('change', () => { st.font = F.value; ensureFont(st.font).then(check); });
      s.querySelector('#fxS').addEventListener('input', e => { st.k = e.target.value / 100; paint(); });
      s.querySelector('#fxC').addEventListener('input', e => { st.color = e.target.value; s.querySelector('#fxSw').style.background = st.color; paint(); });
      const cov = s.querySelector('#fxCov'); if (cov) cov.addEventListener('change', e => { st.cover = e.target.checked; });
      check(); setTimeout(() => { T.focus(); T.select(); }, 60);
      T.addEventListener('keydown', e => { if (e.key === 'Enter') s.querySelector('#fxOk').click(); });
      const del = s.querySelector('#fxDel');
      if (del) del.onclick = () => confirmar('¿Deshacer este cambio?', 'Volverá a verse el texto original «' + esc(line.text) + '».', 'Deshacer cambio', () => { closeSheet(); removeAnn(n.id); });
      s.querySelector('#fxOk').onclick = async () => {
        const keep = { ...an }; delete keep.fk;
        // en fotos el texto nuevo va pintado dentro de la imagen (mismo grano y nitidez que el original)
        const patch = an.raster ? await renderLine(an, st.v, st.font, st.k, st.color) : null;
        const data = { t: 'repl', v: st.v, font: st.font, alt: an.font, fs: an.fs * st.k, k: st.k, color: st.color, bg: an.bg, patch, raster: !!an.raster, cover: an.raster ? true : st.cover, x0: an.box[0], y0: an.box[1], x1: an.box[2], y1: an.box[3], bx: an.bx, by: an.by, ang: an.ang || 0, line: { text: line.text, x0: line.x0, y0: line.y0, x1: line.x1, y1: line.y1, bx: line.bx, by: line.by, slope: line.slope || 0, src: line.src, ub: line.ub || null }, an: keep };
        if (n) { A.snap(); Object.assign(n, data); A.save(); } else A.addAnn(i, data);
        if (d.tag !== 'firmado') d.tag = 'editado';
        closeSheet(); A.render(); toast(n ? 'Cambio actualizado' : 'Texto cambiado con ' + lbl(st.font), 'ok', ['Deshacer', A.undo]);
      };
    });
}

/* ---------- OCR ---------- */
let ocrRunning = false, ocrFailed = false;
const r4 = v => Math.round(v * 1e4) / 1e4;
async function needsOcr(p) {
  if (p.ocr || p.type === 'blank') return false;
  if (p.type === 'img') return true;
  try { return !(await (await PDF()).pageLines(p.file, p.n)).lines.length; } catch { return false; }
}
function progressToast(m) {
  const t = document.createElement('div'); t.className = 'toast info busy'; t.setAttribute('role', 'status');
  t.innerHTML = '<span class="spin" aria-hidden="true"></span><span class="tm"></span>'; const tm = t.querySelector('.tm'); tm.textContent = m;
  document.body.append(t); return { set: s => { tm.textContent = s; }, done: () => t.remove() };
}
async function ocrPages(idx) {
  if (ocrRunning) return false; ocrRunning = true;
  const d = A.S.d, t = progressToast('Preparando el lector de texto…');
  try {
    const { recognize } = await OCR();
    for (let k = 0; k < idx.length; k++) {
      const p = d.pages[idx[k]], pg = idx.length > 1 ? ' · página ' + (k + 1) + ' de ' + idx.length : '';
      const R = await raster(p);
      const r = await recognize(R, m => t.set(m.status === 'recognizing text' ? 'Leyendo el texto' + pg + ' · ' + Math.round((m.progress || 0) * 100) + ' %' : /load|initializ/.test(m.status) ? 'Descargando el lector de texto (solo la primera vez)…' : 'Preparando…'));
      p.ocr = { lines: r.lines.map(l => ({ text: l.text, b: l.b.map(r4), base: l.base.map(r4), conf: l.conf, words: l.words.map(w => ({ t: w.t, b: w.b.map(r4) })) })) };
      lineCache.delete(p.id + ':o');
    }
    A.save(d); return true;
  } catch (e) { console.error(e); ocrFailed = true; toast('No se pudo leer el texto: ' + (e.message || e), 'warn'); return false; }
  finally { ocrRunning = false; t.done(); }
}
async function pagesNeedingOcr(d) { const idx = []; for (let i = 0; i < d.pages.length; i++) if (await needsOcr(d.pages[i])) idx.push(i); return idx; }
export async function ocrDoc() {
  const d = A.S.d, idx = await pagesNeedingOcr(d);
  if (!idx.length) { toast(d.pages.some(p => p.ocr) ? 'El texto ya está reconocido. Puedes buscarlo, copiarlo y cambiarlo.' : 'Este PDF ya tiene texto. Puedes buscarlo, copiarlo y cambiarlo.'); return; }
  ocrFailed = false;
  if (!await ocrPages(idx)) return;
  const n = idx.reduce((s, i) => s + d.pages[i].ocr.lines.length, 0);
  if (n) { stamp('Leído'); toast('Texto reconocido: ' + n + (n === 1 ? ' línea' : ' líneas') + '. Ya puedes buscar, copiar y cambiarlo.', 'ok'); }
  else toast('No encontramos texto en ' + (idx.length > 1 ? 'estas páginas.' : 'esta página.'), 'warn');
  A.render();
}
export function offerOcr() {
  sheet('<h2>Este documento es una imagen</h2><p class="note" style="margin:0;font-size:14px">Para copiar, buscar o cambiar su texto primero hay que reconocerlo. Se hace en tu dispositivo, sin subir nada.</p><button class="btn p" id="ocGo">' + I('scan') + 'Reconocer texto</button>', s => { s.querySelector('#ocGo').onclick = () => { closeSheet(); ocrDoc(); }; });
}

/* ---------- desde Herramientas ---------- */
// Lo que hay que hacer al abrir un documento elegido desde Herramientas. Devuelve true si lo gestiona.
export function after(t) {
  if (t === 'pdf2word') { setTimeout(toWord, 300); return true; }
  if (t === 'compress') { setTimeout(() => exportSheet({ compress: 'strong' }), 300); return true; }
  if (t === 'password') { setTimeout(() => exportSheet({ password: true }), 300); return true; }
  if (t === 'ocr') { setTimeout(ocrDoc, 300); return true; }
  return false;
}

/* ---------- exportar ---------- */
const mb = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MB';
async function originalSize(d) {
  const keys = new Set([d.file, ...d.pages.map(p => p.file || p.blob)].filter(Boolean)); let s = 0;
  for (const k of keys) { const b = await db.getBlob(k); s += b ? b.size : 0; }
  return s;
}
export function exportSheet(pre = {}) {
  const d = A.S.d, st = { c: pre.compress || 'none', pw: !!pre.password };
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] }));
  const reds = d.pages.some(p => (p.ann || []).some(n => n.t === 'redact'));
  const CN = { none: 'Calidad original.', light: 'Fotos más ligeras. El texto sigue nítido.', strong: 'Lo más pequeño posible: cada página pasa a imagen comprimida y el texto se puede seguir buscando.' };
  sheet('<h2>Exportar</h2><p class="note" style="margin:0;font-size:14px">PDF con todo lo que has añadido. Sin marcas de agua y sin límites.</p>' +
    '<div class="fl">Tamaño del archivo<div class="seg" role="group" aria-label="Compresión">' + [['none', 'Original'], ['light', 'Ligero'], ['strong', 'Mínimo']].map(o => '<button aria-pressed="' + (st.c === o[0]) + '" data-cmp="' + o[0] + '">' + o[1] + '</button>').join('') + '</div><span class="note" id="cmpN" style="font-weight:500">' + CN[st.c] + '</span></div>' +
    '<label class="fxtgl"><input type="checkbox" id="pwOn"' + (st.pw ? ' checked' : '') + '>' + I('lock', 'width:18px;height:18px') + 'Proteger con contraseña</label>' +
    '<div id="pwBox" class="fxpw"' + (st.pw ? '' : ' hidden') + '><input type="password" id="pw1" placeholder="Contraseña" autocomplete="new-password" aria-label="Contraseña"><input type="password" id="pw2" placeholder="Repite la contraseña" autocomplete="new-password" aria-label="Repite la contraseña"><span class="note">Pedirá esta contraseña al abrirlo. Si la olvidas no se puede recuperar.</span></div>' +
    (reds ? '<p class="note fxwarn" style="margin:0">' + I('redact', 'width:16px;height:16px') + 'Las páginas con tachados se guardan como imagen: lo tachado desaparece de verdad y no se puede copiar.</p>' : '') +
    '<div class="row"><button class="btn p" id="exDl">' + I('down') + 'Descargar PDF</button>' + (canShare ? '<button class="btn s" id="exSh">' + I('share') + 'Compartir</button>' : '') + '</div>' +
    '<div class="row"><button class="btn g" id="exWord">' + I('word') + 'Word (.docx)</button><button class="btn g" id="exImg">' + I('img') + 'Imágenes</button></div>' +
    '<p class="note" id="exSize" style="margin:0"></p>', s => {
      originalSize(d).then(b => { const el = s.querySelector('#exSize'); if (el) { st.size = b; el.textContent = 'Ahora ocupa unos ' + mb(b) + '.'; } });
      s.querySelectorAll('[data-cmp]').forEach(b => b.onclick = () => { st.c = b.dataset.cmp; s.querySelectorAll('[data-cmp]').forEach(x => x.setAttribute('aria-pressed', x === b)); s.querySelector('#cmpN').textContent = CN[st.c]; });
      const pwOn = s.querySelector('#pwOn'), box = s.querySelector('#pwBox');
      pwOn.onchange = () => { st.pw = pwOn.checked; box.hidden = !st.pw; if (st.pw) s.querySelector('#pw1').focus(); };
      if (st.pw) setTimeout(() => s.querySelector('#pw1').focus(), 80);
      const go = async share => {
        let password = '';
        if (st.pw) {
          const a = s.querySelector('#pw1').value, b = s.querySelector('#pw2').value;
          if (a.length < 4) { toast('La contraseña necesita al menos 4 caracteres', 'warn'); return; }
          if (a !== b) { toast('Las dos contraseñas no coinciden', 'warn'); return; }
          password = a;
        }
        closeSheet();
        const f = await A.buildPdf({ compress: st.c, password }); if (!f) return;
        if (share) { navigator.share({ files: [f], title: f.name }).catch(() => { }); return; }
        download(f, f.name); stamp('Guardado');
        toast('PDF descargado · ' + mb(f.size) + (st.c !== 'none' && st.size ? ' (antes ' + mb(st.size) + ')' : '') + (password ? ' · con contraseña' : ''), 'ok');
      };
      s.querySelector('#exDl').onclick = () => go(false);
      const sh = s.querySelector('#exSh'); if (sh) sh.onclick = () => go(true);
      s.querySelector('#exWord').onclick = () => { closeSheet(); toWord(); };
      s.querySelector('#exImg').onclick = () => { closeSheet(); A.pagesToImages(d); };
    });
}

/* ---------- Word ---------- */
export async function toWord() {
  const d = A.S.d; if (!d) return;
  const idx = await pagesNeedingOcr(d);
  if (idx.length) { ocrFailed = false; if (!await ocrPages(idx)) return; }
  const busy = A.toastBusy('Creando el Word…');
  try {
    const pages = [];
    for (const p of d.pages) {
      let lines = [];
      if (p.type === 'pdf') lines = (await (await PDF()).pageLines(p.file, p.n)).lines.map(l => ({ text: l.text, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, size: l.fs * p.w, font: fontFromName(l.name, l.fallback, l) }));
      if (!lines.length && p.ocr) lines = p.ocr.lines.map(l => ({ text: l.text, x0: l.b[0], y0: l.b[1], x1: l.b[2], y1: l.b[3], size: clamp((l.b[3] - l.b[1]) * p.h * .72, 7, 40), font: 'carlito-400-normal' }));
      for (const n of (p.ann || []).filter(a => a.t === 'repl')) { lines = lines.filter(l => overlap(l, n) < .5); if (n.v) lines.push({ text: n.v, x0: n.bx, y0: n.y0, x1: n.x1, y1: n.y1, size: n.fs * p.w, font: n.font.startsWith('emb:') ? n.alt : n.font }); }
      const reds = (p.ann || []).filter(a => a.t === 'redact').map(a => ({ x0: a.x / 100, y0: a.y / 100, x1: (a.x + a.w) / 100, y1: (a.y + a.h) / 100 }));
      lines = lines.filter(l => !reds.some(r => overlap(l, r) > 0));
      let image = null, iw = 0, ih = 0;
      if (!lines.length && p.type !== 'blank') {
        const R = await raster(p), k = Math.min(1, 1400 / R.width), c = document.createElement('canvas'); c.width = Math.round(R.width * k); c.height = Math.round(R.height * k);
        const x = c.getContext('2d'); x.drawImage(R, 0, 0, c.width, c.height); x.fillStyle = '#000'; for (const r of reds) x.fillRect(r.x0 * c.width, r.y0 * c.height, (r.x1 - r.x0) * c.width, (r.y1 - r.y0) * c.height);
        image = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .85))).arrayBuffer()); iw = c.width; ih = c.height;
      }
      pages.push({ w: p.w, h: p.h, lines, image, iw, ih });
    }
    const blob = await (await WORD()).pdfToDocx(pages, d.name);
    const name = d.name.replace(/\.(pdf|docx?)$/i, '') + '.docx';
    download(new File([blob], name, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), name);
    toast('Word descargado. Conserva el texto, los tamaños y las negritas.', 'ok');
  } catch (e) { console.error(e); toast('No se pudo crear el Word: ' + e.message, 'warn'); } finally { busy(); }
}
const isDocx = f => /\.docx$/i.test(f.name) || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Cambia los .docx por su PDF. Los .doc antiguos se avisan y se quitan.
export async function convertWord(files) {
  const out = [];
  for (const f of files) {
    if (isDocx(f)) {
      const busy = A.toastBusy('Convirtiendo «' + f.name + '» a PDF…');
      try { const bytes = await (await WORD()).docxToPdf(f); out.push(new File([bytes], f.name.replace(/\.docx$/i, '') + '.pdf', { type: 'application/pdf' })); }
      catch (e) { console.error(e); toast('No se pudo convertir el Word: ' + e.message, 'warn'); }
      finally { busy(); }
    } else if (/\.doc$/i.test(f.name)) toast('Los .doc antiguos no se pueden abrir. Guárdalo como .docx en Word y vuelve a intentarlo.', 'warn');
    else out.push(f);
  }
  return out;
}

/* ---------- PDF con contraseña ---------- */
export function unlockPdf(file) {
  sheet('<div class="errart" aria-hidden="true" style="margin:0 auto">' + I('lock') + '</div><h2 style="text-align:center">Este PDF tiene contraseña</h2><p class="note" style="margin:0;font-size:14px;text-align:center">Escríbela para abrirlo. Guardamos una copia sin contraseña solo en este dispositivo.</p>' +
    '<input type="password" id="upw" autocomplete="current-password" aria-label="Contraseña del PDF" placeholder="Contraseña"><p class="note" id="upe" role="alert" style="margin:0;color:var(--err)"></p>' +
    '<div class="row"><button class="btn s" id="upNo">Cancelar</button><button class="btn p" id="upOk">' + I('lock', 'width:18px;height:18px') + 'Abrir</button></div>', s => {
      const inp = s.querySelector('#upw'), ok = s.querySelector('#upOk'), err = s.querySelector('#upe');
      setTimeout(() => inp.focus(), 80);
      s.querySelector('#upNo').onclick = closeSheet;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
      ok.onclick = async () => {
        if (!inp.value) { inp.focus(); return; }
        ok.disabled = true; err.textContent = '';
        try {
          const { PDFDocument } = await import('@cantoo/pdf-lib');
          const doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { password: inp.value });
          const bytes = await doc.save();
          closeSheet(); toast('Contraseña correcta', 'ok');
          A.importFiles([new File([bytes], file.name, { type: 'application/pdf' })]);
        } catch (e) {
          console.warn(e); ok.disabled = false; inp.select();
          err.textContent = /password|decrypt|encrypt/i.test(e.message) ? 'Esa contraseña no es correcta. Prueba otra vez.' : 'No se pudo abrir: ' + e.message;
        }
      };
    });
}

/* ---------- pintar cambios y tachados en una imagen de página ---------- */
const imgOf = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
export async function drawOnCanvas(x, p, W, H) {
  for (const n of p.ann || []) {
    if (n.t !== 'repl') continue;
    if (n.cover !== false) { if (n.patch) x.drawImage(await imgOf(n.patch), n.x0 * W, n.y0 * H, (n.x1 - n.x0) * W, (n.y1 - n.y0) * H); else { x.fillStyle = n.bg || '#fff'; x.fillRect(n.x0 * W, n.y0 * H, (n.x1 - n.x0) * W, (n.y1 - n.y0) * H); } }
    if (n.v && !n.raster) { await ensureFont(n.font); x.save(); x.translate(n.bx * W, n.by * H); if (n.ang) x.rotate(n.ang * Math.PI / 180); x.font = n.fs * W + 'px "' + fam(n.font) + '"'; x.fillStyle = n.color || '#000'; x.fillText(n.v, 0, 0); x.restore(); }
  }
  x.fillStyle = '#000';
  for (const n of p.ann || []) if (n.t === 'redact') x.fillRect(n.x / 100 * W, n.y / 100 * H, n.w / 100 * W, n.h / 100 * H);
}
