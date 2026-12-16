import { assetForRequest, cachePrefix, fetchAsset, obsoleteCache } from "./worker-assets.js";

export function startWorker({ version, fingerprint, assets }) {
  const scope = self.registration.scope;
  const prefix = cachePrefix(scope);
  const cacheName = `${prefix}${version}:${fingerprint}`;
  const byURL = new Map(assets.map(([path, sha256]) => {
    const url = new URL(path, scope).href;
    return [url, { url, sha256 }];
  }));
  let population;

  async function cacheComplete() {
    const matches = await Promise.all([...byURL.keys()].map((url) => caches.match(url, { cacheName })));
    return matches.every(Boolean);
  }

  function populateCache() {
    population ??= (async () => {
      // Check every response before writing to Cache Storage, including during repairs.
      const responses = await Promise.all([...byURL.values()].map(fetchAsset));
      const cache = await caches.open(cacheName);
      for (const [index, url] of [...byURL.keys()].entries()) {
        await cache.put(url, responses[index]);
      }
      if (!await cacheComplete()) throw new Error("The offline cache is incomplete.");
    })().finally(() => { population = undefined; });
    return population;
  }

  self.addEventListener("install", (event) => {
    event.waitUntil(populateCache().catch(async (error) => {
      await caches.delete(cacheName).catch(() => {});
      throw error;
    }));
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil((async () => {
      // Keep the installed release if storage was cleared during the waiting period.
      if (!await cacheComplete()) return;
      const names = await caches.keys();
      await Promise.all(names.filter((name) => obsoleteCache(name, prefix, version)).map((name) => caches.delete(name)));
    })().catch(() => {}));
  });

  self.addEventListener("fetch", (event) => {
    const asset = assetForRequest(event.request, scope, byURL);
    if (!asset) return;
    event.respondWith((async () => {
      const cached = await caches.match(asset.url, { cacheName }).catch(() => undefined);
      // A storage eviction can fall back online only to the same release bytes.
      if (cached) return cached;
      try {
        return await fetchAsset(asset);
      } catch {
        if (event.request.mode !== "navigate") return Response.error();
        return new Response("Personal Toolbox could not load its saved files. Connect to the internet, close any open Personal Toolbox tabs and windows, then reopen the app.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
    })());
  });

  self.addEventListener("message", (event) => {
    const port = event.ports[0];
    const sourceURL = event.source?.url;
    if (!port || !sourceURL) return;
    const page = new URL(sourceURL);
    page.search = page.hash = "";
    if (page.href !== scope && page.href !== new URL("index.html", scope).href) return;

    const repair = event.data === "repair-offline";
    if (!repair && event.data !== "offline-status") return;
    event.waitUntil((async () => {
      if (repair && !await cacheComplete()) await populateCache();
      port.postMessage({ version, complete: await cacheComplete() });
    })().catch(() => port.postMessage({ version, complete: false })));
  });
}
