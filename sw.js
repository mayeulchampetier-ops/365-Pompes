// Fait marcher l'app sans réseau, et affiche le rappel de 20 h.
import { keyOf, newDay } from './js/challenge.js';
import { reminder } from './js/messages.js';
import { getSetting, loadDay } from './js/store.js';

const CACHE = 'pompes365-v1';
const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png',
  ...['app', 'camera', 'challenge', 'config', 'counter', 'hud', 'icons', 'messages', 'montage', 'plan', 'push', 'recorder', 'store', 'video'].map((n) => `js/${n}.js`),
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

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const key = keyOf(new Date());
    const day = (await loadDay(key).catch(() => null)) ?? newDay(key);
    const { title, body } = reminder(day, await getSetting('friend').catch(() => ''));
    await self.registration.showNotification(title, { body, icon: 'icons/192.png', tag: 'rappel' });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(([client]) => client?.focus() ?? self.clients.openWindow('./')));
});
