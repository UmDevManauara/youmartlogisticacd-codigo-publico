const CACHE = "youmart-supply-v29",
  SHELL = [
    "/abastecimento/index.html",
    "/abastecimento/app.js",
    "/abastecimento/cleaning.js",
    "/pwa-progress.js",
    "/abastecimento/modal-scroll.js",
    "/abastecimento/style.css",
    "/abastecimento/icon.svg",
    "/abastecimento/tutorial-caixa.svg",
    "/abastecimento/tutorial-produto.svg",
    "/abastecimento/tutorial-quantidade.svg",
    "/abastecimento/youmart-logo.png",
    "/abastecimento/icon-192.png",
    "/abastecimento/icon-512.png",
    "/abastecimento/manifest.webmanifest",
    "/abastecimento/instalar.html",
  ];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("youmart-supply-") && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method === "GET" &&
    url.protocol === "https:" &&
    url.pathname.startsWith("/storage/v1/object/public/cd-product-images/")
  ) {
    e.respondWith(
      (async () => {
        const cache = await caches.open("youmart-product-photos-v1");
        const saved = await cache.match(e.request);
        if (saved) return saved;
        const result = await fetch(e.request);
        if (result.ok) {
          await cache.put(e.request, result.clone());
          const keys = await cache.keys();
          if (keys.length > 350) await cache.delete(keys[0]);
        }
        return result;
      })(),
    );
    return;
  }

  if (
    e.request.method !== "GET" ||
    new URL(e.request.url).origin !== self.location.origin ||
    !SHELL.includes(new URL(e.request.url).pathname)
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
