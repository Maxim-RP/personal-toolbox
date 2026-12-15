const utilityRoute = /^#\/utilities\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function readRoute(hash) {
  if (hash === "" || hash === "#/") return { view: "catalog" };
  if (hash === "#/settings") return { view: "settings" };
  const match = utilityRoute.exec(hash);
  if (match) return { view: "utility", id: match[1] };
  return { view: "not-found" };
}

export function utilityHref(id) {
  return `#/utilities/${encodeURIComponent(id)}`;
}
