// Zoom del documento: pellizco con dos dedos, doble toque, Ctrl + rueda. El punto que tocas se queda bajo el dedo.
import { calm } from './motion.js';
export const ZMIN = 1, ZMAX = 4;
const clampZ = z => Math.max(ZMIN, Math.min(ZMAX, z));

export function bindZoom(stage, { get, set, start, end, free }) {
  let anchor = null, pinch = null, raf = 0;
  const grab = (x, y) => {
    let best = null, d = Infinity;
    stage.querySelectorAll('.pwrap').forEach(el => { const r = el.getBoundingClientRect(), k = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (k < d) { d = k; best = [el, r]; } });
    if (!best) return; const [el, r] = best; anchor = { el, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height };
  };
  const apply = (z, x, y) => {
    z = clampZ(z); set(z); stage.style.setProperty('--z', z);
    if (!anchor) return; const r = anchor.el.getBoundingClientRect();
    stage.scrollLeft += r.left + anchor.fx * r.width - x; stage.scrollTop += r.top + anchor.fy * r.height - y;
  };
  const glide = (to, x, y) => {
    cancelAnimationFrame(raf); grab(x, y); const from = get(), t0 = performance.now(), D = calm() ? 1 : 280; to = clampZ(to);
    const step = t => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); apply(from + (to - from) * e, x, y); if (k < 1) raf = requestAnimationFrame(step); else end(); };
    raf = requestAnimationFrame(step);
  };
  const two = e => { const [a, b] = e.touches; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
  stage.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return; cancelAnimationFrame(raf); start(); const t = two(e); grab(t.x, t.y); pinch = { d: t.d, z: get() };
  }, { passive: true });
  stage.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return; if (e.cancelable) e.preventDefault(); const t = two(e); apply(pinch.z * t.d / pinch.d, t.x, t.y);
  }, { passive: false });
  let tap = null;
  stage.addEventListener('touchend', e => {
    if (pinch) { if (e.touches.length < 2) { pinch = null; tap = null; end(); } return; }
    const c = e.changedTouches[0]; if (!free(e.target) || e.touches.length) { tap = null; return; }
    if (tap && e.timeStamp - tap.t < 300 && Math.hypot(c.clientX - tap.x, c.clientY - tap.y) < 26) { tap = null; e.preventDefault(); glide(get() > 1.05 ? 1 : 2.2, c.clientX, c.clientY); }
    else tap = { t: e.timeStamp, x: c.clientX, y: c.clientY };
  }, { passive: false });
  stage.addEventListener('touchcancel', () => { if (pinch) { pinch = null; end(); } });
  stage.addEventListener('gesturestart', e => e.preventDefault());
  stage.addEventListener('dblclick', e => { if (free(e.target)) glide(get() > 1.05 ? 1 : 2, e.clientX, e.clientY); });
  let wt; stage.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); grab(e.clientX, e.clientY); apply(get() * Math.exp(-e.deltaY * .008), e.clientX, e.clientY); clearTimeout(wt); wt = setTimeout(end, 180);
  }, { passive: false });
  const mid = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  return { to: z => glide(z, ...mid()) };
}
