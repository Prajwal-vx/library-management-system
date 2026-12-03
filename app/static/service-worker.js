const VERSION = "shelfwise-v4";
const ESSENTIALS = ["/static/style.css", "/static/app.js", "/static/preferences.js", "/static/live.js", "/static/favicon.svg", "/static/manifest.webmanifest", "/static/offline.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ESSENTIALS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname === "/api/discovery/search") {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) caches.open(VERSION).then((cache) => cache.put(request, response.clone()));
      return response;
    }).catch(async () => {
      const cached = await caches.match(request);
      return cached || new Response(JSON.stringify({ query: url.searchParams.get("q") || "", results: [], suggestions: [], offline: true }),
        { status: 200, headers: { "Content-Type": "application/json", "X-Library-Offline": "1" } });
    }));
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname === "/login" || url.pathname === "/logout") return;
  if (url.pathname.startsWith("/static/")) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) caches.open(VERSION).then((cache) => cache.put(request, response.clone()));
      return response;
    })));
    return;
  }
  if (url.pathname === "/books") {
    event.respondWith(fetch(request).catch(() => caches.match("/static/offline.html")));
  }
});
