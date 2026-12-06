// Service worker of the installable phone app. Network first, always: a new publish shows up on the next open.
// The cache is only a fallback so the app still opens (and says it has no connection) without signal.
// Only this page's own files: Plex, plex.tv, the relay and the Cast SDK never go through here.
var CACHE = 'plex-sleek-v1';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // the page itself always asks the server again (no 10-minute browser cache): a publish shows on the next open
  e.respondWith(fetch(req, req.mode === 'navigate' ? { cache: 'no-cache' } : undefined).then(function (res) {
    if (res.ok && res.type === 'basic') {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
    }
    return res;
  }).catch(function () {
    var nav = req.mode === 'navigate';
    return caches.match(req, { ignoreSearch: nav }).then(function (hit) {
      return hit || (nav ? caches.match('./', { ignoreSearch: true }) : null);
    }).then(function (hit) { return hit || Response.error(); });
  }));
});
