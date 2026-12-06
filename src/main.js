import '@fontsource/gabarito/600.css';
import '@fontsource/gabarito/700.css';
import '@fontsource/gabarito/800.css';
import '@fontsource/figtree/400.css';
import '@fontsource/figtree/500.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import '@fontsource/caveat/600.css';
import './styles.css';
import './app.css';
import { I, esc, $, WM, toast, stamp, sheet, closeSheet, confirmar, pedirTexto, cuando, readAsDataURL, download } from './ui.js';
import * as db from './db.js';
import { TXT_K, PEN_K, PEN_COLOR } from './consts.js';
const PDF = () => import('./pdf.js');
import { loadImage, warp, applyFilter, FILTERS, canvasToBlob, autoCorners, rotateCanvas } from './scan.js';
import { cameraSupported, cameraOn, startCamera, stopCamera, torchSupported, setTorch, grabFrame, coverMap } from './camera.js';
import { cropImage, rotateDataUrl } from './imgedit.js';
import * as FX from './features.js';
import { lockAvailable, lockEnabled, enableLock, disableLock, unlockWithDevice } from './lock.js';

const V = $('#view');
$('#brand').innerHTML = WM;

const FOLDERS = [['Facturas', 'merge'], ['Contratos', 'form'], ['Trabajo', 'folder'], ['Personal', 'folder'], ['Recibos', 'pdfimg'], ['Salud', 'meta']];
const TAGS = { firmado: 'Firmado', formulario: 'Formulario', foto: 'Foto', escaneo: 'Escaneo', editado: 'Editado', pdf: 'PDF', error: 'Error' };
const TC = { acc: 'background:var(--acc-soft);color:var(--acc)', sig: 'background:var(--sig-soft);color:var(--sig-ink)', ok: 'background:var(--ok-soft);color:var(--ok)', n: 'background:var(--panel2);color:var(--ink)' };
const DAY = 86400000;
const user = decodeURIComponent((document.cookie.match(/(?:^|; )dba_u=([^;]*)/) || [])[1] || '');

const S = {
  docs: [], loading: true, q: '', folder: null,
  d: null, docErr: null, tab: 'leer', tool: null, place: null, undo: [],
  sigs: [], wallet: [], unlocked: false, showNum: false, flip: false, read: [],
  sc: null, sel: new Set(), theme: '', after: null
};
window.S = S;

/* ---------- utilidades de documento ---------- */
const urls = new Map();
async function blobUrl(key) {
  if (!urls.has(key)) { const b = await db.getBlob(key); urls.set(key, b ? URL.createObjectURL(b) : ''); }
  return urls.get(key);
}
let saveT;
function save(d = S.d, now) {
  if (!d) return;
  d.updated = Date.now();
  clearTimeout(saveT);
  const go = () => db.putDoc(d).then(() => refreshList(), e => toast('No se pudo guardar: ' + e.message, 'warn'));
  if (now) return go(); saveT = setTimeout(go, 350);
}
async function refreshList() { S.docs = await db.listDocs(); }
const docMeta = id => S.docs.find(d => d.id === id);
const pagesLbl = n => n + (n === 1 ? ' página' : ' páginas');
async function makeThumb(d) {
  try {
    const p = d.pages[0]; if (!p) return;
    const c = document.createElement('canvas');
    if (p.type === 'pdf') await (await PDF()).renderPdfPage(p.file, p.n, c, 110);
    else if (p.type === 'img') { const im = await loadImage(await blobUrl(p.blob)); c.width = 110; c.height = Math.round(110 * p.h / p.w); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); }
    else { c.width = 110; c.height = Math.round(110 * p.h / p.w); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
    d.thumb = c.toDataURL('image/jpeg', .7);
  } catch (e) { console.warn(e); }
}

/* ---------- importar archivos ---------- */
const fileIn = $('#fileIn'), scanIn = $('#scanIn'), sigIn = $('#sigIn'), galIn = $('#galIn');
let fileMode = 'open';
function pick(mode, accept = 'application/pdf,image/*,.docx', multiple = true) { fileMode = mode; fileIn.accept = accept; fileIn.multiple = multiple; fileIn.click(); }

async function imageToPage(file) {
  let blob = file;
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImage(url);
    let w = im.naturalWidth, h = im.naturalHeight;
    const max = 2600;
    if (Math.max(w, h) > max || !/^image\/(jpeg|png)$/.test(file.type)) {
      const k = Math.min(1, max / Math.max(w, h)); const c = document.createElement('canvas');
      c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      blob = await canvasToBlob(c); w = c.width; h = c.height;
    }
    const key = await db.putBlob(blob);
    return { id: db.uid(), type: 'img', blob: key, w: 595, h: Math.round(595 * h / w), rot: 0, ann: [] };
  } finally { URL.revokeObjectURL(url); }
}
async function pdfToPages(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = await (await PDF()).inspectPdf(bytes);
  const key = await db.putBlob(new Blob([bytes], { type: 'application/pdf' }));
  return { key, fields: info.fields, pages: info.pages.map(p => ({ id: db.uid(), type: 'pdf', file: key, n: p.n, w: p.w, h: p.h, rot: 0, ann: [] })) };
}
// Imagen para pegar en una página: se reduce para no inflar el documento.
async function annImage(file) {
  const url = URL.createObjectURL(file);
  try { const im = await loadImage(url), k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', .88); }
  catch { return readAsDataURL(file); } finally { URL.revokeObjectURL(url); }
}
const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

async function importFiles(files) {
  files = await FX.convertWord(files);
  if (!files.length) return;
  const busy = toastBusy('Abriendo ' + (files.length > 1 ? files.length + ' archivos…' : '«' + files[0].name + '»…'));
  try {
    const pdfs = files.filter(isPdf), imgs = files.filter(f => !isPdf(f) && /^image\//.test(f.type || 'image/'));
    const rest = files.filter(f => !isPdf(f) && !/^image\//.test(f.type));
    if (rest.length && !pdfs.length && !imgs.length) { toast('No se pudo abrir este tipo de archivo. Prueba con PDF, Word o una foto.', 'warn'); return; }
    let first = null;
    for (const f of pdfs) {
      try {
        const r = await pdfToPages(f);
        const d = newDoc(f.name, 'pdf', r.pages, { file: r.key, fields: r.fields, tag: r.fields.length ? 'formulario' : 'pdf' });
        await makeThumb(d); await db.putDoc(d); first = first || d;
      } catch (e) {
        console.error(e);
        if (/password/i.test(e && (e.name + e.message))) FX.unlockPdf(f); else brokenSheet(f.name, e);
        return;
      }
    }
    if (imgs.length) {
      const pages = []; for (const f of imgs) pages.push(await imageToPage(f));
      const nm = imgs.length === 1 ? imgs[0].name.replace(/\.[^.]+$/, '') : 'Fotos ' + new Date().toLocaleDateString('es-ES');
      const d = newDoc(nm, 'images', pages, { tag: 'foto' });
      await makeThumb(d); await db.putDoc(d); first = first || d;
    }
    await refreshList();
    if (first) openDoc(first.id);
  } catch (e) { console.error(e); toast('No se pudo abrir: ' + e.message, 'warn'); }
  finally { busy(); }
}
function newDoc(name, kind, pages, extra = {}) {
  const now = Date.now();
  return { id: db.uid(), name, kind, pages, folder: null, tag: 'pdf', created: now, updated: now, values: {}, fields: [], ...extra };
}
function brokenSheet(name, e) {
  const pw = /password|encrypt/i.test(e && (e.name + e.message));
  sheet('<div class="errv" style="padding:8px 0"><div class="errart" aria-hidden="true">' + I(pw ? 'lock' : 'warn') + '</div><h1 style="font-size:22px">' + (pw ? 'Este PDF tiene contraseña' : 'No pudimos abrir este archivo') + '</h1><p>' + (pw ? 'Todavía no abrimos PDF protegidos. Quita la contraseña desde donde lo descargaste y vuelve a intentarlo.' : 'Parece que está dañado o no es un PDF válido. Tu archivo original no se ha tocado.') + '</p><code>' + esc(name) + ' · ' + esc((e && e.message || '').slice(0, 90)) + '</code><div class="row" style="width:100%;margin-top:8px"><button class="btn p" data-x>Elegir otro</button></div></div>', s => { s.querySelector('[data-x]').onclick = () => { closeSheet(); pick('open'); }; });
}
function toastBusy(m) {
  const t = document.createElement('div'); t.className = 'toast info busy'; t.setAttribute('role', 'status');
  t.innerHTML = '<span class="spin" aria-hidden="true"></span><span class="tm"></span>'; t.querySelector('.tm').textContent = m;
  document.body.append(t); return () => t.remove();
}

fileIn.addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  if (fileMode === 'open') return importFiles(files);
  if (fileMode === 'annimg') { S.place = await annImage(files[0]); S.tool = 'imgp'; S.selId = null; render(); return; }
  if (fileMode === 'merge') {
    const d = S.d; const busy = toastBusy('Uniendo…');
    try {
      for (const f of files) {
        if (isPdf(f)) { const r = await pdfToPages(f); d.pages.push(...r.pages); }
        else d.pages.push(await imageToPage(f));
      }
      save(d); render(); toast('Añadidas al final. Ya son ' + pagesLbl(d.pages.length));
    } catch (er) { toast('No se pudo unir: ' + er.message, 'warn'); } finally { busy(); }
  }
});

/* ---------- avisos (caducidad de la cartera) ---------- */
function avisos() {
  return S.wallet.filter(w => w.exp).map(w => ({ w, dl: daysLeft(w) })).filter(x => x.dl < 90)
    .map(x => ({ k: x.w.id + ':' + x.w.exp, t: x.dl < 0 ? 'Tu ' + x.w.short + ' está caducado' : 'Tu ' + x.w.short + ' caduca en ' + x.dl + ' días', s: 'Renuévalo con tiempo. Está en Mi cartera.', to: 'archivos' }));
}

/* ---------- vistas ---------- */
const SKROW = '<div class="doc" aria-hidden="true"><span class="skb" style="width:44px;height:56px;flex:none"></span><span style="flex:1;display:flex;flex-direction:column;gap:9px"><span class="skb" style="width:64%;height:14px"></span><span class="skb" style="width:38%;height:10px"></span></span><span class="skb" style="width:56px;height:20px"></span></div>';
const thumbEmpty = '<span class="thumb" aria-hidden="true"><i></i><i style="width:70%"></i><i></i><i style="width:50%"></i></span>';
function docRow(d) {
  return '<button class="doc" data-open="' + d.id + '">' + (d.thumb ? '<span class="thumb img" aria-hidden="true"><img src="' + d.thumb + '" alt=""></span>' : thumbEmpty) +
    '<span style="flex:1;min-width:0"><b>' + esc(d.name) + '</b><span class="note">' + pagesLbl(d.pages.length) + ' · ' + esc(cuando(d.updated)) + (d.folder ? ' · ' + esc(d.folder) : '') + '</span></span><span class="tag t-' + d.tag + '">' + (TAGS[d.tag] || 'PDF') + '</span></button>';
}
function docsHTML(list) {
  if (S.loading) return SKROW.repeat(3);
  const q = S.q.trim().toLowerCase(), ds = list.filter(d => d.name.toLowerCase().includes(q));
  if (ds.length) return ds.map(docRow).join('');
  if (q) return '<div class="empty"><b style="color:var(--ink)">Nada con «' + esc(S.q) + '»</b><br>Prueba con otra palabra.<br><button class="btn s" style="margin-top:12px;height:42px" data-act="clearq">Borrar búsqueda</button></div>';
  return '<div class="empty first"><b style="color:var(--ink);font-size:17px">Tu mesa está vacía</b><br>Abre un PDF o una foto, o escanea un papel con la cámara. Todo se queda en este dispositivo.<div class="row" style="margin-top:14px;justify-content:center"><button class="btn p" data-act="open">' + I('plus') + 'Abrir archivo</button><a class="btn s" href="#escanear">' + I('scan') + 'Escanear</a></div></div>';
}
function vInicio() {
  const un = avisos().filter(a => !S.read.includes(a.k)).length;
  const fecha = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  const last = S.docs[0], cont = last && !S.q && Date.now() - last.updated < 3 * DAY && S.docs.length > 1;
  return '<header class="top"><span class="brandrow">' + WM + '</span><button class="ibtn bell" aria-label="Avisos' + (un ? ', ' + un + ' sin leer' : '') + '" data-act="avisos">' + I('bell') + (un ? '<b>' + un + '</b>' : '') + '</button></header><div class="wrap">' +
    '<div class="hello"><h1>Hola' + (user ? ', ' + esc(user) : '') + '</h1><p class="note">' + fecha.charAt(0).toUpperCase() + fecha.slice(1) + ' · ' + (S.loading ? '…' : S.docs.length + (S.docs.length === 1 ? ' documento' : ' documentos') + ' en tu dispositivo') + '</p></div>' +
    (S.docs.length ? '<label class="search">' + I('search', 'color:var(--ink2)') + '<input id="q" type="search" placeholder="Buscar en tus documentos" aria-label="Buscar" value="' + esc(S.q) + '"></label>' : '') +
    (cont ? '<button class="cont" data-open="' + last.id + '"><span style="flex:1;min-width:0"><small>Sigue donde lo dejaste</small><b>' + esc(last.name) + '</b><small>' + pagesLbl(last.pages.length) + ' · ' + esc(cuando(last.updated)) + '</small></span><span class="go">Continuar</span></button>' : '') +
    '<div class="quick">' +
    '<a href="#escanear" class="qbtn"><span class="qi" style="background:var(--acc-soft);color:var(--acc)">' + I('scan') + '</span>Escanear</a>' +
    '<button data-act="open"><span class="qi" style="background:var(--panel2)">' + I('plus') + '</span>Abrir archivo</button>' +
    '<button data-act="photo"><span class="qi" style="background:var(--sig-soft);color:var(--sig-ink)">' + I('photo') + '</span>Editar foto</button>' +
    '<button data-tool="rellenar:sig"><span class="qi" style="background:var(--ok-soft);color:var(--ok)">' + I('sign') + '</span>Firmar</button></div>' +
    '<div class="sec"><h2>Recientes</h2></div><div class="list grid" id="docs">' + docsHTML(S.docs) + '</div></div>';
}
function vError(o) { return '<div class="errv"><div class="errart" aria-hidden="true">' + I(o.ic || 'warn') + '</div><h1>' + o.t + '</h1><p>' + o.s + '</p>' + (o.code ? '<code>' + esc(o.code) + '</code>' : '') + '<div class="row" style="max-width:340px;width:100%;margin-top:8px">' + o.btns + '</div></div>'; }
function v404() { return vError({ ic: 'search', t: 'Esta pantalla no existe', s: 'Puede que el enlace esté mal escrito o que el documento se haya borrado.', btns: '<a class="btn p" href="#inicio">Volver al inicio</a>' }); }
function skEditor(name) { return '<div class="ed"><div class="edtop"><a class="ibtn" href="#inicio" aria-label="Volver">' + I('back') + '</a><div class="t"><b>' + esc(name || 'Documento') + '</b><span class="note">Abriendo…</span></div></div><div class="stage" aria-busy="true"><div class="page" style="padding:9% 8%;display:flex;flex-direction:column;gap:14px">' + [55, 96, 100, 88, 0, 100, 94, 70, 0, 100, 82, 60].map(w => w ? '<span class="skb" style="width:' + w + '%;height:10px"></span>' : '<span style="height:8px"></span>').join('') + '</div></div></div>'; }

/* ---------- cartera ---------- */
const today = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
function daysLeft(w) { if (!w.exp) return 9999; const [y, m, d] = w.exp.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - today()) / DAY); }
const fdate = x => { if (!x) return '—'; const [y, m, d] = x.split('-'); return d + '/' + m + '/' + y; };
const mask = n => !n ? '—' : S.showNum ? n : '•••• ' + n.slice(-4);
const WTYPES = [['Documento de identidad', 'DNI', '#1E3A8A'], ['Permiso de conducir', 'Conducir', '#0F766E'], ['Pasaporte', 'Pasaporte', '#7F1D1D'], ['Tarjeta sanitaria', 'Sanitaria', '#334155'], ['Otra tarjeta', 'Tarjeta', '#3F3F46']];
function idCard(w) {
  const dl = daysLeft(w);
  return '<span class="ty">' + esc(w.type) + '</span><span class="ph" aria-hidden="true"' + (w.thumb ? ' style="background-image:url(' + w.thumb + ');background-size:cover;background-position:center"' : '') + '></span>' + (dl < 90 ? '<span class="wn">' + (dl < 0 ? 'Caducado' : 'Caduca en ' + dl + ' días') + '</span>' : '') + '<span style="display:flex;flex-direction:column;gap:2px"><span class="nm">' + esc(w.name || 'Sin titular') + '</span><span class="nu">' + esc(mask(w.num)) + '</span><span style="font-size:12px;opacity:.85">' + (w.exp ? 'Válido hasta ' + fdate(w.exp) : 'Sin fecha de caducidad') + '</span></span>';
}
function vArchivos() {
  const ds = S.folder ? S.docs.filter(d => d.folder === S.folder) : S.docs;
  const soon = S.wallet.filter(w => daysLeft(w) < 90);
  const wallet = S.unlocked ? '<div class="wal">' + S.wallet.map(w => '<a class="idc" href="#tarjeta-' + w.id + '" style="background:' + w.bg + ';text-decoration:none">' + idCard(w) + '</a>').join('') + '<button class="idc add" data-act="addId">' + I('plus') + 'Añadir documento</button></div>' +
    (soon.length ? '<div class="banner" style="width:100%;margin-bottom:8px">' + I('cal') + '<span style="flex:1">' + soon.map(w => '<b>' + esc(w.short) + '</b> ' + (daysLeft(w) < 0 ? 'caducó' : 'caduca') + ' el ' + fdate(w.exp)).join(' · ') + '.</span></div>' : '')
    : '<div class="lockw">' + I('lock', 'width:34px;height:34px;color:var(--acc)') + '<b>Cartera protegida</b><span class="note" style="font-size:13px;max-width:36ch">Tu DNI, permiso de conducir, pasaporte y tarjetas, guardados solo en este dispositivo.</span><button class="btn p" data-act="unlock">' + (lockEnabled() ? 'Desbloquear con huella o Face ID' : 'Abrir cartera') + '</button></div>';
  return '<header class="top"><h1>Archivos</h1>' + (S.unlocked ? '<button class="ibtn" aria-label="Bloquear cartera" data-act="lock">' + I('lock') + '</button>' : '') + '</header><div class="wrap">' +
    '<section class="grp"><div class="sec"><h2>Mi cartera</h2></div>' + wallet + '</section>' +
    '<section class="grp"><h2 style="font-size:15px;color:var(--ink);margin-bottom:10px">Carpetas</h2><div class="ftiles">' + FOLDERS.map(f => { const n = S.docs.filter(d => d.folder === f[0]).length, on = S.folder === f[0]; return '<button class="tile" aria-pressed="' + on + '" style="min-height:92px;' + (on ? 'box-shadow:inset 0 0 0 2px var(--acc)' : '') + '" data-folder="' + (on ? '' : f[0]) + '"><span class="qi" style="background:var(--panel2)">' + I(f[1]) + '</span>' + f[0] + '<span class="note" style="font-weight:500">' + n + (n === 1 ? ' documento' : ' documentos') + '</span></button>'; }).join('') + '</div></section>' +
    '<section class="grp"><div class="sec"><h2>' + (S.folder ? esc(S.folder) : 'Todos los documentos') + '</h2>' + (S.folder ? '<button class="note" style="font-weight:600;color:var(--acc)" data-folder="">Ver todos</button>' : '') + '</div><div class="list grid">' + (ds.length ? ds.map(docRow).join('') : '<div class="empty">' + (S.folder ? 'Esta carpeta está vacía. Desde un documento, pulsa ⋯ y «Mover a carpeta».' : 'Aún no tienes documentos.') + '</div>') + '</div></section></div>';
}
function vCard(w) {
  const dl = daysLeft(w);
  const row = (k, v, copy) => '<div class="kv"><span><small>' + k + '</small><b>' + esc(v) + '</b></span>' + (copy ? '<button class="ibtn" aria-label="Copiar ' + k + '" data-copy="' + esc(copy) + '">' + I('copy', 'width:18px;height:18px') + '</button>' : '') + '</div>';
  const face = (key, lbl) => key ? '<div class="idc photo" data-blob="' + key + '"><span class="ty">' + lbl + '</span></div>' : '<div class="idc back" style="background:' + w.bg + '"><span class="ty">' + lbl + '</span><span class="note" style="color:#fff;opacity:.8">Sin foto. Pulsa «Editar» para añadirla.</span></div>';
  return '<div class="ed"><div class="edtop"><a class="ibtn" href="#archivos" aria-label="Volver">' + I('back') + '</a><div class="t"><b>' + esc(w.type) + '</b><span class="note">Guardado solo en este dispositivo</span></div><button class="ibtn" aria-label="' + (S.showNum ? 'Ocultar número' : 'Mostrar número') + '" data-act="shownum">' + I(S.showNum ? 'lock' : 'eye') + '</button><button class="ibtn" aria-label="Editar" data-card-edit="' + w.id + '">' + I('edit') + '</button></div>' +
    '<div class="wrap" style="padding-top:20px;padding-bottom:60px;display:flex;flex-direction:column;gap:12px;max-width:560px;margin:0 auto;width:100%">' +
    (w.front || w.back ? '<div class="flip ' + (S.flip ? 'b' : '') + '"><div class="in">' + face(w.front, 'Anverso') + face(w.back, 'Reverso') + '</div></div>' : '<div class="idc" style="background:' + w.bg + '">' + idCard(w) + '</div>') +
    '<div class="row" style="margin:4px 0 6px">' + (w.front || w.back ? '<button class="btn s" data-act="flip">' + I('rot', 'width:18px;height:18px') + (S.flip ? 'Ver anverso' : 'Ver reverso') + '</button>' : '') + (w.doc && docMeta(w.doc) ? '<button class="btn s" data-open="' + w.doc + '">' + I('img', 'width:18px;height:18px') + 'Ver escaneo</button>' : '') + '</div>' +
    (dl < 90 ? '<div class="banner" style="width:100%">' + I('cal') + '<span style="flex:1"><b>' + (dl < 0 ? 'Caducado.' : 'Caduca en ' + dl + ' días.') + '</b> Renuévalo con tiempo.</span></div>' : '') +
    row('Número', mask(w.num), w.num) + row('Titular', w.name || '—', w.name) + row('Válido hasta', fdate(w.exp), w.exp ? fdate(w.exp) : '') + (w.extra || []).filter(e => e[0] || e[1]).map(e => row(e[0], e[1], e[1])).join('') +
    '<div class="row" style="margin-top:6px"><button class="btn s" data-card-share="' + w.id + '">' + I('share', 'width:18px;height:18px') + 'Compartir foto</button><button class="btn s" style="color:var(--err)" data-card-del="' + w.id + '">' + I('trash', 'width:18px;height:18px') + 'Eliminar</button></div></div></div>';
}

/* ---------- herramientas y ajustes ---------- */
const TOOLS = [
  ['Editar', 'acc', [['Añadir texto', 'editar:text', 'text'], ['Añadir imagen', 'editar:img', 'img'], ['Editar texto del PDF', 'editar:edit', 'edit'], ['Clonar texto de una foto', 'editar:edit', 'photo'], ['Reconocer texto (OCR)', 'leer:ocr', 'scan']]],
  ['Firmar y rellenar', 'sig', [['Firmar un documento', 'rellenar:sig', 'sign'], ['Rellenar formulario', 'rellenar:fill', 'form'], ['Fecha de hoy', 'rellenar:date', 'cal'], ['Iniciales', 'rellenar:init', 'text']]],
  ['Anotar', 'ok', [['Resaltar', 'anotar:hl', 'hl'], ['Dibujar a mano', 'anotar:pen', 'pen']]],
  ['Escanear', 'acc', [['Documento', '#escanear:Documento', 'scan'], ['Carnet (2 caras)', '#escanear:Carnet', 'idc'], ['Libro (2 páginas)', '#escanear:Libro', 'book'], ['Pizarra', '#escanear:Pizarra', 'board']]],
  ['Páginas', 'ok', [['Organizar páginas', 'paginas:', 'pages'], ['Unir documentos', 'paginas:merge', 'merge']]],
  ['Convertir', 'n', [['Fotos a PDF', 'conv:img2pdf', 'pdfimg'], ['PDF a imagen', 'conv:pdf2img', 'img'], ['PDF a Word', 'conv:pdf2word', 'word'], ['Word a PDF', 'conv:word2pdf', 'word'], ['Comprimir', 'conv:compress', 'zip']]],
  ['Proteger', 'n', [['Contraseña', 'prot:password', 'lock'], ['Tachar datos', 'anotar:redact', 'redact']]]
];
function sigsBlock() {
  return '<section class="grp"><h2>Mis firmas</h2><div class="sigrow">' + S.sigs.map((u, i) => '<div class="sigc"><img src="' + u + '" alt="Firma ' + (i + 1) + '"><button class="ibtn" aria-label="Borrar firma ' + (i + 1) + '" data-delsig="' + i + '">' + I('trash', 'width:16px;height:16px') + '</button></div>').join('') +
    '<button class="tile" data-act="pad"><span class="qi" style="' + TC.sig + '">' + I('sign') + '</span>Dibujar firma</button><button class="tile" data-act="padphoto"><span class="qi" style="' + TC.sig + '">' + I('scan') + '</span>Firma desde foto</button></div>' + (S.sigs.length ? '' : '<p class="note" style="margin:8px 0 0">Crea tu firma una vez y la tendrás lista en cualquier documento.</p>') + '</section>';
}
function vHerr() { return '<header class="top"><h1>Herramientas</h1></header><div class="wrap">' + sigsBlock() + TOOLS.map(g => '<section class="grp"><h2>' + g[0] + '</h2><div class="tiles">' + g[2].map(t => '<button class="tile" data-tool="' + t[1] + '"' + (t[1] === 'soon' ? ' data-soon="' + esc(t[0]) + '"' : '') + '><span class="qi" style="' + TC[g[1]] + '">' + I(t[2]) + '</span>' + t[0] + (t[1] === 'soon' ? '<span class="note" style="font-weight:500">Próximamente</span>' : '') + '</button>').join('') + '</div></section>').join('') + '</div>'; }
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
function vAjustes() {
  const ios = /iphone|ipad/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return '<header class="top"><h1>Ajustes</h1></header><div class="wrap" style="display:flex;flex-direction:column;gap:22px;max-width:640px">' +
    '<section class="grp"><h2>Apariencia</h2><div class="seg">' + [['', 'Sistema'], ['light', 'Claro'], ['dark', 'Oscuro']].map(t => '<button aria-pressed="' + (S.theme === t[0]) + '" data-theme="' + t[0] + '">' + t[1] + '</button>').join('') + '</div></section>' +
    (!standalone ? '<section class="grp"><h2>Instalar en el móvil</h2>' + (installEvt ? '<button class="btn p" data-act="install">' + I('down') + 'Instalar docs by and</button>' : '<p class="note" style="margin:0">' + (ios ? 'En Safari, pulsa Compartir y luego «Añadir a pantalla de inicio».' : 'En el menú del navegador, elige «Instalar aplicación» o «Añadir a pantalla de inicio».') + '</p>') + '</section>' : '') +
    '<section class="grp"><h2>Cartera</h2>' + (lockAvailable() ? '<label class="kv" style="cursor:pointer"><span><small>Seguridad</small><b>Pedir huella o Face ID para abrir la cartera</b></span><input type="checkbox" id="lockchk" ' + (lockEnabled() ? 'checked' : '') + ' style="width:24px;height:24px;accent-color:var(--acc)"></label>' : '<p class="note" style="margin:0">Este navegador no permite usar la huella o Face ID.</p>') + '</section>' +
    '<section class="grp"><h2>Almacenamiento</h2><p class="note" id="usage" style="margin:0">Calculando…</p></section>' +
    '<section class="grp"><h2>Privacidad</h2><p style="margin:0;color:var(--ink2);max-width:60ch">Tus documentos se abren y se editan en tu dispositivo. No se suben a ningún servidor, no hay marcas de agua y no hay suscripción. Si borras los datos del navegador, se borran también tus documentos.</p></section>' +
    '<section class="grp"><h2>Acceso</h2><p class="note" style="margin:0 0 10px">' + (user ? 'Entraste con el código de <b>' + esc(user) + '</b>.' : 'Entraste con un código de invitación.') + '</p><button class="btn s" data-act="logout">' + I('out', 'width:18px;height:18px') + 'Cerrar sesión</button></section></div>';
}

/* ---------- editor ---------- */
const SUBS = {
  leer: [['search', 'Buscar', 'search'], ['copy', 'Copiar texto', 'copy'], ['ocr', 'Reconocer texto', 'scan'], ['share', 'Compartir', 'share']],
  editar: [['edit', 'Cambiar texto', 'edit'], ['text', 'Añadir texto', 'text'], ['img', 'Imagen', 'img']],
  anotar: [['hl', 'Resaltar', 'hl'], ['pen', 'Lápiz', 'pen'], ['redact', 'Tachar', 'redact'], ['clear', 'Quitar anotaciones', 'trash']],
  rellenar: [['fill', 'Campos', 'form'], ['sig', 'Mi firma', 'sign'], ['date', 'Fecha de hoy', 'cal'], ['init', 'Iniciales', 'text']],
  paginas: [['pages', 'Organizar páginas', 'pages']]
};
const HELP = { text: 'Toca en la página donde quieras escribir.', hl: 'Arrastra sobre la página para resaltar.', pen: 'Dibuja con el dedo o el ratón.', sig: 'Toca la página donde quieras la firma. Después puedes moverla y cambiar su tamaño.', date: 'Toca donde quieras poner la fecha de hoy.', init: 'Toca donde quieras poner tus iniciales.', imgp: 'Toca la página para colocar la imagen.', fill: 'Escribe en las casillas marcadas en amarillo.', edit: 'Toca una línea marcada para cambiarla. Escribimos con la misma letra del documento.', redact: 'Arrastra sobre lo que quieras tachar. Al exportar se borra de verdad.' };
const PLACING = ['text', 'hl', 'pen', 'sig', 'date', 'init', 'imgp'];
// Barra única del editor. «Más» enseña todo lo que hay en SUBS, agrupado.
const BAR = [['text', 'Texto', 'text'], ['edit', 'Editar texto', 'edit'], ['sig', 'Firmar', 'sign'], ['img', 'Imagen', 'img'], ['hl', 'Resaltar', 'hl'], ['pen', 'Lápiz', 'pen'], ['fill', 'Campos', 'form'], ['pages', 'Páginas', 'pages'], ['more', 'Más', 'grid']];
const GROUPS = { leer: 'Documento', editar: 'Editar', anotar: 'Anotar', rellenar: 'Rellenar y firmar', paginas: 'Páginas' };
const INKS = [['#0F2A6B', 'Azul tinta'], ['#17181C', 'Negro'], ['#C62B12', 'Rojo']];
const HLS = [['#FFD60A', 'Amarillo'], ['#7CE38B', 'Verde'], ['#FF9EC4', 'Rosa']];
S.pen = INKS[0][0]; S.hl = HLS[0][0]; S.selId = null;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const subInfo = k => { for (const g of Object.values(SUBS)) { const f = g.find(x => x[0] === k || (k === 'imgp' && x[0] === 'img')); if (f) return f; } return [k, k, 'edit']; };
const dots = (list, cur, attr) => '<span class="dots" role="group" aria-label="Color">' + list.map(c => '<button class="dot" data-ctx="' + attr + ':' + c[0] + '" aria-label="' + c[1] + '" aria-pressed="' + (cur === c[0]) + '" style="--c:' + c[0] + '"></button>').join('') + '</span>';
function dockHTML() {
  const d = S.d, n = S.selId ? findAnn(S.selId)[1] : null;
  const b = (a, l, ic, cls) => '<button data-ctx="' + a + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + I(ic) + '<span>' + l + '</span></button>';
  if (n) {
    return '<div class="ctx"><button class="ctx-x" data-ctx="done" aria-label="Terminar de editar este elemento">' + I('check') + '</button><div class="bar">' +
      (n.t === 'txt' ? b('smaller', 'Menor', 'minus') + b('bigger', 'Mayor', 'plus') + dots(INKS, n.c || INKS[0][0], 'color') : '') +
      (n.t === 'sig' || n.t === 'img' ? b('rot', 'Girar', 'rot') + b('crop', 'Recortar', 'crop') : '') +
      (n.t === 'hl' ? dots(HLS, n.c || HLS[0][0], 'color') : '') +
      b('dup', 'Duplicar', 'copy') + b('del', 'Eliminar', 'trash', 'dng') + '</div></div>';
  }
  if (S.tool && HELP[S.tool]) {
    const inf = subInfo(S.tool);
    return '<div class="ctx tool"><span class="qi" aria-hidden="true">' + I(inf[2]) + '</span><span class="th" role="status"><b>' + inf[1] + '</b><span class="note">' + HELP[S.tool] + '</span></span>' + (S.tool === 'pen' ? dots(INKS, S.pen, 'pen') : S.tool === 'hl' ? dots(HLS, S.hl, 'hlc') : '') + '<button class="btn p" data-ctx="tooldone">Listo</button></div>';
  }
  return '<div class="bar" role="toolbar" aria-label="Herramientas">' + BAR.filter(x => x[0] !== 'fill' || d.fields.length).map(x => '<button data-sub="' + x[0] + '">' + I(x[2]) + '<span>' + x[1] + '</span></button>').join('') + '</div>';
}
function renderDock() { const dk = document.querySelector('.dock.edk'); if (dk) dk.innerHTML = dockHTML(); }
function moreSheet() {
  sheet('<h2>Todas las herramientas</h2>' + Object.keys(SUBS).map(g => '<h3 class="mh">' + (GROUPS[g] || g) + '</h3><div class="mgrid">' + SUBS[g].map(x => '<button class="tile" data-sub="' + x[0] + '"><span class="qi" style="background:var(--panel2)">' + I(x[2]) + '</span>' + x[1] + '</button>').join('') + '</div>').join(''));
}
async function ctxAct(a) {
  if (a === 'tooldone') { S.tool = null; S.place = null; render(); return; }
  if (a.startsWith('pen:')) { S.pen = a.slice(4); renderDock(); return; }
  if (a.startsWith('hlc:')) { S.hl = a.slice(4); renderDock(); return; }
  const [p, n] = S.selId ? findAnn(S.selId) : []; if (!n) { S.selId = null; render(); return; }
  if (a === 'done') { S.selId = null; document.activeElement && document.activeElement.blur && document.activeElement.blur(); render(); return; }
  if (a === 'del') { snap(); p.ann = p.ann.filter(x => x !== n); S.selId = null; save(); render(); toast('Elemento quitado', 'ok', ['Deshacer', undo]); return; }
  const isPng = /^data:image\/png/.test(n.src || '');
  if (a === 'crop') {
    const r = await cropImage(n.src, { title: n.t === 'sig' ? 'Recortar firma' : 'Recortar imagen', png: isPng }); if (!r || !r.changed) return;
    snap(); n.src = r.canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', .9); n.w = clamp(n.w * r.canvas.width / r.srcW, 4, 100);
    save(); render(); return;
  }
  snap();
  if (a === 'smaller' || a === 'bigger') n.s = clamp((n.s || 1) * (a === 'bigger' ? 1.15 : 1 / 1.15), .5, 6);
  if (a.startsWith('color:')) n.c = a.slice(6);
  if (a === 'dup') { const c = { ...structuredClone(n), id: ++nid, x: Math.min(88, n.x + 3), y: Math.min(94, n.y + 3) }; p.ann.push(c); S.selId = c.id; }
  if (a === 'rot') { n.src = await rotateDataUrl(n.src, 90); const im = await loadImage(n.src); n.w = clamp(n.w * im.naturalWidth / im.naturalHeight, 4, 100); }
  save(); render();
}
// Acciones de una página desde el propio editor.
async function pageAct(a, i) {
  const d = S.d, p = d.pages[i]; if (!p) return;
  const fresh = () => { canvases.delete(p.id); thumbs.delete(p.id); };
  if (a === 'rot') { p.rot = (p.rot + 90) % 360; fresh(); save(); render(); return; }
  if (a === 'dup') { d.pages.splice(i + 1, 0, { ...structuredClone(p), id: db.uid() }); save(); render(); toast('Página duplicada', 'ok', ['Deshacer', () => { d.pages.splice(i + 1, 1); save(); render(); }]); return; }
  if (a === 'del') {
    if (d.pages.length < 2) { toast('Debe quedar al menos una página'); return; }
    confirmar('¿Eliminar la página ' + (i + 1) + '?', 'Se quitará de este documento, con lo que hayas añadido en ella.', 'Eliminar', () => { const bak = d.pages.slice(); d.pages.splice(i, 1); S.selId = null; save(); render(); toast('Página eliminada', 'ok', ['Deshacer', () => { d.pages = bak; save(); render(); }]); });
    return;
  }
  if (a === 'crop') {
    if (p.type !== 'img') { toast('Por ahora solo se pueden recortar fotos y escaneos.'); return; }
    const r = await cropImage(await blobUrl(p.blob), { title: 'Recortar página ' + (i + 1), rotate: false }); if (!r || !r.changed) return;
    const busy = toastBusy('Recortando…');
    try {
      const bak = { blob: p.blob, h: p.h, ann: JSON.stringify(p.ann || []), orig: p.orig };
      const key = await db.putBlob(await canvasToBlob(r.canvas, 'image/jpeg', .9)), q = r.rect;
      if (!p.orig) p.orig = p.blob; p.blob = key; p.h = Math.round(p.w * r.canvas.height / r.canvas.width);
      (p.ann || []).forEach(n => {
        if (n.t === 'pen') { n.pts = n.pts.map(t => [(t[0] - q.x * 100) / q.w, (t[1] - q.y * 100) / q.h]); return; }
        n.x = (n.x - q.x * 100) / q.w; n.y = (n.y - q.y * 100) / q.h;
        if (n.w) n.w /= q.w; if (n.t === 'hl') n.h /= q.h; if (n.t === 'txt') n.s = (n.s || 1) / q.w;
      });
      fresh(); if (i === 0) await makeThumb(d); save(); render();
      toast('Página recortada', 'ok', ['Deshacer', async () => { p.blob = bak.blob; p.h = bak.h; p.ann = JSON.parse(bak.ann); p.orig = bak.orig; fresh(); if (i === 0) await makeThumb(d); save(); render(); }]);
    } catch (e) { console.error(e); toast('No se pudo recortar la página', 'warn'); } finally { busy(); }
    return;
  }
  if (a === 'more') {
    sheet('<h2>Página ' + (i + 1) + '</h2><div class="list">' +
      '<button class="doc" data-pact="rot:' + i + '">' + I('rot') + '<span style="flex:1"><b>Girar</b></span></button>' +
      (p.type === 'img' ? '<button class="doc" data-pact="crop:' + i + '">' + I('crop') + '<span style="flex:1"><b>Recortar</b></span></button>' : '') +
      '<button class="doc" data-pact="dup:' + i + '">' + I('copy') + '<span style="flex:1"><b>Duplicar</b></span></button>' +
      '<button class="doc" data-sub="pages">' + I('pages') + '<span style="flex:1"><b>Organizar páginas</b><span class="note">Mover, unir y añadir páginas</span></span></button>' +
      '<button class="doc" data-pact="del:' + i + '" style="color:var(--err)">' + I('trash') + '<span style="flex:1"><b>Eliminar página</b></span></button></div>');
  }
}
const count = d => d.pages.reduce((n, p) => n + (p.ann || []).length, 0);

function pageBox(p, i) {
  const odd = p.rot % 180 !== 0, a = p.w / p.h;
  const wrap = 'aspect-ratio:' + (odd ? p.h + '/' + p.w : p.w + '/' + p.h);
  const pst = 'width:' + (odd ? 100 * a : 100) + '%;aspect-ratio:' + p.w + '/' + p.h + ';transform:translate(-50%,-50%) rotate(' + p.rot + 'deg)';
  const flds = (p.type === 'pdf' && p.file === S.d.file ? S.d.fields.filter(f => f.page === p.n) : []);
  return '<div class="pwrap" style="' + wrap + '"><div class="page" data-p="' + i + '" style="' + pst + '"><div class="pbg" data-pid="' + p.id + '"></div>' +
    (flds.length ? '<div class="fields">' + flds.map(f => fieldHTML(f, a)).join('') + '</div>' : '') +
    FX.pageLayers(p, i) + '<div class="ov" style="pointer-events:' + (PLACING.includes(S.tool) ? 'auto;cursor:crosshair;touch-action:none' : 'none') + '"><canvas class="pen"></canvas>' + (p.ann || []).map(annHTML).join('') + '</div></div><div class="pfoot"><span class="pnum">' + (i + 1) + ' de ' + S.d.pages.length + '</span><span class="pacts"><button data-pact="rot:' + i + '" aria-label="Girar la página ' + (i + 1) + '">' + I('rot') + '</button>' + (p.type === 'img' ? '<button data-pact="crop:' + i + '" aria-label="Recortar la página ' + (i + 1) + '">' + I('crop') + '</button>' : '') + '<button data-pact="more:' + i + '" aria-label="Más acciones de la página ' + (i + 1) + '">' + I('more') + '</button></span></div></div>';
}
function fieldHTML(f, a) {
  const v = S.d.values[f.name] ?? f.value;
  const st = 'left:' + f.x + '%;top:' + f.y + '%;width:' + f.w + '%;height:' + f.h + '%;font-size:min(2.4cqw,' + (f.h * .62 / a).toFixed(2) + 'cqw)';
  if (f.type === 'check') return '<label class="fld-c" style="' + st + '"><input type="checkbox" data-field="' + esc(f.name) + '" ' + (v ? 'checked' : '') + ' aria-label="' + esc(f.name) + '"></label>';
  return f.multi ? '<textarea class="fld-t" style="' + st + '" data-field="' + esc(f.name) + '" aria-label="' + esc(f.name) + '">' + esc(v) + '</textarea>' : '<input class="fld-t" style="' + st + '" data-field="' + esc(f.name) + '" value="' + esc(v) + '" aria-label="' + esc(f.name) + '">';
}
function annHTML(n) {
  const st = 'left:' + n.x + '%;top:' + n.y + '%;';
  const del = '', sel = n.id === S.selId ? ' sel' : '';
  const rz = '<span class="rz" role="slider" aria-label="Cambiar tamaño" tabindex="0"></span>';
  if (n.t === 'txt') return '<div class="an txtw' + sel + '" data-id="' + n.id + '" tabindex="-1" style="' + st + '--s:' + (n.s || 1) + '"><span class="tx' + (n.f === 'hand' ? ' hand' : '') + '"' + (n.c ? ' style="color:' + n.c + '"' : '') + ' contenteditable="true" spellcheck="false">' + esc(n.v) + '</span>' + del + rz + '</div>';
  if (n.t === 'hl') return '<div class="an hl' + sel + '" data-id="' + n.id + '" tabindex="0" style="' + st + 'width:' + n.w + '%;height:' + n.h + '%' + (n.c ? ';--hc:' + n.c : '') + '">' + del + rz + '</div>';
  if (n.t === 'sig' || n.t === 'img') return '<div class="an sigp' + sel + '" data-id="' + n.id + '" tabindex="0" style="' + st + 'width:' + n.w + '%"><img src="' + n.src + '" alt="' + (n.t === 'sig' ? 'Firma' : 'Imagen') + '" draggable="false">' + del + rz + '</div>';
  return '';
}
function vEditor(d) {
  const nf = d.fields.length, filled = d.fields.filter(f => (d.values[f.name] ?? f.value)).length;
  return '<div class="ed"><div class="edtop"><a class="ibtn" href="#inicio" aria-label="Volver">' + I('back') + '</a><div class="t"><b>' + esc(d.name) + '</b><span class="note">' + pagesLbl(d.pages.length) + '</span></div>' +
    '<button class="ibtn" aria-label="Deshacer" data-act="undo" ' + (S.undo.length ? '' : 'disabled') + '>' + I('undo') + '</button><button class="ibtn" aria-label="Más opciones del documento" data-act="docmenu">' + I('more') + '</button><button class="btn p" style="height:44px" data-act="export">Exportar</button></div>' +
    '<div class="dock edk">' + dockHTML() + '</div>' +
    '<div class="stage">' + (nf && filled < nf && S.tool !== 'fill' ? '<div class="banner"><span style="flex:1"><b>Este PDF tiene ' + nf + (nf === 1 ? ' campo' : ' campos') + ' para rellenar.</b> ' + (filled ? 'Llevas ' + filled + '.' : '¿Empezamos?') + '</span><button class="btn" style="height:40px;background:var(--sig);color:#17181C" data-tab="rellenar">Rellenar</button></div>' : '') +
    d.pages.map(pageBox).join('') + '</div>' +
    '<aside class="props"><h2 style="margin:0;font-size:16px">Documento</h2><p class="note" style="margin:0;font-size:13px">' + (HELP[S.tool] || 'Elige una herramienta a la izquierda.') + '</p>' +
    (nf ? '<div style="padding:14px;border-radius:14px;background:var(--sig-soft)"><span style="font-size:12px;font-weight:600;color:var(--sig-ink)">Formulario</span><div style="font:700 20px Gabarito,sans-serif">' + filled + ' de ' + nf + ' campos</div></div>' : '') +
    '<h2 style="margin:8px 0 0;font-size:14px">Mis firmas</h2>' + (S.sigs.length ? S.sigs.map((s, i) => '<button style="background:#fff;border:1.5px solid ' + (s === S.place ? 'var(--sig)' : 'var(--line)') + ';border-radius:12px;padding:6px" data-usesig="' + i + '" aria-label="Usar firma ' + (i + 1) + '"><img src="' + s + '" alt="" style="width:100%;height:56px;object-fit:contain"></button>').join('') : '<p class="note" style="margin:0">Aún no tienes firmas.</p>') +
    '<button class="btn sg" data-act="pad">' + I('sign') + 'Nueva firma</button><p class="note" style="margin:0">' + count(d) + ' elementos añadidos</p></aside></div>';
}

// Lienzos de páginas ya pintadas, para no repintar el PDF en cada cambio.
const canvases = new Map();
let io;
function mountPages() {
  io && io.disconnect();
  io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); paintPage(e.target); } }), { rootMargin: '600px 0px' });
  document.querySelectorAll('.pbg[data-pid]').forEach(el => {
    const c = canvases.get(el.dataset.pid);
    if (c && Math.abs(c._w - el.parentElement.offsetWidth) < 40) el.append(c.el);
    else io.observe(el);
  });
}
async function paintPage(el) {
  const p = S.d && S.d.pages.find(q => q.id === el.dataset.pid); if (!p) return;
  const w = el.parentElement.offsetWidth;
  try {
    let node;
    if (p.type === 'pdf') { node = document.createElement('canvas'); el.classList.add('loading'); await (await PDF()).renderPdfPage(p.file, p.n, node, w); }
    else if (p.type === 'img') { node = new Image(); node.alt = ''; node.draggable = false; node.src = await blobUrl(p.blob); }
    else { node = document.createElement('span'); }
    el.classList.remove('loading');
    canvases.set(p.id, { el: node, _w: w });
    if (el.isConnected) { el.innerHTML = ''; el.append(node); }
  } catch (e) {
    console.error(e); el.classList.remove('loading');
    el.innerHTML = '<span class="perr">' + I('warn') + 'No se pudo mostrar esta página</span>';
  }
}

function drawPens() {
  document.querySelectorAll('.page[data-p]').forEach(pg => {
    const p = S.d.pages[+pg.dataset.p], cv = pg.querySelector('canvas.pen'); if (!cv) return;
    const W = pg.offsetWidth, H = pg.offsetHeight, k = 2; cv.width = W * k; cv.height = H * k;
    const c = cv.getContext('2d'); c.scale(k, k); c.lineCap = 'round'; c.lineJoin = 'round';
    (p.ann || []).filter(n => n.t === 'pen').forEach(n => { c.strokeStyle = n.c || PEN_COLOR; c.lineWidth = PEN_K * W; c.beginPath(); n.pts.forEach((q, i) => { const x = q[0] / 100 * W, y = q[1] / 100 * H; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); });
  });
}
// Punto del puntero en % de la página, deshaciendo el giro.
function pt(e, pg) {
  const r = pg.getBoundingClientRect(), rot = (S.d.pages[+pg.dataset.p] || {}).rot || 0;
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), a = -rot * Math.PI / 180;
  const ux = dx * Math.cos(a) - dy * Math.sin(a), uy = dx * Math.sin(a) + dy * Math.cos(a);
  const w = pg.offsetWidth, h = pg.offsetHeight;
  return [Math.max(0, Math.min(100, (ux + w / 2) / w * 100)), Math.max(0, Math.min(100, (uy + h / 2) / h * 100))];
}
function snap() { S.undo.push(JSON.stringify(S.d.pages.map(p => p.ann || []))); if (S.undo.length > 50) S.undo.shift(); }
let nid = Date.now();
function addAnn(pi, n) { snap(); n.id = ++nid; (S.d.pages[pi].ann = S.d.pages[pi].ann || []).push(n); save(); return n; }
const findAnn = id => { for (const p of S.d.pages) { const n = (p.ann || []).find(a => a.id === id); if (n) return [p, n]; } return []; };

function bindEditor() {
  mountPages(); drawPens(); FX.mount();
  const d = S.d;
  document.querySelectorAll('[data-field]').forEach(inp => {
    const set = () => { d.values[inp.dataset.field] = inp.type === 'checkbox' ? inp.checked : inp.value; if (d.tag === 'formulario' || d.tag === 'pdf') d.tag = 'formulario'; save(); };
    inp.addEventListener('input', set); inp.addEventListener('change', set);
  });
  document.querySelectorAll('.page[data-p]').forEach(pg => {
    const pi = +pg.dataset.p, ov = pg.querySelector('.ov');
    let drawing = null;
    // Colocar con un toque (en «click» para que el teclado se abra en iPhone).
    ov.addEventListener('click', e => {
      if (e.target.closest('.an')) return;
      const p = pt(e, pg);
      if (S.tool === 'text' || S.tool === 'date' || S.tool === 'init') {
        const v = S.tool === 'date' ? new Date().toLocaleDateString('es-ES') : S.tool === 'init' ? initials() : '';
        const n = addAnn(pi, { t: 'txt', x: p[0], y: p[1] - 1.5, v, f: S.tool === 'init' ? 'hand' : '' });
        S.tool = null; S.selId = n.id;
        render(); const el = document.querySelector('[data-id="' + n.id + '"] .tx'); if (el && !v) el.focus();
        return;
      }
      if ((S.tool === 'sig' || S.tool === 'imgp') && S.place) {
        const w = S.tool === 'sig' ? 28 : 36;
        const n = addAnn(pi, { t: S.tool === 'sig' ? 'sig' : 'img', x: clamp(p[0] - w / 2, 0, 100 - w), y: Math.max(0, p[1] - 4), w, src: S.place });
        if (S.tool === 'sig') { d.tag = 'firmado'; stamp('Firmado'); }
        S.tool = null; S.place = null; S.selId = n.id; save(); render();
      }
    });
    ov.addEventListener('pointerdown', e => {
      if (e.target.closest('.an')) return;
      const p = pt(e, pg);
      if (S.tool === 'hl') { drawing = { t: 'hl', s: p, el: document.createElement('div') }; drawing.el.className = 'an hl'; drawing.el.style.setProperty('--hc', S.hl); ov.append(drawing.el); }
      if (S.tool === 'pen') drawing = { t: 'pen', pts: [p] };
      if (drawing) ov.setPointerCapture(e.pointerId);
    });
    ov.addEventListener('pointermove', e => {
      if (!drawing) return; const p = pt(e, pg);
      if (drawing.t === 'hl') { const x = Math.min(p[0], drawing.s[0]), y = Math.min(p[1], drawing.s[1]); drawing.r = [x, y, Math.abs(p[0] - drawing.s[0]), Math.abs(p[1] - drawing.s[1])]; Object.assign(drawing.el.style, { left: x + '%', top: y + '%', width: drawing.r[2] + '%', height: drawing.r[3] + '%' }); }
      else { drawing.pts.push(p.map(v => Math.round(v * 100) / 100)); const cv = pg.querySelector('canvas.pen'), c = cv.getContext('2d'), W = pg.offsetWidth, H = pg.offsetHeight, a = drawing.pts[drawing.pts.length - 2]; c.strokeStyle = S.pen; c.lineWidth = PEN_K * W; c.lineCap = 'round'; c.beginPath(); c.moveTo(a[0] / 100 * W, a[1] / 100 * H); c.lineTo(p[0] / 100 * W, p[1] / 100 * H); c.stroke(); }
    });
    const up = () => {
      if (!drawing) return;
      if (drawing.t === 'hl' && drawing.r && drawing.r[2] > 1) addAnn(pi, { t: 'hl', x: drawing.r[0], y: drawing.r[1], w: drawing.r[2], h: Math.max(drawing.r[3], 1.6), c: S.hl });
      if (drawing.t === 'pen' && drawing.pts.length > 1) addAnn(pi, { t: 'pen', pts: drawing.pts, c: S.pen });
      drawing = null; render();
    };
    ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
    pg.addEventListener('pointerdown', e => { if (e.target.closest('.an')) return; document.querySelectorAll('.an.sel').forEach(x => x.classList.remove('sel')); if (S.selId) { S.selId = null; renderDock(); } });
  });
  document.querySelectorAll('.an').forEach(el => {
    const id = +el.dataset.id, [, n] = findAnn(id); if (!n) return;
    const pg = el.closest('.page'), tx = el.querySelector('.tx');
    if (tx) {
      tx.addEventListener('input', () => { n.v = tx.innerText; save(); });
      tx.addEventListener('focus', () => { if (S.selId !== id) { S.selId = id; document.querySelectorAll('.an.sel').forEach(x => x !== el && x.classList.remove('sel')); el.classList.add('sel'); renderDock(); } });
      tx.addEventListener('blur', () => { if (!tx.innerText.trim()) { const [p] = findAnn(id); if (!p) return; p.ann = p.ann.filter(a => a.id !== id); if (S.selId === id) S.selId = null; save(); render(); } });
    }
    const rzEl = el.querySelector('.rz');
    const apply = () => { if (n.t === 'txt') el.style.setProperty('--s', n.s); else { el.style.width = n.w + '%'; if (n.t === 'hl') el.style.height = n.h + '%'; } };
    rzEl.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault(); snap(); rzEl.setPointerCapture(e.pointerId); const s0 = pt(e, pg), w0 = n.w, h0 = n.h, k0 = n.s || 1; el.classList.add('sel'); if (S.selId !== id) { S.selId = id; renderDock(); }
      const mv = ev => { const p = pt(ev, pg), dx = p[0] - s0[0], dy = p[1] - s0[1]; if (n.t === 'txt') n.s = Math.max(.5, Math.min(5, k0 + dx / 12)); else if (n.t === 'hl') { n.w = Math.max(2, w0 + dx); n.h = Math.max(1, h0 + dy); } else n.w = Math.max(6, Math.min(95, w0 + dx)); apply(); };
      const upr = () => { rzEl.removeEventListener('pointermove', mv); rzEl.removeEventListener('pointerup', upr); save(); };
      rzEl.addEventListener('pointermove', mv); rzEl.addEventListener('pointerup', upr);
    });
    rzEl.addEventListener('keydown', e => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!k) return; e.preventDefault(); snap(); if (n.t === 'txt') n.s = Math.max(.5, Math.min(5, (n.s || 1) + k * .1)); else { n.w = Math.max(4, n.w + k * 2); if (n.t === 'hl') n.h = Math.max(1, n.h + k); } apply(); save(); });
    el.addEventListener('pointerdown', e => {
      if (e.target.closest('.x') || e.target.closest('.rz')) return; if (tx && document.activeElement === tx) return;
      document.querySelectorAll('.an.sel').forEach(x => x !== el && x.classList.remove('sel')); el.classList.add('sel');
      if (S.selId !== id) { S.selId = id; renderDock(); }
      const s = pt(e, pg), o = [n.x, n.y]; let moved = false; el.setPointerCapture(e.pointerId);
      const mv = ev => { const p = pt(ev, pg); if (!moved && Math.hypot(p[0] - s[0], p[1] - s[1]) < 1) return; if (!moved) { snap(); moved = true; } n.x = o[0] + p[0] - s[0]; n.y = o[1] + p[1] - s[1]; el.style.left = n.x + '%'; el.style.top = n.y + '%'; };
      const upm = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', upm); if (moved) save(); else if (tx) tx.focus(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', upm); e.preventDefault();
    });
  });
}
function initials() { const src = user || 'Yo'; return src.split(/\s+/).map(w => w[0] ? w[0].toUpperCase() + '.' : '').join(' '); }

/* ---------- organizar páginas ---------- */
function vPaginas(d) {
  const n = S.sel.size, all = n === d.pages.length;
  return '<div class="ed"><div class="edtop"><a class="ibtn" href="#doc-' + d.id + '" aria-label="Volver">' + I('back') + '</a><div class="t"><b>Organizar páginas</b><span class="note">' + (n ? n + (n === 1 ? ' seleccionada' : ' seleccionadas') : 'Mantén pulsada una página para moverla') + '</span></div><a class="btn p" style="height:44px" href="#doc-' + d.id + '" data-act="pagesdone">Listo</a></div>' +
    '<div class="wrap" style="padding-top:14px;padding-bottom:150px;width:100%;max-width:1100px"><div class="subs" style="margin-bottom:18px">' +
    [['all', all ? 'Quitar selección' : 'Seleccionar todo', 'checks'], ['blank', 'Página en blanco', 'plus'], ['merge', 'Unir archivo', 'merge']].map(b => '<button data-pg="' + b[0] + '">' + I(b[2], 'width:18px;height:18px') + b[1] + '</button>').join('') + '</div>' +
    '<div class="pgrid" id="pgrid">' + d.pages.map((p, i) => '<button class="pg" data-i="' + i + '" aria-selected="' + S.sel.has(i) + '"><span class="card pthumb" data-tp="' + p.id + '" style="aspect-ratio:' + p.w + '/' + p.h + ';transform:rotate(' + p.rot + 'deg)"></span><span><b>' + (i + 1) + '</b>' + (p.type === 'blank' ? ' · en blanco' : '') + ((p.ann || []).length ? ' · ' + p.ann.length + ' añadidos' : '') + '</span></button>').join('') + '</div>' +
    '<button data-pg="merge" class="dropzone">' + I('plus', 'color:var(--acc)') + 'Pulsa para unir otro PDF o fotos como páginas nuevas</button></div>' +
    (n ? '<div class="dock"><div class="bar">' + [['rot', 'Girar', 'rot'], ['dup', 'Duplicar', 'copy'], ['del', 'Eliminar', 'trash']].map(b => '<button data-pg="' + b[0] + '"' + (b[0] === 'del' ? ' class="dng"' : '') + '>' + I(b[2]) + '<span>' + b[1] + '</span></button>').join('') + '</div></div>' : '') + '</div>';
}
const thumbs = new Map();
async function paintThumbs() {
  for (const el of document.querySelectorAll('[data-tp]')) {
    const p = S.d.pages.find(q => q.id === el.dataset.tp); if (!p) continue;
    if (thumbs.has(p.id)) { el.innerHTML = '<img src="' + thumbs.get(p.id) + '" alt="" draggable="false">'; continue; }
    try {
      let src = '';
      if (p.type === 'pdf') { const c = document.createElement('canvas'); await (await PDF()).renderPdfPage(p.file, p.n, c, 160); src = c.toDataURL('image/jpeg', .75); }
      else if (p.type === 'img') src = await blobUrl(p.blob);
      if (src) { thumbs.set(p.id, src); if (el.isConnected) el.innerHTML = '<img src="' + src + '" alt="" draggable="false">'; }
    } catch (e) { console.warn(e); }
  }
}
let pgNoClick = false;
function bindPages(d) {
  paintThumbs();
  const g = $('#pgrid'); if (!g) return; let st = null;
  const place = () => { st.gh.style.transform = 'translate(' + (st.x - st.dx) + 'px,' + (st.y - st.dy) + 'px) rotate(-2.5deg) scale(1.06)'; };
  const swap = () => {
    const s = st; if (!s || !s.on || s.lock) return; const t = document.elementFromPoint(s.x, s.y), o = t && t.closest && t.closest('#pgrid .pg'); if (!o || o === s.el) return;
    const els = [...g.children], first = new Map(els.map(e => [e, e.getBoundingClientRect()])), a = els.indexOf(s.el), b = els.indexOf(o);
    g.insertBefore(s.el, a < b ? o.nextSibling : o); s.lock = true; setTimeout(() => { s.lock = false; }, 230);
    els.forEach(e => { if (e === s.el) return; const f = first.get(e), l = e.getBoundingClientRect(), x = f.left - l.left, y = f.top - l.top; if (!x && !y) return; e.style.transition = 'none'; e.style.transform = 'translate(' + x + 'px,' + y + 'px)'; requestAnimationFrame(() => requestAnimationFrame(() => { e.style.transition = 'transform .22s var(--e)'; e.style.transform = ''; })); });
  };
  const auto = () => { const s = st; if (!s || !s.on) return; const m = 90, v = s.y < m ? -(m - s.y) / 6 : s.y > innerHeight - m ? (s.y - (innerHeight - m)) / 6 : 0; if (v) { window.scrollBy(0, v); swap(); } s.raf = requestAnimationFrame(auto); };
  const lift = () => {
    const s = st; if (!s || s.on) return; s.on = true; const r = s.el.getBoundingClientRect(); s.dx = s.x - r.left; s.dy = s.y - r.top;
    const gh = s.el.cloneNode(true); gh.className = 'pg ghost'; gh.setAttribute('aria-hidden', 'true'); gh.style.cssText = 'position:fixed;left:0;top:0;width:' + r.width + 'px;margin:0;z-index:90;pointer-events:none;transition:none;animation:none'; document.body.append(gh); s.gh = gh; s.el.classList.add('drag'); place();
    try { navigator.vibrate && navigator.vibrate(12); } catch { } s.raf = requestAnimationFrame(auto);
  };
  const end = cancel => {
    const s = st; if (!s) return; clearTimeout(s.t); st = null; document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cn);
    if (!s.on) return; cancelAnimationFrame(s.raf); s.gh.remove(); pgNoClick = true; setTimeout(() => { pgNoClick = false; }, 350);
    const order = [...g.children].map(e => +e.dataset.i), to = order.indexOf(s.i);
    if (!cancel && to !== s.i) { d.pages = order.map(i => s.bak[i]); S.sel = new Set(); save(); toast('Página ' + (s.i + 1) + ' movida a la posición ' + (to + 1), 'ok', ['Deshacer', () => { d.pages = s.bak; save(); render(); }]); }
    render();
  };
  const mv = e => { const s = st; if (!s) return; s.x = e.clientX; s.y = e.clientY; if (!s.on) { if (Math.hypot(s.x - s.x0, s.y - s.y0) < 8) return; if (s.touch) { end(true); return; } lift(); } place(); swap(); };
  const up = () => end(false), cn = () => end(true);
  g.addEventListener('pointerdown', e => {
    const el = e.target.closest('.pg'); if (!el || e.button > 0 || st) return;
    st = { el, i: +el.dataset.i, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', bak: d.pages.slice() }; st.t = setTimeout(lift, st.touch ? 260 : 400);
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', cn);
  });
  g.addEventListener('touchmove', e => { if (st && st.on) e.preventDefault(); }, { passive: false });
  g.addEventListener('contextmenu', e => e.preventDefault()); g.addEventListener('dragstart', e => e.preventDefault());
  g.addEventListener('click', e => { const el = e.target.closest('.pg'); if (!el || pgNoClick) return; const i = +el.dataset.i; S.sel.has(i) ? S.sel.delete(i) : S.sel.add(i); render(); });
}
function pgAct(a) {
  const d = S.d, idx = [...S.sel].sort((x, y) => x - y);
  if (a === 'all') { S.sel = S.sel.size === d.pages.length ? new Set() : new Set(d.pages.map((_, i) => i)); render(); return; }
  if (a === 'rot') { idx.forEach(i => { d.pages[i].rot = (d.pages[i].rot + 90) % 360; canvases.delete(d.pages[i].id); }); }
  if (a === 'dup') { idx.slice().reverse().forEach(i => d.pages.splice(i + 1, 0, { ...structuredClone(d.pages[i]), id: db.uid() })); S.sel = new Set(); }
  if (a === 'del') {
    if (idx.length >= d.pages.length) { toast('Debe quedar al menos una página'); return; }
    confirmar(idx.length > 1 ? '¿Eliminar ' + idx.length + ' páginas?' : '¿Eliminar la página ' + (idx[0] + 1) + '?', 'Se quitarán de este documento, con lo que hayas añadido en ' + (idx.length > 1 ? 'ellas' : 'ella') + '.', 'Eliminar', () => {
      const bak = d.pages.slice(), sel = new Set(idx); d.pages = d.pages.filter((_, i) => !sel.has(i)); S.sel = new Set(); save(); render();
      toast(idx.length + (idx.length > 1 ? ' páginas eliminadas' : ' página eliminada'), 'ok', ['Deshacer', () => { d.pages = bak; save(); render(); }]);
    }); return;
  }
  if (a === 'blank') { const l = d.pages[d.pages.length - 1] || { w: 595, h: 842 }; d.pages.push({ id: db.uid(), type: 'blank', w: l.w, h: l.h, rot: 0, ann: [] }); }
  if (a === 'merge') { pick('merge'); return; }
  save(); render();
}

/* ---------- escáner ---------- */
const SMODES = { Documento: 'Encuadra el papel. Lo enderezamos al disparar.', Carnet: 'Anverso y reverso. Se guarda como tarjeta en Mi cartera.', Libro: 'Abre el libro: separamos las dos páginas.', Pizarra: 'Quitamos reflejos y subimos el contraste.' };
const SICON = { Documento: 'scan', Carnet: 'idc', Libro: 'book', Pizarra: 'board' };
const STYPES = [['Documento de identidad', 'wallet'], ['Permiso de conducir', 'wallet'], ['Pasaporte', 'wallet'], ['Tarjeta sanitaria', 'wallet'], ['Factura', 'Facturas'], ['Contrato', 'Contratos'], ['Recibo', 'Recibos'], ['Trabajo', 'Trabajo'], ['Salud', 'Salud'], ['Otro', 'Personal']];
const FULLC = () => [[0, 0], [100, 0], [100, 100], [0, 100]];
const scFilter = m => m === 'Pizarra' ? 'sombras' : 'mejorado';
function newScan(mode) { scDrop(S.sc); return { view: 'cam', mode: mode || 'Documento', pages: [], idx: 0, retake: null, type: null, name: '', tmp: null }; }
function scDrop(sc) { if (sc) sc.pages.forEach(p => URL.revokeObjectURL(p.url)); }
function scLeave() { scDrop(S.sc); S.sc = null; stopCam(); location.hash = S.scFrom && S.scFrom !== 'escanear' ? S.scFrom : 'inicio'; }
// Página escaneada = foto original + esquinas + giro + filtro. Se puede rehacer en cualquier momento.
async function scRender(p, max = 2200) { const im = await loadImage(p.url); const cv = rotateCanvas(warp(im, p.corners, max), p.rot); applyFilter(cv, p.filter); return cv; }
async function scThumb(p) { const cv = await scRender(p, 360); p.thumb = cv.toDataURL('image/jpeg', .72); }
const copyCanvas = (c, w) => { const k = w ? w / c.width : 1, o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o; };
async function scAddCanvas(cv) {
  const c = S.sc; if (!c) return;
  let parts = [cv], full = false;
  if (c.mode === 'Libro') {
    const a = autoCorners(cv), w = a ? warp(cv, a) : cv, hw = Math.floor(w.width / 2);
    parts = [0, hw].map(x => { const p = document.createElement('canvas'); p.width = hw; p.height = w.height; p.getContext('2d').drawImage(w, x, 0, hw, w.height, 0, 0, hw, w.height); return p; }); full = true;
  }
  for (const part of parts) {
    const blob = await canvasToBlob(part, 'image/jpeg', .9);
    const p = { blob, url: URL.createObjectURL(blob), auto: full ? null : autoCorners(part), filter: scFilter(c.mode), rot: 0 };
    p.corners = (p.auto || FULLC()).map(q => q.slice());
    await scThumb(p);
    if (c.retake != null && c.pages[c.retake]) { URL.revokeObjectURL(c.pages[c.retake].url); c.pages[c.retake] = p; c.idx = c.retake; c.retake = null; c.view = 'page'; }
    else c.pages.push(p);
  }
}
async function scAddFiles(files) {
  const c = S.sc; if (!c || !files.length) return;
  const busy = toastBusy(files.length > 1 ? 'Preparando ' + files.length + ' fotos…' : 'Preparando la foto…');
  try {
    for (const f of files) {
      const url = URL.createObjectURL(f);
      try { const im = await loadImage(url), k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); await scAddCanvas(cv); }
      finally { URL.revokeObjectURL(url); }
    }
    if (c.view === 'cam') c.view = 'rev';
    render();
  } catch (e) { console.error(e); toast('No se pudo leer la imagen. Prueba con otra foto.', 'warn'); } finally { busy(); }
}
scanIn.addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; scAddFiles(fs); });
galIn.addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; scAddFiles(fs); });

/* cámara en directo */
let camT = null, camBusy = false, camPoly = null;
function stopCam() { clearTimeout(camT); camT = null; stopCamera(); }
function vCam() {
  return '<div class="cam" id="cam"><video id="camv" playsinline muted autoplay></video><svg class="cam-ov" aria-hidden="true"><polygon id="campoly" points=""/></svg><div class="cam-flash" id="camflash"></div>' +
    '<div class="cam-top"><button class="cam-b" data-act="sclose" aria-label="Cerrar el escáner">' + I('x') + '</button><span class="cam-hint" id="camhint" role="status"></span><button class="cam-b" id="camtorch" data-act="storch" aria-label="Linterna" aria-pressed="false" hidden>' + I('bolt') + '</button></div>' +
    '<div class="cam-err" id="camerr" hidden></div>' +
    '<div class="cam-bot"><div class="cam-modes" role="group" aria-label="Modo de escaneo">' + Object.keys(SMODES).map(m => '<button data-smode="' + m + '" aria-pressed="false">' + I(SICON[m], 'width:16px;height:16px') + m + '</button>').join('') + '</div>' +
    '<div class="cam-row"><label for="galIn" class="cam-side" tabindex="0">' + I('img') + '<span>Galería</span></label><button class="shutter" data-act="sshoot" aria-label="Hacer foto"><i></i></button><button class="cam-side pile" id="campile" data-act="srev" disabled><span class="pt" id="campt">' + I('pages') + '</span><span id="campl">Revisar</span></button></div></div></div>';
}
function camUI() {
  const c = S.sc; if (!c || !$('#cam')) return;
  document.querySelectorAll('.cam-modes [data-smode]').forEach(b => { const on = b.dataset.smode === c.mode; b.setAttribute('aria-pressed', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  $('#camhint').textContent = c.retake != null ? 'Repite la página ' + (c.retake + 1) : c.mode === 'Carnet' ? (c.pages.length ? 'Ahora el reverso' : 'Anverso del carnet') : SMODES[c.mode];
  const n = c.pages.length, pile = $('#campile'), last = c.pages[n - 1];
  pile.disabled = !n; $('#campl').textContent = n ? 'Revisar' : 'Sin páginas';
  $('#campt').innerHTML = last ? '<img src="' + last.thumb + '" alt=""><b>' + n + '</b>' : I('pages');
  pile.setAttribute('aria-label', n ? 'Revisar ' + pagesLbl(n) : 'Aún no hay páginas');
}
function camFail(kind) {
  const el = $('#camerr'); if (!el) return; el.hidden = false; $('#cam').classList.add('nocam');
  el.innerHTML = '<span class="errart" aria-hidden="true">' + I('cam') + '</span><b>' + (kind === 'denied' ? 'La cámara está bloqueada' : 'No pudimos abrir la cámara') + '</b><p>' + (kind === 'denied' ? 'Dale permiso de cámara a esta web en los ajustes del navegador y vuelve a entrar. Mientras tanto puedes usar la cámara del móvil.' : 'Este navegador no deja usar la cámara aquí dentro. Usa la cámara del móvil o elige fotos de la galería.') + '</p><label for="scanIn" class="btn p" tabindex="0">' + I('cam') + 'Hacer foto</label><label for="galIn" class="btn s" tabindex="0">' + I('img') + 'Elegir de la galería</label>';
}
async function mountCam() {
  const v = $('#camv'); camUI(); camPoly = null;
  if (!cameraSupported()) return camFail('none');
  try { await startCamera(v); } catch (e) { console.warn(e); return camFail(e && e.name === 'NotAllowedError' ? 'denied' : 'none'); }
  if (!v.isConnected || !S.sc || S.sc.view !== 'cam') { stopCamera(); return; }
  $('#camtorch').hidden = !torchSupported();
  const loop = () => {
    if (!v.isConnected) return;
    if (!camBusy && v.videoWidth && S.sc && S.sc.mode !== 'Libro') {
      const a = autoCorners(v), poly = $('#campoly');
      if (a) { camPoly = camPoly ? camPoly.map((p, i) => [p[0] * .5 + a[i][0] * .5, p[1] * .5 + a[i][1] * .5]) : a; const m = coverMap(v, $('#cam')); poly.setAttribute('points', camPoly.map(p => m(p).map(Math.round).join(',')).join(' ')); poly.style.opacity = 1; }
      else { camPoly = null; poly.style.opacity = 0; }
    } else if (S.sc && S.sc.mode === 'Libro') $('#campoly').style.opacity = 0;
    camT = setTimeout(loop, 320);
  };
  loop();
}
async function camShoot() {
  const v = $('#camv'), c = S.sc; if (!v || !c || camBusy) return;
  const cv = grabFrame(v); if (!cv) { toast('La cámara aún no está lista'); return; }
  camBusy = true; const fl = $('#camflash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
  try { navigator.vibrate && navigator.vibrate(10); } catch { }
  try {
    await scAddCanvas(cv);
    if (c.view !== 'cam' || (c.mode === 'Carnet' && c.pages.length >= 2)) { if (c.view === 'cam') c.view = 'rev'; render(); }
    else { camUI(); const pt = $('#campt'); pt.classList.remove('pop'); void pt.offsetWidth; pt.classList.add('pop'); }
  } catch (e) { console.error(e); toast('No se pudo guardar la foto', 'warn'); } finally { camBusy = false; }
}

/* revisión, página y recorte */
let scBase = null, scTok = 0;
function vScan() {
  const c = S.sc, n = c.pages.length, dark = 'background:var(--table);color:#fff';
  if (c.view === 'page' || c.view === 'crop') { if (!c.pages[c.idx]) { c.idx = 0; c.view = n ? 'rev' : 'cam'; } }
  const p = c.pages[c.idx];
  if (c.view === 'crop') {
    return '<div class="ed"><div class="edtop"><button class="ibtn" data-act="scropno" aria-label="Cancelar el recorte">' + I('x') + '</button><div class="t"><b>Recortar</b><span class="note">Lleva los puntos a las esquinas del papel</span></div><button class="btn p" data-act="scropok">' + I('check') + 'Aplicar</button></div>' +
      '<div class="stage" style="' + dark + ';padding-bottom:40px;gap:16px"><div class="cropbox" id="crop"><img src="' + p.url + '" alt="Foto original" draggable="false"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon id="poly" points="' + c.tmp.map(q => q.join(',')).join(' ') + '" fill="rgba(232,69,31,.18)" stroke="#FF7A52" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>' + c.tmp.map((q, i) => '<span class="h" data-h="' + i + '" role="slider" aria-label="Esquina ' + (i + 1) + '" tabindex="0" style="left:' + q[0] + '%;top:' + q[1] + '%"></span>').join('') + '<span class="loupe" id="loupe" hidden></span></div>' +
      '<div class="row" style="width:min(460px,100%)"><button class="btn s" data-act="sauto">' + I('scan') + 'Detectar bordes</button><button class="btn s" data-act="sall">' + I('full') + 'Foto entera</button></div></div></div>';
  }
  if (c.view === 'page') {
    return '<div class="ed scpage"><div class="edtop"><button class="ibtn" data-act="srev" aria-label="Volver a la revisión">' + I('back') + '</button><div class="t"><b>Página ' + (c.idx + 1) + ' de ' + n + '</b><span class="note">Filtro ' + FILTERS[p.filter] + '</span></div><button class="btn p" data-act="srev">Listo</button></div>' +
      '<div class="stage" style="' + dark + ';padding-bottom:230px"><div class="res"><img id="sprev" src="' + p.thumb + '" alt="Vista previa de la página"></div></div>' +
      '<div class="dock"><div class="flt" role="group" aria-label="Filtros">' + Object.keys(FILTERS).map(k => '<button aria-pressed="' + (p.filter === k) + '" data-filter="' + k + '"><img data-fprev="' + k + '" src="' + p.thumb + '" alt="">' + FILTERS[k] + '</button>').join('') + '</div>' +
      '<div class="bar">' + [['scrop', 'Recortar', 'crop'], ['srot', 'Girar', 'rot'], ['sretake', 'Repetir', 'cam'], ['sdelp', 'Eliminar', 'trash']].map(b => '<button data-act="' + b[0] + '"' + (b[0] === 'sdelp' ? ' class="dng"' : '') + '>' + I(b[2]) + '<span>' + b[1] + '</span></button>').join('') + '</div></div></div>';
  }
  const ty = c.type || (c.mode === 'Carnet' ? 'Documento de identidad' : 'Otro'), dest = STYPES.find(t => t[0] === ty)[1];
  return '<div class="ed"><div class="edtop"><button class="ibtn" data-act="sclose" aria-label="Descartar el escaneo">' + I('x') + '</button><div class="t"><b>Revisar escaneo</b><span class="note">' + pagesLbl(n) + ' · toca una para recortar, girar o cambiar el filtro</span></div></div>' +
    '<div class="stage" style="' + dark + ';padding-bottom:40px"><div class="screv"><div class="pgrid" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:12px">' + c.pages.map((q, i) => '<button class="pg" data-spage="' + i + '" aria-label="Editar la página ' + (i + 1) + '"><span class="card" style="padding:0;aspect-ratio:auto"><img src="' + q.thumb + '" alt="" style="position:static;height:auto"></span><span><b>' + (i + 1) + '</b></span></button>').join('') + '<button class="pg" data-act="scam" aria-label="Añadir otra página"><span class="card addp">' + I('cam') + '</span><span>Añadir</span></button></div>' +
    '<div class="fl">Tipo de documento<div class="chips" style="margin-top:4px">' + STYPES.map(t => '<button class="chip" aria-pressed="' + (ty === t[0]) + '" data-stype="' + t[0] + '">' + t[0] + '</button>').join('') + '</div><span class="note" style="font-weight:500">' + (dest === 'wallet' ? 'Se guardará como tarjeta en Mi cartera.' : 'Se guardará en la carpeta ' + dest + '.') + '</span></div>' +
    (dest === 'wallet' ? '' : '<label class="fl">Nombre<input id="scname" value="' + esc(c.name || ty + ' ' + new Date().toLocaleDateString('es-ES')) + '"></label>') +
    '<button class="btn p" ' + (n ? '' : 'disabled') + ' data-act="ssave">' + I('check') + 'Guardar' + (n > 1 ? ' ' + n + ' páginas' : '') + '</button></div></div></div>';
}
async function scPagePrev() {
  const c = S.sc, p = c.pages[c.idx], tok = ++scTok; if (!p) return;
  const base = rotateCanvas(warp(await loadImage(p.url), p.corners, 1100), p.rot); if (tok !== scTok) return; scBase = base;
  const main = copyCanvas(base); applyFilter(main, p.filter); const pv = $('#sprev'); if (pv) pv.src = main.toDataURL('image/jpeg', .85);
  const small = copyCanvas(base, 150);
  for (const k of Object.keys(FILTERS)) { const t = copyCanvas(small); applyFilter(t, k); const im = document.querySelector('[data-fprev="' + k + '"]'); if (im) im.src = t.toDataURL('image/jpeg', .75); }
}
function scSetFilter(k) {
  const c = S.sc, p = c.pages[c.idx]; p.filter = k;
  document.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.filter === k));
  const nt = document.querySelector('.scpage .edtop .note'); if (nt) nt.textContent = 'Filtro ' + FILTERS[k];
  if (scBase) { const m = copyCanvas(scBase); applyFilter(m, k); $('#sprev').src = m.toDataURL('image/jpeg', .85); }
  scThumb(p);
}
function bindScan() {
  const c = S.sc; if (c.view === 'page') scPagePrev();
  const box = $('#crop'); if (!box) return;
  const lp = $('#loupe'), src = c.pages[c.idx].url;
  const ptc = e => { const r = box.getBoundingClientRect(); return [Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)), Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100))]; };
  const poly = () => $('#poly').setAttribute('points', c.tmp.map(q => q.join(',')).join(' '));
  const loupe = p => { const W = box.clientWidth, H = box.clientHeight, Z = 2.2, R = 54; lp.hidden = false; lp.style.cssText = 'background-image:url(' + src + ');background-size:' + W * Z + 'px ' + H * Z + 'px;background-position:' + (R - p[0] / 100 * W * Z) + 'px ' + (R - p[1] / 100 * H * Z) + 'px;' + (p[0] < 50 ? 'right:8px' : 'left:8px') + ';top:8px'; };
  box.querySelectorAll('.h').forEach(h => {
    const i = +h.dataset.h;
    h.addEventListener('pointerdown', e => {
      h.setPointerCapture(e.pointerId); e.preventDefault();
      const mv = ev => { const p = ptc(ev); c.tmp[i] = p.map(v => Math.round(v * 10) / 10); h.style.left = p[0] + '%'; h.style.top = p[1] + '%'; poly(); loupe(p); };
      const up = () => { lp.hidden = true; h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up); loupe(c.tmp[i]);
    });
    h.addEventListener('keydown', e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return; e.preventDefault(); const q = c.tmp[i]; q[0] = Math.max(0, Math.min(100, q[0] + k[0])); q[1] = Math.max(0, Math.min(100, q[1] + k[1])); h.style.left = q[0] + '%'; h.style.top = q[1] + '%'; poly(); });
  });
}
async function scanSave() {
  const c = S.sc, ty = c.type || (c.mode === 'Carnet' ? 'Documento de identidad' : 'Otro'), dest = STYPES.find(t => t[0] === ty)[1];
  const nmIn = (($('#scname') || {}).value || '').trim();
  const busy = toastBusy('Guardando…');
  try {
    const pages = [];
    for (const p of c.pages) { await new Promise(r => setTimeout(r, 10)); const cv = await scRender(p); const key = await db.putBlob(await canvasToBlob(cv, 'image/jpeg', .85)); pages.push({ id: db.uid(), type: 'img', blob: key, w: 595, h: Math.round(595 * cv.height / cv.width), rot: 0, ann: [] }); }
    if (dest === 'wallet') {
      const wt = WTYPES.find(w => w[0] === ty) || WTYPES[4];
      const card = { id: db.uid(), type: ty, short: wt[1], bg: wt[2], name: '', num: '', exp: '', extra: [], front: pages[0]?.blob || null, back: pages[1]?.blob || null, thumb: c.pages[0]?.thumb };
      S.wallet.push(card); await db.kvSet('wallet', S.wallet);
      scDrop(c); S.sc = null; S.unlocked = true; stamp('Guardado');
      location.hash = 'tarjeta-' + card.id; setTimeout(() => editCard(card.id, true), 250); return;
    }
    const nm = nmIn || 'Escaneo ' + new Date().toLocaleDateString('es-ES');
    const d = newDoc(nm, 'images', pages, { tag: 'escaneo', folder: dest === 'Personal' && ty === 'Otro' ? null : dest });
    await makeThumb(d); await db.putDoc(d); await refreshList();
    scDrop(c); S.sc = null; stamp('Guardado'); toast('Guardado en Mis documentos'); openDoc(d.id);
  } catch (e) { console.error(e); toast('No se pudo guardar: ' + e.message, 'warn'); } finally { busy(); }
}

/* ---------- firmas ---------- */
function pad(mode) {
  mode = mode || 'draw';
  const seg = '<div class="seg" role="group" aria-label="Cómo crear la firma"><button aria-pressed="' + (mode === 'draw') + '" data-padmode="draw">Dibujar</button><button aria-pressed="' + (mode === 'photo') + '" data-padmode="photo">Desde foto</button></div>';
  if (mode === 'photo') { sigPhoto(seg); return; }
  sheet('<h2>Crea tu firma</h2>' + seg + '<p class="note" style="margin:0;font-size:14px">Firma con el dedo o el ratón. Se guarda solo en este dispositivo.</p><canvas class="pad" id="pad" aria-label="Zona de firma"></canvas><div class="row"><button class="btn s" id="padClr">Borrar</button><button class="btn p" id="padOk" disabled>Guardar firma</button></div>', s => {
    const cv = s.querySelector('#pad'), r = cv.getBoundingClientRect(); cv.width = r.width * 2; cv.height = r.height * 2; const c = cv.getContext('2d'); c.scale(2, 2); c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = '#0F2A6B'; let on = false, last = null, dirty = false;
    cv.addEventListener('pointerdown', e => { on = true; cv.setPointerCapture(e.pointerId); last = [e.offsetX, e.offsetY]; });
    cv.addEventListener('pointermove', e => { if (!on) return; c.beginPath(); c.moveTo(last[0], last[1]); c.lineTo(e.offsetX, e.offsetY); c.stroke(); last = [e.offsetX, e.offsetY]; if (!dirty) { dirty = true; s.querySelector('#padOk').disabled = false; } });
    cv.addEventListener('pointerup', () => on = false);
    s.querySelector('#padClr').onclick = () => { c.clearRect(0, 0, cv.width, cv.height); dirty = false; s.querySelector('#padOk').disabled = true; };
    s.querySelector('#padOk').onclick = () => saveSig(trimCanvas(cv));
  });
}
function trimCanvas(cv) {
  const c = cv.getContext('2d'), { width: W, height: H } = cv, d = c.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0) return cv.toDataURL('image/png');
  const p = 10; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(W, x1 + p); y1 = Math.min(H, y1 + p);
  const o = document.createElement('canvas'); o.width = x1 - x0; o.height = y1 - y0; o.getContext('2d').drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height); return o.toDataURL('image/png');
}
async function saveSig(url) {
  S.sigs.push(url); if (S.sigs.length > 8) S.sigs.shift(); await db.kvSet('sigs', S.sigs); closeSheet();
  if (S.d && /^#doc/.test(location.hash)) { useSig(S.sigs.length - 1); return; }
  toast('Firma guardada en Mis firmas'); render();
}
function sigPick() {
  sheet('<h2>Elige tu firma</h2>' + (S.sigs.length ? '<div class="sigpick">' + S.sigs.map((u, i) => '<button data-usesig="' + i + '" aria-label="Usar firma ' + (i + 1) + '"><img src="' + u + '" alt=""></button>').join('') + '</div>' : '<p class="note" style="margin:0;font-size:14px">Aún no tienes firmas guardadas. Crea una ahora:</p>') + '<div class="row"><button class="btn sg" data-act="pad">' + I('sign') + 'Dibujar nueva</button><button class="btn s" data-act="padphoto">' + I('scan') + 'Desde foto</button></div>');
}
function useSig(i) { closeSheet(); const url = S.sigs[i]; if (!url) return; S.place = url; S.selId = null; S.tool = 'sig'; render(); }
let SP = null, spSeg = '';
function sigPhoto(seg) {
  if (seg) spSeg = seg;
  const sp = SP = SP || { src: null, thr: 150, con: 4, col: '#0F2A6B', thick: 0 };
  const cols = [['#0F2A6B', 'Azul tinta'], ['#1D4ED8', 'Azul bolígrafo'], ['#111827', 'Negro'], ['#B91C1C', 'Rojo'], ['keep', 'Color original']];
  const body = !sp.src ? '<p class="note" style="margin:0;font-size:14px">Haz una foto a tu firma sobre un papel blanco. Quitamos el papel y nos quedamos solo con el trazo.</p><label for="sigIn" class="btn p" style="height:60px">' + I('scan') + 'Hacer foto o elegir imagen</label>'
    : '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px"><figure style="margin:0;display:flex;flex-direction:column;gap:4px"><img src="' + sp.src + '" alt="Foto original" style="width:100%;height:120px;object-fit:contain;border-radius:10px;background:#000"><figcaption class="note">Foto</figcaption></figure><figure style="margin:0;display:flex;flex-direction:column;gap:4px"><canvas id="sigOut" style="width:100%;height:120px;border-radius:10px;background:repeating-conic-gradient(#E5E7EB 0 25%,#fff 0 50%) 0 0/16px 16px"></canvas><figcaption class="note">Resultado, sin fondo</figcaption></figure></div>' +
    '<label class="fl">Sensibilidad: cuánto del papel se quita<input type="range" id="spThr" min="70" max="235" value="' + sp.thr + '" style="height:auto;border:0;padding:0;accent-color:var(--acc)"></label>' +
    '<label class="fl">Contraste del trazo<input type="range" id="spCon" min="1" max="12" value="' + sp.con + '" style="height:auto;border:0;padding:0;accent-color:var(--acc)"></label>' +
    '<label class="fl">Grosor<input type="range" id="spTh" min="0" max="2" value="' + sp.thick + '" style="height:auto;border:0;padding:0;accent-color:var(--acc)"></label>' +
    '<div class="fl">Color<div class="row" style="flex-wrap:wrap">' + cols.map(c => '<button aria-pressed="' + (sp.col === c[0]) + '" data-spcol="' + c[0] + '" style="flex:0 0 auto;height:40px;padding:0 12px;border-radius:10px;display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;background:var(--panel2);' + (sp.col === c[0] ? 'box-shadow:inset 0 0 0 2px var(--acc)' : '') + '"><span style="width:16px;height:16px;border-radius:5px;background:' + (c[0] === 'keep' ? 'linear-gradient(135deg,#0F2A6B,#888)' : c[0]) + '"></span>' + c[1] + '</button>').join('') + '</div></div>' +
    '<div class="row"><button class="btn s" data-act="spother">Otra foto</button><button class="btn p" style="flex:2" id="spOk">Guardar en Mis firmas</button></div>';
  sheet('<h2>Crea tu firma</h2>' + spSeg + body, s => {
    if (!sp.src) return; const img = new Image();
    img.onload = () => {
      const out = s.querySelector('#sigOut');
      const run = () => { const url = extract(img, sp); const o = new Image(); o.onload = () => { const r = out.getBoundingClientRect(); out.width = r.width * 2; out.height = r.height * 2; const c = out.getContext('2d'), k = Math.min(out.width / o.width, out.height / o.height) * .92; c.clearRect(0, 0, out.width, out.height); c.drawImage(o, (out.width - o.width * k) / 2, (out.height - o.height * k) / 2, o.width * k, o.height * k); }; o.src = url; sp.last = url; };
      run();
      ['spThr', 'spCon', 'spTh'].forEach(id => s.querySelector('#' + id).addEventListener('input', e => { sp[{ spThr: 'thr', spCon: 'con', spTh: 'thick' }[id]] = +e.target.value; run(); }));
      s.querySelector('#spOk').onclick = () => { if (sp.last) { const u = sp.last; SP = null; saveSig(u); } };
    };
    img.src = sp.src;
  });
}
function extract(img, sp) {
  const W = Math.min(900, img.naturalWidth || img.width), H = Math.round(W * (img.naturalHeight || img.height) / (img.naturalWidth || img.width));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); c.drawImage(img, 0, 0, W, H);
  let d; try { d = c.getImageData(0, 0, W, H); } catch (e) { toast('No se pudo leer esta imagen'); return img.src; }
  const p = d.data, col = sp.col === 'keep' ? null : [parseInt(sp.col.slice(1, 3), 16), parseInt(sp.col.slice(3, 5), 16), parseInt(sp.col.slice(5, 7), 16)];
  const al = new Uint8ClampedArray(W * H); let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < W * H; i++) { const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2], l = .299 * r + .587 * g + .114 * b; const a = Math.max(0, Math.min(255, (sp.thr - l) * sp.con * 2)); al[i] = a; if (a > 60) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (sp.thick > 0) { const src = al.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let m = src[y * W + x]; for (let k = 0; k < sp.thick; k++) { m = Math.max(m, src[y * W + x - 1], src[y * W + x + 1], src[(y - 1) * W + x], src[(y + 1) * W + x]); } al[y * W + x] = m; } }
  for (let i = 0; i < W * H; i++) { if (col) { p[i * 4] = col[0]; p[i * 4 + 1] = col[1]; p[i * 4 + 2] = col[2]; } p[i * 4 + 3] = al[i]; }
  c.putImageData(d, 0, 0);
  if (x1 <= x0 || y1 <= y0) return cv.toDataURL('image/png');
  const pad = 12; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0; o.height = y1 - y0; o.getContext('2d').drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height); return o.toDataURL('image/png');
}
sigIn.addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; SP = SP || { thr: 150, con: 4, col: '#0F2A6B', thick: 0 }; SP.src = await readAsDataURL(f); sigPhoto(); });

/* ---------- cartera: editar ---------- */
function editCard(id, fresh) {
  const w = S.wallet.find(x => x.id === id); if (!w) return;
  const ex = (w.extra || []).concat([['', '']]).slice(0, 3);
  sheet('<h2>' + (fresh ? 'Completa los datos' : 'Editar ' + esc(w.short)) + '</h2>' + (fresh ? '<p class="note" style="margin:0">Escribe los datos de la tarjeta. Así podrás copiarlos y te avisaremos antes de que caduque.</p>' : '') +
    '<label class="fl">Tipo<select id="cT">' + WTYPES.map(t => '<option ' + (t[0] === w.type ? 'selected' : '') + '>' + t[0] + '</option>').join('') + '</select></label>' +
    '<label class="fl">Titular<input id="cN" value="' + esc(w.name) + '" autocomplete="name"></label>' +
    '<label class="fl">Número<input id="cU" value="' + esc(w.num) + '"></label>' +
    '<label class="fl">Válido hasta<input id="cE" type="date" value="' + esc(w.exp) + '"></label>' +
    ex.map((e, i) => '<div class="row"><input class="ex-k" placeholder="Dato (p. ej. Nacionalidad)" value="' + esc(e[0]) + '" aria-label="Nombre del dato ' + (i + 1) + '"><input class="ex-v" placeholder="Valor" value="' + esc(e[1]) + '" aria-label="Valor del dato ' + (i + 1) + '"></div>').join('') +
    '<div class="row"><label for="cardFront" class="btn s">' + I('img', 'width:18px;height:18px') + (w.front ? 'Cambiar anverso' : 'Foto anverso') + '</label><label for="cardBack" class="btn s">' + I('img', 'width:18px;height:18px') + (w.back ? 'Cambiar reverso' : 'Foto reverso') + '</label></div>' +
    '<input type="file" id="cardFront" accept="image/*" hidden><input type="file" id="cardBack" accept="image/*" hidden>' +
    '<button class="btn p" id="cOk">Guardar</button>', s => {
      const photo = (inp, k) => s.querySelector(inp).addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; const pg = await imageToPage(f); w[k] = pg.blob; if (k === 'front') { const im = await loadImage(await blobUrl(pg.blob)); const c = document.createElement('canvas'); c.width = 240; c.height = Math.round(240 * im.naturalHeight / im.naturalWidth); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); w.thumb = c.toDataURL('image/jpeg', .7); } toast('Foto añadida'); });
      photo('#cardFront', 'front'); photo('#cardBack', 'back');
      s.querySelector('#cOk').onclick = async () => {
        const t = WTYPES.find(x => x[0] === s.querySelector('#cT').value) || WTYPES[4];
        Object.assign(w, { type: t[0], short: t[1], bg: t[2], name: s.querySelector('#cN').value.trim().toUpperCase(), num: s.querySelector('#cU').value.trim(), exp: s.querySelector('#cE').value, extra: [...s.querySelectorAll('.ex-k')].map((k, i) => [k.value.trim(), s.querySelectorAll('.ex-v')[i].value.trim()]).filter(e => e[0] || e[1]) });
        await db.kvSet('wallet', S.wallet); closeSheet(); render(); toast('Datos guardados');
      };
    });
}

/* ---------- exportar ---------- */
async function buildPdf(opts) {
  const busy = toastBusy(opts && opts.compress === 'strong' ? 'Comprimiendo el PDF…' : 'Preparando el PDF…');
  try { const bytes = await (await PDF()).exportPdf(S.d, opts); return new File([bytes], S.d.name.replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' }); }
  catch (e) { console.error(e); toast('No se pudo crear el PDF: ' + e.message, 'warn'); return null; }
  finally { busy(); }
}
function exportSheet() { FX.exportSheet(); }
async function pagesToImages(d) {
  const busy = toastBusy('Creando imágenes…'), files = [];
  try {
    for (let i = 0; i < d.pages.length; i++) {
      const p = d.pages[i], c = document.createElement('canvas'); const w = 1400;
      if (p.type === 'pdf') await (await PDF()).renderPdfPage(p.file, p.n, c, w / Math.min(window.devicePixelRatio || 1, 2.5));
      else { c.width = w; c.height = Math.round(w * p.h / p.w); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); if (p.type === 'img') x.drawImage(await loadImage(await blobUrl(p.blob)), 0, 0, c.width, c.height); }
      // anotaciones encima
      const x = c.getContext('2d'), W = c.width, H = c.height;
      for (const n of p.ann || []) {
        if (n.t === 'hl') { x.globalAlpha = .45; x.globalCompositeOperation = 'multiply'; x.fillStyle = n.c || '#FFD60A'; x.fillRect(n.x / 100 * W, n.y / 100 * H, n.w / 100 * W, n.h / 100 * H); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; }
        if (n.t === 'pen') { x.strokeStyle = n.c || PEN_COLOR; x.lineWidth = PEN_K * W; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath(); n.pts.forEach((q, j) => j ? x.lineTo(q[0] / 100 * W, q[1] / 100 * H) : x.moveTo(q[0] / 100 * W, q[1] / 100 * H)); x.stroke(); }
        if (n.t === 'sig' || n.t === 'img') { const im = await loadImage(n.src), w2 = n.w / 100 * W; x.drawImage(im, n.x / 100 * W, n.y / 100 * H, w2, w2 * im.naturalHeight / im.naturalWidth); }
        if (n.t === 'txt') { const sz = TXT_K * W * (n.s || 1); x.fillStyle = n.c || '#0F2A6B'; x.font = (n.f === 'hand' ? '600 ' + sz * 1.15 + 'px Caveat' : sz + 'px Helvetica, Arial, sans-serif'); n.v.split('\n').forEach((l, j) => x.fillText(l, n.x / 100 * W, n.y / 100 * H + sz * (1.2 * j + .95))); }
      }
      await FX.drawOnCanvas(x, p, W, H);
      let out = c;
      if (p.rot) { out = document.createElement('canvas'); const odd = p.rot % 180; out.width = odd ? H : W; out.height = odd ? W : H; const o = out.getContext('2d'); o.translate(out.width / 2, out.height / 2); o.rotate(p.rot * Math.PI / 180); o.drawImage(c, -W / 2, -H / 2); }
      files.push(new File([await canvasToBlob(out, 'image/jpeg', .9)], d.name.replace(/\.pdf$/i, '') + (d.pages.length > 1 ? '-' + (i + 1) : '') + '.jpg', { type: 'image/jpeg' }));
    }
    const canShare = !!(navigator.canShare && navigator.canShare({ files }));
    if (!canShare && files.length === 1) { download(files[0], files[0].name); toast('Imagen descargada'); return; }
    sheet('<h2>' + (files.length > 1 ? files.length + ' imágenes listas' : 'Imagen lista') + '</h2><p class="note" style="margin:0;font-size:14px">Una imagen por página, con todo lo que has añadido.</p><div class="row">' + (canShare ? '<button class="btn p" data-x="sh">' + I('share') + 'Compartir o guardar</button>' : '') + '<button class="btn s" data-x="dl">' + I('down') + 'Descargar</button></div>', s => {
      const sh = s.querySelector('[data-x=sh]'); if (sh) sh.onclick = () => { closeSheet(); navigator.share({ files }).catch(() => { }); };
      s.querySelector('[data-x=dl]').onclick = () => { closeSheet(); files.forEach((f, j) => setTimeout(() => download(f, f.name), j * 350)); toast(files.length > 1 ? 'Imágenes descargadas' : 'Imagen descargada'); };
    });
  } catch (e) { console.error(e); toast('No se pudieron crear las imágenes', 'warn'); } finally { busy(); }
}

/* ---------- navegación ---------- */
async function openDoc(id, after) {
  if (after) S.after = after;
  const r = (S.after && S.after.tab === 'paginas' ? 'paginas-' : 'doc-') + id;
  if (S.after && S.after.tab === 'paginas' && S.after.tool !== 'merge') S.after = null;
  if (location.hash === '#' + r) render(); else location.hash = r;
}
function chooseDoc(tab, tool) {
  const list = S.docs.slice(0, 8);
  sheet('<h2>¿En qué documento?</h2>' + (list.length ? '<div class="list">' + list.map(docRow).join('') + '</div>' : '<p class="note" style="margin:0">Todavía no tienes documentos.</p>') + '<button class="btn p" data-act="open">' + I('plus') + 'Abrir archivo</button>', s => {
    S.after = { tab, tool };
  });
}
function setNav(r) { document.querySelectorAll('[data-r]').forEach(a => a.getAttribute('data-r') === r ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); }
let loadingDoc = null;
async function render() {
  const h = (location.hash || '#inicio').slice(1); let m;
  document.body.classList.toggle('full', /^(doc|escanear|paginas|tarjeta)/.test(h));
  if (h !== 'escanear') stopCam();
  if ((m = h.match(/^(doc|paginas)-(\w+)$/))) {
    const id = m[2];
    if (!S.d || S.d.id !== id) {
      if (loadingDoc === id) return;
      loadingDoc = id; V.innerHTML = skEditor((docMeta(id) || {}).name); setNav('');
      const d = await db.getDoc(id); loadingDoc = null;
      if (!d) { V.innerHTML = v404(); return; }
      S.d = d; d.values = d.values || {}; d.fields = d.fields || []; S.undo = []; S.tool = null; S.place = null; S.selId = null; S.tab = 'leer'; canvases.clear(); thumbs.clear();
      if (S.after) { S.tab = S.after.tab || 'leer'; const t = S.after.tool; S.after = null; if (t === 'sig') setTimeout(sigPick, 200); else if (t === 'pdf2img') setTimeout(() => pagesToImages(d), 300); else if (t === 'merge') setTimeout(() => pick('merge'), 200); else if (FX.after(t)) { } else if (t && t !== 'fill') S.tool = t; else if (t === 'fill' && !d.fields.length) setTimeout(() => toast('Este documento no tiene campos de formulario. Usa «Añadir texto» para escribir donde quieras.'), 300); }
      if ((location.hash || '').slice(1) !== h) return;
    }
    if (m[1] === 'doc') { V.innerHTML = vEditor(S.d); bindEditor(); }
    else { V.innerHTML = vPaginas(S.d); bindPages(S.d); }
    setNav(''); return;
  }
  if (!/^(doc|paginas)/.test(h) && S.d) { S.d = null; canvases.clear(); }
  if (h === 'archivos') { V.innerHTML = vArchivos(); setNav('archivos'); }
  else if ((m = h.match(/^tarjeta-(\w+)$/)) && S.wallet.find(w => w.id === m[1])) {
    if (!S.unlocked) { location.hash = 'archivos'; return; }
    V.innerHTML = vCard(S.wallet.find(w => w.id === m[1])); setNav('archivos');
    document.querySelectorAll('[data-blob]').forEach(async el => { el.style.backgroundImage = 'url(' + await blobUrl(el.dataset.blob) + ')'; });
  }
  else if (h === 'herramientas') { V.innerHTML = vHerr(); setNav('herramientas'); }
  else if (h === 'ajustes') {
    V.innerHTML = vAjustes(); setNav('ajustes');
    db.usage().then(u => { const el = $('#usage'); if (el) el.textContent = u ? 'Usas ' + (u.usage / 1048576).toFixed(1) + ' MB de los ' + Math.round(u.quota / 1048576) + ' MB que permite el navegador.' : 'No disponible en este navegador.'; });
    const lc = $('#lockchk'); lc && lc.addEventListener('change', async () => { try { if (lc.checked) { await enableLock(); toast('Cartera protegida con tu huella o Face ID'); } else { await disableLock(); toast('Protección quitada'); } } catch (e) { lc.checked = !lc.checked; toast('No se pudo activar: ' + (e.message || e), 'warn'); } });
  }
  else if (h === 'escanear') {
    if (!S.sc) S.sc = newScan(); setNav('escanear');
    if (S.sc.view === 'cam') { if ($('#cam')) camUI(); else { V.innerHTML = vCam(); mountCam(); } }
    else { stopCam(); V.innerHTML = vScan(); bindScan(); }
  }
  else if (h !== 'inicio' && h !== '') { V.innerHTML = v404(); setNav(''); }
  else {
    V.innerHTML = vInicio(); setNav('inicio');
    const q = $('#q'); q && q.addEventListener('input', e => { S.q = e.target.value; $('#docs').innerHTML = docsHTML(S.docs); });
  }
}

/* ---------- acciones (delegación de clics) ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-open],[data-tool],[data-tab],[data-sub],[data-usesig],[data-delsig],[data-delann],[data-folder],[data-theme],[data-copy],[data-pg],[data-smode],[data-sstep],[data-filter],[data-stype],[data-sdel],[data-padmode],[data-spcol],[data-card-edit],[data-card-del],[data-card-share],[data-search-go],[data-spage],[data-pact],[data-ctx]');
  if (!t) return;
  const ds = t.dataset;
  if (ds.open) { if (!t.closest('.scrim')) S.after = null; closeSheet(); openDoc(ds.open); return; }
  if (ds.tool !== undefined) {
    const v = ds.tool;
    if (v === 'soon') { toast((ds.soon || 'Esta herramienta') + ' llega en una próxima versión.'); return; }
    if (v.startsWith('#escanear')) { S.sc = newScan(v.split(':')[1]); location.hash = 'escanear'; return; }
    if (v === 'conv:img2pdf') { pick('open', 'image/*'); return; }
    if (v === 'conv:word2pdf') { pick('open', '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'); return; }
    if (['conv:pdf2word', 'conv:compress', 'prot:password', 'leer:ocr'].includes(v)) { chooseDoc('leer', v.split(':')[1]); return; }
    if (v === 'conv:pdf2img') { chooseDoc('leer', 'pdf2img'); return; }
    const [tab, tool] = v.split(':');
    if (tab === 'paginas') { S.after = null; chooseDoc('paginas', tool || null); return; }
    chooseDoc(tab, tool); return;
  }
  if (ds.tab) {
    if (ds.tab === 'paginas') { location.hash = 'paginas-' + S.d.id; return; }
    S.tab = ds.tab; S.selId = null; S.tool = ds.tab === 'rellenar' && S.d.fields.length ? 'fill' : null; render();
    if (S.tool === 'fill') setTimeout(() => { const f = document.querySelector('.fld-t'); f && f.focus(); }, 50);
    return;
  }
  if (ds.sub) { if (t.closest('.scrim')) closeSheet(); return sub(ds.sub); }
  if (ds.ctx) return ctxAct(ds.ctx);
  if (ds.pact) { if (t.closest('.scrim')) closeSheet(); const [pa, pi] = ds.pact.split(':'); return pageAct(pa, +pi); }
  if (ds.usesig !== undefined) return useSig(+ds.usesig);
  if (ds.delsig !== undefined) { const i = +ds.delsig; confirmar('¿Eliminar esta firma?', '<img src="' + S.sigs[i] + '" alt="" style="display:block;height:70px;max-width:100%;margin:0 auto 10px;object-fit:contain;background:#fff;border-radius:12px;padding:8px">Se borrará de Mis firmas. Los documentos que ya firmaste no cambian.', 'Eliminar', async () => { S.sigs.splice(i, 1); await db.kvSet('sigs', S.sigs); render(); toast('Firma eliminada', 'ok'); }); return; }
  if (ds.delann) { e.stopPropagation(); const id = +ds.delann, [p] = findAnn(id); if (!p) return; snap(); p.ann = p.ann.filter(a => a.id !== id); save(); render(); toast('Elemento quitado', 'ok', ['Deshacer', undo]); return; }
  if (ds.folder !== undefined) { S.folder = ds.folder || null; render(); return; }
  if (ds.theme !== undefined) { S.theme = ds.theme; await db.kvSet('theme', S.theme); applyTheme(); render(); return; }
  if (ds.copy !== undefined) { copy(ds.copy); return; }
  if (ds.pg) return pgAct(ds.pg);
  if (ds.smode) { S.sc.mode = ds.smode; camUI(); return; }
  if (ds.spage !== undefined) { S.sc.idx = +ds.spage; S.sc.view = 'page'; render(); window.scrollTo(0, 0); return; }
  if (ds.filter) { scSetFilter(ds.filter); return; }
  if (ds.stype) { S.sc.type = ds.stype; S.sc.name = ($('#scname') || {}).value || ''; if (S.sc.name.match(/^(Factura|Contrato|Recibo|Trabajo|Salud|Otro|Documento|Escaneo) /)) S.sc.name = ''; render(); return; }
  if (ds.padmode) return pad(ds.padmode);
  if (ds.spcol) { SP.col = ds.spcol; sigPhoto(); return; }
  if (ds.cardEdit) return editCard(ds.cardEdit);
  if (ds.cardDel) { const w = S.wallet.find(x => x.id === ds.cardDel); confirmar('¿Eliminar ' + esc(w.short) + '?', 'Se borrará de Mi cartera con sus fotos. No se puede deshacer.', 'Eliminar', async () => { S.wallet = S.wallet.filter(x => x !== w); await db.kvSet('wallet', S.wallet); location.hash = 'archivos'; toast('Tarjeta eliminada', 'ok'); }); return; }
  if (ds.cardShare) { const w = S.wallet.find(x => x.id === ds.cardShare); const key = S.flip ? w.back : w.front; if (!key) { toast('No hay foto para compartir'); return; } const b = await db.getBlob(key); const f = new File([b], w.short + '.jpg', { type: b.type || 'image/jpeg' }); if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f] }).catch(() => { }); else download(f, f.name); return; }
  if (ds.searchGo !== undefined) { closeSheet(); const el = document.querySelectorAll('.pwrap')[+ds.searchGo]; el && el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const a = ds.act;
  if (a === 'open') { closeSheet(); pick('open'); }
  if (a === 'photo') { S.after = { tab: 'editar', tool: 'text' }; pick('open', 'image/*'); }
  if (a === 'clearq') { S.q = ''; render(); }
  if (a === 'avisos') {
    const av = avisos(); sheet('<h2>Avisos</h2>' + (av.length ? av.map(x => '<a class="av ' + (S.read.includes(x.k) ? '' : 'un') + '" href="#' + x.to + '"><span class="qi" style="' + TC.sig + '">' + I('cal') + '</span><span style="flex:1"><b>' + esc(x.t) + '</b><span class="note" style="display:block">' + x.s + '</span></span></a>').join('') + '<button class="btn g" data-act="readall">Marcar todo como leído</button>' : '<p class="note" style="margin:0">No tienes avisos. Te avisaremos cuando un documento de tu cartera esté a punto de caducar.</p>'));
  }
  if (a === 'readall') { S.read = avisos().map(x => x.k); await db.kvSet('read', S.read); closeSheet(); render(); }
  if (a === 'unlock') { try { if (lockEnabled()) await unlockWithDevice(); S.unlocked = true; render(); toast('Cartera desbloqueada'); } catch (er) { toast('No se pudo desbloquear. Inténtalo de nuevo.', 'warn'); } }
  if (a === 'lock') { S.unlocked = false; render(); }
  if (a === 'addId') { S.sc = newScan('Carnet'); location.hash = 'escanear'; }
  if (a === 'shownum') { S.showNum = !S.showNum; render(); }
  if (a === 'flip') { S.flip = !S.flip; render(); }
  if (a === 'pad') pad();
  if (a === 'padphoto') pad('photo');
  if (a === 'spother') { SP.src = null; sigPhoto(); }
  if (a === 'undo') undo();
  if (a === 'export') exportSheet();
  if (a === 'dl') { closeSheet(); const f = await buildPdf(); if (f) { download(f, f.name); stamp('Guardado'); toast('PDF descargado'); } }
  if (a === 'sh') { closeSheet(); const f = await buildPdf(); if (f) navigator.share({ files: [f], title: f.name }).catch(() => { }); }
  if (a === 'dlimg') { closeSheet(); pagesToImages(S.d); }
  if (a === 'docmenu') docMenu();
  if (a === 'pagesdone') { stamp('Guardado'); }
  if (a && a[0] === 's' && S.sc) {
    const c = S.sc, p = c.pages[c.idx];
    if (a === 'sclose') { if (c.pages.length) confirmar('¿Descartar este escaneo?', 'Se perderán ' + (c.pages.length > 1 ? 'las ' + c.pages.length + ' páginas' : 'la página') + ' que has escaneado y no has guardado.', 'Descartar', scLeave); else scLeave(); }
    if (a === 'sshoot') camShoot();
    if (a === 'storch') { const on = t.getAttribute('aria-pressed') !== 'true'; if (await setTorch(on)) t.setAttribute('aria-pressed', on); else toast('No se pudo encender la linterna'); }
    if (a === 'srev') { c.retake = null; c.view = c.pages.length ? 'rev' : 'cam'; render(); window.scrollTo(0, 0); }
    if (a === 'scam') { c.retake = null; c.view = 'cam'; render(); }
    if (a === 'sretake') { c.retake = c.idx; c.view = 'cam'; render(); }
    if (a === 'srot') { p.rot = (p.rot + 90) % 360; await scThumb(p); render(); }
    if (a === 'scrop') { c.tmp = p.corners.map(q => q.slice()); c.view = 'crop'; render(); window.scrollTo(0, 0); }
    if (a === 'scropno') { c.view = 'page'; render(); }
    if (a === 'scropok') { p.corners = c.tmp; c.view = 'page'; await scThumb(p); render(); }
    if (a === 'sauto') { if (p.auto) { c.tmp = p.auto.map(q => q.slice()); render(); } else toast('No encontramos los bordes en esta foto. Ajústalos a mano.'); }
    if (a === 'sall') { c.tmp = FULLC(); render(); }
    if (a === 'sdelp') confirmar('¿Eliminar la página ' + (c.idx + 1) + '?', 'Se quitará de este escaneo. Puedes volver a hacerle la foto.', 'Eliminar', () => { URL.revokeObjectURL(p.url); c.pages.splice(c.idx, 1); c.view = c.pages.length ? 'rev' : 'cam'; render(); });
    if (a === 'ssave') scanSave();
  }
  if (a === 'install' && installEvt) { installEvt.prompt(); installEvt = null; }
  if (a === 'logout') confirmar('¿Cerrar sesión?', 'Tus documentos se quedan en este dispositivo. Para volver a entrar necesitarás tu código de invitación.', 'Cerrar sesión', async () => { await fetch('/api/salir', { method: 'POST' }); location.href = '/acceso'; });
});

function sub(s) {
  const d = S.d;
  S.selId = null;
  if (s === 'more') return moreSheet();
  if (s === 'search') return searchSheet();
  if (s === 'ocr') return FX.ocrDoc();
  if (s === 'copy') return copyText();
  if (s === 'share') return (async () => { const f = await buildPdf(); if (!f) return; if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: f.name }).catch(() => { }); else { download(f, f.name); toast('Tu navegador no permite compartir. Lo hemos descargado.'); } })();
  if (s === 'clear') { const n = count(d); if (!n) { toast('No hay anotaciones'); return; } confirmar('¿Quitar todas las anotaciones?', 'Se quitarán ' + n + (n > 1 ? ' elementos' : ' elemento') + ' que añadiste a este documento, firmas incluidas.', 'Quitar todo', () => { snap(); d.pages.forEach(p => p.ann = []); save(); render(); toast('Anotaciones quitadas', 'ok', ['Deshacer', undo]); }); return; }
  if (s === 'pages') { location.hash = 'paginas-' + d.id; return; }
  if (s === 'fill') { if (!d.fields.length) { toast('Este PDF no tiene campos de formulario. Usa «Añadir texto» para escribir donde quieras.'); return; } S.tool = S.tool === 'fill' ? null : 'fill'; render(); const f = document.querySelector('.fld-t'); f && S.tool && f.focus(); return; }
  if (s === 'img') { pick('annimg', 'image/*', false); return; }
  if (s === 'sig') { if (S.tool === 'sig') { S.tool = null; render(); return; } sigPick(); return; }
  S.tool = S.tool === s ? null : s; render();
}
function undo() { const u = S.undo.pop(); if (!u || !S.d) return; S.selId = null; const a = JSON.parse(u); S.d.pages.forEach((p, i) => p.ann = a[i] || []); save(); render(); }
function copy(t) { try { navigator.clipboard.writeText(t).then(() => toast('Copiado'), () => toast('No se pudo copiar')); } catch { toast('No se pudo copiar'); } }
async function docText() {
  const out = [];
  for (const p of S.d.pages) {
    let t = p.type === 'pdf' ? await (await PDF()).pageText(p.file, p.n).catch(() => '') : '';
    if (!t.trim() && p.ocr) t = p.ocr.lines.map(l => l.text).join('\n');
    out.push(t);
  }
  return out;
}
async function copyText() {
  const tx = (await docText()).join('\n\n').trim();
  if (!tx) { FX.offerOcr(); return; }
  copy(tx);
}
function searchSheet() {
  sheet('<h2>Buscar en el documento</h2><label class="search" style="margin:0">' + I('search', 'color:var(--ink2)') + '<input id="sq" type="search" placeholder="Palabra o frase"></label><div id="sres" class="list"></div>', s => {
    let texts = null, tm;
    s.querySelector('#sq').addEventListener('input', e => {
      clearTimeout(tm); tm = setTimeout(async () => {
        const q = e.target.value.trim().toLowerCase(), box = s.querySelector('#sres'); if (!q) { box.innerHTML = ''; return; }
        texts = texts || await docText();
        const hits = texts.map((t, i) => { const j = t.toLowerCase().indexOf(q); return j < 0 ? null : { i, snip: t.slice(Math.max(0, j - 40), j + q.length + 50).replace(/\s+/g, ' ') }; }).filter(Boolean);
        box.innerHTML = hits.length ? hits.map(h => '<button class="doc" data-search-go="' + h.i + '"><span style="flex:1"><b>Página ' + (h.i + 1) + '</b><span class="note">…' + esc(h.snip) + '…</span></span></button>').join('') : '<p class="note" style="margin:0">' + (texts.some(Boolean) ? 'No aparece en el documento.' : 'Este documento no tiene texto buscable todavía.') + '</p>';
      }, 200);
    });
  });
}
function docMenu() {
  const d = S.d;
  sheet('<h2>' + esc(d.name) + '</h2><div class="list">' +
    '<button class="doc" data-m="ren">' + I('edit') + '<span style="flex:1"><b>Renombrar</b></span></button>' +
    '<button class="doc" data-m="mv">' + I('folder') + '<span style="flex:1"><b>Mover a carpeta</b><span class="note">' + esc(d.folder || 'Sin carpeta') + '</span></span></button>' +
    '<button class="doc" data-m="pg">' + I('pages') + '<span style="flex:1"><b>Organizar páginas</b></span></button>' +
    '<button class="doc" data-m="del" style="color:var(--err)">' + I('trash') + '<span style="flex:1"><b>Eliminar documento</b></span></button></div>', s => {
      s.querySelector('[data-m=ren]').onclick = () => pedirTexto('Renombrar', 'Nombre', d.name, v => { d.name = v; save(); render(); toast('Documento renombrado'); });
      s.querySelector('[data-m=mv]').onclick = () => sheet('<h2>Mover a carpeta</h2><div class="chips">' + FOLDERS.map(f => '<button class="chip" data-f="' + f[0] + '" style="' + (d.folder === f[0] ? 'background:var(--ink);color:var(--bg)' : '') + '">' + f[0] + '</button>').join('') + '<button class="chip" data-f="">Sin carpeta</button></div>', s2 => s2.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { d.folder = b.dataset.f || null; save(); closeSheet(); render(); toast(d.folder ? 'Movido a ' + d.folder : 'Quitado de la carpeta'); }));
      s.querySelector('[data-m=pg]').onclick = () => { closeSheet(); location.hash = 'paginas-' + d.id; };
      s.querySelector('[data-m=del]').onclick = () => confirmar('¿Eliminar «' + esc(d.name) + '»?', 'Se borrará de este dispositivo con todo lo que le añadiste. No se puede deshacer.', 'Eliminar', async () => { clearTimeout(saveT); await db.deleteDoc(d); S.d = null; await refreshList(); location.hash = 'inicio'; toast('Documento eliminado', 'ok'); });
    });
}

/* ---------- arranque ---------- */
async function importShared() {
  try {
    const c = await caches.open('dba-share'), meta = await c.match('/__shared'); if (!meta) return;
    const list = await meta.json(), files = [];
    for (const m of list) { const r = await c.match('/__shared/' + m.i); if (r) files.push(new File([await r.blob()], m.name || 'archivo', { type: m.type })); }
    await caches.delete('dba-share');
    if (files.length) importFiles(files);
  } catch (e) { console.error(e); }
}
function applyTheme() { S.theme ? document.documentElement.dataset.theme = S.theme : delete document.documentElement.dataset.theme; }
let lastHash = (location.hash || '#inicio').slice(1);
addEventListener('hashchange', () => { const nh = (location.hash || '#inicio').slice(1); if (nh === 'escanear' && lastHash !== 'escanear') S.scFrom = /^(doc|paginas)/.test(lastHash) ? 'inicio' : lastHash; lastHash = nh; S.sel = new Set(); closeSheet(); render(); window.scrollTo(0, 0); V.classList.remove('enter'); void V.offsetWidth; V.classList.add('enter'); setTimeout(() => V.classList.remove('enter'), 420); });
addEventListener('offline', () => { const o = document.createElement('div'); o.className = 'offl'; o.setAttribute('role', 'status'); o.textContent = 'Sin conexión. Todo sigue funcionando: tus documentos están en tu dispositivo.'; document.body.append(o); setTimeout(() => o.remove(), 4500); });
document.addEventListener('visibilitychange', () => { if (document.hidden && cameraOn()) { stopCam(); const cm = $('#cam'); cm && cm.remove(); } else if (!document.hidden && location.hash === '#escanear' && S.sc && S.sc.view === 'cam' && !$('#cam')) render(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) S.hiddenAt = Date.now(); else if (S.unlocked && Date.now() - (S.hiddenAt || 0) > 5 * 60000) { S.unlocked = false; if (/archivos|tarjeta/.test(location.hash)) render(); } });
let rsT, rsW = innerWidth; addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { if (Math.abs(innerWidth - rsW) < 24) return; rsW = innerWidth; if ($('#cam')) return; if (S.d && /^#doc/.test(location.hash) && !(document.activeElement && document.activeElement.isContentEditable)) { canvases.clear(); render(); } }, 300); });

FX.init({ S, save, render, snap, addAnn, findAnn, pt, undo, toastBusy, buildPdf, pagesToImages, importFiles });
(async () => {
  [S.sigs, S.wallet, S.theme, S.read] = await Promise.all([db.kvGet('sigs', []), db.kvGet('wallet', []), db.kvGet('theme', ''), db.kvGet('read', [])]);
  applyTheme(); render();
  await refreshList(); S.loading = false;
  if (location.hash === '#compartido') { location.hash = 'inicio'; await importShared(); }
  else if (!/^#(doc|paginas)/.test(location.hash)) render();
  db.persist();
  if ('launchQueue' in window) launchQueue.setConsumer(async p => { const fs = await Promise.all((p.files || []).map(h => h.getFile())); if (fs.length) importFiles(fs); });
})();

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
