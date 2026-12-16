const assetTypes = {
  css: /^text\/css$/,
  html: /^text\/html$/,
  js: /^(?:application|text)\/(?:java|ecma)script$/,
  png: /^image\/png$/,
  svg: /^image\/svg\+xml$/,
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
