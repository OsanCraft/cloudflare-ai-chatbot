// Only cache public assets. Prompts, API replies and local history never enter this cache.
const version = "ember-shell-v3";
const assets = ["/", "/style.css", "/app.js", "/chat.js", "/install.js", "/ember.svg",
  "/media.js", "/phone.svg", "/manifest.webmanifest", "/ember-180.png", "/ember-192.png", "/ember-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("ember-shell-") && key !== version)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.search || !assets.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected) {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      return await cache.match(request) || Response.error();
    }
  })());
});
