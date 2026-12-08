// Cambiar texto dentro de una foto sin que se note.
// Idea: no reescribir la línea. Se toca solo lo que cambia, las letras nuevas se copian de la
// propia foto (misma letra, grosor, nitidez y luz) y el hueco se rellena con el grano real del papel.
//  1. analyseLine: separa tinta y papel, localiza cada letra y la empareja con el texto leído.
//  2. renderEdit: compara texto viejo y nuevo, borra solo las letras que sobran, coloca las nuevas
//     (de la foto o, si no existen, de la letra de catálogo ajustada) y desplaza el resto de la línea.
import { FONTS, loadFont, cssFamily } from './fonts.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => { if (!a.length) return 0; const s = Float64Array.from(a).sort(), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------- medidas de la letra de referencia ---------- */
const REF = 'arimo-400-normal';
const mctx = document.createElement('canvas').getContext('2d');
const boxCache = new Map();
function inkBox(font, str) {
  const k = font + '|' + str; let b = boxCache.get(k);
  if (!b) { mctx.font = '100px ' + cssFamily(font); const m = mctx.measureText(str); b = { l: m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, a: m.actualBoundingBoxAscent, d: m.actualBoundingBoxDescent }; b.w = Math.max(0, b.l + b.r); b.h = Math.max(0, b.a + b.d); boxCache.set(k, b); }
  return b;
}
// hueco entre la tinta de dos letras seguidas (con nsp espacios en medio), a 100 px
const inkGap = (font, a, b, nsp) => inkBox(font, a + ' '.repeat(nsp) + b).w - inkBox(font, a).w - inkBox(font, b).w;

/* ---------- desenfoques ---------- */
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const o = y * w; let s = 0, c = 0; for (let x = 0; x <= Math.min(r, w - 1); x++) { s += src[o + x]; c++; } for (let x = 0; x < w; x++) { tmp[o + x] = s / c; const a = x + r + 1, b = x - r; if (a < w) { s += src[o + a]; c++; } if (b >= 0) { s -= src[o + b]; c--; } } }
  for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let y = 0; y <= Math.min(r, h - 1); y++) { s += tmp[y * w + x]; c++; } for (let y = 0; y < h; y++) { out[y * w + x] = s / c; const a = y + r + 1, b = y - r; if (a < h) { s += tmp[a * w + x]; c++; } if (b >= 0) { s -= tmp[b * w + x]; c--; } } }
  return out;
}
function gauss(a, w, h, sigma) {
  if (sigma < .15) return a;
  const r = Math.ceil(sigma * 3), k = new Float32Array(2 * r + 1); let t = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * sigma * sigma)); t += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= t;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) { const xx = x + i; if (xx >= 0 && xx < w) s += a[y * w + xx] * k[i + r]; } tmp[y * w + x] = s; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) { const yy = y + i; if (yy >= 0 && yy < h) s += tmp[yy * w + x] * k[i + r]; } out[y * w + x] = s; }
  return out;
}

/* ---------- emparejar letras del texto con las manchas de tinta de una palabra ---------- */
function align(chars, segs, s, lh) {
  const n = chars.length, m = segs.length; if (!n || !m) return null;
  const INF = 1e9, f = [], bk = [];
  for (let i = 0; i <= n; i++) { f.push(new Float64Array(m + 1).fill(INF)); bk.push(new Array(m + 1).fill(null)); }
  f[0][0] = 0;
  const relax = (i, j, c, mv) => { if (c < f[i][j]) { f[i][j] = c; bk[i][j] = mv; } };
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const c0 = f[i][j]; if (c0 >= INF) continue;
    if (j < m) {
      const ws = segs[j].x1 - segs[j].x0;
      for (let k = 1; k <= 4 && i + k <= n; k++) { let str = ''; for (let q = 0; q < k; q++) str += chars[i + q].ch; const c = Math.abs(ws - s * inkBox(REF, str).w) / lh + .25 * (k - 1); relax(i + k, j + 1, c0 + c, [k, 1, c]); }
      relax(i, j + 1, c0 + 1, [0, 1, 1]); // mancha suelta
    }
    if (i < n && j + 2 <= m) { const c = Math.abs(segs[j + 1].x1 - segs[j].x0 - s * inkBox(REF, chars[i].ch).w) / lh + .4; relax(i + 1, j + 2, c0 + c, [1, 2, c]); }
  }
  if (f[n][m] >= INF || f[n][m] / n > .5) return null;
  const groups = []; let i = n, j = m;
  while (i > 0 || j > 0) { const mv = bk[i][j]; if (!mv) return null; groups.push({ ci: i - mv[0], nk: mv[0], sj: j - mv[1], ns: mv[1], cost: mv[2] }); i -= mv[0]; j -= mv[1]; }
  return groups.reverse();
}

const SITS = /[A-PR-Za-fh-ik-or-xz0-9ÁÉÍÓÚÜÑáéíóúüñ]/, CAPH = /[A-IK-PR-Z0-9bdfhkl]/, XH = /[acemnorsuvwxz]/;

/* ---------- analizar una línea de la foto ---------- */
// R: canvas con la página. line: { text, x0,y0,x1,y1 (0..1), bx, by, slope, words:[{t,b}] }.
// wide: la zona de trabajo llega hasta el borde derecho (para cuando el texto nuevo es más largo).
export function analyseLine(R, line, wide) {
  const W = R.width, H = R.height, ctx = R.getContext('2d', { willReadFrequently: true });
  const lx0 = line.x0 * W, ly0 = line.y0 * H, lx1 = line.x1 * W, ly1 = line.y1 * H, lh = Math.max(6, ly1 - ly0);
  const padY = Math.round(lh * .5), padX = Math.round(lh * .6);
  const X0 = clamp(Math.floor(lx0 - padX), 0, W - 1), Y0 = clamp(Math.floor(ly0 - padY), 0, H - 1);
  const X1 = wide ? W : clamp(Math.ceil(lx1 + padX), X0 + 1, W), Y1 = clamp(Math.ceil(ly1 + padY), Y0 + 1, H);
  const w = X1 - X0, h = Y1 - Y0, n = w * h, src = ctx.getImageData(X0, Y0, w, h).data;
  const bx0 = clamp(Math.floor(lx0 - X0 - 3), 0, w), bx1 = clamp(Math.ceil(lx1 - X0 + 3), 0, w), by0 = clamp(Math.floor(ly0 - Y0 - lh * .12), 0, h), by1 = clamp(Math.ceil(ly1 - Y0 + lh * .12), 0, h);
  if (bx1 - bx0 < 4 || by1 - by0 < 4) return null;
  const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = .299 * src[i * 4] + .587 * src[i * 4 + 1] + .114 * src[i * 4 + 2];
  // ¿texto oscuro sobre claro o al revés?
  const smp = []; { const st = Math.max(1, Math.floor((bx1 - bx0) * (by1 - by0) / 4000)); let q = 0; for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) if (q++ % st === 0) smp.push(L[y * w + x]); }
  smp.sort((a, b) => a - b);
  const med = smp[smp.length >> 1], inv = smp[Math.floor(smp.length * .97)] - med > (med - smp[Math.floor(smp.length * .03)]) * 1.4;
  const V = inv ? L.map(v => 255 - v) : L;
  // papel aproximado: percentil alto por celdas
  const cs = clamp(Math.round(lh * .35), 6, 24), gw = Math.ceil(w / cs), gh = Math.ceil(h / cs), g0 = new Float32Array(gw * gh), cell = [];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { cell.length = 0; for (let y = gy * cs; y < Math.min(h, gy * cs + cs); y++) for (let x = gx * cs; x < Math.min(w, gx * cs + cs); x++) cell.push(V[y * w + x]); cell.sort((a, b) => a - b); g0[gy * gw + gx] = cell[Math.floor(cell.length * .75)]; }
  const g1 = new Float32Array(gw * gh), nb = [];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { nb.length = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = gy + dy, xx = gx + dx; if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) nb.push(g0[yy * gw + xx]); } g1[gy * gw + gx] = Math.max(g0[gy * gw + gx], median(nb)); }
  const B0 = (x, y) => { const fx = clamp((x + .5) / cs - .5, 0, gw - 1), fy = clamp((y + .5) / cs - .5, 0, gh - 1), ix = Math.min(gw - 2, Math.floor(fx)), iy = Math.min(gh - 2, Math.floor(fy)); if (gw < 2 || gh < 2) return g1[Math.round(fy) * gw + Math.round(fx)]; const tx = fx - ix, ty = fy - iy, o = iy * gw + ix; return (g1[o] * (1 - tx) + g1[o + 1] * tx) * (1 - ty) + (g1[o + gw] * (1 - tx) + g1[o + gw + 1] * tx) * ty; };
  const D = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) D[y * w + x] = B0(x, y) - V[y * w + x];
  // umbral tinta/papel (Otsu) dentro de la línea
  const hist = new Float64Array(256); let tot = 0;
  for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) { hist[clamp(Math.round(D[y * w + x]), 0, 255)]++; tot++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, thr = 40;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = tot - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; thr = t; } }
  const thr0 = Math.max(10, thr * .5), ink0 = new Uint8Array(n); let nInk = 0; const inkV = [];
  for (let i = 0; i < n; i++) if (D[i] > thr0) ink0[i] = 1;
  for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) if (ink0[y * w + x]) { nInk++; inkV.push(V[y * w + x]); }
  if (nInk < 8) return null;
  // papel fino: media de los píxeles que no son tinta (dos radios)
  const mk = ink0.slice();
  for (let k = 0; k < 2; k++) { const s0 = mk.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!s0[i] && ((x > 0 && s0[i - 1]) || (x < w - 1 && s0[i + 1]) || (y > 0 && s0[i - w]) || (y < h - 1 && s0[i + w]))) mk[i] = 1; } }
  const r1 = clamp(Math.round(lh * .22), 3, 14), r2 = r1 * 3;
  const wt = new Float32Array(n); for (let i = 0; i < n; i++) wt[i] = mk[i] ? 0 : 1;
  const w1 = boxBlur(boxBlur(wt, w, h, r1), w, h, r1), w2 = boxBlur(boxBlur(wt, w, h, r2), w, h, r2);
  const B = new Float32Array(n * 3), pl = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) pl[i] = mk[i] ? 0 : src[i * 4 + c];
    const v1 = boxBlur(boxBlur(pl, w, h, r1), w, h, r1), v2 = boxBlur(boxBlur(pl, w, h, r2), w, h, r2);
    for (let i = 0; i < n; i++) { const t = sstep(.04, .25, w1[i]), a = w1[i] > 1e-4 ? v1[i] / w1[i] : 0, b = w2[i] > 1e-4 ? v2[i] / w2[i] : (inv ? 255 - g1[0] : g1[0]); B[i * 3 + c] = Math.max(1, t * a + (1 - t) * b); }
  }
  const BL = new Float32Array(n); for (let i = 0; i < n; i++) BL[i] = .299 * B[i * 3] + .587 * B[i * 3 + 1] + .114 * B[i * 3 + 2];
  inkV.sort((a, b) => a - b); const inkLv = inkV[Math.floor(inkV.length * .06)];
  const alpha = new Float32Array(n); const con = [];
  for (let i = 0; i < n; i++) { const bv = inv ? 255 - BL[i] : BL[i], den = Math.max(12, bv - inkLv); alpha[i] = clamp((bv - V[i]) / den, 0, 1); }
  for (let y = by0; y < by1; y += 3) for (let x = bx0; x < bx1; x += 3) { const i = y * w + x; con.push((inv ? 255 - BL[i] : BL[i]) - inkLv); }
  const contrast = median(con); if (contrast < 20) return null;
  // color de la tinta respecto al papel y su grano
  const ratio = [0, 0, 0], rs = [[], [], []], lr = [];
  for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) { const i = y * w + x; if (alpha[i] > .85) { for (let c = 0; c < 3; c++) rs[c].push(src[i * 4 + c] / B[i * 3 + c]); lr.push(L[i] / BL[i]); } }
  if (rs[0].length < 3) for (let c = 0; c < 3; c++) ratio[c] = clamp((inv ? 255 - inkLv : inkLv) / Math.max(1, med), .02, 8); else for (let c = 0; c < 3; c++) ratio[c] = median(rs[c]);
  let inkNoise = 0; if (lr.length > 8) { const m = lr.reduce((a, b) => a + b, 0) / lr.length; inkNoise = Math.sqrt(lr.reduce((a, b) => a + (b - m) * (b - m), 0) / lr.length); }
  // manchas de tinta conectadas
  const lab = new Int32Array(n), ccs = [], stack = [];
  for (let y0 = 0; y0 < h; y0++) for (let x0 = bx0; x0 < bx1; x0++) {
    const i0 = y0 * w + x0; if (lab[i0] || alpha[i0] <= .45) continue;
    const id = ccs.length + 1, cc = { x0, x1: x0, y0, y1: y0, area: 0, mx: 0 }; lab[i0] = id; stack.push(i0);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0; cc.area++; if (alpha[i] > cc.mx) cc.mx = alpha[i];
      if (x < cc.x0) cc.x0 = x; if (x > cc.x1) cc.x1 = x; if (y < cc.y0) cc.y0 = y; if (y > cc.y1) cc.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < bx0 || xx >= bx1 || yy < 0 || yy >= h) continue; const j = yy * w + xx; if (!lab[j] && alpha[j] > .45) { lab[j] = id; stack.push(j); } }
    }
    ccs.push(cc);
  }
  const keep = ccs.map(c => {
    const ch = c.y1 - c.y0 + 1, cw = c.x1 - c.x0 + 1, cy = (c.y0 + c.y1) / 2, ov = Math.min(c.y1 + 1, by1) - Math.max(c.y0, by0);
    if (!(cy >= by0 && cy <= by1) && ov < ch * .5) return false;      // de otra línea
    if ((c.y0 === 0 || c.y1 === h - 1) && ch > lh * 1.3) return false;  // raya vertical u otra cosa
    if (cw > lh * 3 && ch < lh * .22) return false;                    // raya horizontal
    if (c.area < Math.max(3, lh * lh * .003) && c.mx < .8) return false; // mota
    return true;
  });
  // juntar las partes de una misma letra (punto de la i, tildes, dos puntos…)
  const order = ccs.map((c, i) => i).filter(i => keep[i]).sort((a, b) => ccs[a].x0 - ccs[b].x0), segs = [], ccSeg = new Int32Array(ccs.length + 1);
  for (const ci of order) {
    const c = ccs[ci], s = segs[segs.length - 1];
    if (s) { const ov = Math.min(s.x1, c.x1) - Math.max(s.x0, c.x0) + 1; if (ov >= .5 * Math.min(s.x1 - s.x0 + 1, c.x1 - c.x0 + 1)) { s.x0 = Math.min(s.x0, c.x0); s.x1 = Math.max(s.x1, c.x1); s.y0 = Math.min(s.y0, c.y0); s.y1 = Math.max(s.y1, c.y1); s.area += c.area; ccSeg[ci + 1] = segs.length; continue; } }
    segs.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, area: c.area }); ccSeg[ci + 1] = segs.length;
  }
  for (const s of segs) { s.x1++; s.y1++; } // exclusivos
  if (!segs.length) return null;
  // grosor del trazo: mediana de los tramos horizontales de tinta
  const runs = [];
  for (let y = 0; y < h; y++) { let run = 0; for (let x = bx0; x <= bx1; x++) { const on = x < bx1 && ccSeg[lab[y * w + x]] > 0; if (on) run++; else if (run) { runs.push(run); run = 0; } } }
  const sw = Math.max(1, median(runs));
  for (let i = 0; i < n; i++) lab[i] = ccSeg[lab[i]];
  // cada letra se queda también con su borde suave
  const rg = clamp(Math.ceil(sw * .5) + 1, 2, 6);
  for (let k = 0; k < rg; k++) { const s0 = lab.slice(); for (let y = 0; y < h; y++) for (let x = Math.max(0, bx0 - rg); x < Math.min(w, bx1 + rg); x++) { const i = y * w + x; if (s0[i]) continue; const v = (x > 0 && s0[i - 1]) || (x < w - 1 && s0[i + 1]) || (y > 0 && s0[i - w]) || (y < h - 1 && s0[i + w]); if (v) lab[i] = v; } }
  // píxeles de papel limpio (de aquí sale el grano para rellenar)
  const valid = new Uint8Array(n); for (let i = 0; i < n; i++) valid[i] = !lab[i] && !mk[i] ? 1 : 0;

  /* --- letras del texto -> manchas --- */
  const text = line.text || '', words = [];
  let cur = 0, okMap = Array.isArray(line.words) && line.words.length > 0;
  if (okMap) for (const wd of line.words) { const t = (wd.t || '').trim(); if (!t) continue; const pos = text.indexOf(t, cur); if (pos < 0) { okMap = false; break; } words.push({ chars: [...t].map((ch, k) => ({ ch, idx: pos + k })), x0: wd.b[0] * W - X0, x1: wd.b[2] * W - X0, segs: [] }); cur = pos + t.length; }
  if (!okMap) { words.length = 0; const chars = []; for (let k = 0; k < text.length; k++) if (!/\s/.test(text[k])) chars.push({ ch: text[k], idx: k }); words.push({ chars, x0: bx0, x1: bx1, segs: [] }); }
  segs.forEach((s, si) => { let bw = null, bo = -1e9; for (const wd of words) { const ov = Math.min(s.x1, wd.x1) - Math.max(s.x0, wd.x0); if (ov > bo) { bo = ov; bw = wd; } } if (bw && bo > -lh * .3) bw.segs.push(si); });
  let sws = 0, pws = 0; for (const wd of words) { for (const si of wd.segs) sws += segs[si].x1 - segs[si].x0; if (wd.segs.length) for (const c of wd.chars) pws += inkBox(REF, c.ch).w; }
  const s = pws > 0 ? sws / pws : lh / 100;
  const units = [];
  const mkUnit = (a, b, sis, trusted) => { const u = { a, b, segs: sis, trusted, ch: text.slice(a, b), x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; for (const si of sis) { const g = segs[si]; u.x0 = Math.min(u.x0, g.x0); u.x1 = Math.max(u.x1, g.x1); u.y0 = Math.min(u.y0, g.y0); u.y1 = Math.max(u.y1, g.y1); } units.push(u); return u; };
  for (const wd of words) {
    if (!wd.segs.length || !wd.chars.length) continue;
    const gs = align(wd.chars, wd.segs.map(si => segs[si]), s, lh);
    if (!gs) { mkUnit(wd.chars[0].idx, wd.chars[wd.chars.length - 1].idx + 1, wd.segs.slice(), false); continue; }
    let last = null, pend = [];
    for (const g of gs) {
      const sis = wd.segs.slice(g.sj, g.sj + g.ns);
      if (!g.nk) { if (last) { last.segs.push(...sis); last.trusted = false; for (const si of sis) { const q = segs[si]; last.x0 = Math.min(last.x0, q.x0); last.x1 = Math.max(last.x1, q.x1); last.y0 = Math.min(last.y0, q.y0); last.y1 = Math.max(last.y1, q.y1); } } else pend.push(...sis); continue; }
      const tr = g.nk === 1 && g.ns === 1 && g.cost < .22 && !pend.length;
      last = mkUnit(wd.chars[g.ci].idx, wd.chars[g.ci + g.nk - 1].idx + 1, pend.concat(sis), tr); pend = [];
    }
  }
  units.sort((a, b) => a.a - b.a);
  // línea base
  const mOcr = (line.slope || 0) * H / W; let bm = mOcr, bc = (line.by != null ? line.by * H - Y0 : by1 - lh * .2) - mOcr * ((line.bx != null ? line.bx * W : lx0) - X0);
  const pts = units.filter(u => u.trusted && SITS.test(u.ch)).map(u => [(u.x0 + u.x1) / 2, u.y1]);
  if (pts.length >= 2) {
    if (pts.length >= 5 && pts[pts.length - 1][0] - pts[0][0] > lh * 5) { const sl = []; const st = Math.max(1, Math.floor(pts.length * pts.length / 800)); let q = 0; for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (q++ % st === 0 && pts[j][0] - pts[i][0] > lh * 2) sl.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0])); if (sl.length >= 3) bm = median(sl); }
    bc = median(pts.map(p => p[1] - bm * p[0]));
  }
  const base = x => bm * x + bc;
  const hOf = re => { const a = units.filter(u => u.trusted && re.test(u.ch)).map(u => u.y1 - u.y0); return a.length ? median(a) : 0; };
  // inclinación de la letra (cursiva)
  let mxy = 0, myy = 0;
  for (const u of units) { if (!u.trusted) continue; const id = u.segs[0] + 1; let sa = 0, sx = 0, sy = 0; for (let y = u.y0; y < u.y1; y++) for (let x = u.x0; x < u.x1; x++) { const i = y * w + x; if (lab[i] === id) { const a = alpha[i]; sa += a; sx += a * x; sy += a * y; } } if (!sa) continue; const cx = sx / sa, cy = sy / sa; for (let y = u.y0; y < u.y1; y++) for (let x = u.x0; x < u.x1; x++) { const i = y * w + x; if (lab[i] === id) { const a = alpha[i]; mxy += a * (x - cx) * (y - cy); myy += a * (y - cy) * (y - cy); } } }
  // huecos reales entre letras seguidas
  const gaps = new Map(), d0 = [], dsp = [];
  for (let i = 0; i + 1 < units.length; i++) {
    const u = units[i], v = units[i + 1]; if (u.b - u.a !== 1 || v.b - v.a !== 1) continue;
    const mid = text.slice(u.b, v.a); if (/\S/.test(mid)) continue;
    const obs = v.x0 - u.x1, key = u.ch + mid.length + v.ch; if (!gaps.has(key)) gaps.set(key, []); gaps.get(key).push(obs);
    (mid.length ? dsp : d0).push(obs - s * inkGap(REF, u.ch, v.ch, mid.length));
  }
  const pit = []; for (let i = 0; i + 1 < units.length; i++) { const u = units[i], v = units[i + 1]; if (u.b - u.a === 1 && v.b - v.a === 1 && v.a === u.b) pit.push((v.x0 + v.x1 - u.x0 - u.x1) / 2); }
  let mono = false; const pitch = pit.length ? median(pit) : 0; if (pit.length >= 8) { const pm = median(pit), dv = pit.map(v => Math.abs(v - pm) / pm).sort((x, y) => x - y); mono = dv[dv.length >> 1] < .045 && dv[Math.floor(dv.length * .8)] < .11; }
  return { X0, Y0, w, h, src, B, BL, L, alpha, lab, segs, units, valid, bx0, bx1, by0, by1, lh, sw, rg, s, text, mono, pitch, ratio, inkNoise, contrast, inv, base, bm, caph: hOf(CAPH), xh: hOf(XH), shear: myy ? mxy / myy : 0, gaps, d0: d0.length >= 3 ? median(d0) : 0, dsp: dsp.length >= 2 ? median(dsp) : null };
}

/* ---------- sacar una letra (o un trozo de línea) de la foto ---------- */
// Devuelve cuánto oscurece la tinta al papel en cada píxel (1 = papel intacto).
function extract(info, segIds, x0, y0, x1, y1) {
  const { w, h, src, B, alpha, lab, rg } = info;
  x0 = clamp(x0 - rg, 0, w); y0 = clamp(y0 - rg, 0, h); x1 = clamp(x1 + rg, 0, w); y1 = clamp(y1 + rg, 0, h);
  const gw = x1 - x0, gh = y1 - y0, T = new Float32Array(gw * gh * 3).fill(1);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = (y + y0) * w + x + x0; if (!segIds.has(lab[i])) continue; const m = sstep(.04, .16, alpha[i]); if (!m) continue; const o = (y * gw + x) * 3; for (let c = 0; c < 3; c++) T[o + c] = 1 + (src[i * 4 + c] / B[i * 3 + c] - 1) * m; }
  return { T, gw, gh, ox: x0, oy: y0 };
}
function resample(g, k) {
  const gw = Math.max(1, Math.round(g.gw * k)), gh = Math.max(1, Math.round(g.gh * k)), T = new Float32Array(gw * gh * 3);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const fx = clamp((x + .5) / k - .5, 0, g.gw - 1), fy = clamp((y + .5) / k - .5, 0, g.gh - 1), ix = Math.min(g.gw - 2, Math.floor(fx)), iy = Math.min(g.gh - 2, Math.floor(fy));
    const tx = g.gw > 1 ? fx - ix : 0, ty = g.gh > 1 ? fy - iy : 0, x2 = g.gw > 1 ? 1 : 0, y2 = g.gh > 1 ? g.gw : 0, o = (Math.max(0, iy) * g.gw + Math.max(0, ix)) * 3;
    for (let c = 0; c < 3; c++) T[(y * gw + x) * 3 + c] = (g.T[o + c] * (1 - tx) + g.T[o + x2 * 3 + c] * tx) * (1 - ty) + (g.T[o + y2 * 3 + c] * (1 - tx) + g.T[o + (y2 + x2) * 3 + c] * tx) * ty;
  }
  return { T, gw, gh };
}

/* ---------- letra de catálogo ajustada a la foto (solo para caracteres que no existen en ella) ---------- */
const scratch = document.createElement('canvas'), sctx = scratch.getContext('2d', { willReadFrequently: true });
// Dibuja un carácter y devuelve su cobertura (0..1) ya desenfocada, con la caja de tinta.
function fontGlyph(font, size, hs, dw, sigma, ch) {
  const m = inkBox(font, ch); if (m.w <= 0 || m.h <= 0) return null;
  const k = size / 100, pad = Math.ceil(Math.abs(dw) + sigma * 3 + 2), gw = Math.ceil(m.w * k * hs) + 2 * pad, gh = Math.ceil(m.h * k) + 2 * pad;
  if (scratch.width < gw || scratch.height < gh) { scratch.width = Math.max(scratch.width, gw); scratch.height = Math.max(scratch.height, gh); }
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalCompositeOperation = 'source-over'; sctx.clearRect(0, 0, gw, gh);
  const ox = pad + m.l * k * hs, oy = pad + m.a * k;
  sctx.setTransform(hs, 0, 0, 1, ox, oy); sctx.font = size + 'px ' + cssFamily(font); sctx.fillStyle = '#000'; sctx.strokeStyle = '#000'; sctx.lineJoin = 'round';
  sctx.fillText(ch, 0, 0);
  if (dw > .05) { sctx.lineWidth = 2 * dw; sctx.strokeText(ch, 0, 0); }
  else if (dw < -.05) { sctx.globalCompositeOperation = 'destination-out'; sctx.lineWidth = -2 * dw; sctx.strokeText(ch, 0, 0); sctx.globalCompositeOperation = 'source-over'; }
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  const d = sctx.getImageData(0, 0, gw, gh).data; let a = new Float32Array(gw * gh); for (let i = 0; i < gw * gh; i++) a[i] = d[i * 4 + 3] / 255;
  a = gauss(a, gw, gh, sigma);
  let ix0 = gw, ix1 = 0, iy0 = gh, iy1 = 0; for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (a[y * gw + x] > .45) { if (x < ix0) ix0 = x; if (x >= ix1) ix1 = x + 1; if (y < iy0) iy0 = y; if (y >= iy1) iy1 = y + 1; }
  if (ix1 <= ix0) { ix0 = pad; ix1 = gw - pad; iy0 = pad; iy1 = gh - pad; }
  return { a, gw, gh, ix0, ix1, iy0, iy1, baseY: oy };
}
// Elige letra, tamaño, grosor y nitidez comparando con las letras reales de la línea.
async function fitFont(info, forced, fam) {
  const key = forced || '*' + (fam || ''); info.fits = info.fits || new Map(); if (info.fits.has(key)) return info.fits.get(key);
  const { w, alpha, lab, sw, lh } = info, seen = new Set(), samples = [];
  const pool = info.units.filter(u => u.trusted).sort((a, b) => (/[A-Za-z0-9]/.test(b.ch) ? 1 : 0) - (/[A-Za-z0-9]/.test(a.ch) ? 1 : 0) || (b.y1 - b.y0) - (a.y1 - a.y0));
  for (const u of pool) { if (seen.has(u.ch) || samples.length >= 10) continue; seen.add(u.ch); samples.push(u); }
  let cands = forced ? [forced] : Object.keys(FONTS);
  if (!forced && fam && cands.some(id => FONTS[id].fam === fam)) cands = cands.filter(id => FONTS[id].fam === fam);
  if (!forced && !fam) { const mn = cands.filter(id => (FONTS[id].kind === 'mono' || FONTS[id].kind === 'type') === info.mono); if (mn.length) cands = mn; }
  if (!forced) { const it = Math.abs(info.shear); const all = cands; cands = cands.filter(id => it > .1 ? FONTS[id].s === 'italic' || FONTS[id].kind === 'hand' : it < .06 ? FONTS[id].s !== 'italic' : true); if (!cands.length) cands = all; }
  await Promise.all(cands.map(loadFont));
  const sigma0 = clamp(sw * .22, .5, 2.2);
  if (!samples.length) { const f = { font: forced || REF, size: (info.caph || lh * .7) / .716, hs: 1, dw: 0, sigma: sigma0, score: 1 }; info.fits.set(key, f); return f; }
  const geo = (id, dw) => {
    const hr = [], wr = []; for (const u of samples) { const m = inkBox(id, u.ch); if (m.h > 18) hr.push((u.y1 - u.y0 - 2 * dw) / m.h); }
    if (!hr.length) for (const u of samples) { const m = inkBox(id, u.ch); if (m.h > 1) hr.push((u.y1 - u.y0 - 2 * dw) / m.h); }
    const size = Math.max(4, 100 * median(hr));
    for (const u of samples) { const m = inkBox(id, u.ch); if (m.w > 12) wr.push((u.x1 - u.x0 - 2 * dw) / (m.w * size / 100)); }
    const raw = wr.length ? median(wr) : 1;
    return { size, hs: clamp(raw, .88, 1.12), pen: Math.abs(Math.log(Math.max(.2, raw))) };
  };
  const score = (id, g, dw, sigma) => {
    let diff = 0, mass = 0;
    for (const u of samples) {
      const f = fontGlyph(id, g.size, g.hs, dw, sigma, u.ch); if (!f) continue; const sid = u.segs[0] + 1;
      const bw = Math.max(u.x1 - u.x0, f.ix1 - f.ix0) + 4, bh = Math.max(u.y1 - u.y0, f.iy1 - f.iy0) + 4;
      for (let y = -2; y < bh - 2; y++) for (let x = -2; x < bw - 2; x++) {
        const px = u.x0 + x, py = u.y0 + y, fx = f.ix0 + x, fy = f.iy0 + y;
        const ap = px >= 0 && px < w && py >= 0 && py < info.h && lab[py * w + px] === sid ? alpha[py * w + px] : 0, af = fx >= 0 && fx < f.gw && fy >= 0 && fy < f.gh ? f.a[fy * f.gw + fx] : 0;
        diff += Math.abs(ap - af); mass += ap + af;
      }
    }
    return mass ? diff / mass : 1;
  };
  const first = cands.map(id => { let sc = 9; for (const kd of [-.12, 0, .12, .26]) { const g = geo(id, sw * kd); sc = Math.min(sc, score(id, g, sw * kd, sigma0) * (1 + 2 * g.pen)); } return { id, sc }; }).sort((a, b) => a.sc - b.sc).slice(0, forced ? 1 : 3);
  let bestF = null;
  for (const c of first) for (const kd of [-.18, -.09, 0, .09, .18, .3]) for (const ks of [.6, 1, 1.5]) {
    const dw = sw * kd, sigma = sigma0 * ks, g = geo(c.id, dw), sc = score(c.id, g, dw, sigma) * (1 + 2 * g.pen);
    if (!bestF || sc < bestF.score) bestF = { font: c.id, size: g.size, hs: g.hs, dw, sigma, score: sc };
  }
  info.fits.set(key, bestF); return bestF;
}

const hexRgb = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };

/* ---------- aplicar un cambio de texto ---------- */
// lines: todas las líneas de la página (para copiar letras de otras líneas); idx: la que se cambia (-1 si no está).
// opts: { font: 'foto' (automática) | id de catálogo para los caracteres que no estén en la foto, k: tamaño relativo de lo nuevo }.
// cache: Map que guarda los análisis entre llamadas.
// Devuelve { patch, box:[x0,y0,x1,y1] (0..1), preview, missing:[…], font, collide, fail }.
export async function renderEdit(R, lines, idx, line, newText, opts, cache) {
  await loadFont(REF);
  const get = (key, ln, wide) => { if (!cache.has(key)) cache.set(key, analyseLine(R, ln, wide)); return cache.get(key); };
  const t = get('w' + (idx >= 0 ? idx : JSON.stringify([line.x0, line.y0])), line, true);
  if (!t) return { fail: true };
  const { w, h, src, B, lab, units, lh } = t, O = t.text, N = newText, k = opts.k || 1, useBank = opts.bank !== false, forced = opts.font && opts.font !== 'foto' ? opts.font : null;
  let p = 0; while (p < O.length && p < N.length && O[p] === N[p]) p++;
  let q = 0; while (q < O.length - p && q < N.length - p && O[O.length - 1 - q] === N[N.length - 1 - q]) q++;
  let e = O.length - q; const nEnd = N.length - q;
  if (p === e && p === nEnd) return { same: true };
  const gone = units.filter(u => p === e ? u.a < p && u.b > p : u.a < e && u.b > p);
  let p2 = p, e2 = e; for (const u of gone) { p2 = Math.min(p2, u.a); e2 = Math.max(e2, u.b); }
  const left = [...units].reverse().find(u => u.b <= p2 && !gone.includes(u)), right = units.find(u => u.a >= e2 && !gone.includes(u));
  const mid = O.slice(left ? left.b : 0, p2).replace(/\S/g, '') + O.slice(p2, p) + N.slice(p, nEnd) + O.slice(e, e2) + O.slice(e2, right ? right.a : O.length).replace(/\S/g, '');
  const items = []; let nsp = 0; for (const ch of mid) { if (/\s/.test(ch)) nsp++; else { items.push({ ch, nsp }); nsp = 0; } }

  /* letras nuevas */
  const missing = [], rnd = rng(977 + O.length * 31 + N.length), tSize = t.caph || t.xh;
  let fit = null;
  const others = lines.map((ln, i) => i).filter(i => i !== idx).sort((a, b) => Math.abs(lines[a].y0 - line.y0) - Math.abs(lines[b].y0 - line.y0));
  const bankOf = (info, ch, x, kk) => {
    const c = info.units.filter(u => u.trusted && u.ch === ch); if (!c.length) return null;
    const u = c.reduce((a, b) => Math.abs((b.x0 + b.x1) / 2 - x) < Math.abs((a.x0 + a.x1) / 2 - x) ? b : a);
    let g = extract(info, new Set([u.segs[0] + 1]), u.x0, u.y0, u.x1, u.y1);
    const pad = u.x0 - g.ox, padT = u.y0 - g.oy, rel = u.y0 - info.base((u.x0 + u.x1) / 2);
    if (Math.abs(kk - 1) > .03) { const r = resample(g, kk); return { T: r.T, gw: r.gw, gh: r.gh, padL: Math.round(pad * kk), padT: Math.round(padT * kk), inkW: (u.x1 - u.x0) * kk, rel: rel * kk }; }
    return { T: g.T, gw: g.gw, gh: g.gh, padL: pad, padT, inkW: u.x1 - u.x0, rel };
  };
  const glyphOf = async (ch, x) => {
    if (useBank) {
      let g = bankOf(t, ch, x, k); if (g) return g;
      if (tSize) for (const j of others) {
        if (!(lines[j].text || '').includes(ch)) continue;
        const o = get('n' + j, lines[j], false); if (!o) continue;
        const r = t.caph && o.caph ? t.caph / o.caph : t.xh && o.xh ? t.xh / o.xh : 0;
        if (r < .87 || r > 1.15 || Math.abs(o.sw * r / t.sw - 1) > .2 || Math.abs(o.shear - t.shear) > .08 || o.inv !== t.inv) continue;
        g = bankOf(o, ch, 0, r * k); if (g) return g;
      }
      if (!missing.includes(ch)) missing.push(ch);
    }
    if (!fit) {
      // la familia se decide con la línea de la página que más letras limpias tiene
      let fam = null;
      if (!forced) { let ref = t, nt = t.units.filter(u => u.trusted).length; for (const j of others) { const o = get('n' + j, lines[j], false); if (!o || o.inv !== t.inv) continue; const c = o.units.filter(u => u.trusted).length; if (c > nt) { ref = o; nt = c; } } if (ref !== t && ref.mono === t.mono) fam = FONTS[(await fitFont(ref, null)).font].fam; }
      fit = await fitFont(t, forced, fam);
    }
    const f = fontGlyph(fit.font, fit.size * k, fit.hs, fit.dw * k, fit.sigma, ch); if (!f) return null;
    const col = hexRgb(opts.color), T = new Float32Array(f.gw * f.gh * 3);
    const bi = (clamp(Math.round(t.base(x)), 0, h - 1)) * w + clamp(Math.round(x), 0, w - 1);
    for (let i = 0; i < f.gw * f.gh; i++) { const a = f.a[i], nz = 1 + (rnd() + rnd() + rnd() - 1.5) * 2 * t.inkNoise; for (let c = 0; c < 3; c++) { const r = col ? col[c] / B[bi * 3 + c] : t.ratio[c]; T[i * 3 + c] = a < .01 ? 1 : 1 + (r * nz - 1) * a; } }
    return { T, gw: f.gw, gh: f.gh, padL: f.ix0, padT: f.iy0, inkW: f.ix1 - f.ix0, rel: f.iy0 - f.baseY };
  };
  const gapOf = (a, b, ns) => {
    const ex = t.gaps.get(a + ns + b); if (ex) return median(ex);
    const pr = t.s * inkGap(REF, a, b, ns), d = ns ? (t.dsp != null ? t.dsp : t.d0) : t.d0;
    return Math.max(ns ? lh * .12 : -2, pr + d);
  };

  /* colocar */
  let x = left ? left.x1 : gone.length ? gone[0].x0 : right ? right.x0 : t.bx0, prev = left ? O[left.b - 1] : null;
  // en letras de paso fijo (máquina de escribir) cada carácter va centrado en su casilla
  const fixed = t.mono && t.pitch > 2; let cen = left ? (left.x0 + left.x1) / 2 : null;
  const placed = [];
  for (const it of items) {
    if (prev != null) x += gapOf(prev, it.ch, it.nsp); else if (it.nsp) x += it.nsp * lh * .28;
    const g = await glyphOf(it.ch, x); prev = it.ch; if (!g) { if (cen != null) cen += t.pitch * (1 + it.nsp); continue; }
    if (fixed) { cen = cen != null ? cen + t.pitch * (1 + it.nsp) : x + g.inkW / 2; x = cen - g.inkW / 2; }
    const gx = Math.round(x); placed.push({ g, x: gx - g.padL, y: Math.round(t.base(gx + g.inkW / 2) + g.rel) - g.padT, inkR: gx + g.inkW });
    x = gx + g.inkW;
  }
  let dx = 0, dy = 0, tail = [];
  if (right) {
    tail = units.filter(u => u.a >= right.a);
    const nx = fixed && cen != null ? right.x0 + (cen + t.pitch * (1 + nsp)) - (right.x0 + right.x1) / 2 : prev != null ? x + gapOf(prev, O[right.a], nsp) : x;
    dx = Math.round(nx - right.x0); if (Math.abs(dx) <= 1) dx = 0; dy = Math.round(dx * t.bm);
  }

  /* borrar y recomponer */
  const out = new Float32Array(w * h * 3); for (let i = 0; i < w * h; i++) { out[i * 3] = src[i * 4]; out[i * 3 + 1] = src[i * 4 + 1]; out[i * 3 + 2] = src[i * 4 + 2]; }
  const erase = new Set(); for (const u of gone) for (const si of u.segs) erase.add(si + 1);
  let tailG = null;
  if (dx && tail.length) {
    const ids = new Set(); let tx0 = 1e9, tx1 = 0, ty0 = 1e9, ty1 = 0;
    for (const u of tail) { for (const si of u.segs) { ids.add(si + 1); erase.add(si + 1); } tx0 = Math.min(tx0, u.x0); tx1 = Math.max(tx1, u.x1); ty0 = Math.min(ty0, u.y0); ty1 = Math.max(ty1, u.y1); }
    tailG = extract(t, ids, tx0, ty0, tx1, ty1); placed.push({ g: tailG, x: tailG.ox + dx, y: tailG.oy + dy, inkR: tx1 + dx });
  }
  let mx0 = w, mx1 = 0, my0 = h, my1 = 0; const touch = (px, py) => { if (px < mx0) mx0 = px; if (px >= mx1) mx1 = px + 1; if (py < my0) my0 = py; if (py >= my1) my1 = py + 1; };
  // relleno: papel suave + grano copiado de papel limpio cercano (a trocitos, para conservar su textura)
  const TS = 5, offs = new Map(), rmin = t.rg * 2 + 3, rmax = Math.max(rmin + 6, lh * .7);
  const pick = () => { const a = rnd() * 6.2832, r = rmin + rnd() * (rmax - rmin); return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r * .6)]; };
  const ok = (px, py) => px >= 0 && px < w && py >= 0 && py < h && t.valid[py * w + px];
  if (erase.size) for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const i = y * w + xx; if (!erase.has(lab[i])) continue;
    const tk = ((y / TS) | 0) * 4096 + ((xx / TS) | 0); let o = offs.get(tk);
    if (!o) { for (let tr = 0; tr < 14; tr++) { const c = pick(); const cx = ((xx / TS) | 0) * TS + 2, cy = ((y / TS) | 0) * TS + 2; if (ok(cx + c[0], cy + c[1]) && ok(cx + c[0] - 2, cy + c[1] - 2) && ok(cx + c[0] + 2, cy + c[1] + 2)) { o = c; break; } } o = o || pick(); offs.set(tk, o); }
    let sx = xx + o[0], sy = y + o[1];
    for (let tr = 0; tr < 12 && !ok(sx, sy); tr++) { const c = pick(); sx = xx + c[0]; sy = y + c[1]; }
    const j = sy * w + sx, has = ok(sx, sy);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = B[i * 3 + c] + (has ? src[j * 4 + c] - B[j * 3 + c] : 0);
    touch(xx, y);
  }
  let inkRight = 0;
  for (const pl of placed) {
    const g = pl.g; inkRight = Math.max(inkRight, pl.inkR);
    for (let y = 0; y < g.gh; y++) { const py = pl.y + y; if (py < 0 || py >= h) continue; for (let xx = 0; xx < g.gw; xx++) { const px = pl.x + xx; if (px < 0 || px >= w) continue; const o = (y * g.gw + xx) * 3; if (Math.abs(g.T[o] - 1) < .004 && Math.abs(g.T[o + 1] - 1) < .004 && Math.abs(g.T[o + 2] - 1) < .004) continue; const i = (py * w + px) * 3; out[i] *= g.T[o]; out[i + 1] *= g.T[o + 1]; out[i + 2] *= g.T[o + 2]; touch(px, py); } }
  }
  if (mx1 <= mx0) return { same: true };
  // ¿el texto nuevo pisa algo que había a la derecha?
  let collide = inkRight > w - 1;
  if (!collide && inkRight > t.bx1 + 2) { let hits = 0; const th = Math.max(16, t.contrast * .35); for (let y = t.by0; y < t.by1; y++) for (let xx = t.bx1 + 2; xx < Math.min(w, inkRight); xx++) { const i = y * w + xx; if (Math.abs(t.L[i] - t.BL[i]) > th) hits++; } collide = hits > lh * .3; }
  // parche (PNG, sin pérdidas: fuera de lo cambiado es idéntico a la foto)
  const PAD = 3; mx0 = Math.max(0, mx0 - PAD); my0 = Math.max(0, my0 - PAD); mx1 = Math.min(w, mx1 + PAD); my1 = Math.min(h, my1 + PAD);
  const toCanvas = (x0, y0, x1, y1) => { const c = document.createElement('canvas'); c.width = x1 - x0; c.height = y1 - y0; const im = new ImageData(c.width, c.height), d = im.data; for (let y = y0; y < y1; y++) for (let xx = x0; xx < x1; xx++) { const i = (y * w + xx) * 3, o = ((y - y0) * c.width + xx - x0) * 4; d[o] = Math.round(out[i]); d[o + 1] = Math.round(out[i + 1]); d[o + 2] = Math.round(out[i + 2]); d[o + 3] = 255; } c.getContext('2d').putImageData(im, 0, 0); return c; };
  const W = R.width, H = R.height, padX = Math.round(lh * .6);
  const preview = toCanvas(Math.max(0, t.bx0 - padX), 0, Math.min(w, Math.max(t.bx1, mx1) + padX), h).toDataURL('image/jpeg', .92);
  return { patch: toCanvas(mx0, my0, mx1, my1).toDataURL('image/png'), box: [(t.X0 + mx0) / W, (t.Y0 + my0) / H, (t.X0 + mx1) / W, (t.Y0 + my1) / H], preview, missing, font: fit ? fit.font : null, collide };
}
