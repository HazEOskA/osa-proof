const CACHE = "osa-mission-replay-v2";
const CACHE_PREFIX = "osa-mission-replay-";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg", "./demo-snapshot.json"];

function assetUrls(html) {
  const urls = [];
  for (const match of html.matchAll(/\b(?:src|href)="(\.\/[^"]+)"/g)) urls.push(match[1]);
  return urls;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    const index = await cache.match("./index.html");
    if (index) {
      const assets = assetUrls(await index.text());
      if (assets.length) await cache.addAll(assets);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match("./index.html"))),
  );
});
