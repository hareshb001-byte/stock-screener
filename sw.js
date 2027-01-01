// Bullopedia app-shell cache v207 — app jaisa turant khule, atka kabhi nahi.
const CACHE = "bullopedia-v207";
const revalidated = new Set();
const SHELL = ["./", "./index.html", "./styles.css?v=207", "./app.js?v=207",
  "./nse-stocks.js?v=207", "./minervini.js?v=207", "./bullopedia-intelligence.js?v=207",
  "./additional-info.js?v=207", "./news.html", "./news.js?v=207", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png", "./opening-logo.webp", "./brand-logo.jpg"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // NSE live snapshot: hamesha network, cache kabhi nahi (fresh data rule).
  if (url.pathname.endsWith("nse-live.json") || url.pathname.endsWith("stage2.json") || url.pathname.endsWith("NSEI.json")) { e.respondWith(fetch(e.request, { cache: "no-store" })); return; }
  const isData = (url.pathname.includes("/data/") && !url.pathname.endsWith("nse-live.json")) || url.pathname.endsWith("sectors.json") || url.pathname.endsWith("nse-universe.json");
  if (isData) {
    // Data: cache se turant. v152: har shard har baar dobara download+write
    // hota tha (34MB bojh) — ab session mein ek baar hi revalidate.
    e.respondWith(caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(e.request);
      if (hit && revalidated.has(url.pathname)) return hit;
      revalidated.add(url.pathname);
      const network = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
      if (hit) { e.waitUntil(network.catch(() => {})); return hit; }
      return network;
    }));
    return;
  }
  if (e.request.mode === "navigate") {
    // Page: fresh pehle, par slow net par 1.2s mein cache wala khul jaye — atka nahi.
    e.respondWith(caches.open(CACHE).then(async (cache) => {
      const isHome = url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
      const hit = await cache.match(isHome ? "./index.html" : e.request);
      const network = fetch(e.request).then((res) => { if (res.ok) cache.put(isHome ? "./index.html" : e.request, res.clone()); return res; });
      if (!hit) return network.catch(() => cache.match(isHome ? "./" : e.request));
      const timeout = new Promise((r) => setTimeout(() => r(hit), 6000));
      e.waitUntil(network.catch(() => {}));
      return Promise.race([network.catch(() => hit), timeout]);
    }));
    return;
  }
  // Version wala code/image: cache-first (naya version = naya URL), peeche update.
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(e.request);
    const network = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
    if (hit) { e.waitUntil(network.catch(() => {})); return hit; }
    return network;
  }));
});
