// Recortar y girar una imagen a pantalla completa. Devuelve el lienzo final o null si se cancela.
import { I } from './ui.js';
import { loadImage, rotateCanvas } from './scan.js';

export async function cropImage(src, opts = {}) {
  const img = await loadImage(src);
  let base = document.createElement('canvas'); base.width = img.naturalWidth; base.height = img.naturalHeight;
  base.getContext('2d').drawImage(img, 0, 0);
  let rot = 0, r = [0, 0, 100, 100]; // x, y, ancho, alto en %
  const el = document.createElement('div'); el.className = 'cropfs'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', opts.title || 'Recortar');
  el.innerHTML = '<div class="cf-top"><button class="cf-b" data-c="no" aria-label="Cancelar">' + I('x') + '</button><b>' + (opts.title || 'Recortar') + '</b><button class="cf-ok" data-c="ok">' + I('check') + 'Aplicar</button></div>' +
    '<div class="cf-stage"><div class="cf-box"><img alt="" draggable="false"><div class="cf-rect"><i data-h="nw"></i><i data-h="ne"></i><i data-h="se"></i><i data-h="sw"></i><i data-h="n"></i><i data-h="e"></i><i data-h="s"></i><i data-h="w"></i></div></div></div>' +
    '<div class="cf-bar">' + (opts.rotate === false ? '' : '<button data-c="rl">' + I('rotl') + 'Girar izq.</button><button data-c="rr">' + I('rot') + 'Girar der.</button>') + '<button data-c="all">' + I('full') + 'Todo</button></div>';
  document.body.append(el);
  const box = el.querySelector('.cf-box'), im = el.querySelector('img'), rect = el.querySelector('.cf-rect'), stage = el.querySelector('.cf-stage');
  const fit = () => {
    const sw = stage.clientWidth - 32, sh = stage.clientHeight - 32, k = Math.min(sw / base.width, sh / base.height);
    box.style.width = Math.round(base.width * k) + 'px'; box.style.height = Math.round(base.height * k) + 'px';
  };
  const paint = () => { Object.assign(rect.style, { left: r[0] + '%', top: r[1] + '%', width: r[2] + '%', height: r[3] + '%' }); };
  const show = () => { im.src = base.toDataURL(opts.png ? 'image/png' : 'image/jpeg', .85); fit(); paint(); };
  show();
  const onRs = () => fit(); addEventListener('resize', onRs);
  const MIN = 6;
  rect.addEventListener('pointerdown', e => {
    e.preventDefault(); const h = e.target.dataset.h || 'mv', b = box.getBoundingClientRect(), s = [e.clientX, e.clientY], o = r.slice();
    rect.setPointerCapture(e.pointerId);
    const mv = ev => {
      const dx = (ev.clientX - s[0]) / b.width * 100, dy = (ev.clientY - s[1]) / b.height * 100;
      let [x, y, w, hh] = o;
      if (h === 'mv') { x = Math.max(0, Math.min(100 - w, x + dx)); y = Math.max(0, Math.min(100 - hh, y + dy)); }
      else {
        if (h.includes('w')) { const nx = Math.max(0, Math.min(o[0] + o[2] - MIN, o[0] + dx)); w = o[0] + o[2] - nx; x = nx; }
        if (h.includes('e')) w = Math.max(MIN, Math.min(100 - o[0], o[2] + dx));
        if (h.includes('n')) { const ny = Math.max(0, Math.min(o[1] + o[3] - MIN, o[1] + dy)); hh = o[1] + o[3] - ny; y = ny; }
        if (h.includes('s')) hh = Math.max(MIN, Math.min(100 - o[1], o[3] + dy));
      }
      r = [x, y, w, hh]; paint();
    };
    const up = () => { rect.removeEventListener('pointermove', mv); rect.removeEventListener('pointerup', up); rect.removeEventListener('pointercancel', up); };
    rect.addEventListener('pointermove', mv); rect.addEventListener('pointerup', up); rect.addEventListener('pointercancel', up);
  });
  return new Promise(res => {
    const done = v => { removeEventListener('resize', onRs); removeEventListener('keydown', onKey); el.remove(); res(v); };
    const onKey = e => { if (e.key === 'Escape') done(null); }; addEventListener('keydown', onKey);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-c]'); if (!b) return; const c = b.dataset.c;
      if (c === 'no') return done(null);
      if (c === 'all') { r = [0, 0, 100, 100]; paint(); return; }
      if (c === 'rl' || c === 'rr') { const d = c === 'rr' ? 90 : 270; base = rotateCanvas(base, d); rot = (rot + d) % 360; r = [0, 0, 100, 100]; show(); return; }
      if (c === 'ok') {
        const x = Math.round(r[0] / 100 * base.width), y = Math.round(r[1] / 100 * base.height), w = Math.max(1, Math.round(r[2] / 100 * base.width)), h = Math.max(1, Math.round(r[3] / 100 * base.height));
        const out = document.createElement('canvas'); out.width = w; out.height = h; out.getContext('2d').drawImage(base, x, y, w, h, 0, 0, w, h);
        done({ canvas: out, rot, rect: { x: r[0] / 100, y: r[1] / 100, w: r[2] / 100, h: r[3] / 100 }, changed: rot !== 0 || r[2] < 99.9 || r[3] < 99.9, srcW: img.naturalWidth });
      }
    });
  });
}

// Gira una imagen (dataURL) 90° y devuelve otra dataURL del mismo tipo.
export async function rotateDataUrl(src, deg = 90) {
  const img = await loadImage(src), c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  const png = /^data:image\/png/.test(src);
  return rotateCanvas(c, deg).toDataURL(png ? 'image/png' : 'image/jpeg', .9);
}
