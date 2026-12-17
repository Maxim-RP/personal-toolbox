import { createHash } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { posix } from "node:path";
import { pathToFileURL } from "node:url";
import pdfVendor from "../dev/pdf-validation/vendor/upstream.json" with { type: "json" };
import jsonVendor from "../utilities/json-viewer/vendor/jsonc-parser-3.3.1/checksums.json" with { type: "json" };
import { appVersion } from "../app/version.js";
import { releaseVersionPattern, supportsAsset } from "../offline/worker-source.js";
import { utilities } from "../utilities/registry.js";

const vendorRoot = "dev/pdf-validation/vendor/";
const vendorAssets = new Map(Object.entries(pdfVendor).flatMap(([bundle, { files }]) =>
  Object.entries(files).filter(([path]) => /\.(?:js|mjs|bcmap|pfb|ttf)$/.test(path))
    .map(([path, expected]) => [`${vendorRoot}${bundle}/${path}`, expected])));
const vendorDirectories = new Set([...vendorAssets.keys()].map((path) => posix.dirname(path) + "/"));

// Explicit inventory for the app and showcase. Keep tooling and fixtures out.
export const assetPaths = [
  "app/main.js",
  "app/offline.js",
  "app/router.js",
  "app/settings.js",
  "app/shell.css",
  "app/shell.js",
  "app/version.js",
  "assets/app-icon-180.png",
  "assets/app-icon-192.png",
  "assets/app-icon-512.png",
  "assets/app-icon.svg",
  "index.html",
  "manifest.webmanifest",
  "ui/checkbox-group.js",
  "ui/chevron.svg",
  "ui/file-drop.js",
  "ui/icon-button.js",
  "ui/icons.svg",
  "ui/picklist.js",
  "ui/showcase.css",
  "ui/showcase.html",
  "ui/showcase.js",
  "ui/tabs.js",
  "ui/ui.css",
  "ui/workspace.css",
  "ui/workspace.js",
  "utilities/image-converter.js",
  "utilities/image-converter/canvas.js",
  "utilities/image-converter/image-files.js",
  "utilities/image-converter/styles.css",
  "utilities/json-viewer.js",
  "utilities/json-viewer/document.js",
  "utilities/json-viewer/limits.js",
  "utilities/json-viewer/styles.css",
  "utilities/json-viewer/text-pages.js",
  "utilities/json-viewer/tree-view.js",
  "utilities/json-viewer/tree.js",
  "utilities/json-viewer/worker.js",
  "utilities/json-viewer/vendor/jsonc-parser-3.3.1/lib/esm/impl/edit.js",
  "utilities/json-viewer/vendor/jsonc-parser-3.3.1/lib/esm/impl/format.js",
  "utilities/json-viewer/vendor/jsonc-parser-3.3.1/lib/esm/impl/parser.js",
  "utilities/json-viewer/vendor/jsonc-parser-3.3.1/lib/esm/impl/scanner.js",
  "utilities/json-viewer/vendor/jsonc-parser-3.3.1/lib/esm/impl/string-intern.js",
  "utilities/json-viewer/vendor/jsonc-parser-3.3.1/lib/esm/main.js",
  "utilities/pdf-tools.js",
  "utilities/pdf-tools/edit.js",
  "utilities/pdf-tools/jobs.js",
  "utilities/pdf-tools/jpeg.js",
  "utilities/pdf-tools/limits.js",
  "utilities/pdf-tools/preview.js",
  "utilities/pdf-tools/results.js",
  "utilities/pdf-tools/styles.css",
  "utilities/pdf-tools/thumbnails.js",
  "utilities/pdf-tools/worker.js",
  "utilities/registry.js",
  ...vendorAssets.keys(),
];

const jsonVendorRoot = "utilities/json-viewer/vendor/jsonc-parser-3.3.1/";
const jsonVendorAssets = new Map(Object.entries(jsonVendor.files)
  .map(([path, expected]) => [jsonVendorRoot + path, expected]));

const workerSource = "offline/worker-source.js";
const workerEntry = "sw.js";
const root = new URL("../", import.meta.url);
const generatedWorker = new URL(workerEntry, root);
const assetPathPattern = /^(?:(?:app|assets|ui|utilities)\/[a-z\d][a-z\d./-]*|index\.html|manifest\.webmanifest)$/;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function readAsset(path) {
  const url = new URL(path, root);
  if (!(await lstat(url)).isFile()) throw new Error(`Not a regular asset: ${path}`);
  const bytes = await readFile(url);
  if (!bytes.length) throw new Error(`Empty asset: ${path}`);
  const upstream = vendorAssets.get(path) ?? jsonVendorAssets.get(path);
  if (upstream) {
    if (bytes.length !== upstream.bytes || hash(bytes) !== upstream.sha256) {
      throw new Error(`Vendor checksum mismatch: ${path}`);
    }
  } else if (!path.endsWith(".png") && bytes.includes("\r\n")) {
    throw new Error(`Save the release asset with LF line endings: ${path}`);
  }
  return bytes;
}

function localPath(from, reference) {
  if (reference.startsWith("#")) return undefined;
  if (/^(?:\/|\w+:)|[?\\%]/.test(reference)) {
    throw new Error(`Use a relative local reference in ${from}: ${reference}`);
  }
  const path = posix.normalize(posix.join(posix.dirname(from), reference.split("#")[0]));
  if (path.startsWith("../")) throw new Error(`Reference escapes the app in ${from}: ${reference}`);
  return path;
}

function references(path, bytes) {
  const source = bytes.toString("utf8");
  if (/\.(?:html|svg)$/.test(path)) {
    const tags = source.matchAll(/<(?:script|link|use|img|image|source|a)\b[^>]*>/gi);
    return [...tags].flatMap(([tag]) => [...tag.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]));
  }
  if (path.endsWith(".css")) {
    const urls = source.matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)|@import\s*["']([^"']+)["']/gi);
    return [...urls].map(([, url, imported]) => url ?? imported);
  }
  if (path.endsWith(".js")) {
    const imports = source.matchAll(/\b(?:import\s*(?:\(\s*|(?=["']))|\bfrom\s*)["']([^"']+)["']/g);
    const urls = source.matchAll(/\bnew URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)/g);
    return [...imports, ...urls].map(([, reference]) => reference);
  }
  if (path.endsWith(".webmanifest")) return JSON.parse(source).icons.map(({ src }) => src);
  return [];
}

export async function inspectInventory(paths = assetPaths) {
  const contents = new Map();
  for (const path of paths) {
    if ((!assetPathPattern.test(path) && !vendorAssets.has(path)) ||
        posix.normalize(path) !== path || !supportsAsset(path)) {
      throw new Error(`Invalid production asset path: ${path}`);
    }
    if (contents.has(path)) throw new Error(`Duplicate production asset: ${path}`);
    contents.set(path, await readAsset(path));
  }

  const discovered = new Set();
  function visit(path, from) {
    if (discovered.has(path) || path === workerEntry) return;
    if (!contents.has(path)) throw new Error(`Missing production asset ${path} (referenced by ${from})`);
    discovered.add(path);
    if (vendorAssets.has(path)) return;
    for (const reference of references(path, contents.get(path))) {
      const target = localPath(path, reference);
      if (!target) continue;
      if (vendorDirectories.has(target)) {
        for (const asset of vendorAssets.keys()) {
          if (posix.dirname(asset) + "/" === target) visit(asset, path);
        }
      } else {
        visit(target, path);
      }
    }
  }
  visit("index.html", "the app entry");

  for (const { id, load } of utilities) {
    const entry = String(load).match(/\bimport\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g);
    if (entry?.length !== 1) throw new Error(`Use a literal module import in the registry loader for ${id}`);
    const [reference] = references("utilities/registry.js", Buffer.from(String(load)));
    visit(localPath("utilities/registry.js", reference), `the registry loader for ${id}`);
  }
  for (const path of contents.keys()) {
    if (!discovered.has(path)) throw new Error(`Inventory entry has no discovered production reference: ${path}`);
  }
  return [...contents].map(([path, bytes]) => [path, hash(bytes)]);
}

export async function renderWorker() {
  if (!releaseVersionPattern.test(appVersion)) throw new Error(`Expected a numeric major.minor.patch version, got ${appVersion}`);
  const assets = await inspectInventory();
  const bytes = await readAsset(workerSource);
  const source = bytes.toString("utf8");
  if (references(workerSource, bytes).length || /\b(?:import|importScripts)\s*\(/.test(source)) {
    throw new Error("The worker source must be self-contained.");
  }
  const entries = assets.map((entry) => `  ${JSON.stringify(entry)},`).join("\n");
  const worker = `// Generated by node scripts/offline-release.mjs --write from ${workerSource}.\n\n${source}\nconst assets = [\n${entries}\n];\n\n`;
  const start = (fingerprint) => `startWorker({ version: "${appVersion}", fingerprint: "${fingerprint}", assets });\n`;
  return worker + start(hash(worker + start("")));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const expected = await renderWorker();
  if (process.argv[2] === "--write") {
    await writeFile(generatedWorker, expected);
    console.log(`Updated sw.js for ${appVersion}.`);
  } else {
    const actual = await readFile(generatedWorker, "utf8");
    if (actual !== expected) throw new Error("sw.js is stale. Review the release version and regenerate the offline inventory.");
    console.log(`Offline inventory valid for ${appVersion}.`);
  }
}
