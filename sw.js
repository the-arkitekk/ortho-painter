/* Çevrimdışı çalışma: yalnızca uygulama dosyaları saklanır, fotoğraf asla. Sürümü build.js damgalar. */
const V = 'ortho-a0a3d864d4';
const FILES = ['./', 'style.css', 'js/engine.js', 'js/export.js', 'js/share.js', 'js/app.js', 'js/worker.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('ortho-') && n !== V).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  // önce ağ: güncelleme hemen gelsin; ağ yoksa saklanan sürüm
  e.respondWith(fetch(r).catch(() => caches.match(r, { ignoreSearch: true }).then((m) => m || (r.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
