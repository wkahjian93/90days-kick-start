// Network first and always revalidated, so phones get updates as soon as they are online; falls back to the cache offline.
const CACHE = 'kick-start-v26';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'syllabus.js', 'logic.js', 'core.js', 'minutes.js', 'nosleep.js', 'm4a.js', 'mini.js', 'demo.js', 'config.js', 'manifest.webmanifest', 'icons/icon.svg', 'logo.png', 'mark.png', 'team.jpg'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
