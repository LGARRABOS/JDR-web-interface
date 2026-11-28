/* Service worker du site (modèle : vite.config.ts y écrit la liste des fichiers).
 *
 * Garde sur l'ordinateur les fichiers lourds qui ne changent qu'avec une mise
 * en ligne : code (assets/, noms hachés), modèles 3D, textures, affiches,
 * icônes. Chaque fichier est rangé avec l'empreinte de son contenu : tant
 * qu'elle ne change pas, il est servi tout de suite, sans même demander au
 * serveur s'il a changé ; une nouvelle version arrive avec le nouveau
 * service worker (le navigateur le revérifie à chaque ouverture du site).
 *
 * Tout le reste (pages, /api, WebSocket, version.json) passe directement par
 * le réseau.
 */

/** chemin → empreinte du contenu */
const FILES = __JDR_FILES__;
const CACHE = 'jdr-static-v1';

const keyOf = (path) => `${path}?v=${FILES[path]}`;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Supprime ce qui ne fait plus partie de cette version du site.
      const cache = await caches.open(CACHE);
      for (const req of await cache.keys()) {
        const url = new URL(req.url);
        const v = url.searchParams.get('v');
        if (FILES[url.pathname] !== v) await cache.delete(req);
      }
      for (const name of await caches.keys())
        if (name.startsWith('jdr-static-') && name !== CACHE)
          await caches.delete(name);
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.search) return;
  if (!(url.pathname in FILES)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const key = keyOf(url.pathname);
      const hit = await cache.match(key);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.status === 200) {
        // Copie dans le cache sans retarder la réponse.
        const copy = res.clone();
        event.waitUntil(cache.put(key, copy).catch(() => {}));
      }
      return res;
    })()
  );
});
