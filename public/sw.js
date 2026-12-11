// Keeps the app's own files on the device so it opens without internet.
// Firebase traffic is never touched: Firestore has its own offline cache.
const CACHE = "ghar-hisab-v1";
const ROUTES = ["", "expenses/", "expenses/new/", "expenses/view/", "sections/", "budget/", "suppliers/", "suppliers/view/", "labour/", "pending/", "receipts/", "reports/", "trash/", "settings/", "calendar/", "materials/", "activity/"];
const scope = self.registration.scope; // ends with /

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(ROUTES.map((r) => c.add(scope + r).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !req.url.startsWith(scope)) return;
  const save = (res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  };
  if (url.pathname.includes("/_next/static/") || url.pathname.includes("/fonts/")) {
    // Fingerprinted files never change: cache first.
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(save)));
    return;
  }
  // Pages and data: fresh when online, cached copy when offline.
  e.respondWith(
    fetch(req)
      .then(save)
      .catch(() =>
        caches.match(req).then((hit) => hit || caches.match(req, { ignoreSearch: true })).then((hit) => hit || (req.mode === "navigate" ? caches.match(scope) : undefined)).then((hit) => hit || Response.error()),
      ),
  );
});
