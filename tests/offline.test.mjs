import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { appVersion } from "../app/version.js";
import { assetForRequest, cachePrefix, fetchAsset, obsoleteCache } from "../offline/worker-assets.js";
import { assetPaths, inspectInventory, renderWorker } from "../scripts/offline-release.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url));

test("the release worker matches the version and hashes of production files", async () => {
  const worker = await read("sw.js");
  assert.equal(worker.toString(), await renderWorker(), "Bump the release version when needed and regenerate sw.js");
  assert.ok(worker.includes(`version: "${appVersion}"`));
  assert.equal((await read(".nojekyll")).length, 0);
});

test("the inventory covers the production dependency graph and rejects missing and extraneous paths", async () => {
  const inventory = await inspectInventory();
  assert.equal(inventory.length, assetPaths.length);
  for (const required of ["utilities/image-converter.js", "utilities/image-converter/canvas.js", "utilities/image-converter/styles.css", "ui/showcase.html", "ui/chevron.svg"]) {
    await assert.rejects(inspectInventory(assetPaths.filter((path) => path !== required)), /Missing production asset/);
  }
  await assert.rejects(inspectInventory([...assetPaths, assetPaths[0]]), /Duplicate production asset/);
  await assert.rejects(inspectInventory([...assetPaths, "app/../dev/main.js"]), /Invalid production asset/);
  await assert.rejects(inspectInventory([...assetPaths, "app/missing.js"]), /ENOENT/);
});

test("the manifest keeps its identity and resolves local install icons under either app scope", async () => {
  const manifest = JSON.parse(await read("manifest.webmanifest"));
  assert.equal(manifest.name, "Personal Toolbox");
  assert.equal(manifest.short_name, "Toolbox");
  assert.equal(manifest.display, "standalone");
  assert.match(manifest.theme_color, /^#[a-f\d]{6}$/i);
  assert.match(manifest.background_color, /^#[a-f\d]{6}$/i);
  for (const scope of ["https://example.test/", "https://example.test/personal-toolbox/"]) {
    for (const key of ["id", "start_url", "scope"]) {
      assert.equal(manifest[key], "./");
      assert.equal(new URL(manifest[key], `${scope}manifest.webmanifest`).href, scope);
    }
  }
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(({ sizes }) => sizes === `${size}x${size}`);
    assert.deepEqual(icon.purpose.split(" ").sort(), ["any", "maskable"]);
    const png = await read(icon.src);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const html = (await read("index.html")).toString();
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="apple-touch-icon" href="\.\/assets\/app-icon-180\.png"/);
  const apple = await read("assets/app-icon-180.png");
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
});

test("cache cleanup is limited to older application releases in exactly the same scope", () => {
  const fingerprint = "a".repeat(64);
  const root = cachePrefix("https://example.test/");
  const project = cachePrefix("https://example.test/personal-toolbox/");
  assert.notEqual(root, project);
  const old = `0.1.9:${fingerprint}`;
  assert.equal(obsoleteCache(project + old, project, "0.1.10"), true);
  for (const key of [root + old, project + `0.1.10:${fingerprint}`, project + `0.2.0:${fingerprint}`,
    project + "utility-storage", project + `${old}:extra`, "unrelated-cache"]) {
    assert.equal(obsoleteCache(key, project, "0.1.10"), false, key);
  }
});

test("the worker selects exact app requests and normalizes entry navigations", () => {
  const scope = "https://example.test/personal-toolbox/";
  const asset = { url: `${scope}index.html` };
  const assets = new Map([[asset.url, asset]]);
  const select = (url, method = "GET", mode = "navigate") => assetForRequest({ url, method, mode }, scope, assets);
  assert.equal(select(scope), asset);
  assert.equal(select(`${scope}#/utilities/image-converter`), asset);
  assert.equal(select(`${scope}?source=test`), asset);
  assert.equal(select(asset.url), asset);
  assert.equal(select(`${asset.url}?other=1`, "GET", "cors"), undefined);
  for (const url of [`${scope}dev/`, "https://example.test/index.html", "https://other.test/personal-toolbox/index.html", "blob:https://example.test/local"]) {
    assert.equal(select(url), undefined);
  }
  assert.equal(select(asset.url, "POST"), undefined);
  assert.equal(select(asset.url, "HEAD"), undefined);
});

test("a release asset requires fresh transport, the expected response type and exact bytes", async (t) => {
  const url = "https://example.test/personal-toolbox/index.html";
  const body = "<!doctype html><title>Personal Toolbox</title>";
  const sha256 = createHash("sha256").update(body).digest("hex");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => response);
  function serve(text, type, status = 200, finalURL = url) {
    const result = new Response(text, { status, headers: { "content-type": type } });
    Object.defineProperty(result, "url", { value: finalURL });
    return result;
  }
  let response = serve(body, "text/html; charset=utf-8");
  assert.equal(await (await fetchAsset({ url, sha256 })).text(), body);
  assert.deepEqual(fetchMock.mock.calls[0].arguments, [url, { cache: "no-store", credentials: "omit", redirect: "error" }]);
  response = serve(body, "text/css");
  await assert.rejects(fetchAsset({ url, sha256 }), /Unexpected response/);
  response = serve(body, "text/html", 404);
  await assert.rejects(fetchAsset({ url, sha256 }), /Unexpected response/);
  response = serve(body, "text/html", 200, "https://example.test/other.html");
  await assert.rejects(fetchAsset({ url, sha256 }), /Unexpected response/);
  response = serve(`${body} stale`, "text/html");
  await assert.rejects(fetchAsset({ url, sha256 }), /Release bytes do not match/);
});
