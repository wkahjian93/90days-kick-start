// The app opens from this phone's own copy (at once, also with no internet). The newest files are fetched behind it and used the next time it opens.
// Change the number in CACHE with every release: phones then download the complete new set together.
const CACHE = 'kick-start-v28';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'syllabus.js', 'logic.js', 'core.js', 'minutes.js', 'nosleep.js', 'm4a.js', 'mini.js', 'demo.js', 'config.js', 'manifest.webmanifest', 'icons/icon.svg', 'logo.png', 'mark.png', 'team.jpg'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'no-cache'}))))); });
// other REDEFINE apps share this web address, so only this app's old copies are removed
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^kick-start-/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const fresh = fetch(e.request, {cache: 'no-cache'}).then(res => {
    if (!res.ok) return res;
    const copy = res.clone();
    return caches.open(CACHE).then(c => c.put(e.request, copy)).then(() => res, () => res);
  });
  fresh.catch(() => {});
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, {ignoreSearch: true})).then(hit => hit || fresh));
});
