// Keeps every app file on the phone. Saved visits are in IndexedDB and are never touched here.
importScripts('version.js');

const PREFIX = 'site-visit-';
const CACHE = PREFIX + self.APP_VERSION;
const FILES = [
  './', 'app.css', 'app.js', 'logic.js', 'store.js', 'version.js', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-512.png', 'checklists/index.json',
];

const fresh = (path) => new Request(path, { cache: 'reload' });

async function install() {
  const checklists = await (await fetch(fresh('checklists/index.json'))).json();
  const cache = await caches.open(CACHE);
  // All or nothing: if one file fails, the version already on the phone stays in use.
  await cache.addAll([...FILES, ...checklists.map((file) => `checklists/${file}`)].map(fresh));
  await self.skipWaiting();
}

async function removeOldVersions() {
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
}

async function answer(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request.mode === 'navigate' ? './' : request)) ?? fetch(request);
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(removeOldVersions()));
self.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && new URL(event.request.url).origin === location.origin) {
    event.respondWith(answer(event.request));
  }
});
