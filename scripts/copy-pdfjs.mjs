// Copia las fuentes estándar y cmaps de pdf.js a public/ para que funcionen sin conexión.
import { cpSync, mkdirSync } from 'node:fs';
const src = 'node_modules/pdfjs-dist/';
mkdirSync('public/pdfjs', { recursive: true });
cpSync(src + 'standard_fonts', 'public/pdfjs/standard_fonts', { recursive: true });
cpSync(src + 'cmaps', 'public/pdfjs/cmaps', { recursive: true });
console.log('pdf.js assets copiados');
