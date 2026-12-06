// Escáner: endereza la foto con las 4 esquinas (homografía) y aplica filtros por píxel.

export function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la imagen')); i.src = src; });
}

// Resuelve la homografía que lleva el rectángulo destino (0..W,0..H) a los 4 puntos origen.
function homography(dst, src) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  // Gauss
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  return b.map((v, i) => v / A[i][i]);
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// Tamaño real de una imagen, un vídeo o un lienzo.
export const dims = s => [s.naturalWidth || s.videoWidth || s.width, s.naturalHeight || s.videoHeight || s.height];

// corners: [[x%,y%]...] en orden arriba-izq, arriba-der, abajo-der, abajo-izq
export function warp(img, corners, maxSide = 2200) {
  const [iw, ih] = dims(img);
  const P = corners.map(c => [c[0] / 100 * iw, c[1] / 100 * ih]);
  let W = Math.max(dist(P[0], P[1]), dist(P[3], P[2])), H = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const k = Math.min(1, maxSide / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
  const sc = document.createElement('canvas'); sc.width = iw; sc.height = ih;
  const sctx = sc.getContext('2d', { willReadFrequently: true }); sctx.drawImage(img, 0, 0);
  const sd = sctx.getImageData(0, 0, iw, ih).data;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const octx = out.getContext('2d'); const od = octx.createImageData(W, H); const o = od.data;
  const h = homography([[0, 0], [W, 0], [W, H], [0, H]], P);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const den = h[6] * x + h[7] * y + 1;
      let u = (h[0] * x + h[1] * y + h[2]) / den, v = (h[3] * x + h[4] * y + h[5]) / den;
      // bilineal
      if (u < 0) u = 0; if (v < 0) v = 0; if (u > iw - 1.001) u = iw - 1.001; if (v > ih - 1.001) v = ih - 1.001;
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      const i00 = (y0 * iw + x0) * 4, i10 = i00 + 4, i01 = i00 + iw * 4, i11 = i01 + 4;
      const j = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        o[j + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
      }
      o[j + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

export const FILTERS = {
  original: 'Original', mejorado: 'Mejorado', bn: 'B/N', gris: 'Gris', sombras: 'Sin sombras'
};

// Filtros aplicados en píxeles (funciona igual en Safari, Chrome y Firefox).
export function applyFilter(canvas, f) {
  if (f === 'original') return canvas;
  const W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d', { willReadFrequently: true });
  const id = ctx.getImageData(0, 0, W, H), d = id.data;
  if (f === 'sombras' || f === 'bn') {
    // Normaliza la iluminación dividiendo por un fondo muy desenfocado.
    const s = 32, bw = Math.ceil(W / s), bh = Math.ceil(H / s);
    const bg = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let m = 0; const vals = [];
      for (let y = by * s; y < Math.min(H, by * s + s); y += 4) for (let x = bx * s; x < Math.min(W, bx * s + s); x += 4) {
        const i = (y * W + x) * 4; vals.push(.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]);
      }
      vals.sort((a, b) => a - b); m = vals[Math.floor(vals.length * .9)] || 255; bg[by * bw + bx] = Math.max(m, 40);
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      // interpolación bilineal del fondo
      const gx = Math.min(bw - 1.001, Math.max(0, x / s - .5)), gy = Math.min(bh - 1.001, Math.max(0, y / s - .5));
      const x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0;
      const x1 = Math.min(bw - 1, x0 + 1), y1 = Math.min(bh - 1, y0 + 1);
      const b = (bg[y0 * bw + x0] * (1 - fx) + bg[y0 * bw + x1] * fx) * (1 - fy) + (bg[y1 * bw + x0] * (1 - fx) + bg[y1 * bw + x1] * fx) * fy;
      const i = (y * W + x) * 4, k = 245 / b;
      if (f === 'bn') {
        const l = (.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]) * k;
        const v = l > 170 ? 255 : l < 110 ? 0 : (l - 110) / 60 * 255;
        d[i] = d[i + 1] = d[i + 2] = v;
      } else {
        for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * k);
      }
    }
  } else {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (f === 'gris') { const l = .299 * r + .587 * g + .114 * b; r = g = b = (l - 128) * 1.1 + 128; }
      if (f === 'mejorado') {
        const l = .299 * r + .587 * g + .114 * b;
        r = l + (r - l) * .85; g = l + (g - l) * .85; b = l + (b - l) * .85; // saturación .85
        r = (r * 1.08 - 128) * 1.25 + 128; g = (g * 1.08 - 128) * 1.25 + 128; b = (b * 1.08 - 128) * 1.25 + 128;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
  }
  ctx.putImageData(id, 0, 0);
  return canvas;
}

export const canvasToBlob = (c, type = 'image/jpeg', q = .88) => new Promise(r => c.toBlob(r, type, q));

// Detección sencilla de bordes del papel: busca la zona clara más grande.
export function autoCorners(img) {
  const [nw, nh] = dims(img); if (!nw || !nh) return null;
  const S = 160, k = S / Math.max(nw, nh);
  const w = Math.max(8, Math.round(nw * k)), h = Math.max(8, Math.round(nh * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  let sum = 0; for (let i = 0; i < w * h; i++) { L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; sum += L[i]; }
  // umbral de Otsu
  const hist = new Array(256).fill(0); for (const v of L) hist[v | 0]++;
  let best = 0, th = 128, wB = 0, sB = 0, tot = 0; for (let i = 0; i < 256; i++) tot += i * hist[i];
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = w * h - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (tot - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; th = t; } }
  // componente conectado claro más grande
  const lab = new Int32Array(w * h).fill(-1); let bestN = 0, bestId = -1, id = 0;
  for (let s = 0; s < w * h; s++) {
    if (lab[s] !== -1 || L[s] <= th) continue;
    const st = [s]; lab[s] = id; let n = 0;
    while (st.length) { const p = st.pop(); n++; const x = p % w, y = (p / w) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && lab[q] === -1 && L[q] > th) { lab[q] = id; st.push(q); } }
    if (n > bestN) { bestN = n; bestId = id; } id++;
  }
  if (bestN < w * h * .12) return null;
  // esquinas = extremos de x+y y x−y
  let tl = [w, h, Infinity], tr = [0, h, -Infinity], br = [0, 0, -Infinity], bl = [w, 0, Infinity];
  for (let p = 0; p < w * h; p++) if (lab[p] === bestId) { const x = p % w, y = (p / w) | 0;
    if (x + y < tl[2]) tl = [x, y, x + y]; if (x + y > br[2]) br = [x, y, x + y];
    if (x - y > tr[2]) tr = [x, y, x - y]; if (x - y < bl[2]) bl = [x, y, x - y]; }
  const pc = q => [Math.round(q[0] / w * 1000) / 10, Math.round(q[1] / h * 1000) / 10];
  const cs = [pc(tl), pc(tr), pc(br), pc(bl)];
  // si casi es toda la foto, no aporta
  const area = Math.abs((cs[0][0] * cs[1][1] - cs[1][0] * cs[0][1]) + (cs[1][0] * cs[2][1] - cs[2][0] * cs[1][1]) + (cs[2][0] * cs[3][1] - cs[3][0] * cs[2][1]) + (cs[3][0] * cs[0][1] - cs[0][0] * cs[3][1])) / 2;
  if (area < 1500) return null;
  return cs;
}

// Gira un lienzo en pasos de 90°.
export function rotateCanvas(c, deg) {
  deg = ((deg % 360) + 360) % 360; if (!deg) return c;
  const o = document.createElement('canvas'), odd = deg % 180 !== 0;
  o.width = odd ? c.height : c.width; o.height = odd ? c.width : c.height;
  const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}
