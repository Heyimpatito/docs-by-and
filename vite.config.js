import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), acceso: resolve(import.meta.dirname, 'acceso.html') } },
    target: 'es2022'
  },
  worker: { format: 'es' }
});
