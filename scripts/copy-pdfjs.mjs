// Copia a public/ lo que se sirve desde nuestro propio dominio, para que funcione sin conexión y sin CDN:
// fuentes estándar y cmaps de pdf.js, y el motor de OCR (Tesseract) con español e inglés.
import { cpSync, mkdirSync } from 'node:fs';
const src = 'node_modules/pdfjs-dist/';
mkdirSync('public/pdfjs', { recursive: true });
cpSync(src + 'standard_fonts', 'public/pdfjs/standard_fonts', { recursive: true });
cpSync(src + 'cmaps', 'public/pdfjs/cmaps', { recursive: true });
mkdirSync('public/tesseract/lang', { recursive: true });
cpSync('node_modules/tesseract.js/dist/worker.min.js', 'public/tesseract/worker.min.js');
for (const v of ['tesseract-core-relaxedsimd-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-lstm']) cpSync('node_modules/tesseract.js-core/' + v + '.wasm.js', 'public/tesseract/' + v + '.wasm.js');
for (const l of ['spa', 'eng']) cpSync('node_modules/@tesseract.js-data/' + l + '/4.0.0_best_int/' + l + '.traineddata.gz', 'public/tesseract/lang/' + l + '.traineddata.gz');
console.log('pdf.js y Tesseract copiados');
