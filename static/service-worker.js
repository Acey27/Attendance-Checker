const CACHE_NAME = "attendance-checker-v6";
const APP_SHELL = [
  "/",
  "/service-worker.js",
  "/static/app.js",
  "/static/style.css",
  "/static/pwa.js",
  "/static/manifest.json",
  "/static/icon.svg",
  "/static/vendor/three.min.js",
  "/static/vendor/tesseract.min.js",
  "/static/vendor/worker.min.js",
  "/static/vendor/tesseract-core.wasm.js",
  "/static/vendor/tesseract-core.wasm",
  "/static/vendor/tessdata/eng.traineddata.gz",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
