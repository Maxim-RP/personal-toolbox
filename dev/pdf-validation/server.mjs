import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { pathToFileURL } from "node:url";

const here = new URL("./", import.meta.url);
const file = (path) => readFile(new URL(path, here));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const files = [
  "index.html", "validation.css", "main.js", "preview.js", "edit.js", "edit-worker.js", "fixtures.js", "limits.js", "jpeg.js", "signed-sample.js",
  "ui.css", "chevron.svg", "app-icon.svg",
];
const shared = {
  "ui.css": "../../ui/ui.css",
  "chevron.svg": "../../ui/chevron.svg",
  "app-icon.svg": "../../assets/app-icon.svg",
};
const mime = {
  html: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", svg: "image/svg+xml",
  bcmap: "application/octet-stream", pfb: "application/x-font-type1", ttf: "font/ttf",
};
const runtimeVendor = /\.(?:mjs|js|bcmap|pfb|ttf)$/;

export async function makeRelease(version = "0.0.1") {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error("Use a numeric release version.");
  const vendor = JSON.parse(await file("vendor/upstream.json"));
  const contents = new Map(await Promise.all(files.map(async (path) => [path, await file(shared[path] ?? path)])));
  let vendorBytes = 0;
  let runtimeBytes = 0;
  for (const [bundle, { files: artifacts }] of Object.entries(vendor)) {
    for (const [filename, expected] of Object.entries(artifacts)) {
      const path = `vendor/${bundle}/${filename}`;
      const bytes = await file(path);
      if (hash(bytes) !== expected.sha256 || bytes.length !== expected.bytes) throw new Error(`Vendor hash mismatch: ${path}`);
      vendorBytes += bytes.length;
      if (!runtimeVendor.test(filename)) continue;
      runtimeBytes += bytes.length;
      contents.set(path, bytes);
    }
  }

  const notices = JSON.parse(await file("vendor/notices/checksums.json"));
  let noticeBytes = 0;
  for (const [filename, expected] of Object.entries(notices)) {
    const bytes = await file(`vendor/notices/${filename}`);
    if (hash(bytes) !== expected.sha256 || bytes.length !== expected.bytes) throw new Error(`Notice hash mismatch: ${filename}`);
    noticeBytes += bytes.length;
  }

  // Exercise the real release logic with the extra MIME types needed by the
  // validation harness. The checked-in production worker is untouched.
  const source = (await file("../../offline/worker-source.js")).toString()
    .replace("const assetTypes = {", `const assetTypes = {
  mjs: /^(?:application|text)\\/(?:java|ecma)script$/,
  bcmap: /^application\\/octet-stream$/,
  pfb: /^(?:application\\/(?:octet-stream|x-font-type1)|font\\/type1)$/,
  ttf: /^(?:application\\/(?:octet-stream|x-font-ttf)|font\\/ttf)$/,`);
  const assets = [...contents].map(([path, bytes]) => [path, hash(bytes)]);
  const worker = `${source}
startWorker({ version: "${version}", fingerprint: "", assets: ${JSON.stringify(assets)} });
`;
  contents.set("sw.js", Buffer.from(worker.replace('fingerprint: ""', `fingerprint: "${hash(worker)}"`)));
  return { contents, assets, vendorBytes, runtimeBytes, noticeBytes };
}

export function previewServer(state, { scope = "/dev/pdf-validation/", tls, observerPath, onRequest = () => {} } = {}) {
  const handler = (request, response) => {
    onRequest(request);
    if (state.offline) return response.destroy();
    if (request.url === observerPath) {
      return response.writeHead(200, { "Content-Type": "text/html" }).end(`<!doctype html><title>Validation observer</title><link rel="icon" href="${scope}app-icon.svg">`);
    }
    if (request.url === "/" && request.method === "GET") return response.writeHead(302, { Location: scope }).end();
    const relative = request.url.startsWith(scope) ? request.url.slice(scope.length) : undefined;
    const filename = relative === "" ? "index.html" : relative;
    const bytes = ["GET", "HEAD"].includes(request.method) && state.release.contents.get(filename);
    if (!bytes) return response.writeHead(404, { "Cache-Control": "no-store" }).end();
    const content = filename === state.corrupt ? Buffer.from("Invalid release bytes") : bytes;
    const contentType = filename === state.badMime ? "text/plain" : mime[filename.split(".").at(-1)];
    response.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    }).end(content);
  };
  return tls ? createHttpsServer(tls, handler) : createServer(handler);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const state = { release: await makeRelease(process.env.PDF_VALIDATION_VERSION) };
  const cert = process.env.PDF_VALIDATION_CERT;
  const key = process.env.PDF_VALIDATION_KEY;
  if (Boolean(cert) !== Boolean(key)) throw new Error("Specify both PDF_VALIDATION_CERT and PDF_VALIDATION_KEY.");
  const tls = cert ? { cert: await readFile(cert), key: await readFile(key) } : undefined;
  const server = previewServer(state, { tls });
  const port = Number(process.env.PDF_VALIDATION_PORT ?? 3000);
  server.listen(port, "0.0.0.0", () => console.log(`PDF validation listening on port ${port} at /dev/pdf-validation/`));
}
