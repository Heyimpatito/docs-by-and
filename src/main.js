import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource/caveat/600.css';
import './styles.css';
import './app.css';
import './shell.css';
import './editor.css';
import { I, esc, $, WM, toast, stamp, sheet, closeSheet, confirmar, pedirTexto, cuando, readAsDataURL, download } from './ui.js';
import * as db from './db.js';
import { screen, segs, tick, collapse } from './motion.js';
import { bindZoom } from './zoom.js';
import { TXT_K, PEN_K, PEN_COLOR, strokePath } from './consts.js';
const PDF = () => import('./pdf.js');
import { loadImage, warp, applyFilter, FILTERS, canvasToBlob, autoCorners, rotateCanvas } from './scan.js';
import { cameraSupported, cameraOn, startCamera, stopCamera, torchSupported, setTorch, grabFrame, coverMap } from './camera.js';
import { cropImage, rotateDataUrl } from './imgedit.js';
import * as FX from './features.js';
import { lockAvailable, lockEnabled, enableLock, disableLock, unlockWithDevice } from './lock.js';

const V = $('#view');
$('#brand').innerHTML = WM;

const FOLDERS = [['Facturas', 'receipt'], ['Contratos', 'form'], ['Trabajo', 'brief'], ['Personal', 'user'], ['Recibos', 'ticket'], ['Salud', 'heart']];
const TAGS = { firmado: 'Firmado', formulario: 'Formulario', foto: 'Foto', escaneo: 'Escaneo', editado: 'Editado', pdf: 'PDF', error: 'Error' };
const DAY = 86400000;
const user = decodeURIComponent((document.cookie.match(/(?:^|; )dba_u=([^;]*)/) || [])[1] || '');

const S = {
  docs: [], loading: true, q: '', folder: null,
  d: null, docErr: null, tab: 'leer', tool: null, place: null, undo: [],
  sigs: [], wallet: [], unlocked: false, showNum: false, flip: false, read: [],
  sc: null, sel: new Set(), theme: '', after: null,
  redo: [], find: null, zoom: 1, sort: 'fecha', back: 'inicio', pos: {}
};
window.S = S;

/* ---------- utilidades de documento ---------- */
const urls = new Map();
async function blobUrl(key) {
  if (!urls.has(key)) { const b = await db.getBlob(key); urls.set(key, b ? URL.createObjectURL(b) : ''); }
  return urls.get(key);
}
let saveT;
const savedUI = t => { const el = $('#saved'); if (el) el.textContent = t; };
function save(d = S.d, now) {
  if (!d) return;
  d.updated = Date.now(); if (d === S.d) { S.dirty = true; savedUI('Guardando…'); }
  clearTimeout(saveT);
  const go = () => db.putDoc(d).then(() => { savedUI('Guardado'); return refreshList(); }, e => toast('No se pudo guardar: ' + e.message, 'warn'));
  if (now) return go(); saveT = setTimeout(go, 350);
}
async function refreshList() { S.docs = await db.listDocs(); }
const docMeta = id => S.docs.find(d => d.id === id);
const pagesLbl = n => n + (n === 1 ? ' página' : ' páginas');
const THUMB = 2; // versión de la miniatura: las antiguas se rehacen al salir del documento
async function makeThumb(d) {
  try {
    const p = d.pages[0]; if (!p) return;
    d.thumb = (await pageImage(p, 360)).toDataURL('image/jpeg', .74); d.tv = THUMB;
  } catch (e) { console.warn(e); }
}
// Página completa, con lo añadido encima y ya girada, en un lienzo de `w` píxeles de ancho.
async function pageImage(p, w) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  if (p.type === 'pdf') await (await PDF()).renderPdfPage(p.file, p.n, c, w / Math.min(window.devicePixelRatio || 1, 2.5));
  else { c.width = w; c.height = Math.round(w * p.h / p.w); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); if (p.type === 'img') x.drawImage(await loadImage(await blobUrl(p.blob)), 0, 0, c.width, c.height); }
  const W = c.width, H = c.height;
  await FX.drawOnCanvas(x, p, W, H);
  for (const n of p.ann || []) {
    if (n.t === 'hl') { x.globalAlpha = .45; x.globalCompositeOperation = 'multiply'; x.fillStyle = n.c || '#FFD60A'; x.fillRect(n.x / 100 * W, n.y / 100 * H, n.w / 100 * W, n.h / 100 * H); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; }
    if (n.t === 'pen') { x.strokeStyle = n.c || PEN_COLOR; x.lineWidth = PEN_K * W * (n.lw || 1); x.lineCap = 'round'; x.lineJoin = 'round'; x.stroke(new Path2D(strokePath(n.pts, q => [q[0] / 100 * W, q[1] / 100 * H]))); }
    if (n.t === 'sig' || n.t === 'img') { const im = await loadImage(n.src), w2 = n.w / 100 * W; x.drawImage(im, n.x / 100 * W, n.y / 100 * H, w2, w2 * im.naturalHeight / im.naturalWidth); }
    if (n.t === 'txt') { const sz = TXT_K * W * (n.s || 1); x.fillStyle = n.c || '#0F2A6B'; x.font = (n.f === 'hand' ? '600 ' + sz * 1.15 + 'px Caveat' : sz + 'px Helvetica, Arial, sans-serif'); n.v.split('\n').forEach((l, j) => x.fillText(l, n.x / 100 * W, n.y / 100 * H + sz * (1.2 * j + .95))); }
  }
  if (!p.rot) return c;
  const out = document.createElement('canvas'), odd = p.rot % 180; out.width = odd ? H : W; out.height = odd ? W : H;
  const o = out.getContext('2d'); o.translate(out.width / 2, out.height / 2); o.rotate(p.rot * Math.PI / 180); o.drawImage(c, -W / 2, -H / 2); return out;
}
// Al salir de un documento cambiado, su miniatura pasa a enseñar la firma, las notas y los cambios.
async function freshThumb(d) {
  await makeThumb(d); await db.putDoc(d); await refreshList();
  document.querySelectorAll('[data-open="' + d.id + '"]').forEach(b => { const im = b.querySelector('img'); if (im) im.src = d.thumb; });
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
const bare = n => n.replace(/\.(pdf|docx?|jpe?g|png|heic|webp)$/i, '');
const thumbHTML = d => d.thumb ? '<span class="thumb img" aria-hidden="true"><img src="' + d.thumb + '" alt=""></span>' : thumbEmpty;
const LOUD = ['firmado', 'formulario', 'editado', 'error']; // el resto de tipos no aporta nada en la lista
const metaHTML = (d, short) => (LOUD.includes(d.tag) ? '<span class="tag t-' + d.tag + '">' + TAGS[d.tag] + '</span>' : '') + (short ? '' : '<span>' + pagesLbl(d.pages.length) + '</span>') + '<span>' + esc(cuando(d.updated)) + '</span>';
function docRow(d, menu) {
  return '<div class="drow" data-row="' + d.id + '"><button class="doc" data-open="' + d.id + '">' + thumbHTML(d) + '<span class="dt"><b>' + esc(bare(d.name)) + '</b><span class="note">' + metaHTML(d) + '</span></span></button>' +
    (menu === false ? '' : '<button class="ibtn" data-menu="' + d.id + '" aria-label="Opciones de ' + esc(bare(d.name)) + '">' + I('more') + '</button>') + '</div>';
}
const SORTS = { fecha: ['Más recientes', (a, b) => b.updated - a.updated], nombre: ['Nombre', (a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })], tipo: ['Tipo', (a, b) => (TAGS[a.tag] || '').localeCompare(TAGS[b.tag] || '') || b.updated - a.updated] };
const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function docsHTML(list) {
  if (S.loading) return SKROW.repeat(3);
  const q = plain(S.q.trim()), ds = q ? list.filter(d => plain(d.name).includes(q)) : list;
  if (ds.length) return ds.map(docRow).join('');
  if (q) return '<div class="empty"><b>Nada con «' + esc(S.q) + '»</b><span>Prueba con otra palabra.</span><button class="btn s sm" data-act="clearq">Borrar búsqueda</button></div>';
  return '';
}
const largeTop = (t, acts = '') => '<div class="cbar" aria-hidden="true"><b>' + t + '</b></div><header class="top"><h1>' + t + '</h1>' + acts + '</header>';
const vacio = '<section class="blank"><span class="pile3" aria-hidden="true"><i></i><i></i><i><u></u><u></u><u></u><u></u></i></span><h2>Tu mesa está vacía</h2><p>Abre un PDF, un Word o una foto. Todo se queda en este dispositivo.</p><button class="btn p" data-act="open">Abrir archivo</button><a class="btn s" href="#escanear">Escanear un papel</a></section>';
function vInicio() {
  const un = avisos().filter(a => !S.read.includes(a.k)).length, hola = 'Hola' + (user ? ', ' + esc(user) : '');
  const last = !S.loading && S.docs[0], rest = S.docs.slice(1, 7);
  return '<div class="cbar" aria-hidden="true"><b>' + hola + '</b></div><header class="top home">' + WM + '<button class="ibtn bell" aria-label="Avisos' + (un ? ', ' + un + ' sin leer' : '') + '" data-act="avisos">' + I('bell') + (un ? '<b>' + un + '</b>' : '') + '</button></header><div class="wrap' + (S.q ? ' searching' : '') + '" id="home">' +
    '<h1 class="lt">' + hola + '</h1>' +
    (!S.loading && !S.docs.length ? vacio :
      '<label class="search">' + I('search') + '<input id="q" type="search" placeholder="Buscar en tus documentos" aria-label="Buscar" value="' + esc(S.q) + '"></label>' +
      (last ? '<button class="hero" data-open="' + last.id + '"><span class="ht"><small>Sigue donde lo dejaste</small><b>' + esc(bare(last.name)) + '</b><span class="note">' + metaHTML(last, true) + '</span><span class="go">Continuar</span></span><span class="hp" aria-hidden="true">' + (last.thumb ? '<img src="' + last.thumb + '" alt="">' : '') + '</span></button>' : '<div class="hero" aria-hidden="true"><span class="ht"><span class="skb" style="width:50%;height:12px"></span><span class="skb" style="width:80%;height:22px"></span><span class="skb" style="width:104px;height:36px;border-radius:99px;margin-top:auto"></span></span></div>') +
      '<div class="quick"><button data-act="open"><span class="qi">' + I('plus') + '</span>Abrir archivo</button><button data-tool="rellenar:sig"><span class="qi">' + I('sign') + '</span>Firmar</button><button data-tool="editar:edit"><span class="qi">' + I('edit') + '</span>Editar texto</button><button data-act="photo"><span class="qi">' + I('photo') + '</span>Editar foto</button></div>' +
      '<div class="recent"' + (S.loading || rest.length || S.q ? '' : ' hidden') + '><div class="sec"><h2>Recientes</h2>' + (S.docs.length > 7 ? '<a class="lnk" href="#archivos">Ver todos</a>' : '') + '</div><div class="list grid" id="docs">' + docsHTML(S.q ? S.docs : rest) + '</div></div>') + '</div>';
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
  const ds = (S.folder ? S.docs.filter(d => d.folder === S.folder) : S.docs).slice().sort(SORTS[S.sort][1]);
  const soon = S.wallet.filter(w => daysLeft(w) < 90);
  const wallet = S.unlocked ? '<div class="sec"><h2>Mi cartera</h2><button class="lnk" data-act="lock">Bloquear</button></div><div class="wal' + (S.justOpen ? ' deal' : '') + '">' + S.wallet.map(w => '<a class="idc" href="#tarjeta-' + w.id + '" style="background:' + w.bg + '">' + idCard(w) + '</a>').join('') + '<button class="idc add" data-act="addId">' + I('plus') + 'Añadir documento</button></div>' +
    (soon.length ? '<div class="banner">' + I('cal') + '<span>' + soon.map(w => '<b>' + esc(w.short) + '</b> ' + (daysLeft(w) < 0 ? 'caducó' : 'caduca') + ' el ' + fdate(w.exp)).join('. ') + '.</span></div>' : '')
    : '<button class="wlock" data-act="unlock"><span class="fan" aria-hidden="true"><i></i><i></i><i>' + I('lock') + '</i></span><span class="dt"><b>Mi cartera</b><span class="note">' + (S.wallet.length ? S.wallet.length + (S.wallet.length === 1 ? ' tarjeta guardada' : ' tarjetas guardadas') : 'DNI, carnet, pasaporte y tarjetas') + '</span></span><span class="pill">' + (lockEnabled() ? 'Desbloquear' : 'Abrir') + '</span></button>';
  S.justOpen = false;
  return largeTop('Archivos') + '<div class="wrap"><section class="grp">' + wallet + '</section>' +
    '<section class="grp"><div class="sec"><h2>Carpetas</h2></div><div class="folds">' + FOLDERS.map(f => { const n = S.docs.filter(d => d.folder === f[0]).length, on = S.folder === f[0]; return '<button class="fold" aria-pressed="' + on + '" data-folder="' + (on ? '' : f[0]) + '">' + I(f[1]) + '<span>' + f[0] + '</span>' + (n ? '<small>' + n + '</small>' : '') + '</button>'; }).join('') + '</div></section>' +
    '<section class="grp"><div class="sec"><h2>' + (S.folder ? esc(S.folder) : 'Todos') + '</h2>' + (ds.length > 1 ? '<button class="lnk" data-act="sort" aria-label="Ordenar por: ' + SORTS[S.sort][0] + '">' + I('sort') + SORTS[S.sort][0] + '</button>' : '') + '</div>' +
    (ds.length ? '<div class="list grid">' + ds.map(docRow).join('') + '</div>' : '<div class="empty"><b>' + (S.folder ? 'Nada en ' + esc(S.folder) + ' todavía' : 'Aún no tienes documentos') + '</b><span>' + (S.folder ? 'En cualquier documento, abre sus opciones y elige «Mover a carpeta».' : 'Los que abras o escanees aparecerán aquí.') + '</span>' + (S.folder ? '<button class="btn s sm" data-folder="">Ver todos</button>' : '<button class="btn s sm" data-act="open">Abrir archivo</button>') + '</div>') + '</section></div>';
}
function sortSheet() {
  sheet('<h2>Ordenar por</h2><div class="list">' + Object.keys(SORTS).map(k => '<button class="doc one" data-sort="' + k + '" aria-pressed="' + (S.sort === k) + '"><span class="dt"><b>' + SORTS[k][0] + '</b></span>' + (S.sort === k ? I('check') : '') + '</button>').join('') + '</div>');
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
const ART = {
  edit: '<svg viewBox="0 0 96 56" aria-hidden="true"><path class="l" d="M8 14h62M8 42h48"/><rect class="hl" x="6" y="21" width="46" height="14" rx="2"/><path class="k" d="M10 28h38"/><path class="c" d="M56 20v16"/></svg>',
  sign: '<svg viewBox="0 0 96 56" aria-hidden="true"><path class="k" d="M12 34c8-22 16-24 14-8s6 12 11 1 9-4 7 4 8 4 13-1 8 2 14-2"/><path class="l" d="M8 46h80"/></svg>',
  photo: '<svg viewBox="0 0 96 56" aria-hidden="true"><rect class="f" x="8" y="6" width="58" height="44" rx="5"/><path class="l" d="M17 18h38M17 38h24"/><rect class="hl" x="15" y="22" width="30" height="11" rx="2"/><path class="k" d="M19 27.500h22"/><path class="c" d="M49 21v13"/></svg>',
  merge: '<svg viewBox="0 0 96 56" aria-hidden="true"><rect class="f" x="10" y="8" width="30" height="40" rx="3"/><rect class="p" x="30" y="8" width="30" height="40" rx="3"/><path class="l" d="M37 18h16M37 25h16M37 32h9"/><path class="k" d="M76 21v14M69 28h14"/></svg>'
};
const MAIN_TOOLS = [['Editar texto', 'En un PDF, con su misma letra', 'data-tool="editar:edit"', 'edit'], ['Firmar', 'Con tu firma guardada', 'data-tool="rellenar:sig"', 'sign'], ['Editar una foto', 'Cambia lo que pone', 'data-act="photo"', 'photo'], ['Unir documentos', 'Varios en un solo PDF', 'data-tool="paginas:merge"', 'merge']];
const TOOLS = [
  ['Escribir y rellenar', [['Añadir texto', 'editar:text', 'text'], ['Añadir imagen', 'editar:img', 'img'], ['Rellenar formulario', 'rellenar:fill', 'form'], ['Marcar casillas', 'rellenar:tick', 'tick'], ['Fecha de hoy', 'rellenar:date', 'cal'], ['Iniciales', 'rellenar:init', 'user']]],
  ['Anotar', [['Resaltar', 'anotar:hl', 'hl'], ['Dibujar a mano', 'anotar:pen', 'pen']]],
  ['Convertir', [['Fotos a PDF', 'conv:img2pdf', 'pdfimg'], ['Word a PDF', 'conv:word2pdf', 'word'], ['PDF a Word', 'conv:pdf2word', 'word'], ['PDF a imágenes', 'conv:pdf2img', 'img'], ['Reconocer texto de un escaneo', 'leer:ocr', 'scan'], ['Comprimir', 'conv:compress', 'zip']]],
  ['Páginas y privacidad', [['Organizar páginas', 'paginas:', 'pages'], ['Tachar datos', 'anotar:redact', 'redact'], ['Poner contraseña', 'prot:password', 'lock']]],
  ['Escanear', [['Documento', '#escanear:Documento', 'scan'], ['Carnet por las dos caras', '#escanear:Carnet', 'idc'], ['Libro', '#escanear:Libro', 'book'], ['Pizarra', '#escanear:Pizarra', 'board']]]
];
function sigsBlock() {
  return '<section class="grp"><div class="sec"><h2>Mis firmas</h2></div><div class="sigrow">' + S.sigs.map((u, i) => '<div class="sigc"><img src="' + u + '" alt="Firma ' + (i + 1) + '"><button class="ibtn" aria-label="Borrar firma ' + (i + 1) + '" data-delsig="' + i + '">' + I('x') + '</button></div>').join('') +
    '<button class="sigadd" data-act="pad">' + I('plus') + '<span>' + (S.sigs.length ? 'Nueva firma' : 'Crea tu firma una vez y úsala en cualquier documento') + '</span></button></div></section>';
}
function vHerr() {
  return largeTop('Herramientas') + '<div class="wrap"><section class="grp mains">' + MAIN_TOOLS.map(t => '<button class="main-t" ' + t[2] + '>' + ART[t[3]] + '<b>' + t[0] + '</b><span class="note">' + t[1] + '</span></button>').join('') + '</section>' + sigsBlock() +
    '<div class="tgroups">' + TOOLS.map(g => '<section class="grp"><h2 class="gh">' + g[0] + '</h2><div class="list">' + g[1].map(t => '<button class="doc one" data-tool="' + t[1] + '">' + I(t[2]) + '<span class="dt"><b>' + t[0] + '</b></span>' + I('right') + '</button>').join('') + '</div></section>').join('') + '</div></div>';
}
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
function vAjustes() {
  const ios = /iphone|ipad/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const row = (ic, t, sub, end = '', tag = 'div', at = '') => '<' + tag + ' class="doc one" ' + at + '>' + I(ic) + '<span class="dt"><b>' + t + '</b>' + (sub ? '<span class="note wrapt">' + sub + '</span>' : '') + '</span>' + end + '</' + tag + '>';
  const group = (t, body, foot) => '<section class="grp"><h2 class="gh">' + t + '</h2><div class="list">' + body + '</div>' + (foot ? '<p class="gf">' + foot + '</p>' : '') + '</section>';
  return largeTop('Ajustes') + '<div class="wrap narrow">' +
    '<section class="grp"><h2 class="gh">Apariencia</h2><div class="seg full" role="group" aria-label="Apariencia">' + [['', 'Sistema'], ['light', 'Claro'], ['dark', 'Oscuro']].map(t => '<button aria-pressed="' + (S.theme === t[0]) + '" data-theme="' + t[0] + '">' + t[1] + '</button>').join('') + '</div></section>' +
    group('Cartera', lockAvailable() ? row('lock', 'Pedir huella o Face ID', 'Cada vez que abras tu cartera', '<input type="checkbox" role="switch" class="sw" id="lockchk" ' + (lockEnabled() ? 'checked' : '') + '>', 'label') : row('lock', 'Huella o Face ID', 'Este navegador no permite usarlo')) +
    group('En este dispositivo', row('disk', 'Espacio usado', '<span id="usage">Calculando…</span><span class="meter"><i id="meter"></i></span>') + (standalone ? '' : installEvt ? row('phone', 'Instalar la app', 'Ábrela como una más, sin navegador', I('right'), 'button', 'data-act="install"') : row('phone', 'Ponla en tu pantalla de inicio', ios ? 'En Safari, toca Compartir y luego «Añadir a pantalla de inicio»' : 'En el menú del navegador, elige «Instalar aplicación»')),
      'Tus documentos se abren y se editan aquí, no se suben a ningún servidor. Si borras los datos del navegador, se borran también.') +
    group('Acceso', row('user', user ? esc(user) : 'Invitado', 'Entraste con un código de invitación') + row('out', 'Cerrar sesión', '', '', 'button', 'data-act="logout"')) + '</div>';
}

/* ---------- editor ---------- */
const SUBS = {
  editar: [['edit', 'Editar texto', 'edit'], ['text', 'Añadir texto', 'text'], ['img', 'Imagen', 'img'], ['sig', 'Firmar', 'sign']],
  rellenar: [['fill', 'Campos', 'form'], ['tick', 'Casillas', 'tick'], ['date', 'Fecha', 'cal'], ['init', 'Iniciales', 'user']],
  anotar: [['hl', 'Resaltar', 'hl'], ['pen', 'Dibujar', 'pen'], ['redact', 'Tachar', 'redact'], ['clear', 'Quitar todo', 'trash']],
  leer: [['search', 'Buscar', 'search'], ['copy', 'Copiar texto', 'copy'], ['ocr', 'Leer escaneo', 'scan'], ['share', 'Compartir', 'share']]
};
const HELP = { text: 'Toca donde quieras escribir', hl: 'Arrastra sobre el texto', pen: 'Dibuja sobre la página', erase: 'Pasa por encima de un trazo', sig: 'Toca donde quieras la firma', date: 'Toca donde quieras la fecha', init: 'Toca donde quieras tus iniciales', imgp: 'Toca donde quieras la imagen', tick: 'Toca cada casilla', fill: 'Escribe en las casillas amarillas', edit: 'Toca la línea que quieras cambiar', redact: 'Arrastra encima. Al exportar se borra de verdad' };
const PLACING = ['text', 'hl', 'pen', 'erase', 'sig', 'date', 'init', 'imgp', 'tick'];
const DRAGS = ['hl', 'pen', 'erase', 'redact']; // con estas, un dedo dibuja y dos mueven la página
// Barra del editor: lo principal, siempre entero en pantalla. «Más» enseña todo lo que hay en SUBS.
const BAR = [['edit', 'Editar', 'edit'], ['text', 'Texto', 'text'], ['sig', 'Firmar', 'sign'], ['fill', 'Campos', 'form'], ['hl', 'Resaltar', 'hl'], ['pen', 'Dibujar', 'pen', 1], ['img', 'Imagen', 'img', 1], ['search', 'Buscar', 'search', 1], ['pages', 'Páginas', 'pages'], ['more', 'Más', 'grid']];
const GROUPS = { editar: 'Editar y firmar', rellenar: 'Rellenar', anotar: 'Anotar', leer: 'Documento' };
const INKS = [['#0F2A6B', 'Azul tinta'], ['#17181C', 'Negro'], ['#C62B12', 'Rojo']];
const WIDTHS = [[.5, 'Fino'], [1, 'Medio'], [2.2, 'Grueso']];
const HLS = [['#FFD60A', 'Amarillo'], ['#7CE38B', 'Verde'], ['#FF9EC4', 'Rosa']];
S.pen = INKS[0][0]; S.lw = 1; S.mark = 'v'; S.hl = HLS[0][0]; S.selId = null;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const subInfo = k => { for (const g of Object.values(SUBS)) { const f = g.find(x => x[0] === k || (k === 'imgp' && x[0] === 'img')); if (f) return f; } return [k, k, 'edit']; };
const dots = (list, cur, attr) => '<span class="dots" role="group" aria-label="Color">' + list.map(c => '<button class="dot" data-ctx="' + attr + ':' + c[0] + '" aria-label="' + c[1] + '" aria-pressed="' + (cur === c[0]) + '" style="--c:' + c[0] + '"></button>').join('') + '</span>';
const KIND = { txt: 'Texto', sig: 'Firma', img: 'Imagen', hl: 'Resaltado' };
const selAnn = () => S.selId ? findAnn(S.selId)[1] : null;
const dockKind = () => { const n = selAnn(); return S.find ? 'find' : n ? 'el-' + n.t : S.tool && HELP[S.tool] ? 't-' + (S.tool === 'erase' ? 'pen' : S.tool) : 'bar'; };
function dockHTML() {
  const d = S.d, n = selAnn();
  const b = (a, l, ic, cls) => '<button data-ctx="' + a + '" aria-label="' + l + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + I(ic) + '</button>';
  const panel = (t, h, opts) => '<div class="ctx"><div class="ctx-h"><span class="th" role="status"><b>' + t + '</b>' + (h ? '<span class="note">' + h + '</span>' : '') + '</span><button class="btn p sm" data-ctx="' + (n ? 'done' : 'tooldone') + '">Listo</button></div>' + (opts ? '<div class="opts">' + opts + '</div>' : '') + '</div>';
  if (S.find) return '<div class="ctx find"><label class="search">' + I('search') + '<input id="fq" type="search" enterkeyhint="search" autocomplete="off" placeholder="Buscar en el documento" aria-label="Buscar en el documento" value="' + esc(S.find.q) + '"></label><span class="fc" id="fc" role="status"></span><button class="ibtn" data-ctx="fprev" aria-label="Resultado anterior">' + I('up') + '</button><button class="ibtn" data-ctx="fnext" aria-label="Resultado siguiente">' + I('dn') + '</button><button class="ibtn" data-ctx="fclose" aria-label="Cerrar la búsqueda">' + I('x') + '</button></div>';
  if (n) return panel(KIND[n.t] || 'Elemento', n.t === 'txt' ? 'Arrastra para moverlo' : 'Arrastra la esquina para cambiar el tamaño',
    (n.t === 'txt' ? '<button class="aa" data-ctx="smaller" aria-label="Letra más pequeña">A</button><button class="aa big" data-ctx="bigger" aria-label="Letra más grande">A</button>' + dots(INKS, n.c || INKS[0][0], 'color') : '') +
    (n.t === 'sig' || n.t === 'img' ? b('rot', 'Girar', 'rot') + b('crop', 'Recortar', 'crop') : '') + (n.t === 'hl' ? dots(HLS, n.c || HLS[0][0], 'color') : '') +
    '<span class="gap"></span>' + b('dup', 'Duplicar', 'copy') + b('del', 'Eliminar', 'trash', 'dng'));
  if (S.tool && HELP[S.tool]) {
    const t = S.tool, er = t === 'erase';
    return panel(er ? 'Goma' : subInfo(t)[1], HELP[t],
      t === 'pen' || er ? dots(INKS, er ? '' : S.pen, 'pen') + '<span class="gap"></span>' + WIDTHS.map(w => '<button class="wd" data-ctx="lw:' + w[0] + '" aria-label="Trazo ' + w[1].toLowerCase() + '" aria-pressed="' + (!er && S.lw === w[0]) + '" style="--d:' + (4 + w[0] * 6) + 'px"></button>').join('') + '<button data-ctx="erase" aria-label="Goma" aria-pressed="' + er + '">' + I('eraser') + '</button>'
        : t === 'hl' ? dots(HLS, S.hl, 'hlc') : t === 'tick' ? [['v', 'Visto'], ['x', 'Aspa'], ['o', 'Punto']].map(m => '<button class="mk" data-ctx="mark:' + m[0] + '" aria-label="' + m[1] + '" aria-pressed="' + (S.mark === m[0]) + '"><img alt="" src="' + markPng(m[0]) + '"></button>').join('') : '');
  }
  return barHTML();
}
function barHTML() {
  const form = S.d.fields.length, on = S.find ? 'search' : S.tool === 'erase' ? 'pen' : S.tool === 'imgp' ? 'img' : S.tool;
  return '<div class="bar" role="toolbar" aria-label="Herramientas">' + BAR.filter(x => x[0] !== 'fill' || form).map(x => '<button data-sub="' + x[0] + '"' + (x[0] === on ? ' aria-pressed="true"' : '') + (x[3] || (form && x[0] === 'hl') ? ' class="xl"' : '') + '>' + I(x[2]) + '<span>' + x[1] + '</span></button>').join('') + '</div>';
}
// La barra solo se anima cuando cambia de función, no al elegir un color.
let dockWas = '', dockRO;
function renderDock() {
  const dk = document.querySelector('.dock.edk'); if (!dk) return;
  const k = dockKind(); dk.innerHTML = dockHTML(); dk.classList.toggle('anim', k !== dockWas); dockWas = k; dk.dataset.k = k.split('-')[0]; const rl = $('.rail'); if (rl) rl.innerHTML = barHTML();
}
function histUI() { const u = $('#undoB'), r = $('#redoB'); if (u) u.disabled = !S.undo.length; if (r) r.disabled = !S.redo.length; const t = $('.hist'); if (t) t.classList.toggle('on', !!(S.undo.length || S.redo.length)); }
// Marcas para casillas: imágenes nítidas que se mueven, cambian de tamaño y se exportan como cualquier otra.
const markC = {};
function markPng(k) {
  if (markC[k]) return markC[k];
  const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d'); x.strokeStyle = x.fillStyle = INKS[0][0]; x.lineWidth = 20; x.lineCap = x.lineJoin = 'round'; x.beginPath();
  if (k === 'v') { x.moveTo(26, 88); x.quadraticCurveTo(50, 104, 64, 132); x.quadraticCurveTo(92, 66, 136, 28); x.stroke(); }
  else if (k === 'x') { x.moveTo(32, 30); x.quadraticCurveTo(84, 78, 130, 132); x.moveTo(130, 28); x.quadraticCurveTo(76, 76, 30, 130); x.stroke(); }
  else { x.arc(80, 80, 44, 0, 7); x.fill(); }
  return markC[k] = c.toDataURL('image/png');
}
function moreSheet() {
  sheet('<h2>Herramientas</h2>' + Object.keys(SUBS).map(g => '<h3 class="gh">' + (GROUPS[g] || g) + '</h3><div class="mgrid">' + SUBS[g].map(x => '<button class="tile" data-sub="' + x[0] + '"><span class="qi">' + I(x[2]) + '</span>' + x[1] + '</button>').join('') + '</div>').join(''));
}
async function ctxAct(a) {
  if (a === 'tooldone') { S.tool = null; S.place = null; render(); return; }
  if (a === 'fclose') return closeFind();
  if (a === 'fnext' || a === 'fprev') return goHit(S.find.k + (a === 'fnext' ? 1 : -1));
  if (a === 'erase') { S.tool = S.tool === 'erase' ? 'pen' : 'erase'; stageMode(); renderDock(); return; }
  if (a.startsWith('lw:')) { S.lw = +a.slice(3); if (S.tool === 'erase') { S.tool = 'pen'; stageMode(); } renderDock(); return; }
  if (a.startsWith('mark:')) { S.mark = a.slice(5); renderDock(); return; }
  if (a.startsWith('pen:')) { S.pen = a.slice(4); if (S.tool === 'erase') { S.tool = 'pen'; stageMode(); } renderDock(); return; }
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
  if (a === 'dup') { const c = { ...structuredClone(n), id: ++nid, x: Math.min(88, n.x + 3), y: Math.min(94, n.y + 3) }; p.ann.push(c); S.selId = S.fresh = c.id; }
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
  return '<div class="pwrap" style="' + wrap + '"><div class="page" data-p="' + i + '" style="' + pst + '"><div class="pbg" data-pid="' + p.id + '"' + (!i && !p.rot && S.d.thumb && !canvases.has(p.id) ? ' style="background-image:url(' + S.d.thumb + ')"' : '') + '></div>' +
    (flds.length ? '<div class="fields">' + flds.map(f => fieldHTML(f, a)).join('') + '</div>' : '') +
    FX.pageLayers(p, i) + '<div class="ov">' + pensSvg(p) + (p.ann || []).map(annHTML).join('') + '</div></div><div class="pfoot"><span class="pnum">' + (i + 1) + ' de ' + S.d.pages.length + '</span><span class="pacts"><button data-pact="rot:' + i + '" aria-label="Girar la página ' + (i + 1) + '">' + I('rot') + '</button>' + (p.type === 'img' ? '<button data-pact="crop:' + i + '" aria-label="Recortar la página ' + (i + 1) + '">' + I('crop') + '</button>' : '') + '<button data-pact="more:' + i + '" aria-label="Opciones de la página ' + (i + 1) + '">' + I('more') + '</button></span></div></div>';
}
const penH = p => Math.round(1000 * p.h / p.w);
const penPath = (n, p) => strokePath(n.pts, q => [q[0] * 10, q[1] / 100 * penH(p)]);
const pensSvg = p => '<svg class="pens" viewBox="0 0 1000 ' + penH(p) + '" preserveAspectRatio="none" aria-hidden="true">' + (p.ann || []).filter(n => n.t === 'pen').map(n => '<path data-pen="' + n.id + '" d="' + penPath(n, p) + '" stroke="' + (n.c || PEN_COLOR) + '" stroke-width="' + PEN_K * 1000 * (n.lw || 1) + '"/>').join('') + '</svg>';
function fieldHTML(f, a) {
  const v = S.d.values[f.name] ?? f.value;
  const st = 'left:' + f.x + '%;top:' + f.y + '%;width:' + f.w + '%;height:' + f.h + '%;font-size:min(2.4cqw,' + (f.h * .62 / a).toFixed(2) + 'cqw)';
  if (f.type === 'check') return '<label class="fld-c" style="' + st + '"><input type="checkbox" data-field="' + esc(f.name) + '" ' + (v ? 'checked' : '') + ' aria-label="' + esc(f.name) + '"></label>';
  return f.multi ? '<textarea class="fld-t" style="' + st + '" data-field="' + esc(f.name) + '" aria-label="' + esc(f.name) + '">' + esc(v) + '</textarea>' : '<input class="fld-t" style="' + st + '" data-field="' + esc(f.name) + '" value="' + esc(v) + '" aria-label="' + esc(f.name) + '">';
}
function annHTML(n) {
  const st = 'left:' + n.x + '%;top:' + n.y + '%;';
  const del = '', sel = (n.id === S.selId ? ' sel' : '') + (n.id === S.fresh ? ' fresh' : '');
  const rz = '<span class="rz" role="slider" aria-label="Cambiar tamaño" tabindex="0"></span>';
  if (n.t === 'txt') return '<div class="an txtw' + sel + '" data-id="' + n.id + '" tabindex="-1" style="' + st + '--s:' + (n.s || 1) + '"><span class="tx' + (n.f === 'hand' ? ' hand' : '') + '"' + (n.c ? ' style="color:' + n.c + '"' : '') + ' contenteditable="true" spellcheck="false">' + esc(n.v) + '</span>' + del + rz + '</div>';
  if (n.t === 'hl') return '<div class="an hl' + sel + '" data-id="' + n.id + '" tabindex="0" style="' + st + 'width:' + n.w + '%;height:' + n.h + '%' + (n.c ? ';--hc:' + n.c : '') + '">' + del + rz + '</div>';
  if (n.t === 'sig' || n.t === 'img') return '<div class="an sigp' + (n.t === 'sig' ? ' ink' : '') + (n.mk ? ' mk' : '') + sel + '" data-id="' + n.id + '" tabindex="0" style="' + st + 'width:' + n.w + '%"><img src="' + n.src + '" alt="' + (n.t === 'sig' ? 'Firma' : 'Imagen') + '" draggable="false">' + del + rz + '</div>';
  return '';
}
function vEditor(d) {
  const nf = d.fields.length, filled = d.fields.filter(f => (d.values[f.name] ?? f.value)).length;
  const k = dockKind(), sw = k !== dockWas; dockWas = k;
  return '<div class="ed doced"><div class="edtop"><a class="ibtn" href="#' + S.back + '" aria-label="Volver">' + I('back') + '</a><button class="t" data-act="docmenu" aria-label="Opciones de ' + esc(bare(d.name)) + '"><b>' + esc(bare(d.name)) + '</b><span class="note" id="saved">' + (S.dirty ? 'Guardado' : pagesLbl(d.pages.length)) + '</span></button>' +
    '<span class="hist' + (S.undo.length || S.redo.length ? ' on' : '') + '"><button class="ibtn" id="undoB" aria-label="Deshacer" data-act="undo" ' + (S.undo.length ? '' : 'disabled') + '>' + I('undo') + '</button><button class="ibtn" id="redoB" aria-label="Rehacer" data-act="redo" ' + (S.redo.length ? '' : 'disabled') + '>' + I('redo') + '</button></span><button class="btn p sm" data-act="export">Exportar</button></div>' +
    '<div class="dock edk' + (sw ? ' anim' : '') + '" data-k="' + k.split('-')[0] + '">' + dockHTML() + '</div>' +
    '<div class="rail">' + barHTML() + '</div><div class="stage" style="--z:' + S.zoom + '">' + (nf && filled < nf && !S.tool && !S.find ? '<div class="banner"><span><b>' + nf + (nf === 1 ? ' campo' : ' campos') + ' para rellenar</b>' + (filled ? 'Llevas ' + filled + ' de ' + nf : 'Escribe directamente encima') + '</span><button class="btn sg sm" data-tab="rellenar">Rellenar</button></div>' : '') +
    d.pages.map(pageBox).join('') + '</div>' +
    '<div class="pgi" id="pgi"><button data-sub="pages" id="pgn" aria-label="Ver todas las páginas"></button><button data-act="zoom1" id="pgz" aria-label="Volver al tamaño normal"></button></div>' +
    '<aside class="props"><section><h2 class="gh">Mis firmas</h2>' + S.sigs.map((u, i) => '<button class="psig" data-usesig="' + i + '" aria-label="Usar firma ' + (i + 1) + '"><img src="' + u + '" alt=""></button>').join('') + '<button class="sigadd" data-act="pad">' + I('plus') + '<span>Nueva firma</span></button></section>' +
    (nf ? '<section><h2 class="gh">Formulario</h2><p><b>' + filled + ' de ' + nf + '</b> campos rellenos</p></section>' : '') +
    '<section><h2 class="gh">Documento</h2><p>' + pagesLbl(d.pages.length) + (count(d) ? '<br>' + count(d) + (count(d) === 1 ? ' elemento añadido' : ' elementos añadidos') : '') + (d.folder ? '<br>En ' + esc(d.folder) : '') + '</p></section></aside></div>';
}

/* Lienzos de páginas ya pintadas. Se repintan al cambiar el zoom (la versión anterior se ve hasta que la nítida está lista)
   y solo se guardan unos cuantos, para que un PDF de cientos de páginas no agote la memoria del móvil. */
const canvases = new Map(), KEEP = 12;
let io;
const wantW = el => Math.min(el.parentElement.offsetWidth, 2600 / Math.min(window.devicePixelRatio || 1, 2.5));
const needs = el => { const c = canvases.get(el.dataset.pid); return !c || (c._w && Math.abs(c._w / wantW(el) - 1) > .12); };
function mountPages() {
  io && io.disconnect();
  io = new IntersectionObserver(es => es.forEach(e => { e.target._near = e.isIntersecting; if (e.isIntersecting && needs(e.target)) paintPage(e.target); }), { root: document.querySelector('.doced .stage'), rootMargin: '700px 0px' });
  document.querySelectorAll('.pbg[data-pid]').forEach(el => { const c = canvases.get(el.dataset.pid); if (c && c.el.parentNode !== el) el.replaceChildren(c.el); io.observe(el); });
}
async function paintPage(el) {
  const p = S.d && S.d.pages.find(q => q.id === el.dataset.pid); if (!p || el._busy) return;
  const w = wantW(el), first = !canvases.has(p.id); el._busy = true;
  try {
    let node;
    if (p.type === 'pdf') { node = document.createElement('canvas'); if (first && !el.style.backgroundImage) el.classList.add('loading'); await (await PDF()).renderPdfPage(p.file, p.n, node, w); }
    else if (p.type === 'img') { node = new Image(); node.alt = ''; node.draggable = false; node.src = await blobUrl(p.blob); await node.decode().catch(() => { }); }
    else node = document.createElement('span');
    el._busy = false; el.classList.remove('loading');
    canvases.delete(p.id); canvases.set(p.id, { el: node, _w: p.type === 'pdf' ? w : 0 });
    const live = el.isConnected ? el : document.querySelector('.pbg[data-pid="' + p.id + '"]');
    if (live) { if (first) node.classList.add('in'); live.replaceChildren(node); live.style.backgroundImage = ''; if (needs(live)) paintPage(live); }
    for (const [id, c] of canvases) { if (canvases.size <= KEEP) break; const h = document.querySelector('.pbg[data-pid="' + id + '"]'); if (h && h._near) continue; if (h) h.replaceChildren(); if (c.el.getContext) c.el.width = 0; canvases.delete(id); }
  } catch (e) {
    console.error(e); el._busy = false; el.classList.remove('loading');
    el.innerHTML = '<span class="perr">' + I('warn') + 'No se pudo mostrar esta página</span>';
  }
}

// Punto del puntero en % de la página, deshaciendo el giro.
function pt(e, pg) {
  const r = pg.getBoundingClientRect(), rot = (S.d.pages[+pg.dataset.p] || {}).rot || 0;
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), a = -rot * Math.PI / 180;
  const ux = dx * Math.cos(a) - dy * Math.sin(a), uy = dx * Math.sin(a) + dy * Math.cos(a);
  const w = pg.offsetWidth, h = pg.offsetHeight;
  return [Math.max(0, Math.min(100, (ux + w / 2) / w * 100)), Math.max(0, Math.min(100, (uy + h / 2) / h * 100))];
}
const annState = () => JSON.stringify(Object.fromEntries(S.d.pages.map(p => [p.id, p.ann || []])));
function snap() { S.undo.push(annState()); if (S.undo.length > 50) S.undo.shift(); S.redo = []; histUI(); }
let nid = Date.now();
function addAnn(pi, n) { snap(); n.id = ++nid; (S.d.pages[pi].ann = S.d.pages[pi].ann || []).push(n); save(); return n; }
const findAnn = id => { for (const p of S.d.pages) { const n = (p.ann || []).find(a => a.id === id); if (n) return [p, n]; } return []; };

function bindEditor() {
  bindStage(); mountPages(); FX.mount(); if (S.find) paintHits();
  S.fresh = null;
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
      if (S.tool === 'tick') {
        const w = 3.4, pp = d.pages[pi], n = addAnn(pi, { t: 'img', mk: 1, x: clamp(p[0] - w / 2, 0, 100 - w), y: clamp(p[1] - w / 2 * pp.w / pp.h, 0, 99), w, src: markPng(S.mark) });
        S.fresh = n.id; tick(); render(); return;
      }
      if (S.tool === 'text' || S.tool === 'date' || S.tool === 'init') {
        const v = S.tool === 'date' ? new Date().toLocaleDateString('es-ES') : S.tool === 'init' ? initials() : '';
        const n = addAnn(pi, { t: 'txt', x: p[0], y: p[1] - 1.5, v, f: S.tool === 'init' ? 'hand' : '' });
        S.tool = null; S.selId = S.fresh = n.id;
        render(); const el = document.querySelector('[data-id="' + n.id + '"] .tx'); if (el && !v) el.focus();
        return;
      }
      if ((S.tool === 'sig' || S.tool === 'imgp') && S.place) {
        const w = S.tool === 'sig' ? 28 : 36;
        const n = addAnn(pi, { t: S.tool === 'sig' ? 'sig' : 'img', x: clamp(p[0] - w / 2, 0, 100 - w), y: Math.max(0, p[1] - 4), w, src: S.place });
        if (S.tool === 'sig') d.tag = 'firmado';
        S.tool = null; S.place = null; S.selId = S.fresh = n.id; tick(12); save(); render();
      }
    });
    const page = d.pages[pi];
    const rub = p => {
      const k = page.h / page.w, hit = (page.ann || []).filter(n => n.t === 'pen' ? n.pts.some((q, i) => near(p, q, n.pts[i + 1] || q, k) < 2) : n.t === 'hl' && p[0] >= n.x && p[0] <= n.x + n.w && p[1] >= n.y && p[1] <= n.y + n.h);
      if (!hit.length) return; if (!drawing.cut) { snap(); drawing.cut = true; }
      page.ann = page.ann.filter(n => !hit.includes(n)); tick(5);
      hit.forEach(n => { const el = ov.querySelector('[data-pen="' + n.id + '"],[data-id="' + n.id + '"]'); if (el) { el.classList.add('gone'); setTimeout(() => el.remove(), 160); } });
    };
    ov.addEventListener('pointerdown', e => {
      if (!DRAGS.includes(S.tool) || !e.isPrimary) return;
      const p = pt(e, pg);
      if (S.tool === 'hl') { drawing = { t: 'hl', s: p, el: document.createElement('div') }; drawing.el.className = 'an hl'; drawing.el.style.setProperty('--hc', S.hl); ov.append(drawing.el); }
      if (S.tool === 'pen') { drawing = { t: 'pen', pts: [p], el: document.createElementNS('http://www.w3.org/2000/svg', 'path') }; drawing.el.setAttribute('stroke', S.pen); drawing.el.setAttribute('stroke-width', PEN_K * 1000 * S.lw); ov.querySelector('.pens').append(drawing.el); }
      if (S.tool === 'erase') { drawing = { t: 'erase' }; rub(p); }
      if (drawing) { ov.setPointerCapture(e.pointerId); S.abort = () => { drawing && drawing.el && drawing.el.remove(); drawing = null; }; }
    });
    ov.addEventListener('pointermove', e => {
      if (!drawing) return; const p = pt(e, pg);
      if (drawing.t === 'erase') return rub(p);
      if (drawing.t === 'hl') { const x = Math.min(p[0], drawing.s[0]), y = Math.min(p[1], drawing.s[1]); drawing.r = [x, y, Math.abs(p[0] - drawing.s[0]), Math.abs(p[1] - drawing.s[1])]; Object.assign(drawing.el.style, { left: x + '%', top: y + '%', width: drawing.r[2] + '%', height: drawing.r[3] + '%' }); return; }
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (evs.length ? evs : [e]).forEach(v => { const q = pt(v, pg), l = drawing.pts[drawing.pts.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > .18) drawing.pts.push(q.map(z => Math.round(z * 100) / 100)); });
      drawing.el.setAttribute('d', penPath(drawing, page));
    });
    const up = async () => {
      if (!drawing) return; const w = drawing; drawing = null; S.abort = null;
      if (w.t === 'pen') { if (w.pts.length > 1) { const n = addAnn(pi, { t: 'pen', pts: w.pts, c: S.pen, lw: S.lw }); w.el.dataset.pen = n.id; } else w.el.remove(); return; }
      if (w.t === 'erase') { if (w.cut) save(); return; }
      if (!w.r || w.r[2] < 1) { w.el.remove(); return; }
      // el resaltado se ajusta a las líneas de texto que toca; si no hay texto, queda como lo dibujaste
      const [x, y, rw, rh] = w.r, c = S.hl, ls = (await FX.lines(page)).filter(l => { const m = (l.y0 + l.y1) * 50; return ((m > y && m < y + rh) || (y + rh / 2 > l.y0 * 100 && y + rh / 2 < l.y1 * 100)) && l.x1 * 100 > x && l.x0 * 100 < x + rw; });
      if (S.d !== d) return;
      const rs = ls.map(l => { const a = Math.max(x, l.x0 * 100), z = Math.min(x + rw, l.x1 * 100); return { x: a, y: l.y0 * 100, w: z - a, h: (l.y1 - l.y0) * 100 }; }).filter(r => r.w > .6);
      snap(); (rs.length ? rs : [{ x, y, w: rw, h: Math.max(rh, 1.6) }]).forEach(r => (page.ann = page.ann || []).push({ t: 'hl', ...r, c, id: ++nid }));
      save(); render();
    };
    ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', () => S.abort && S.abort());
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
      const mv = ev => { const p = pt(ev, pg), dx = p[0] - s0[0], dy = p[1] - s0[1]; if (n.t === 'txt') n.s = Math.max(.5, Math.min(5, k0 + dx / 12)); else if (n.t === 'hl') { n.w = Math.max(2, w0 + dx); n.h = Math.max(1, h0 + dy); } else n.w = Math.max(n.mk ? 1.5 : 6, Math.min(95, w0 + dx)); apply(); };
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
// distancia de un punto a un tramo, en % del ancho de página
function near(p, a, b, k) {
  const px = p[0] - a[0], py = (p[1] - a[1]) * k, dx = b[0] - a[0], dy = (b[1] - a[1]) * k, l = dx * dx + dy * dy, t = l ? clamp((px * dx + py * dy) / l, 0, 1) : 0;
  return Math.hypot(px - t * dx, py - t * dy);
}
/* ---------- la página en pantalla: desplazamiento, zoom e indicador ---------- */
let zoomer = null;
function stageMode() { const st = document.querySelector('.doced .stage'); if (st) { st.dataset.mode = DRAGS.includes(S.tool) ? 'drag' : PLACING.includes(S.tool) ? 'tap' : ''; } }
function bindStage() {
  const st = document.querySelector('.doced .stage'), pgi = $('#pgi'); stageMode();
  let hide, tick2 = 0;
  const ui = () => {
    tick2 = 0; const r = st.getBoundingClientRect(), mid = r.top + r.height * .45; let k = 0;
    st.querySelectorAll('.pwrap').forEach((el, i) => { if (el.getBoundingClientRect().top < mid) k = i; });
    $('#pgn').textContent = S.d ? (k + 1) + ' de ' + S.d.pages.length : ''; $('#pgn').hidden = !S.d || S.d.pages.length < 2;
    const z = Math.round(S.zoom * 100); $('#pgz').textContent = z + ' %'; $('#pgz').hidden = z < 103;
    pgi.classList.toggle('zoomed', z >= 103);
  };
  const show = () => { if (!st.isConnected) return; if (!tick2) tick2 = requestAnimationFrame(ui); pgi.classList.add('on'); clearTimeout(hide); hide = setTimeout(() => pgi.classList.remove('on'), 1400); };
  st.addEventListener('scroll', show, { passive: true });
  zoomer = bindZoom(st, {
    get: () => S.zoom, set: z => { S.zoom = z; show(); }, start: () => { S.abort && S.abort(); S.abort = null; },
    end: () => { if (st.isConnected) { mountPages(); show(); } },
    free: t => !PLACING.includes(S.tool) && S.tool !== 'redact' && !t.closest('.an,.eline,input,textarea,button,label')
  });
  ui(); dockRO && dockRO.disconnect(); const dk = document.querySelector('.dock.edk');
  dockRO = new ResizeObserver(() => document.documentElement.style.setProperty('--dock', dk.offsetHeight + 'px')); dockRO.observe(dk);
  if (S.find) bindFind();
}
/* ---------- buscar dentro del documento ---------- */
function openFind() { S.tool = null; S.place = null; S.selId = null; S.find = { q: S.find ? S.find.q : '', hits: [], k: 0 }; render(); const i = $('#fq'); i.focus(); i.select(); if (S.find.q) runFind(S.find.q); }
function closeFind() { S.find = null; document.querySelectorAll('.hits').forEach(h => h.remove()); renderDock(); }
function bindFind() { let t; $('#fq').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => runFind(e.target.value), 160); }); $('#fq').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); goHit(S.find.k + (e.shiftKey ? -1 : 1)); } if (e.key === 'Escape') { e.stopPropagation(); closeFind(); } }); }
let findN = 0;
async function runFind(q) {
  const f = S.find, g = ++findN; if (!f) return; f.q = q; f.none = false;
  const r = q.trim().length > 1 ? await FX.findText(q) : { hits: [], text: true };
  if (g !== findN || S.find !== f) return;
  f.hits = r.hits; f.k = 0; paintHits();
  if (r.hits.length) goHit(0); else $('#fc').innerHTML = q.trim().length < 2 ? '' : r.text ? 'Sin resultados' : '<button class="lnk" data-sub="ocr">Leer imagen</button>';
}
function paintHits() {
  const f = S.find; document.querySelectorAll('.hits').forEach(h => h.remove()); if (!f || !f.hits.length) return;
  document.querySelectorAll('.page[data-p]').forEach(pg => {
    const hs = f.hits.map((h, k) => [h, k]).filter(([h]) => h.i === +pg.dataset.p); if (!hs.length) return;
    const el = document.createElement('div'); el.className = 'hits'; el.innerHTML = hs.map(([h, k]) => '<i data-hit="' + k + '" style="left:' + h.x * 100 + '%;top:' + h.y * 100 + '%;width:' + h.w * 100 + '%;height:' + h.h * 100 + '%"></i>').join(''); pg.append(el);
  });
}
function goHit(k) {
  const f = S.find, n = f && f.hits.length; if (!n) return; f.k = (k + n) % n;
  document.querySelectorAll('.hits i').forEach(i => i.classList.toggle('on', +i.dataset.hit === f.k)); $('#fc').textContent = (f.k + 1) + ' de ' + n;
  const el = document.querySelector('[data-hit="' + f.k + '"]'), st = document.querySelector('.doced .stage'); if (!el) return;
  const r = el.getBoundingClientRect(), s = st.getBoundingClientRect();
  if (r.top < s.top + 90 || r.bottom > s.bottom - 190 || r.left < s.left || r.right > s.right) st.scrollBy({ top: r.top - s.top - s.height * .35, left: r.left - s.left - s.width / 2 + r.width / 2, behavior: 'smooth' });
}
function initials() { const src = user || 'Yo'; return src.split(/\s+/).map(w => w[0] ? w[0].toUpperCase() + '.' : '').join(' '); }

/* ---------- organizar páginas ---------- */
function vPaginas(d) {
  const n = S.sel.size, all = n === d.pages.length;
  return '<div class="ed"><div class="edtop"><a class="ibtn" href="#doc-' + d.id + '" aria-label="Volver">' + I('back') + '</a><div class="t"><b>Organizar páginas</b><span class="note">' + (n ? n + (n === 1 ? ' seleccionada' : ' seleccionadas') : 'Mantén pulsada para mover') + '</span></div><a class="btn p sm" href="#doc-' + d.id + '">Listo</a></div>' +
    '<div class="wrap" style="padding-top:14px;padding-bottom:150px;width:100%;max-width:1100px"><div class="subs" style="margin-bottom:18px">' +
    [['all', all ? 'Quitar selección' : 'Seleccionar todo', 'checks'], ['blank', 'Página en blanco', 'plus'], ['merge', 'Unir archivo', 'merge']].map(b => '<button data-pg="' + b[0] + '">' + I(b[2], 'width:18px;height:18px') + b[1] + '</button>').join('') + '</div>' +
    '<div class="pgrid" id="pgrid">' + d.pages.map((p, i) => '<button class="pg" data-i="' + i + '" aria-selected="' + S.sel.has(i) + '"><span class="card pthumb" data-tp="' + p.id + '" style="aspect-ratio:' + p.w + '/' + p.h + ';transform:rotate(' + p.rot + 'deg)"></span><span><b>' + (i + 1) + '</b>' + (p.type === 'blank' ? ' <span class="note">en blanco</span>' : '') + ((p.ann || []).length ? ' <span class="note">con notas</span>' : '') + '</span></button>').join('') + '</div>' +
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
    return '<div class="ed"><div class="edtop"><button class="ibtn" data-act="scropno" aria-label="Cancelar el recorte">' + I('x') + '</button><div class="t"><b>Recortar</b><span class="note">Ajusta las cuatro esquinas</span></div><button class="btn p sm" data-act="scropok">Aplicar</button></div>' +
      '<div class="stage" style="' + dark + ';padding-bottom:40px;gap:16px"><div class="cropbox" id="crop"><img src="' + p.url + '" alt="Foto original" draggable="false"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon id="poly" points="' + c.tmp.map(q => q.join(',')).join(' ') + '" fill="rgba(232,69,31,.18)" stroke="#FF7A52" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>' + c.tmp.map((q, i) => '<span class="h" data-h="' + i + '" role="slider" aria-label="Esquina ' + (i + 1) + '" tabindex="0" style="left:' + q[0] + '%;top:' + q[1] + '%"></span>').join('') + '<span class="loupe" id="loupe" hidden></span></div>' +
      '<div class="row" style="width:min(460px,100%)"><button class="btn s" data-act="sauto">' + I('scan') + 'Detectar bordes</button><button class="btn s" data-act="sall">' + I('full') + 'Foto entera</button></div></div></div>';
  }
  if (c.view === 'page') {
    return '<div class="ed scpage"><div class="edtop"><button class="ibtn" data-act="srev" aria-label="Volver a la revisión">' + I('back') + '</button><div class="t"><b>Página ' + (c.idx + 1) + ' de ' + n + '</b><span class="note">Filtro ' + FILTERS[p.filter] + '</span></div><button class="btn p sm" data-act="srev">Listo</button></div>' +
      '<div class="stage" style="' + dark + ';padding-bottom:230px"><div class="res"><img id="sprev" src="' + p.thumb + '" alt="Vista previa de la página"></div></div>' +
      '<div class="dock"><div class="flt" role="group" aria-label="Filtros">' + Object.keys(FILTERS).map(k => '<button aria-pressed="' + (p.filter === k) + '" data-filter="' + k + '"><img data-fprev="' + k + '" src="' + p.thumb + '" alt="">' + FILTERS[k] + '</button>').join('') + '</div>' +
      '<div class="bar">' + [['scrop', 'Recortar', 'crop'], ['srot', 'Girar', 'rot'], ['sretake', 'Repetir', 'cam'], ['sdelp', 'Eliminar', 'trash']].map(b => '<button data-act="' + b[0] + '"' + (b[0] === 'sdelp' ? ' class="dng"' : '') + '>' + I(b[2]) + '<span>' + b[1] + '</span></button>').join('') + '</div></div></div>';
  }
  const ty = c.type || (c.mode === 'Carnet' ? 'Documento de identidad' : 'Otro'), dest = STYPES.find(t => t[0] === ty)[1];
  return '<div class="ed"><div class="edtop"><button class="ibtn" data-act="sclose" aria-label="Descartar el escaneo">' + I('x') + '</button><div class="t"><b>Revisar escaneo</b><span class="note">' + pagesLbl(n) + ', toca una para ajustarla</span></div></div>' +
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
    scDrop(c); S.sc = null; stamp('Guardado'); openDoc(d.id);
  } catch (e) { console.error(e); toast('No se pudo guardar: ' + e.message, 'warn'); } finally { busy(); }
}

/* ---------- firmas ---------- */
function pad(mode) {
  mode = mode || 'draw';
  const seg = '<div class="seg" role="group" aria-label="Cómo crear la firma"><button aria-pressed="' + (mode === 'draw') + '" data-padmode="draw">Dibujar</button><button aria-pressed="' + (mode === 'photo') + '" data-padmode="photo">Desde foto</button></div>';
  if (mode === 'photo') { sigPhoto(seg); return; }
  sheet('<h2>Crea tu firma</h2>' + seg + '<p class="note" style="margin:0;font-size:14px">Firma con el dedo o el ratón. Se guarda solo en este dispositivo.</p><canvas class="pad" id="pad" aria-label="Zona de firma"></canvas><div class="row"><button class="btn s" id="padClr">Borrar</button><button class="btn p" id="padOk" disabled>Guardar firma</button></div>', s => {
    const cv = s.querySelector('#pad'), r = cv.getBoundingClientRect(); cv.width = r.width * 2; cv.height = r.height * 2; const c = cv.getContext('2d'); c.scale(2, 2); c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = '#0F2A6B'; let on = false, last = null, mid = null, lw = 3, dirty = false; c.fillStyle = c.strokeStyle;
    // trazo de pluma: curvas suaves, más fino cuanto más rápido
    const mark = () => { if (!dirty) { dirty = true; s.querySelector('#padOk').disabled = false; } };
    const to = (x, y) => {
      const d = Math.hypot(x - last[0], y - last[1]); if (d < 1.2) return;
      const m = [(x + last[0]) / 2, (y + last[1]) / 2]; lw += (Math.max(1.7, 4 - d * .13) - lw) * .3;
      c.lineWidth = lw; c.beginPath(); c.moveTo(mid[0], mid[1]); c.quadraticCurveTo(last[0], last[1], m[0], m[1]); c.stroke(); last = [x, y]; mid = m;
    };
    const at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.addEventListener('pointerdown', e => { if (on) return; on = true; cv.setPointerCapture(e.pointerId); last = mid = at(e); lw = 3; c.beginPath(); c.arc(last[0], last[1], 1.5, 0, 7); c.fill(); mark(); });
    cv.addEventListener('pointermove', e => { if (!on) return; const ev = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (ev.length ? ev : [e]).forEach(v => to(...at(v))); });
    const lift = () => { if (on && last !== mid) { c.beginPath(); c.moveTo(mid[0], mid[1]); c.lineTo(last[0], last[1]); c.stroke(); } on = false; };
    cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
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
  sheet('<h2>Elige tu firma</h2>' + (S.sigs.length ? '<div class="sigpick">' + S.sigs.map((u, i) => '<button data-usesig="' + i + '" aria-label="Usar firma ' + (i + 1) + '"><img src="' + u + '" alt=""></button>').join('') + '</div>' : '<p class="note" style="margin:0;font-size:14px">Aún no tienes firmas guardadas. Crea una ahora:</p>') + '<div class="row"><button class="btn ' + (S.sigs.length ? 's' : 'p') + '" data-act="pad">Dibujar nueva</button><button class="btn s" data-act="padphoto">Desde foto</button></div>');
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
async function buildPdf(opts, d = S.d) {
  const busy = toastBusy(opts && opts.compress === 'strong' ? 'Comprimiendo el PDF…' : 'Preparando el PDF…');
  try { const bytes = await (await PDF()).exportPdf(d, opts); return new File([bytes], bare(d.name) + '.pdf', { type: 'application/pdf' }); }
  catch (e) { console.error(e); toast('No se pudo crear el PDF: ' + e.message, 'warn'); return null; }
  finally { busy(); }
}
function exportSheet() { FX.exportSheet(); }
async function pagesToImages(d) {
  const busy = toastBusy('Creando imágenes…'), files = [];
  try {
    for (let i = 0; i < d.pages.length; i++) {
      const out = await pageImage(d.pages[i], 1400);
      files.push(new File([await canvasToBlob(out, 'image/jpeg', .9)], bare(d.name) + (d.pages.length > 1 ? '-' + (i + 1) : '') + '.jpg', { type: 'image/jpeg' }));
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
  if (!S.docs.length) { S.after = { tab, tool }; pick('open'); return; }
  sheet('<h2>¿En qué documento?</h2><div class="list">' + S.docs.slice(0, 12).map(d => docRow(d, false)).join('') + '</div><button class="btn s" data-act="open">Abrir otro archivo</button>', () => { S.after = { tab, tool }; });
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
      S.d = d; S.dirty = false; S.find = null; S.zoom = 1; S.redo = []; dockWas = 'bar'; d.values = d.values || {}; d.fields = d.fields || []; S.undo = []; S.tool = null; S.place = null; S.selId = null; S.tab = 'leer'; canvases.clear(); thumbs.clear();
      if (S.after) { S.tab = S.after.tab || 'leer'; const t = S.after.tool; S.after = null; if (t === 'sig') setTimeout(sigPick, 200); else if (t === 'pdf2img') setTimeout(() => pagesToImages(d), 300); else if (t === 'merge') setTimeout(() => pick('merge'), 200); else if (t === 'search') setTimeout(openFind, 300); else if (FX.after(t)) { } else if (t && t !== 'fill') S.tool = t; else if (t === 'fill' && !d.fields.length) setTimeout(() => toast('Este documento no tiene campos de formulario. Usa «Añadir texto» para escribir donde quieras.'), 300); }
      if ((location.hash || '').slice(1) !== h) return;
    }
    if (m[1] === 'doc') {
      const old = document.querySelector('.doced .stage'), at = old && [old.scrollLeft, old.scrollTop];
      V.innerHTML = vEditor(S.d); if (at) { const st = document.querySelector('.doced .stage'); st.scrollLeft = at[0]; st.scrollTop = at[1]; }
      bindEditor();
    }
    else { V.innerHTML = vPaginas(S.d); bindPages(S.d); }
    setNav(''); return;
  }
  if (!/^(doc|paginas)/.test(h) && S.d) { const d = S.d, stale = S.dirty || d.tv !== THUMB; S.d = null; S.find = null; canvases.clear(); if (stale && docMeta(d.id)) { clearTimeout(saveT); if (S.dirty) db.putDoc(d); setTimeout(() => freshThumb(d), 450); } }
  if (h === 'archivos') { V.innerHTML = vArchivos(); setNav('archivos'); }
  else if ((m = h.match(/^tarjeta-(\w+)$/)) && S.wallet.find(w => w.id === m[1])) {
    if (!S.unlocked) { location.hash = 'archivos'; return; }
    V.innerHTML = vCard(S.wallet.find(w => w.id === m[1])); setNav('archivos');
    document.querySelectorAll('[data-blob]').forEach(async el => { el.style.backgroundImage = 'url(' + await blobUrl(el.dataset.blob) + ')'; });
  }
  else if (h === 'herramientas') { V.innerHTML = vHerr(); setNav('herramientas'); }
  else if (h === 'ajustes') {
    V.innerHTML = vAjustes(); setNav('ajustes');
    db.usage().then(u => { const el = $('#usage'); if (!el) return;
      const f = b => b < 1e9 ? (b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: b < 1e7 ? 1 : 0 }) + ' MB' : (b / 1073741824).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' GB';
      el.textContent = u ? f(u.usage) + ' de ' + f(u.quota) + ' disponibles' : 'No disponible en este navegador'; $('#meter').style.width = u ? Math.max(1.5, u.usage / u.quota * 100) + '%' : 0; }); segs();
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
    const q = $('#q'); q && q.addEventListener('input', e => { S.q = e.target.value; const on = !!S.q.trim(); $('#home').classList.toggle('searching', on); $('.recent').hidden = !on && S.docs.length < 2; $('#docs').innerHTML = docsHTML(on ? S.docs : S.docs.slice(1, 7)); });
  }
}

/* ---------- acciones (delegación de clics) ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-open],[data-tool],[data-tab],[data-sub],[data-usesig],[data-delsig],[data-delann],[data-folder],[data-theme],[data-copy],[data-pg],[data-smode],[data-sstep],[data-filter],[data-stype],[data-sdel],[data-padmode],[data-spcol],[data-card-edit],[data-card-del],[data-card-share],[data-search-go],[data-spage],[data-pact],[data-ctx],[data-menu],[data-sort]');
  if (!t) return;
  const ds = t.dataset;
  if (ds.open) { if (!t.closest('.scrim')) S.after = null; S.from = t.querySelector('.hp,.thumb'); closeSheet(); openDoc(ds.open); return; }
  if (ds.menu) return docMenu(ds.menu);
  if (ds.sort) { S.sort = ds.sort; db.kvSet('sort', S.sort); closeSheet(); render(); return; }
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
  if (ds.delsig !== undefined) { const i = +ds.delsig; confirmar('¿Eliminar esta firma?', '<img src="' + S.sigs[i] + '" alt="" class="sigprev">Se borrará de Mis firmas. Los documentos que ya firmaste no cambian.', 'Eliminar', async () => { S.sigs.splice(i, 1); await db.kvSet('sigs', S.sigs); render(); toast('Firma eliminada', 'ok'); }); return; }
  if (ds.delann) { e.stopPropagation(); const id = +ds.delann, [p] = findAnn(id); if (!p) return; snap(); p.ann = p.ann.filter(a => a.id !== id); save(); render(); toast('Elemento quitado', 'ok', ['Deshacer', undo]); return; }
  if (ds.folder !== undefined) { S.folder = ds.folder || null; render(); segs(); return; }
  if (ds.theme !== undefined) { S.theme = ds.theme; applyTheme(); db.kvSet('theme', S.theme); return; }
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
  if (a === 'open') { if (!t.closest('.scrim')) S.after = null; closeSheet(); pick('open'); }
  if (a === 'photo') { S.after = { tab: 'editar', tool: 'edit' }; pick('open', 'image/*'); }
  if (a === 'clearq') { S.q = ''; render(); }
  if (a === 'avisos') {
    const av = avisos(); sheet('<h2>Avisos</h2>' + (av.length ? av.map(x => '<a class="av ' + (S.read.includes(x.k) ? '' : 'un') + '" href="#' + x.to + '"><span class="qi">' + I('cal') + '</span><span style="flex:1"><b>' + esc(x.t) + '</b><span class="note" style="display:block">' + x.s + '</span></span></a>').join('') + '<button class="btn s" data-act="readall">Marcar todo como leído</button>' : '<p class="note" style="margin:0">No tienes avisos. Te avisaremos cuando un documento de tu cartera esté a punto de caducar.</p>'));
  }
  if (a === 'readall') { S.read = avisos().map(x => x.k); await db.kvSet('read', S.read); closeSheet(); render(); }
  if (a === 'unlock') { try { if (lockEnabled()) await unlockWithDevice(); S.unlocked = S.justOpen = true; tick(12); render(); } catch (er) { toast('No se pudo desbloquear. Inténtalo de nuevo.', 'warn'); } }
  if (a === 'lock') { S.unlocked = false; render(); }
  if (a === 'addId') { S.sc = newScan('Carnet'); location.hash = 'escanear'; }
  if (a === 'shownum') { S.showNum = !S.showNum; render(); }
  if (a === 'flip') { S.flip = !S.flip; const fl = $('.flip'); if (fl) { fl.classList.toggle('b', S.flip); t.lastChild.textContent = S.flip ? 'Ver anverso' : 'Ver reverso'; } else render(); }
  if (a === 'pad') pad();
  if (a === 'padphoto') pad('photo');
  if (a === 'spother') { SP.src = null; sigPhoto(); }
  if (a === 'undo') undo();
  if (a === 'redo') redo();
  if (a === 'sort') sortSheet();
  if (a === 'zoom1') zoomer && zoomer.to(1);
  if (a === 'export') exportSheet();
  if (a === 'docmenu') docMenu();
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
  if (s === 'search') return openFind();
  S.find = null;
  if (s === 'ocr') return FX.ocrDoc();
  if (s === 'copy') return copyText();
  if (s === 'share') return shareDoc(d);
  if (s === 'clear') { const n = count(d); if (!n) { toast('No hay anotaciones'); return; } confirmar('¿Quitar todas las anotaciones?', 'Se quitarán ' + n + (n > 1 ? ' elementos' : ' elemento') + ' que añadiste a este documento, firmas incluidas.', 'Quitar todo', () => { snap(); d.pages.forEach(p => p.ann = []); save(); render(); toast('Anotaciones quitadas', 'ok', ['Deshacer', undo]); }); return; }
  if (s === 'pages') { location.hash = 'paginas-' + d.id; return; }
  if (s === 'fill') { if (!d.fields.length) { toast('Este PDF no tiene campos de formulario. Usa «Añadir texto» para escribir donde quieras.'); return; } S.tool = S.tool === 'fill' ? null : 'fill'; render(); const f = document.querySelector('.fld-t'); f && S.tool && f.focus(); return; }
  if (s === 'img') { pick('annimg', 'image/*', false); return; }
  if (s === 'sig') { if (S.tool === 'sig') { S.tool = null; render(); return; } sigPick(); return; }
  S.tool = S.tool === s ? null : s; render();
}
function travel(from, to) {
  const u = from.pop(); if (!u || !S.d) return; to.push(annState()); S.selId = null; tick(6);
  const a = JSON.parse(u); S.d.pages.forEach(p => { if (a[p.id]) p.ann = a[p.id]; }); save(); render();
}
const undo = () => travel(S.undo, S.redo), redo = () => travel(S.redo, S.undo);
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
// Opciones de un documento, desde la lista o desde el propio editor.
function docMenu(id) {
  const open = S.d && (!id || S.d.id === id), d = open ? S.d : docMeta(id); if (!d) return;
  const r = (m, ic, t, sub, cls) => '<button class="doc one' + (cls || '') + '" data-m="' + m + '">' + I(ic) + '<span class="dt"><b>' + t + '</b></span>' + (sub ? '<span class="note">' + esc(sub) + '</span>' : '') + '</button>';
  const redraw = () => { if (open) render(); else refreshList().then(render); };
  sheet('<div class="dhead">' + thumbHTML(d) + '<span class="dt"><h2>' + esc(bare(d.name)) + '</h2><span class="note">' + metaHTML(d) + '</span></span></div>' +
    '<div class="list">' + r('sh', 'share', 'Compartir') + (open ? r('find', 'search', 'Buscar en el documento') + r('pg', 'pages', 'Organizar páginas') : '') + '</div>' +
    '<div class="list">' + r('ren', 'edit', 'Cambiar nombre') + r('mv', 'folder', 'Mover a carpeta', d.folder || '') + r('dup', 'copy', 'Duplicar') + '</div>' +
    '<div class="list">' + r('del', 'trash', 'Eliminar', '', ' dng') + '</div>', s => {
      const on = (m, fn) => { const b = s.querySelector('[data-m=' + m + ']'); if (b) b.onclick = fn; };
      on('sh', () => { closeSheet(); shareDoc(d); });
      on('find', () => { closeSheet(); openFind(); });
      on('ren', () => pedirTexto('Cambiar nombre', 'Nombre', bare(d.name), v => { d.name = v; if (open) { save(d, true); render(); } else db.putDoc(d).then(redraw); toast('Nombre cambiado', 'ok'); }));
      on('mv', () => sheet('<h2>Mover a carpeta</h2><div class="list">' + FOLDERS.concat([['', 'x']]).map(f => '<button class="doc one" data-f="' + f[0] + '">' + I(f[1]) + '<span class="dt"><b>' + (f[0] || 'Sin carpeta') + '</b></span>' + ((d.folder || '') === f[0] ? I('check') : '') + '</button>').join('') + '</div>', s2 => s2.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
        d.folder = b.dataset.f || null; closeSheet(); if (open) { save(d, true); render(); } else db.putDoc(d).then(redraw); toast(d.folder ? 'Movido a ' + d.folder : 'Quitado de la carpeta', 'ok');
      })));
      on('dup', async () => {
        closeSheet(); const c = structuredClone(d); c.id = db.uid(); c.name = bare(d.name) + ' (copia)'; c.created = c.updated = Date.now(); c.pages.forEach(p => { p.id = db.uid(); });
        await db.putDoc(c); await refreshList(); if (!open) render(); toast('Documento duplicado', 'ok', ['Abrir', () => openDoc(c.id)]);
      });
      on('pg', () => { closeSheet(); location.hash = 'paginas-' + d.id; });
      on('del', () => confirmar('¿Eliminar «' + esc(bare(d.name)) + '»?', 'Se borrará de este dispositivo con todo lo que le añadiste. No se puede deshacer.', 'Eliminar', async () => {
        clearTimeout(saveT); await db.deleteDoc(d); tick(12);
        if (open) { S.d = null; await refreshList(); location.hash = S.back; } else { await collapse(document.querySelector('[data-row="' + d.id + '"]')); await refreshList(); render(); }
        toast('Documento eliminado', 'ok');
      }));
    });
}
async function shareDoc(d) {
  const f = await buildPdf(null, d); if (!f) return;
  if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: f.name }).catch(() => { });
  else { download(f, f.name); toast('PDF descargado. Este navegador no permite compartir.', 'ok'); }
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
history.scrollRestoration = 'manual';
const ROOT = /^(inicio|archivos|herramientas|ajustes|)$/, depth = h => ROOT.test(h) ? 0 : /^paginas/.test(h) ? 2 : 1;
let lastHash = (location.hash || '#inicio').slice(1);
if (ROOT.test(lastHash)) S.back = lastHash || 'inicio';
addEventListener('hashchange', async () => {
  const old = lastHash, nh = (location.hash || '#inicio').slice(1), docOf = h => (h.match(/^doc-(\w+)/) || [])[1];
  if (nh === 'escanear' && old !== 'escanear') S.scFrom = /^(doc|paginas)/.test(old) ? 'inicio' : old;
  if (ROOT.test(old)) S.pos[old] = scrollY;
  if (ROOT.test(nh)) S.back = nh || 'inicio';
  lastHash = nh; S.sel = new Set(); closeSheet();
  const a = docOf(old), b = docOf(nh), back = depth(nh) < depth(old);
  const kind = depth(nh) === 0 && depth(old) === 0 ? 'tab' : nh === 'escanear' ? 'cover' : old === 'escanear' && ROOT.test(nh) ? 'uncover' : (b && ROOT.test(old)) || (a && ROOT.test(nh)) ? 'hoja' : back ? 'pop' : 'push';
  const from = S.from; S.from = null;
  const pageNow = () => { const g = [...document.querySelectorAll('.doced .page')]; return g.find(e => { const r = e.getBoundingClientRect(); return r.bottom > innerHeight * .4; }) || g[0]; };
  const fade = await screen(kind, async () => { await render(); segs(); window.scrollTo(0, back ? S.pos[nh] || 0 : 0); }, () => a ? pageNow() : from, () => b ? pageNow() : document.querySelector('[data-open="' + a + '"] :is(.hp,.thumb)'));
  if (fade) { V.classList.remove('enter'); void V.offsetWidth; V.classList.add('enter'); setTimeout(() => V.classList.remove('enter'), 300); }
});
addEventListener('scroll', () => document.body.classList.toggle('sc', scrollY > 46), { passive: true });
document.addEventListener('contextmenu', e => { const r = e.target.closest('.drow[data-row]'); if (r && !r.closest('.scrim')) { e.preventDefault(); docMenu(r.dataset.row); } });
// Atajos de teclado en el editor
document.addEventListener('keydown', e => {
  if (!S.d || !/^#doc/.test(location.hash) || document.querySelector('.scrim:not(.closing),.cropfs')) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (mod && k === 'f') { e.preventDefault(); openFind(); return; }
  if (e.target.closest && e.target.closest('input,textarea,[contenteditable=true]')) return;
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.key === 'Escape') { if (S.find) closeFind(); else if (S.selId) ctxAct('done'); else if (S.tool) ctxAct('tooldone'); return; }
  if (!S.selId) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); ctxAct('del'); return; }
  const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!mv || (e.target.closest && e.target.closest('.rz'))) return;
  e.preventDefault(); const [, n] = findAnn(S.selId), el = document.querySelector('.an[data-id="' + S.selId + '"]'); if (!n || !el) return; if (!e.repeat) snap();
  const q = e.shiftKey ? 2 : .4; n.x += mv[0] * q; n.y += mv[1] * q; el.style.left = n.x + '%'; el.style.top = n.y + '%'; save();
});
// La barra del editor sube con el teclado del móvil
if (window.visualViewport) { const kb = () => document.documentElement.style.setProperty('--kb', Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop)) + 'px'); visualViewport.addEventListener('resize', kb); visualViewport.addEventListener('scroll', kb); }
addEventListener('offline', () => { const o = document.createElement('div'); o.className = 'offl'; o.setAttribute('role', 'status'); o.textContent = 'Sin conexión. Todo sigue funcionando: tus documentos están en tu dispositivo.'; document.body.append(o); setTimeout(() => o.remove(), 4500); });
document.addEventListener('visibilitychange', () => { if (document.hidden && cameraOn()) { stopCam(); const cm = $('#cam'); cm && cm.remove(); } else if (!document.hidden && location.hash === '#escanear' && S.sc && S.sc.view === 'cam' && !$('#cam')) render(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) S.hiddenAt = Date.now(); else if (S.unlocked && Date.now() - (S.hiddenAt || 0) > 5 * 60000) { S.unlocked = false; if (/archivos|tarjeta/.test(location.hash)) render(); } });
let rsT, rsW = innerWidth; addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { if (Math.abs(innerWidth - rsW) < 24) return; rsW = innerWidth; if ($('#cam')) return; if (S.d && /^#doc/.test(location.hash) && !(document.activeElement && document.activeElement.isContentEditable)) mountPages(); segs(); }, 300); });

FX.init({ S, save, render, snap, addAnn, findAnn, pt, undo, toastBusy, buildPdf, pagesToImages, importFiles });
(async () => {
  [S.sigs, S.wallet, S.theme, S.read, S.sort] = await Promise.all([db.kvGet('sigs', []), db.kvGet('wallet', []), db.kvGet('theme', ''), db.kvGet('read', []), db.kvGet('sort', 'fecha')]);
  if (!SORTS[S.sort]) S.sort = 'fecha';
  applyTheme(); render();
  await refreshList(); S.loading = false;
  if (location.hash === '#compartido') { location.hash = 'inicio'; await importShared(); }
  else if (!/^#(doc|paginas)/.test(location.hash)) render();
  db.persist();
  if ('launchQueue' in window) launchQueue.setConsumer(async p => { const fs = await Promise.all((p.files || []).map(h => h.getFile())); if (fs.length) importFiles(fs); });
})();

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
