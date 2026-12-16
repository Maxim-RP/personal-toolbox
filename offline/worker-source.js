const assetTypes = {
  bcmap: /^application\/octet-stream$/,
  css: /^text\/css$/,
  html: /^text\/html$/,
  js: /^(?:application|text)\/(?:java|ecma)script$/,
  mjs: /^(?:application|text)\/(?:java|ecma)script$/,
  pfb: /^(?:application\/(?:octet-stream|x-font-type1)|font\/type1)$/,
  png: /^image\/png$/,
  svg: /^image\/svg\+xml$/,
  ttf: /^(?:application\/(?:octet-stream|x-font-ttf|font-sfnt)|font\/ttf)$/,
  webmanifest: /^application\/(?:manifest\+json|json)$/,
};

export const releaseVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function cachePrefix(scope) {
  return `personal-toolbox:assets:${encodeURIComponent(scope)}:`;
}

export function obsoleteCache(name, prefix, version) {
  if (!name.startsWith(prefix)) return false;
  const [previous, fingerprint, extra] = name.slice(prefix.length).split(":");
  if (extra !== undefined || !releaseVersionPattern.test(previous) || !/^[a-f0-9]{64}$/.test(fingerprint)) return false;

  const currentParts = version.split(".").map(Number);
  const previousParts = previous.split(".").map(Number);
  const difference = previousParts.findIndex((part, index) => part !== currentParts[index]);
  return difference !== -1 && previousParts[difference] < currentParts[difference];
}

export function supportsAsset(path) {
  const extension = path.split(".").at(-1);
  return Object.hasOwn(assetTypes, extension);
}

export function assetForRequest(request, scope, assets) {
  if (request.method !== "GET") return undefined;
  const url = new URL(request.url);
  url.hash = "";
  if (request.mode === "navigate") url.search = "";
  const key = url.href === scope ? new URL("index.html", scope).href : url.href;
  return assets.get(key);
}

export async function fetchAsset({ url, sha256 }) {
  const response = await fetch(url, { cache: "no-store", credentials: "omit", redirect: "error" });
  const extension = new URL(url).pathname.split(".").at(-1);
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (response.status !== 200 || response.url !== url || !assetTypes[extension]?.test(type)) {
    throw new Error(`Unexpected response for ${url}`);
  }
  const bytes = await response.clone().arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== sha256) throw new Error(`Release bytes do not match for ${url}`);
  return response;
}

export function startWorker({ version, fingerprint, assets }) {
  const scope = self.registration.scope;
  const prefix = cachePrefix(scope);
  const cacheName = `${prefix}${version}:${fingerprint}`;
  const byURL = new Map(assets.map(([path, sha256]) => {
    const url = new URL(path, scope).href;
    return [url, { url, sha256 }];
  }));
  let population;

  async function missingAssets() {
    const files = [...byURL.values()];
    const matches = await Promise.all(files.map(({ url }) => caches.match(url, { cacheName })));
    return files.filter((_, index) => !matches[index]);
  }

  function populateCache() {
    population ??= (async () => {
      const missing = await missingAssets();
      if (!missing.length) return;
      // Check every missing response before touching the cache and keep existing entries intact.
      const responses = await Promise.all(missing.map(fetchAsset));
      const cache = await caches.open(cacheName);
      for (const [index, { url }] of missing.entries()) {
        if (!await cache.match(url)) await cache.put(url, responses[index]);
      }
      if ((await missingAssets()).length) throw new Error("The offline cache is incomplete.");
    })().finally(() => { population = undefined; });
    return population;
  }

  self.addEventListener("install", (event) => {
    event.waitUntil(populateCache());
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil((async () => {
      // Refill files evicted while waiting before removing any older release.
      await populateCache();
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
      if (repair) await populateCache();
      port.postMessage({ version, complete: (await missingAssets()).length === 0 });
    })().catch(() => port.postMessage({ version, complete: false })));
  });
}
