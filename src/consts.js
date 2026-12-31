export const TXT_COLOR = '#0F2A6B', PEN_COLOR = '#1A36B8';
export const TXT_K = 0.022;   // tamaño de letra = 2,2 % del ancho de página × escala
export const PEN_K = 0.004;   // grosor del lápiz = 0,4 % del ancho de página
// Trazo suavizado: curvas que pasan por los puntos medios. Mismo dibujo en pantalla, imagen y PDF.
// `at` convierte un punto [x %, y %] a las coordenadas de destino.
export function strokePath(pts, at) {
  const p = pts.map(at), f = v => v.toFixed(2), xy = q => f(q[0]) + ' ' + f(q[1]);
  if (p.length < 3) return 'M' + xy(p[0]) + 'L' + xy(p[p.length - 1]);
  let s = 'M' + xy(p[0]);
  for (let i = 1; i < p.length - 1; i++) s += 'Q' + xy(p[i]) + ' ' + xy([(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2]);
  return s + 'L' + xy(p[p.length - 1]);
}
