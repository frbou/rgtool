// Cache hors connexion de l'app (les données restent dans l'iPhone, jamais ici).
const CACHE = 'rg-jourj-1.19.0'
const FICHIERS = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'jsQR.js', 'outils.js', 'outils-vue.js', 'timers.js', 'timers-vue.js']
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
// Réseau d'abord (mises à jour), cache si pas de connexion
self.addEventListener('fetch', (e) => {
  // Seulement les fichiers de l'app : la synchro en ligne (autre serveur) passe sans cache
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  const url = new URL(e.request.url)
  // Fichiers de l'app : on contourne le cache HTTP de Safari (10 min sur GitHub Pages) pour avoir la dernière version
  const reseau = url.origin === location.origin ? fetch(url.href.split('#')[0], { cache: 'no-cache' }) : fetch(e.request)
  e.respondWith(
    reseau
      .then((r) => {
        if (r.ok && new URL(e.request.url).origin === location.origin) {
          const copie = r.clone()
          caches.open(CACHE).then((c) => c.put(e.request, copie))
        }
        return r
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  )
})
