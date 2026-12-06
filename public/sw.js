// Service worker: la app funciona sin conexión y recibe archivos compartidos.
const CACHE = 'dba-v1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/manifest.webmanifest']).catch(() => {}))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Compartir desde otra app (Android): guardamos los archivos y abrimos la app.
  if (req.method === 'POST' && url.pathname === '/compartir') {
    e.respondWith((async () => {
      const fd = await req.formData();
      const files = fd.getAll('files').filter(f => f && f.size);
      const c = await caches.open('dba-share');
      await c.put('/__shared', new Response(JSON.stringify(files.map((f, i) => ({ i, name: f.name, type: f.type })))));
      await Promise.all(files.map((f, i) => c.put('/__shared/' + i, new Response(f, { headers: { 'content-type': f.type } }))));
      return Response.redirect('/#compartido', 303);
    })());
    return;
  }
  if (req.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => {
      if (r.ok && !r.redirected && url.pathname === '/') caches.open(CACHE).then(c => c.put('/', r.clone()));
      return r;
    }).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdfjs/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/tesseract/') || /\.(png|webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) { const cl = r.clone(); caches.open(CACHE).then(c => c.put(req, cl)); } return r; })));
  }
});
