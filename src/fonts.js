// Catálogo de letras con métricas compatibles (Arial, Times, Calibri, Cambria, Courier…)
// y utilidades para elegir la más parecida a la del documento.
// Las mismas TTF se usan en pantalla (FontFace) y al exportar (pdf-lib), así lo que ves es lo que se guarda.

export const FONTS = {
  'arimo-400-normal': { fam: 'Arimo', label: 'Arial / Helvetica', w: 400, s: 'normal', kind: 'sans' },
  'arimo-700-normal': { fam: 'Arimo', label: 'Arial / Helvetica negrita', w: 700, s: 'normal', kind: 'sans' },
  'arimo-400-italic': { fam: 'Arimo', label: 'Arial / Helvetica cursiva', w: 400, s: 'italic', kind: 'sans' },
  'arimo-700-italic': { fam: 'Arimo', label: 'Arial / Helvetica negrita cursiva', w: 700, s: 'italic', kind: 'sans' },
  'tinos-400-normal': { fam: 'Tinos', label: 'Times New Roman', w: 400, s: 'normal', kind: 'serif' },
  'tinos-700-normal': { fam: 'Tinos', label: 'Times New Roman negrita', w: 700, s: 'normal', kind: 'serif' },
  'tinos-400-italic': { fam: 'Tinos', label: 'Times New Roman cursiva', w: 400, s: 'italic', kind: 'serif' },
  'tinos-700-italic': { fam: 'Tinos', label: 'Times New Roman negrita cursiva', w: 700, s: 'italic', kind: 'serif' },
  'carlito-400-normal': { fam: 'Carlito', label: 'Calibri', w: 400, s: 'normal', kind: 'sans2' },
  'carlito-700-normal': { fam: 'Carlito', label: 'Calibri negrita', w: 700, s: 'normal', kind: 'sans2' },
  'carlito-400-italic': { fam: 'Carlito', label: 'Calibri cursiva', w: 400, s: 'italic', kind: 'sans2' },
  'carlito-700-italic': { fam: 'Carlito', label: 'Calibri negrita cursiva', w: 700, s: 'italic', kind: 'sans2' },
  'caladea-400-normal': { fam: 'Caladea', label: 'Cambria', w: 400, s: 'normal', kind: 'serif2' },
  'caladea-700-normal': { fam: 'Caladea', label: 'Cambria negrita', w: 700, s: 'normal', kind: 'serif2' },
  'cousine-400-normal': { fam: 'Cousine', label: 'Courier New', w: 400, s: 'normal', kind: 'mono' },
  'cousine-700-normal': { fam: 'Cousine', label: 'Courier New negrita', w: 700, s: 'normal', kind: 'mono' },
  'courier-prime-400-normal': { fam: 'Courier Prime', label: 'Máquina de escribir', w: 400, s: 'normal', kind: 'type' },
  'courier-prime-700-normal': { fam: 'Courier Prime', label: 'Máquina de escribir negrita', w: 700, s: 'normal', kind: 'type' },
  'caveat-600-normal': { fam: 'Caveat', label: 'Manuscrita', w: 600, s: 'normal', kind: 'hand' }
};
export const fontUrl = id => '/fonts/' + id + '.ttf';
export const cssFamily = id => '"dba-' + id + '"';

const loaded = new Map(), bytes = new Map();
export function fontBytes(id) {
  if (!bytes.has(id)) bytes.set(id, fetch(fontUrl(id)).then(r => { if (!r.ok) throw new Error('No se pudo cargar la letra'); return r.arrayBuffer(); }));
  return bytes.get(id);
}
// Registra la letra en el documento para poder pintarla en pantalla y en canvas.
export function loadFont(id) {
  if (!FONTS[id]) id = 'arimo-400-normal';
  if (!loaded.has(id)) loaded.set(id, fontBytes(id).then(async buf => {
    const ff = new FontFace('dba-' + id, buf.slice(0)); await ff.load(); document.fonts.add(ff); return ff;
  }));
  return loaded.get(id);
}
export const loadFonts = ids => Promise.all(ids.map(loadFont));

// A partir del nombre de la letra del PDF, la equivalente de nuestro catálogo.
export function fontFromName(name = '', fallback = '', flags = {}) {
  const n = name.replace(/^[A-Z]{6}\+/, '');
  const bold = flags.bold || /bold|black|heavy|semibold|demi|w[6-9]/i.test(n);
  const italic = flags.italic || /italic|oblique|kursiv/i.test(n);
  let fam = 'arimo';
  if (/courier|mono|consol|cousine|lucida ?console|menlo/i.test(n) || fallback === 'monospace') fam = 'cousine';
  else if (/calibri|carlito|segoe|candara|corbel/i.test(n)) fam = 'carlito';
  else if (/cambria|caladea/i.test(n)) fam = 'caladea';
  else if (/times|tinos|georgia|garamond|book|minion|roman|serif(?!.*sans)|palatino|baskerville|century|bodoni|cmr|nimbusrom/i.test(n) || (fallback === 'serif' && !/sans|arial|helv|verdana|tahoma/i.test(n))) fam = 'tinos';
  const twoStyles = ['caladea', 'cousine', 'courier-prime'];
  const w = bold ? '700' : '400', s = italic && !twoStyles.includes(fam) ? 'italic' : 'normal';
  return fam + '-' + w + '-' + s;
}

/* ---------- análisis de color en una imagen ---------- */
// Color de fondo (el más frecuente en el borde) y color de tinta (los píxeles más alejados del fondo).
export function sampleColors(ctx, x, y, w, h) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.max(2, Math.min(Math.ceil(w), ctx.canvas.width - x)); h = Math.max(2, Math.min(Math.ceil(h), ctx.canvas.height - y));
  let d; try { d = ctx.getImageData(x, y, w, h).data; } catch { return { bg: '#ffffff', ink: '#000000' }; }
  const hist = new Map(); const q = v => v >> 3;
  const edge = (i, j) => i < 2 || j < 2 || i >= w - 2 || j >= h - 2;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!edge(i, j)) continue; const k = (j * w + i) * 4, key = (q(d[k]) << 10) | (q(d[k + 1]) << 5) | q(d[k + 2]);
    const e = hist.get(key) || [0, 0, 0, 0]; e[0]++; e[1] += d[k]; e[2] += d[k + 1]; e[3] += d[k + 2]; hist.set(key, e);
  }
  let best = [0, 255, 255, 255]; for (const e of hist.values()) if (e[0] > best[0]) best = e;
  const bg = [best[1] / best[0], best[2] / best[0], best[3] / best[0]];
  const far = [];
  for (let k = 0; k < d.length; k += 4) { const dist = Math.abs(d[k] - bg[0]) + Math.abs(d[k + 1] - bg[1]) + Math.abs(d[k + 2] - bg[2]); if (dist > 90) far.push([dist, d[k], d[k + 1], d[k + 2]]); }
  let ink = [0, 0, 0];
  if (far.length) { far.sort((a, b) => b[0] - a[0]); const top = far.slice(0, Math.max(1, Math.floor(far.length * .4))); ink = [0, 1, 2].map(c => top.reduce((s, p) => s + p[c + 1], 0) / top.length); }
  return { bg: hex(bg), ink: hex(ink), bgRgb: bg };
}
const hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/* ---------- elegir la letra más parecida a una línea de una foto ---------- */
const CANDIDATES = ['arimo-400-normal', 'arimo-700-normal', 'tinos-400-normal', 'tinos-700-normal', 'carlito-400-normal', 'carlito-700-normal', 'cousine-400-normal', 'cousine-700-normal', 'courier-prime-400-normal', 'courier-prime-700-normal', 'caveat-600-normal'];

// crop: canvas con la línea (ya enderezada), text: lo que dice.
// Compara la línea con cada letra del catálogo pintada encima (correlación de la tinta) y
// premia que alto y ancho cuadren a la vez, que es lo que distingue una familia de otra.
// Devuelve [{id, score, size, sizeH}] ordenado; tamaños en px del recorte.
export async function matchFont(crop, text) {
  await loadFonts(CANDIDATES);
  const W = 360, H = Math.max(16, Math.round(crop.height * W / crop.width));
  const ref = coverage(crop, W, H);
  if (ref.right <= ref.left || ref.bottom <= ref.top) return CANDIDATES.map(id => ({ id, score: 0, size: crop.height * .8, sizeH: crop.height * .8 }));
  const tw = document.createElement('canvas'); tw.width = W; tw.height = H; const tc = tw.getContext('2d', { willReadFrequently: true });
  const blur = Math.max(.4, ref.soft * W / crop.width);
  const out = [];
  for (const id of CANDIDATES) {
    tc.filter = 'none'; tc.font = '100px ' + cssFamily(id);
    const m = tc.measureText(text), bl = m.actualBoundingBoxLeft || 0, br = m.actualBoundingBoxRight || m.width, asc = m.actualBoundingBoxAscent || 70, desc = m.actualBoundingBoxDescent || 20;
    const size = 100 * (ref.right - ref.left) / Math.max(1, bl + br), sizeH = 100 * (ref.bottom - ref.top) / Math.max(1, asc + desc);
    tc.clearRect(0, 0, W, H); tc.fillStyle = '#fff'; tc.fillRect(0, 0, W, H);
    tc.filter = 'blur(' + blur.toFixed(2) + 'px)'; tc.fillStyle = '#000'; tc.font = size + 'px ' + cssFamily(id);
    tc.fillText(text, ref.left + bl * size / 100, ref.top + asc * size / 100);
    const cd = tc.getImageData(0, 0, W, H).data;
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0; const n = W * H;
    for (let i = 0; i < n; i++) { const a = ref.c[i], b = 1 - cd[i * 4] / 255; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; }
    const cov = sab / n - sa * sb / n / n, va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2;
    const corr = va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
    const score = Math.max(0, corr) * Math.exp(-Math.abs(Math.log(sizeH / size)) * 2.2);
    out.push({ id, score, size: size * crop.width / W, sizeH: sizeH * crop.width / W });
  }
  return out.sort((a, b) => b.score - a.score);
}
// Cuánta tinta hay en cada píxel (0 papel, 1 tinta) y dónde empieza y acaba.
function coverage(src, W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, n = W * H, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  const sorted = Float32Array.from(L).sort(), paper = sorted[Math.floor(n * .9)], ink = sorted[Math.floor(n * .02)], span = Math.max(20, paper - ink);
  const cv = new Float32Array(n); let mid = 0, full = 0;
  for (let i = 0; i < n; i++) { const v = Math.max(0, Math.min(1, (paper - L[i]) / span)); cv[i] = v; if (v > .85) full++; else if (v > .2) mid++; }
  let left = W, right = 0, top = H, bottom = 0;
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) if (cv[y * W + xx] > .5) { if (xx < left) left = xx; if (xx > right) right = xx; if (y < top) top = y; if (y > bottom) bottom = y; }
  return { c: cv, left, right: right + 1, top, bottom: bottom + 1, soft: Math.min(2.5, mid / Math.max(1, full)) };
}
function mask(src, W, H, bg) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  let top = H, bottom = 0;
  for (let i = 0; i < W * H; i++) { const k = i * 4, dist = Math.abs(d[k] - bg[0]) + Math.abs(d[k + 1] - bg[1]) + Math.abs(d[k + 2] - bg[2]); if (dist > 150) { m[i] = 1; const y = (i / W) | 0; if (y < top) top = y; if (y > bottom) bottom = y; } }
  return { m, top: top / H, bottom: (bottom + 1) / H };
}
