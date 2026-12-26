// Fait marcher l'app sans réseau.
const CACHE = 'pompes365-v2';
const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png',
  ...['app', 'camera', 'challenge', 'counter', 'hud', 'icons', 'messages', 'montage', 'plan', 'recorder', 'store', 'video'].map((n) => `js/${n}.js`),
  'vendor/mp4-muxer.mjs', 'vendor/mediapipe/vision_bundle.mjs', 'vendor/mediapipe/vision_wasm_internal.js',
  'vendor/mediapipe/vision_wasm_internal.wasm', 'vendor/mediapipe/pose_landmarker_lite.task',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Les gros fichiers ne changent pas : on les prend sur le téléphone. Pour le reste, la dernière
// version en ligne d'abord, pour que les corrections arrivent toutes seules.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(url.pathname.includes('/vendor/') ? fromCache(event.request) : fromNetwork(event.request));
});

async function fromCache(request) {
  return (await caches.match(request)) ?? keep(request, await fetch(request));
}
async function fromNetwork(request) {
  try {
    const response = await fetch(request, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
    return keep(request, response);
  } catch {
    return (await caches.match(request, { ignoreSearch: true })) ?? Response.error();
  }
}
async function keep(request, response) {
  if (response.ok && response.status === 200) await (await caches.open(CACHE)).put(request, response.clone());
  return response;
}
