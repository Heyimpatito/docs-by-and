// Conversión con Word, todo en el navegador.
// docxToPdf: .docx -> HTML (mammoth) -> PDF maquetado con pdf-lib (texto real, buscable).
// pdfToDocx: líneas de texto de cada página -> párrafos de Word (docx) con tamaños y negritas.
import { fontBytes, FONTS } from './fonts.js';

const OFFICE = { Arimo: 'Arial', Tinos: 'Times New Roman', Carlito: 'Calibri', Caladea: 'Cambria', Cousine: 'Courier New', 'Courier Prime': 'Courier New', Caveat: 'Segoe Script' };

export async function pdfToDocx(pages, title) {
  const { Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType } = await import('docx');
  const sections = pages.map(pg => {
    const W = pg.w, H = pg.h, M = 36, children = [];
    if (pg.image) {
      const w = (W - 2 * M) * 96 / 72, h = w * pg.ih / pg.iw, maxH = (H - 2 * M) * 96 / 72, k = Math.min(1, maxH / h);
      children.push(new Paragraph({ children: [new ImageRun({ type: 'jpg', data: pg.image, transformation: { width: Math.round(w * k), height: Math.round(h * k) } })] }));
    }
    // filas: líneas a la misma altura (columnas, tablas) van juntas separadas por tabulador
    const ls = pg.lines.filter(l => l.text.trim()).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0), rows = [];
    for (const l of ls) {
      const r = rows.find(r => Math.abs((r.y0 + r.y1) / 2 - (l.y0 + l.y1) / 2) < (l.y1 - l.y0) * .45);
      if (r) { r.items.push(l); r.y0 = Math.min(r.y0, l.y0); r.y1 = Math.max(r.y1, l.y1); r.x1 = Math.max(r.x1, l.x1); r.x0 = Math.min(r.x0, l.x0); }
      else rows.push({ items: [l], y0: l.y0, y1: l.y1, x0: l.x0, x1: l.x1 });
    }
    rows.sort((a, b) => a.y0 - b.y0);
    // párrafos: filas seguidas con poco espacio, mismo margen y mismo tamaño
    const paras = []; let cur = null;
    for (const r of rows) {
      r.items.sort((a, b) => a.x0 - b.x0);
      const size = r.items[0].size, lh = (r.y1 - r.y0) * H;
      const gap = cur ? (r.y0 - cur.y1) * H : r.y0 * H - M;
      const same = cur && r.items.length === 1 && cur.single && gap < lh * .7 && Math.abs(size - cur.size) < 1 && Math.abs(r.x0 - cur.x0) * W < 20;
      if (same) { cur.rows.push(r); cur.y1 = r.y1; cur.x1 = Math.max(cur.x1, r.x1); }
      else { cur = { rows: [r], y1: r.y1, x0: r.x0, x1: r.x1, size, gap: Math.max(0, gap), single: r.items.length === 1 }; paras.push(cur); }
    }
    for (const p of paras) {
      const runs = [];
      p.rows.forEach((r, i) => {
        if (i) runs.push(new TextRun({ text: ' ' }));
        r.items.forEach((l, j) => {
          const f = FONTS[l.font] || FONTS['carlito-400-normal'];
          runs.push(new TextRun({ text: (j ? '\t' : '') + l.text, bold: f.w >= 700, italics: f.s === 'italic', size: Math.max(10, Math.round(l.size * 2)), font: OFFICE[f.fam] || 'Calibri' }));
        });
      });
      const mid = (p.x0 + p.x1) / 2, centered = p.x0 > .18 && Math.abs(mid - .5) < .03;
      children.push(new Paragraph({ children: runs, alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { before: Math.round(Math.min(p.gap, 200) * 20), after: 0 }, indent: centered ? undefined : { left: Math.max(0, Math.round((p.x0 * W - M) * 20)) } }));
    }
    if (!children.length) children.push(new Paragraph({ children: [] }));
    return { properties: { page: { size: { width: Math.round(W * 20), height: Math.round(H * 20) }, margin: { top: M * 20, right: M * 20, bottom: M * 20, left: M * 20 } } }, children };
  });
  return Packer.toBlob(new Document({ creator: 'docs by and', title: title || '', sections }));
}

export async function docxToPdf(file) {
  const mm = await import('mammoth/mammoth.browser.js'), mammoth = mm.default || mm;
  const { PDFDocument, rgb } = await import('@cantoo/pdf-lib');
  const fontkit = (await import('@cantoo/fontkit')).default;
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  const body = new DOMParser().parseFromString('<!doctype html><body>' + html + '</body>', 'text/html').body;
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit);
  const F = {};
  for (const [k, id] of [['r', 'carlito-400-normal'], ['b', 'carlito-700-normal'], ['i', 'carlito-400-italic'], ['bi', 'carlito-700-italic']]) F[k] = await pdf.embedFont(await fontBytes(id), { subset: true });
  const fontOf = s => F[(s.b ? 'b' : '') + (s.i ? 'i' : '')] || F.r;
  const black = rgb(.07, .07, .09), link = rgb(.06, .3, .75), grey = rgb(.6, .6, .6);
  const PW = 595.28, PH = 841.89, M = 72, CW = PW - 2 * M;
  let page, y;
  const newPage = () => { page = pdf.addPage([PW, PH]); y = PH - M; };
  const ensure = h => { if (y - h < M) newPage(); };
  newPage();
  const width = (f, t, size) => { try { return f.widthOfTextAtSize(t, size); } catch { return t.length * size * .5; } };
  const draw = (t, x, yy, size, f, color) => { try { page.drawText(t, { x, y: yy, size, font: f, color }); } catch { page.drawText(t.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?'), { x, y: yy, size, font: f, color }); } };
  const runs = (node, st, out) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out.push({ t: c.textContent.replace(/\s+/g, ' '), ...st });
      else if (c.nodeType === 1) {
        const tg = c.tagName;
        if (tg === 'BR') out.push({ t: '\n', ...st });
        else if (/^(UL|OL|TABLE|IMG)$/.test(tg)) continue;
        else runs(c, { b: st.b || tg === 'STRONG' || tg === 'B', i: st.i || tg === 'EM' || tg === 'I', u: st.u || tg === 'U', a: st.a || tg === 'A' }, out);
      }
    }
    return out;
  };
  // parte los trozos de texto en líneas que caben en maxW
  const wrap = (rs, maxW, size) => {
    const lines = []; let cur = [], w = 0;
    const flush = () => { while (cur.length && cur[cur.length - 1].sp) w -= cur.pop().w; lines.push({ items: cur, w }); cur = []; w = 0; };
    for (const r of rs) for (const t of r.t.split(/(\n| +)/)) {
      if (!t) continue;
      if (t === '\n') { flush(); continue; }
      const f = fontOf(r);
      if (/^ +$/.test(t)) { if (!cur.length) continue; const sw = width(f, ' ', size); cur.push({ ...r, t: ' ', w: sw, f, sp: true }); w += sw; continue; }
      let tw = width(f, t, size);
      if (w + tw > maxW && cur.length) flush();
      if (tw > maxW) { // palabra más larga que la línea: se corta
        let part = '';
        for (const ch of t) { if (width(f, part + ch, size) > maxW && part) { cur.push({ ...r, t: part, w: width(f, part, size), f }); flush(); part = ''; } part += ch; }
        tw = width(f, part, size); cur.push({ ...r, t: part, w: tw, f }); w += tw; continue;
      }
      cur.push({ ...r, t, w: tw, f }); w += tw;
    }
    if (cur.length || !lines.length) flush();
    return lines;
  };
  const drawLine = (ln, x, base, size) => {
    for (const it of ln.items) {
      const c = it.a ? link : black;
      draw(it.t, x, base, size, it.f, c);
      if ((it.u || it.a) && !it.sp) page.drawLine({ start: { x, y: base - size * .12 }, end: { x: x + it.w, y: base - size * .12 }, thickness: size * .05, color: c });
      x += it.w;
    }
  };
  const para = (rs, { size = 11, indent = 0, before = 0, after = 8, bullet = null } = {}) => {
    const lh = size * 1.25, maxW = CW - indent;
    const lines = wrap(rs, maxW, size);
    if (!lines.some(l => l.items.length) && !bullet) { y -= lh * .7; return; }
    y -= before;
    lines.forEach((ln, k) => {
      ensure(lh); y -= lh;
      if (k === 0 && bullet) draw(bullet, M + indent - 14, y + lh * .22, size, F.r, black);
      drawLine(ln, M + indent, y + lh * .22, size);
    });
    y -= after;
  };
  const image = async img => {
    const m = (img.getAttribute('src') || '').match(/^data:image\/(png|jpe?g);base64,(.*)$/); if (!m) return;
    const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
    let im; try { im = m[1] === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes); } catch { return; }
    let w = Math.min(CW, im.width * .75), h = w * im.height / im.width;
    if (h > PH - 2 * M) { h = PH - 2 * M; w = h * im.width / im.height; }
    ensure(h + 6); y -= h; page.drawImage(im, { x: M, y, width: w, height: h }); y -= 8;
  };
  const images = async el => { for (const im of el.querySelectorAll('img')) if (!im.closest('ul,ol,table') || im.closest('ul,ol,table') === el.closest('ul,ol,table')) await image(im); };
  const table = async tb => {
    const rows = [...tb.querySelectorAll('tr')]; if (!rows.length) return;
    const nc = Math.max(1, ...rows.map(r => [...r.children].reduce((s, c) => s + (+c.colSpan || 1), 0)));
    const cw = CW / nc, size = 10, lh = size * 1.25, pad = 4;
    y -= 4;
    for (const r of rows) {
      let cx = M;
      const laid = [...r.children].map(c => { const w = cw * (+c.colSpan || 1), o = { x: cx, w, ls: wrap(runs(c, { b: c.tagName === 'TH' }, []), w - 2 * pad, size) }; cx += w; return o; });
      const h = Math.max(lh, ...laid.map(o => o.ls.length * lh)) + 2 * pad;
      ensure(h);
      for (const o of laid) {
        page.drawRectangle({ x: o.x, y: y - h, width: o.w, height: h, borderColor: grey, borderWidth: .6 });
        let ty = y - pad; for (const ln of o.ls) { ty -= lh; drawLine(ln, o.x + pad, ty + lh * .22, size); }
      }
      y -= h;
    }
    y -= 10;
  };
  const walk = async (node, lvl = 0) => {
    for (const el of node.children) {
      const tg = el.tagName;
      if (/^H[1-6]$/.test(tg)) para(runs(el, { b: true }, []), { size: [20, 16, 13.5, 12, 11, 11][+tg[1] - 1], before: 10, after: 6 });
      else if (tg === 'P') { para(runs(el, {}, [])); await images(el); }
      else if (tg === 'UL' || tg === 'OL') {
        let k = 0;
        for (const li of el.children) {
          if (li.tagName !== 'LI') continue; k++;
          para(runs(li, {}, []), { indent: 20 * (lvl + 1), after: 3, bullet: tg === 'UL' ? '•' : k + '.' });
          for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') await walk({ children: [sub] }, lvl + 1);
        }
        y -= 5;
      }
      else if (tg === 'TABLE') await table(el);
      else if (tg === 'IMG') await image(el);
      else await walk(el, lvl);
    }
  };
  await walk(body);
  pdf.setTitle(file.name.replace(/\.docx$/i, ''));
  pdf.setProducer('docs by and'); pdf.setCreator('docs by and');
  return pdf.save({ useObjectStreams: true });
}
