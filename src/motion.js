// Movimiento: transiciones entre pantallas, control segmentado que desliza y pequeñas respuestas táctiles.
// Todo respeta «reducir movimiento» del sistema.
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const tick = (ms = 8) => { try { navigator.vibrate && navigator.vibrate(ms); } catch { } };

// El gesto de volver de iOS ya trae su propia animación: no la repetimos.
let uaMoved = false;
addEventListener('popstate', e => { uaMoved = !!e.hasUAVisualTransition; });

const HERO = 'hoja';
const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
/* kind: 'push' entra desde la derecha, 'pop' vuelve, 'hoja' la miniatura crece hasta ser la página, 'tab' cambio de pestaña.
   from() y to() devuelven el elemento que se transforma antes y después de `update`. */
export async function screen(kind, update, from, to) {
  const skip = uaMoved; uaMoved = false;
  if (skip || calm() || kind === 'tab' || !document.startViewTransition || document.hidden) { await update(); return kind === 'tab' && !skip; }
  let a = from && from(), b = null;
  if (!visible(a)) a = null;
  if (kind === 'hoja' && !a) kind = 'push';
  if (a) a.style.viewTransitionName = HERO;
  const root = document.documentElement; root.dataset.nav = kind;
  const vt = document.startViewTransition(async () => {
    if (a) a.style.viewTransitionName = '';
    await update();
    b = a && to && to(); if (visible(b)) b.style.viewTransitionName = HERO; else b = null;
  });
  vt.ready.catch(() => { });
  vt.finished.catch(() => { }).then(() => { if (b) b.style.viewTransitionName = ''; if (root.dataset.nav === kind) delete root.dataset.nav; });
  await vt.updateCallbackDone.catch(e => console.error(e));
  return false;
}

// Control segmentado: la pastilla blanca se desliza hasta la opción elegida.
const segAt = new Map();
export function segs(root = document) {
  root.querySelectorAll('.seg').forEach(seg => {
    const on = seg.querySelector('[aria-pressed=true]'); if (!on || !on.offsetWidth) return;
    const key = seg.getAttribute('aria-label') || '', pos = [on.offsetLeft, on.offsetWidth], old = seg._at || segAt.get(key);
    const put = p => { seg.style.setProperty('--x', p[0] + 'px'); seg.style.setProperty('--w', p[1] + 'px'); };
    if (!seg._at) { seg.classList.add('still'); put(old || pos); void seg.offsetWidth; seg.classList.remove('still'); }
    put(pos); seg._at = pos; segAt.set(key, pos); seg.classList.add('ready');
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest('.seg button'); if (!b) return;
  const seg = b.closest('.seg'); seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); segs(seg.parentElement);
}, true);

// Pliega una fila antes de quitarla de la lista.
export function collapse(el) {
  if (!el || calm() || !el.animate) return Promise.resolve();
  const h = el.offsetHeight; el.style.overflow = 'hidden'; el.style.minHeight = '0';
  return el.animate([{ height: h + 'px', opacity: 1 }, { height: h + 'px', opacity: 0, offset: .4 }, { height: '0px', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }).finished.catch(() => { });
}
