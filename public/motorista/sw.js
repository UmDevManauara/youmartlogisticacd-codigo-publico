const CACHE = "youmart-driver-v41";
const SHELL = [
  "/motorista/index.html",
  "/motorista/app.js",
  "/pwa-progress.js",
  "/motorista/modal-scroll.js",
  "/motorista/exceptions.js",
  "/motorista/style.css",
  "/motorista/icon.svg",
  "/motorista/icon-192.png",
  "/motorista/icon-512.png",
  "/motorista/manifest.webmanifest",
  "/motorista/instalar.html",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("youmart-driver-") && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (e) => {
  if (
    e.request.method !== "GET" ||
    !SHELL.includes(new URL(e.request.url).pathname) ||
    new URL(e.request.url).origin !== self.location.origin
  )
    return;
  e.respondWith(
    fetch(e.request, { cache: "no-store" })
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request)),
  );
});
