// Service worker: keeps a copy of the whole app on this device so it opens offline.
// VERSION changes whenever the files change, which makes browsers fetch the new copy.
const VERSION = "073cb14b3291";
const CACHE = "guitar-tab-" + VERSION;
const FILES = [
 "./",
 "LICENSE",
 "css/style.css",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "icons/logo.svg",
 "index.html",
 "js/app.js",
 "js/appearance.js",
 "js/model.js",
 "js/store.js",
 "js/tutorial.js",
 "manifest.webmanifest",
 "vendor/alphatab/LICENSE-alphaTab-MPL-2.0.txt",
 "vendor/alphatab/LICENSE-alphaTab-third-party.txt",
 "vendor/alphatab/alphaTab.core.min.mjs",
 "vendor/alphatab/alphaTab.min.mjs",
 "vendor/alphatab/alphaTab.worker.min.mjs",
 "vendor/alphatab/alphaTab.worklet.min.mjs",
 "vendor/alphatab/font/Bravura-FONTLOG.txt",
 "vendor/alphatab/font/Bravura-OFL-FAQ.txt",
 "vendor/alphatab/font/Bravura-OFL.txt",
 "vendor/alphatab/font/Bravura.otf",
 "vendor/alphatab/font/Bravura.woff",
 "vendor/alphatab/font/Bravura.woff2",
 "vendor/alphatab/soundfont/LICENSE",
 "vendor/alphatab/soundfont/sonivox.sf2",
 "vendor/fonts/LICENSE-archivo-black.txt",
 "vendor/fonts/LICENSE-atkinson-hyperlegible.txt",
 "vendor/fonts/LICENSE-jetbrains-mono.txt",
 "vendor/fonts/LICENSE-nunito.txt",
 "vendor/fonts/archivo-black-latin-400-normal.woff2",
 "vendor/fonts/atkinson-hyperlegible-latin-400-normal.woff2",
 "vendor/fonts/atkinson-hyperlegible-latin-700-normal.woff2",
 "vendor/fonts/jetbrains-mono-latin-400-normal.woff2",
 "vendor/fonts/jetbrains-mono-latin-700-normal.woff2",
 "vendor/fonts/nunito-latin-400-normal.woff2",
 "vendor/fonts/nunito-latin-700-normal.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("guitar-tab-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Answer from the saved copy first; fall back to the network.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || fetch(event.request))
  );
});
