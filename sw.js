const CACHE = "bullopedia-v3";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // NSE live snapshot: hamesha network, cache kabhi nahi (late data fix).
  if (url.pathname.endsWith("nse-live.json")) { e.respondWith(fetch(e.request, { cache: "no-store" })); return; }
  const isData = (url.pathname.includes("/data/") && !url.pathname.endsWith("nse-live.json")) || url.pathname.endsWith("sectors.json") || url.pathname.endsWith("nse-universe.json");
  if (isData) {
    // Data: cache first, background update — click turant khulega
    e.respondWith(caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(e.request);
      // Speed: shard cache 12 ghante fresh maano — har scan par 44 file dobara download nahi hongi.
      // Daily snapshot ke baad pehla scan cache purana hone par khud refresh kar lega.
      if (hit) {
        const cachedAt = Date.parse(hit.headers.get("date") || "");
        if (cachedAt && Date.now() - cachedAt < 12 * 60 * 60 * 1000) return hit;
      }
      const network = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
      return hit || network;
    }));
  } else {
    // Page/code: network first, cache fallback
    e.respondWith(fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
  }
});
