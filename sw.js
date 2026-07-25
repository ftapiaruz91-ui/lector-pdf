// Service worker: permite instalar la app y usarla sin conexión.
// Estrategia: "cache-first" — sirve desde caché y, si no está, va a la red y guarda.
const CACHE = "lectorpdf-v1";
const ASSETS = [
  "./", "./index.html", "./estilos.css", "./app.js",
  "./icon-192.png", "./icon-512.png", "./manifest.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(self.clients.claim());
});

// "Red primero": si hay internet, siempre trae la última versión y actualiza la
// caché; si no hay conexión, sirve lo guardado. Así no quedas con versiones viejas.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then((resp) => {
      const copia = resp.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {});
      return resp;
    }).catch(() => caches.match(e.request))
  );
});
