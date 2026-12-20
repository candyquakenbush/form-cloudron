// SPDX-License-Identifier: AGPL-3.0-only
const name = "form-shell-2",
  paths = ["/", "/app.webmanifest", "/icon.svg"];
self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(name).then((c) => c.addAll(paths))),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("form-shell-") && k !== name)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== self.location.origin ||
    !paths.includes(u.pathname) ||
    e.request.method !== "GET"
  )
    return;
  e.respondWith(
    fetch(e.request)
      .then(async (r) => {
        if (r.ok) {
          const cache = await caches.open(name);
          await cache.put(u.pathname, r.clone());
        }
        return r;
      })
      .catch(() => caches.match(u.pathname)),
  );
});
