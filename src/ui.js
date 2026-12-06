// Piezas de interfaz compartidas: iconos, avisos, hojas y confirmaciones.
const P = {
  back: '<path d="m15 6-6 6 6 6"/>', bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21a2 2 0 0 0 4 0"/>', warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v5M12 17.6v.1"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 10h8M8 14h5"/>',
  merge: '<path d="M8 3v6a4 4 0 0 0 4 4h0a4 4 0 0 1 4 4v4M16 3v6M8 21v-4"/>',
  sign: '<path d="M3 17c3-6 5 2 8-3s3 2 5 0 3-1 5-1"/><path d="M3 21h18"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>', pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
  hl: '<path d="M4 20h16"/><path d="m7 15 8-8 3 3-8 8H7z"/>', img: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 5 5 3-3 5 5"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5 9-10"/>', rot: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  folder: '<path d="M3 7h6l2 2h10v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', moon: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
  pages: '<rect x="4" y="3" width="11" height="14" rx="1"/><path d="M9 21h10a1 1 0 0 0 1-1V8"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  right: '<path d="m9 6 6 6-6 6"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>', idc: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h3"/>', book: '<path d="M4 5a2 2 0 0 1 2-2h5v18H6a2 2 0 0 1-2-2zM20 5a2 2 0 0 0-2-2h-5v18h5a2 2 0 0 0 2-2z"/>', word: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8 12l1.5 5 2.5-4 2.5 4 1.5-5"/>', zip: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>', redact: '<path d="M3 15h10M3 19h14"/><rect x="3" y="5" width="18" height="5" rx="1"/>', meta: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>', pdfimg: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="m8 17 3-3 2 2 3-3"/>', left: '<path d="m15 6-6 6 6 6"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>', down: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>', out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>'
};
// Iconos añadidos con el pulido móvil.
Object.assign(P, {
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  rotl: '<path d="M4 11a8 8 0 1 1 2.3 5.7"/><path d="M4 4v7h7"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  cam: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  minus: '<path d="M5 12h14"/>',
  filter: '<circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/>',
  checks: '<path d="m2 12 5 5L17 6M12 17l1 1L23 7"/>',
  board: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 21l4-5 4 5M7 9h6M7 12h3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'
});
export const I = (n, s) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"' + (s ? ' style="' + s + '"' : '') + '>' + P[n] + '</svg>';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = s => document.querySelector(s);
export const WM = '<span class="wm">docs<i>by and</i></span>';

let tt;
export function toast(m, type, act) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  type = type || (/No se pudo|Debe quedar|no tiene|No hay|Selecciona|Sigue sin|No encontr|demasiado/.test(m) ? 'warn' : /uardad|opiad|colocad|Añadid|lista|rellenad|desbloquead|unida|quitad|eliminad|deshecho|movid|descargad|creado|renombrad/.test(m) ? 'ok' : 'info');
  const t = document.createElement('div'); t.className = 'toast ' + type; t.setAttribute('role', 'status');
  t.innerHTML = '<span class="ti">' + I(type === 'ok' ? 'check' : type === 'warn' ? 'warn' : 'info') + '</span><span class="tm"></span>'; t.querySelector('.tm').textContent = m;
  if (act) { const b = document.createElement('button'); b.textContent = act[0]; b.onclick = () => { t.remove(); act[1](); }; t.append(b); }
  document.body.append(t); clearTimeout(tt); tt = setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, act ? 5200 : 3200);
}
export function stamp(txt) { const e = document.createElement('div'); e.className = 'stampfx'; e.setAttribute('aria-hidden', 'true'); e.innerHTML = '<span>' + esc(txt) + '</span>'; document.body.append(e); setTimeout(() => e.remove(), 1300); }

export function sheet(html, onOpen) {
  closeSheet();
  const s = document.createElement('div'); s.className = 'scrim';
  s.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + html + '</div>';
  s.addEventListener('click', e => { if (e.target === s) closeSheet(); });
  document.body.append(s); onOpen && onOpen(s);
  const f = s.querySelector('input:not([type=checkbox]):not([type=range]),button'); f && f.focus({ preventScroll: true });
  return s;
}
export function closeSheet() { document.querySelectorAll('.scrim').forEach(s => s.remove()); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

// Toda acción destructiva pasa por aquí antes de ejecutarse.
export function confirmar(t, m, label, fn) {
  sheet('<h2>' + t + '</h2><div class="note" style="margin:0;font-size:15px;line-height:1.45">' + m + '</div><div class="row"><button class="btn s" style="flex:1" data-no>Cancelar</button><button class="btn d" style="flex:1" data-ok>' + I('trash', 'width:18px;height:18px') + esc(label) + '</button></div>', s => {
    s.querySelector('[data-no]').onclick = closeSheet;
    s.querySelector('[data-ok]').onclick = () => { closeSheet(); fn(); };
  });
}

export function pedirTexto(t, label, val, ok, btn = 'Guardar') {
  sheet('<h2>' + esc(t) + '</h2><label class="fl">' + esc(label) + '<input id="ptv" value="' + esc(val) + '"></label><div class="row"><button class="btn s" data-no>Cancelar</button><button class="btn p" style="flex:2" data-ok>' + esc(btn) + '</button></div>', s => {
    const inp = s.querySelector('#ptv'); inp.select();
    const go = () => { const v = inp.value.trim(); if (!v) return; closeSheet(); ok(v); };
    s.querySelector('[data-no]').onclick = closeSheet; s.querySelector('[data-ok]').onclick = go;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  });
}

export function cuando(ts) {
  const d = new Date(ts), now = new Date();
  const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'Hoy, ' + hm;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Ayer, ' + hm;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function readAsDataURL(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); }); }

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
