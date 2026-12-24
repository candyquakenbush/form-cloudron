// SPDX-License-Identifier: AGPL-3.0-only
const name = "form-shell-4",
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
  // Never wait for a cache write to display the page. Only static assets
  // listed above are eligible. Personal responses stay out of Cache Storage.
  const network = fetch(e.request);
  e.waitUntil(network.then((r) => {
    if (!r.ok) return;
    const copy = r.clone();
    return caches.open(name).then(cache => cache.put(u.pathname, copy));
  }).catch(() => {}));
  e.respondWith(network.catch(() => caches.match(u.pathname)));
});
