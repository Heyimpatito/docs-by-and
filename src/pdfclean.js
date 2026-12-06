// Quita de verdad el texto original de un PDF bajo las zonas que el usuario ha cambiado.
// Recorre el contenido de la página, sigue la posición del texto (matrices y anchos de letra)
// y cambia cada trozo que cae dentro de una zona por un desplazamiento vacío del mismo ancho:
// el texto desaparece (ni se ve ni se puede copiar) y el resto de la línea no se mueve.
import { PDFName, PDFArray, PDFDict, PDFRawStream, decodePDFRawStream, StandardFontEmbedder } from '@cantoo/pdf-lib';

const num = v => v == null ? undefined : typeof v.asNumber === 'function' ? v.asNumber() : +v.toString();
const nameOf = v => v ? v.toString().replace(/^\//, '') : '';

/* ---------- anchos de las letras ---------- */
const STD = [[/courier.*(bold.*(obl|ital)|(obl|ital).*bold)/i, 'Courier-BoldOblique'], [/courier.*bold/i, 'Courier-Bold'], [/courier.*(obl|ital)/i, 'Courier-Oblique'], [/courier/i, 'Courier'],
  [/times.*(bold.*ital|ital.*bold)/i, 'Times-BoldItalic'], [/times.*bold/i, 'Times-Bold'], [/times.*ital/i, 'Times-Italic'], [/times/i, 'Times-Roman'],
  [/(helv|arial).*(bold.*(obl|ital)|(obl|ital).*bold)/i, 'Helvetica-BoldOblique'], [/(helv|arial).*bold/i, 'Helvetica-Bold'], [/(helv|arial).*(obl|ital)/i, 'Helvetica-Oblique'], [/helv|arial/i, 'Helvetica'],
  [/symbol/i, 'Symbol'], [/dingbat/i, 'ZapfDingbats']];
let winAnsi = null;
function stdWidths(base) {
  const hit = STD.find(s => s[0].test(base)); if (!hit) return null;
  const emb = StandardFontEmbedder.for(hit[1]);
  if (!winAnsi) { winAnsi = new Map(); const e = StandardFontEmbedder.for('Helvetica').encoding; for (const cp of e.supportedCodePoints) { const g = e.encodeUnicodeCodePoint(cp); winAnsi.set(g.code, g.name); } }
  return code => (emb.font.getWidthOfGlyph(winAnsi.get(code) || '') || 500) / 1000;
}
// Devuelve { two: códigos de 2 bytes, w: código -> ancho en unidades de texto } o null si no se puede saber.
function widthsOf(font) {
  if (!font) return null;
  const sub = nameOf(font.get(PDFName.of('Subtype')));
  if (sub === 'Type3') return null;
  if (sub === 'Type0') {
    const enc = nameOf(font.get(PDFName.of('Encoding')));
    if (enc && !/^Identity-[HV]$/.test(enc)) return null;
    const desc = font.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict);
    const dw = num(desc.lookup(PDFName.of('DW'))) ?? 1000, map = new Map();
    const W = desc.lookup(PDFName.of('W'));
    if (W instanceof PDFArray) {
      const a = W.asArray().map(x => desc.context.lookup(x));
      for (let i = 0; i < a.length;) {
        const c = num(a[i]);
        if (a[i + 1] instanceof PDFArray) { a[i + 1].asArray().forEach((w, k) => map.set(c + k, num(desc.context.lookup(w)))); i += 2; }
        else { const c2 = num(a[i + 1]), w = num(a[i + 2]); for (let k = c; k <= c2; k++) map.set(k, w); i += 3; }
      }
    }
    return { two: true, w: c => (map.get(c) ?? dw) / 1000 };
  }
  const widths = font.lookup(PDFName.of('Widths'));
  if (widths instanceof PDFArray) {
    const first = num(font.lookup(PDFName.of('FirstChar'))) || 0, a = widths.asArray().map(x => num(font.context.lookup(x)));
    const fd = font.lookup(PDFName.of('FontDescriptor')), miss = fd instanceof PDFDict ? num(fd.lookup(PDFName.of('MissingWidth'))) || 0 : 0;
    return { two: false, w: c => (a[c - first] ?? miss) / 1000 };
  }
  const w = stdWidths(nameOf(font.get(PDFName.of('BaseFont'))));
  return w ? { two: false, w } : null;
}

/* ---------- lectura del contenido ---------- */
const WS = new Set([0, 9, 10, 12, 13, 32]), DELIM = '()<>[]{}/%';
function tokenize(s) {
  const T = []; let i = 0; const n = s.length;
  const ws = c => WS.has(c.charCodeAt(0));
  while (i < n) {
    const c = s[i];
    if (ws(c)) { i++; continue; }
    if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    const st = i;
    if (c === '(') { let d = 0; for (; i < n; i++) { const ch = s[i]; if (ch === '\\') { i++; continue; } if (ch === '(') d++; else if (ch === ')' && --d === 0) { i++; break; } } T.push({ t: 'str', st, en: i }); continue; }
    if (c === '<' && s[i + 1] === '<') { T.push({ t: '<<', st, en: i + 2 }); i += 2; continue; }
    if (c === '>' && s[i + 1] === '>') { T.push({ t: '>>', st, en: i + 2 }); i += 2; continue; }
    if (c === '<') { const e = s.indexOf('>', i); i = e < 0 ? n : e + 1; T.push({ t: 'hex', st, en: i }); continue; }
    if ('[]{}'.includes(c)) { T.push({ t: c, st, en: i + 1 }); i++; continue; }
    if (c === '/') { i++; while (i < n && !ws(s[i]) && !DELIM.includes(s[i])) i++; T.push({ t: 'name', st, en: i, v: s.slice(st + 1, i) }); continue; }
    while (i < n && !ws(s[i]) && !DELIM.includes(s[i])) i++;
    if (i === st) { i++; continue; }
    const w = s.slice(st, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) T.push({ t: 'num', st, en: i, v: parseFloat(w) });
    else {
      const tk = { t: 'op', st, en: i, v: w }; T.push(tk);
      if (w === 'ID') { const re = /\sEI(?=\s|$)/g; re.lastIndex = i; const m = re.exec(s); i = m ? m.index + m[0].length : n; tk.en = i; }
    }
  }
  return T;
}
function strBytes(s, tk) {
  const raw = s.slice(tk.st + 1, tk.en - 1), out = [];
  if (tk.t === 'hex') { const h = raw.replace(/[^0-9a-f]/gi, ''); for (let i = 0; i < h.length; i += 2) out.push(parseInt((h[i] + (h[i + 1] || '0')), 16)); return out; }
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c !== '\\') { out.push(c.charCodeAt(0) & 255); continue; }
    const e = raw[++i];
    if (e === undefined) break;
    if ('nrtbf'.includes(e)) out.push({ n: 10, r: 13, t: 9, b: 8, f: 12 }[e]);
    else if (/[0-7]/.test(e)) { let o = e; while (o.length < 3 && /[0-7]/.test(raw[i + 1])) o += raw[++i]; out.push(parseInt(o, 8) & 255); }
    else if (e === '\r') { if (raw[i + 1] === '\n') i++; }
    else if (e === '\n') { }
    else out.push(e.charCodeAt(0) & 255);
  }
  return out;
}
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const fmt = v => (Math.round(v * 1000) / 1000).toString();

// boxes: [[x0,y0,x1,y1]] en el espacio de usuario de la página (y hacia arriba). Devuelve cuántos trozos se quitaron.
export function removeTextIn(doc, page, boxes) {
  const ctx = doc.context, node = page.node;
  const contents = node.get(PDFName.of('Contents')); if (!contents) return 0;
  const list = contents instanceof PDFArray ? contents.asArray().map(r => ctx.lookup(r)) : [ctx.lookup(contents)];
  if (!list.every(x => x instanceof PDFRawStream)) return 0;
  let s = '';
  for (const st of list) { const b = decodePDFRawStream(st).decode(); let part = ''; for (let i = 0; i < b.length; i += 8192) part += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); s += part + '\n'; }
  const res = node.Resources(), fonts = res && res.lookup(PDFName.of('Font'));
  const fontCache = new Map();
  const fontW = name => { if (!fontCache.has(name)) { let f = null; try { f = widthsOf(fonts instanceof PDFDict ? fonts.lookup(PDFName.of(name), PDFDict) : null); } catch { } fontCache.set(name, f); } return fontCache.get(name); };
  const pad = 1.5, inBox = (x, y) => boxes.some(b => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad);

  const T = tokenize(s), edits = [];
  let gs = { ctm: [1, 0, 0, 1, 0, 0], tc: 0, tw: 0, th: 1, tl: 0, fs: 0, font: null }, stack = [], tm = null, tlm = null, known = true, args = [], argStart = -1, removed = 0;
  const newLine = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm.slice(); known = true; };
  // avanza por un texto; devuelve { tx, mid } o null si no se puede calcular
  const show = items => {
    const fw = fontW(gs.font); if (!fw || !tm || !known) { known = false; return null; }
    const p0 = mul(tm, gs.ctm); let tx = 0;
    for (const it of items) {
      if (typeof it === 'number') { tx += -it / 1000 * gs.fs * gs.th; continue; }
      if (fw.two) for (let i = 0; i + 1 < it.length; i += 2) tx += (fw.w((it[i] << 8) | it[i + 1]) * gs.fs + gs.tc) * gs.th;
      else for (const c of it) tx += (fw.w(c) * gs.fs + gs.tc + (c === 32 ? gs.tw : 0)) * gs.th;
    }
    tm = mul([1, 0, 0, 1, tx, 0], tm);
    const p1 = mul(tm, gs.ctm);
    return { tx, x: (p0[4] + p1[4]) / 2, y: (p0[5] + p1[5]) / 2 };
  };
  for (let k = 0; k < T.length; k++) {
    const tk = T[k];
    if (tk.t !== 'op') { if (argStart < 0) argStart = tk.st; args.push(tk); continue; }
    const op = tk.v, a = args, st = argStart < 0 ? tk.st : argStart, nums = a.filter(x => x.t === 'num').map(x => x.v);
    args = []; argStart = -1;
    // operandos de arrays: los tokens '[' ... ']' quedan en a; reconstruimos el array de TJ
    switch (op) {
      case 'q': stack.push({ ...gs, ctm: gs.ctm.slice() }); break;
      case 'Q': gs = stack.pop() || gs; break;
      case 'cm': if (nums.length === 6) gs.ctm = mul(nums, gs.ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); known = true; break;
      case 'ET': tm = null; break;
      case 'Tf': gs.font = (a.find(x => x.t === 'name') || {}).v; gs.fs = nums[0] || 0; break;
      case 'Tc': gs.tc = nums[0] || 0; break;
      case 'Tw': gs.tw = nums[0] || 0; break;
      case 'Tz': gs.th = (nums[0] ?? 100) / 100; break;
      case 'TL': gs.tl = nums[0] || 0; break;
      case 'Tm': if (nums.length === 6) { tm = nums.slice(); tlm = nums.slice(); known = true; } break;
      case 'Td': if (tlm) newLine(nums[0] || 0, nums[1] || 0); break;
      case 'TD': if (tlm) { gs.tl = -(nums[1] || 0); newLine(nums[0] || 0, nums[1] || 0); } break;
      case 'T*': if (tlm) newLine(0, -gs.tl); break;
      case 'Tj': case "'": case '"': case 'TJ': {
        if (op === "'" && tlm) newLine(0, -gs.tl);
        if (op === '"') { gs.tw = nums[0] || 0; gs.tc = nums[1] || 0; if (tlm) newLine(0, -gs.tl); }
        const items = [];
        if (op === 'TJ') for (const x of a) { if (x.t === 'num') items.push(x.v); else if (x.t === 'str' || x.t === 'hex') items.push(strBytes(s, x)); }
        else { const sx = a.find(x => x.t === 'str' || x.t === 'hex'); if (sx) items.push(strBytes(s, sx)); }
        const r = show(items);
        if (r && inBox(r.x, r.y) && gs.fs * gs.th) {
          const adj = '[' + fmt(-r.tx * 1000 / (gs.fs * gs.th)) + '] TJ';
          const rep = op === "'" ? 'T* ' + adj : op === '"' ? fmt(gs.tw) + ' Tw ' + fmt(gs.tc) + ' Tc T* ' + adj : adj;
          edits.push([st, tk.en, rep]); removed++;
        }
        break;
      }
    }
  }
  if (!removed) return 0;
  let out = '', pos = 0;
  for (const [a, b, r] of edits) { out += s.slice(pos, a) + r; pos = b; }
  out += s.slice(pos);
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(bytes)));
  return removed;
}
