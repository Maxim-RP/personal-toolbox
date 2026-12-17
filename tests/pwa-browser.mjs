// Run with Node.js 24 and an existing Chromium binary. No browser package is required.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { appVersion } from "../app/version.js";
import { assetPaths } from "../scripts/offline-release.mjs";
import { compressA4Scan, prepareA4Scan, testA4Thumbnail, testPdfCold, testPdfUI } from "./pdf-browser-smoke.mjs";
import { benchmarkJsonViewer } from "./json-viewer-benchmark.mjs";
import { testJsonViewer } from "./json-viewer-browser.mjs";
import { captureControls, testShowcaseControls } from "./shared-controls-browser.mjs";

const subpath = "/personal-toolbox/";
const previousDirectory = process.env.PWA_PREVIOUS_DIR;
const increment = (version) => version.replace(/\d+$/, (patch) => String(Number(patch) + 1));
const nextVersion = increment(appVersion);
const evictedVersion = increment(nextVersion);
const type = { bcmap: "application/octet-stream", css: "text/css", html: "text/html", js: "text/javascript",
  mjs: "text/javascript", pfb: "application/x-font-type1", png: "image/png", svg: "image/svg+xml",
  ttf: "font/ttf", webmanifest: "application/manifest+json" };
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const file = (path) => readFile(new URL(`../${path}`, import.meta.url));
const original = new Map(await Promise.all([...assetPaths, "sw.js"]
  .map(async (path) => [path, await file(path)])));
let previousFiles;
let previousVersion;
if (previousDirectory) {
  const worker = await readFile(join(previousDirectory, "sw.js"));
  previousVersion = worker.toString().match(/startWorker\(\{ version: "(0\.1\.[12]|0\.2\.[0123])"/)?.[1];
  assert.ok(previousVersion, "PWA_PREVIOUS_DIR must contain a supported previous release from v0.1.1 through v0.2.3");
  const inventory = JSON.parse(worker.toString().match(/const assets = (\[[\s\S]*?\n\]);/)[1].replace(/,\n\]$/, "\n]"));
  previousFiles = new Map(await Promise.all(inventory.map(async ([path, digest]) => {
    const bytes = await readFile(join(previousDirectory, path));
    assert.equal(hash(bytes), digest, `v${previousVersion} release asset ${path}`);
    return [path, bytes];
  })));
  previousFiles.set("sw.js", worker);
}

function release(version) {
  const files = new Map(original);
  const versionSource = original.get("app/version.js").toString().replace(appVersion, version);
  const worker = original.get("sw.js").toString()
    .replace(hash(original.get("app/version.js")), hash(versionSource))
    .replace(`version: "${appVersion}"`, `version: "${version}"`)
    .replace(/fingerprint: "[a-f\d]{64}"/, 'fingerprint: ""');
  files.set("app/version.js", Buffer.from(versionSource));
  files.set("sw.js", Buffer.from(worker.replace('fingerprint: ""', `fingerprint: "${hash(worker)}"`)));
  return files;
}

let offline = false;
let projectFiles = original;
let malfunction;
const requests = [];
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  const project = path.startsWith(subpath);
  const name = (project ? path.slice(subpath.length) : path.slice(1)) || "index.html";
  requests.push({ path, method: request.method, offline, worker: request.headers["service-worker"] });
  if (offline) return response.destroy();
  if (project && malfunction?.name === name) {
    await malfunction.wait;
    if (!response.destroyed) response.writeHead(malfunction.status, { "Content-Type": type[name.split(".").at(-1)], "Cache-Control": "no-store" }).end(malfunction.body);
    return;
  }
  const data = (project ? projectFiles : original).get(name);
  response.writeHead(data ? 200 : 404, {
    "Content-Type": type[name.split(".").at(-1)] ?? "text/plain",
    "Cache-Control": "no-store",
  }).end(data);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const workspace = await mkdtemp(join(tmpdir(), "personal-toolbox-pwa-"));
const downloads = join(workspace, "downloads");
await mkdir(downloads);
const browser = spawn(process.env.CHROMIUM ?? "chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage",
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2",
  "--disable-background-networking", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${workspace}/profile`, "about:blank"],
{ stdio: ["ignore", "ignore", "pipe"] });
let browserLog = "";
browser.stderr.on("data", (chunk) => { browserLog += chunk; });
browser.on("error", (error) => { browserLog += error.message; });

async function until(check, label, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}

let socket;
try {
  const debugURL = await until(() => browserLog.match(/DevTools listening on (ws:\/\/\S+)/)?.[1], "Chromium DevTools");
  socket = new WebSocket(debugURL);
  await once(socket, "open");
  let sequence = 0;
  const pending = new Map();
  const pageRequests = [];
  const browserErrors = [];
  const workerErrors = [];
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Network.requestWillBeSent") pageRequests.push(message.params.request);
    if (message.method === "ServiceWorker.workerErrorReported") workerErrors.push(message.params.errorMessage);
    if (message.method === "Runtime.exceptionThrown") browserErrors.push(message.params.exceptionDetails);
    if (!message.id) return;
    const { resolve, reject, timer } = pending.get(message.id) ?? {};
    pending.delete(message.id);
    clearTimeout(timer);
    if (message.error) reject?.(new Error(message.error.message));
    else resolve?.(message.result);
  });

  function send(method, params = {}, sessionId) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`DevTools request timed out: ${method}`));
      }, 30_000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  async function tab(browserContextId) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    await Promise.all([cdp("Page.enable"), cdp("Runtime.enable"), cdp("Network.enable"), cdp("ServiceWorker.enable")]);
    return {
      cdp,
      async eval(expression) {
        const { result, exceptionDetails } = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
        if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
        return result.value;
      },
      async open(path) {
        const result = await cdp("Page.navigate", { url: origin + path });
        assert.equal(result.errorText, undefined, path);
      },
      close: () => send("Target.closeTarget", { targetId }),
    };
  }

  const status = async (page, message) => {
    try {
      await until(() => page.eval(`document.querySelector("#app-main [role=status]")?.textContent.includes(${JSON.stringify(message)})`), message);
    } catch (error) {
      const actual = await page.eval('document.querySelector("#app-main")?.textContent.trim().slice(0, 500)').catch(() => undefined);
      console.error({ actual, workerErrors, recentRequests: requests.slice(-15) });
      throw error;
    }
  };
  const utility = async (page) => {
    await page.open(`${subpath}#/utilities/image-converter`);
    await until(() => page.eval('Boolean(document.querySelector("#converter-input"))'), "converter mounted");
  };
  const controlled = (page, scope) => page.eval(`navigator.serviceWorker.controller?.scriptURL === ${JSON.stringify(`${origin}${scope}sw.js`)}`);
  const retryOffline = (page) => page.eval('[...document.querySelectorAll("button")].find(button => button.textContent === "Retry offline setup").click()');
  const updateWorker = (page) => page.eval('(async () => { const registration = await navigator.serviceWorker.getRegistration(); await registration.update(); })()');
  const converterSmoke = (await file("tests/browser-smoke.mjs")).toString().replace("export async function", "async function");
  const savedPng = async (name, width, height) => {
    await until(async () => (await readdir(downloads)).includes(name), `${name} saved to disk`);
    const png = await readFile(join(downloads, name));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], name);
    return png;
  };

  console.log((await send("Browser.getVersion")).product);
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const { browserContextId } = await send("Target.createBrowserContext");
  const unsupported = await tab(browserContextId);
  await unsupported.cdp("Page.addScriptToEvaluateOnNewDocument", { source: 'Object.defineProperty(window, "caches", { value: undefined })' });
  await unsupported.open(`${subpath}#/settings`);
  await status(unsupported, "Offline support unavailable");
  await utility(unsupported);
  await send("Target.disposeBrowserContext", { browserContextId });
  let releaseFirstFailure;
  const firstFailure = new Promise((resolve) => { releaseFirstFailure = resolve; });
  malfunction = { name: "utilities/image-converter/styles.css", status: 404, body: "", wait: firstFailure };
  const setup = await tab();
  try {
    await setup.open(`${subpath}#/settings`);
    await status(setup, "Preparing offline files");
    assert.equal(await controlled(setup, subpath), false);
  } finally {
    releaseFirstFailure();
  }
  await status(setup, "Offline setup failed");
  assert.equal(await controlled(setup, subpath), false);
  assert.equal(await setup.eval('document.querySelector("h1").textContent'), "Settings");
  malfunction = undefined;
  await retryOffline(setup);
  await status(setup, "Reopen this page");
  assert.equal(await controlled(setup, subpath), false);
  assert.equal(await setup.eval('(async () => (await navigator.serviceWorker.getRegistration()).scope)()'), origin + subpath);
  const manifest = await setup.cdp("Page.getAppManifest");
  assert.equal(manifest.url, `${origin}${subpath}manifest.webmanifest`);
  assert.deepEqual(manifest.errors, []);
  console.log("PASS project scope, manifest and CSP, unavailable offline support, missing-asset failure, retry, and first-load control boundary");
  await setup.close();

  offline = true;
  const converter = await tab();
  await utility(converter);
  assert.equal(await controlled(converter, subpath), true);
  for (const width of [320, 375, 1200]) {
    await converter.cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
    for (const theme of ["dark", "light"]) {
      await converter.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      assert.equal(await converter.eval(`(() => {
        const button = document.getElementById("converter-add");
        const size = button.getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth && size.height >= 44 && size.width >= 44 &&
          button.querySelector("use").href.baseVal.endsWith("#upload") &&
          getComputedStyle(button.closest(".pt-drop-zone")).borderStyle === "dashed";
      })()`), true, `${width}px Image Converter in ${theme}`);
    }
  }
  assert.match(await converter.eval(`(async () => { ${converterSmoke}\nreturn runConverterSmoke({ download: true }); })()`), /^Passed/);
  await savedPng("smoke-large.png", 15, 9);
  const mpfOutput = await savedPng("smoke-mpf.png", 20, 12);
  const [red, , blue] = await converter.eval(`(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(mpfOutput.toString("base64"))}), char => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    bitmap.close();
    return [...canvas.getContext("2d").getImageData(0, 0, 1, 1).data];
  })()`);
  assert.ok(red > 180 && blue < 80, "The saved MPF conversion must show the red primary JPEG.");
  console.log("PASS MPF primary pixels and dimensions in a saved download, truncated primary rejection, linked and mixed resize, selection changes, byte and count limits, and URL cleanup");
  await converter.eval(`(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 8; canvas.height = 6;
    canvas.getContext("2d").fillRect(0, 0, 8, 6);
    const png = await new Promise(resolve => canvas.toBlob(resolve));
    const transfer = new DataTransfer();
    transfer.items.add(new File([png], "pwa-synthetic.png", { type: "image/png" }));
    const input = document.querySelector("#converter-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await until(() => converter.eval('document.querySelector("#converter-start").getAttribute("aria-disabled") === "false"'), "synthetic selection");
  await converter.eval('document.querySelector(\'input[name="converter-format"][value="image/png"]\').click(); document.querySelector("#converter-start").click()');
  await until(() => converter.eval('Boolean(document.querySelector("#converter-results a[download]"))'), "generated result");
  assert.equal(await converter.eval('Boolean(document.querySelector("#converter-results canvas"))'), true);
  await converter.eval('document.querySelector("#converter-results a[download]").click()');
  await savedPng("pwa-synthetic.png", 8, 6);
  const resultURL = await converter.eval('document.querySelector("#converter-results a[download]").href');
  await captureControls(converter, "image-converter-desktop-light", ".converter-workspace");

  const settings = await tab();
  async function captureShell(name, throughFooter = false) {
    const directory = process.env.SHELL_UI_SCREENSHOTS;
    if (!directory) return;
    await settings.eval("window.scrollTo(0, 0)");
    const clip = throughFooter ? await settings.eval(`({ x: 0, y: 0, width: innerWidth, scale: 1,
      height: Math.ceil(document.querySelector(".shell-footer").getBoundingClientRect().bottom + scrollY) })`) : undefined;
    const { data } = await settings.cdp("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: throughFooter });
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${name}.png`), Buffer.from(data, "base64"));
  }
  await settings.open(`${subpath}#/settings`);
  await status(settings, "Ready for offline use");
  await settings.eval('document.querySelector("#app-theme").value = "dark"; document.querySelector("#app-theme").dispatchEvent(new Event("change"))');
  for (const width of [320, 375, 1200]) {
    await settings.cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
    assert.equal(await settings.eval("document.documentElement.scrollWidth <= innerWidth"), true);
  }
  await settings.open(subpath);
  await until(() => settings.eval('document.querySelector("h1.shell-heading")?.textContent === "Utility catalog"'), "offline catalog");
  await settings.cdp("Page.bringToFront");
  const catalogLink = 'a[data-shell-route="catalog"]';
  const settingsLink = 'a[data-shell-route="settings"]';
  const utilityLink = 'a.pt-utility-card[href="#/utilities/image-converter"]';
  const backLink = 'main a.pt-back-link';
  const { nodes: catalogAX } = await settings.cdp("Accessibility.getFullAXTree");
  for (const [role, name] of [["heading", "Utility catalog"], ["link", "Settings"], ["link", "Image Converter"], ["link", "PDF Tools"], ["link", "JSON Viewer"]]) {
    assert.ok(catalogAX.some((node) => !node.ignored && node.role?.value === role && node.name?.value === name), `accessible ${name}`);
  }
  async function pointAt(selector) {
    return settings.eval(`(() => {
      const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`);
  }
  for (const width of [320, 375, 390, 430, 1200]) {
    await settings.cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
    for (const theme of ["light", "dark"]) {
      await settings.eval(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      assert.deepEqual(await settings.eval(`(() => {
        const cards = [...document.querySelectorAll(".shell-catalog > a")];
        const [first, second] = cards.map(card => card.getBoundingClientRect());
        const header = document.querySelector(".shell-header__inner");
        const [brand, settings] = header.querySelectorAll("a");
        const gear = settings.getBoundingClientRect();
        return {
          titles: cards.map(card => card.querySelector("h2").textContent),
          oneColumn: first.top !== second.top,
          fit: document.documentElement.scrollWidth <= innerWidth,
          brand: brand.textContent.trim(),
          headerLinks: header.querySelectorAll("a").length,
          gear: gear.width >= 44 && gear.height >= 44 && gear.left > brand.getBoundingClientRect().right &&
            settings.querySelector("use").href.baseVal.endsWith("#gear") && getComputedStyle(settings).borderStyle === "solid",
          cardLinks: cards.every(card => !card.querySelector("a, button") &&
            card.querySelector(".pt-utility-card__header svg:last-child use").href.baseVal.endsWith("#chevron-right")),
          headingClipped: getComputedStyle(document.querySelector("h1")).clipPath !== "none",
          privacyNote: document.querySelector(".shell-footer").textContent.trim() === "Files stay on this device.",
        };
      })()`), {
        titles: ["Image Converter", "PDF Tools", "JSON Viewer"], oneColumn: width < 500, fit: true, brand: "Toolbox", headerLinks: 2,
        gear: true, cardLinks: true, headingClipped: true, privacyNote: true,
      }, `${width}px catalog in ${theme}`);
      if (width === 375 && theme === "light") await captureShell("catalog-375-light", true);
      if (width === 390 && theme === "dark") await captureShell("catalog-390-dark", true);
      if (width !== 1200) continue;
      const cardColor = () => settings.eval('getComputedStyle(document.querySelector(".pt-utility-card")).backgroundColor');
      const resting = await cardColor();
      const point = await pointAt(utilityLink);
      await settings.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      const hovered = await cardColor();
      assert.notEqual(hovered, resting);
      await settings.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
      assert.notEqual(await cardColor(), hovered);
      await settings.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: 0, y: 0, button: "left", clickCount: 1 });
      await settings.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
    }
  }
  async function headingFocus(title, outline) {
    await until(() => settings.eval(`document.activeElement?.matches("h1.shell-heading") &&
      document.activeElement.textContent === ${JSON.stringify(title)}`), `focused ${title} heading`);
    assert.equal(await settings.eval("getComputedStyle(document.activeElement).outlineStyle"), outline, title);
  }
  async function activatePointer(selector, touch) {
    const point = await pointAt(selector);
    if (touch) {
      await settings.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await settings.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await settings.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
      await settings.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    }
  }
  async function press(key, keyCode, modifiers = 0) {
    for (const type of ["keyDown", "keyUp"]) {
      await settings.cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: keyCode, modifiers });
    }
  }
  async function assertBackLink() {
    assert.equal(await settings.eval(`(() => {
      const back = document.querySelector("main .pt-back-link");
      return back.getAttribute("href") === "#/" && back.textContent.trim() === "Back to catalog" &&
        back.querySelector("use").href.baseVal.endsWith("#chevron-left") && back.getBoundingClientRect().height >= 44 &&
        back.getBoundingClientRect().bottom <= document.querySelector("main h1").getBoundingClientRect().top;
    })()`), true);
  }
  await settings.eval('document.querySelector("main h1").focus()');
  await press("Tab", 9);
  assert.equal(await settings.eval(`document.activeElement.matches(".pt-utility-card:focus-visible") &&
    getComputedStyle(document.activeElement).outlineStyle === "solid"`), true);
  await press("Enter", 13);
  await headingFocus("Image Converter", "solid");
  await assertBackLink();
  await press("Tab", 9, 8);
  assert.equal(await settings.eval('document.activeElement.matches(".pt-back-link:focus-visible")'), true);
  await press("Enter", 13);
  await headingFocus("Utility catalog", "solid");
  await press("Tab", 9, 8);
  assert.equal(await settings.eval('document.activeElement.matches(\'[aria-label="Settings"]:focus-visible\')'), true);
  await press("Enter", 13);
  await headingFocus("Settings", "solid");
  await assertBackLink();
  assert.match(await settings.eval('document.querySelector(".shell-settings section:last-child").textContent'), /Privacy.*processes your files in your browser.*offline cache/);
  await press("Tab", 9);
  assert.equal(await settings.eval('document.activeElement.id === "app-theme" && document.activeElement.matches(":focus-visible")'), true);
  await settings.cdp("Emulation.setDeviceMetricsOverride", { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await settings.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await captureShell("settings-375-dark", true);
  await activatePointer(backLink, true);
  await headingFocus("Utility catalog", "none");
  await activatePointer(utilityLink, true);
  await headingFocus("Image Converter", "none");
  await until(() => settings.eval('Boolean(document.getElementById("converter-add"))'), "offline converter from catalog card");
  await settings.eval('document.documentElement.dataset.theme = "light"');
  await captureShell("utility-375-light");
  await settings.eval('document.documentElement.dataset.theme = "dark"');
  await activatePointer(settingsLink, true);
  await headingFocus("Settings", "none");
  await settings.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await settings.cdp("Emulation.clearDeviceMetricsOverride");
  await activatePointer(catalogLink, false);
  await headingFocus("Utility catalog", "none");
  await activatePointer(settingsLink, false);
  await headingFocus("Settings", "none");
  console.log("PASS offline shell links, keyboard and pointer navigation, card states, responsive catalog, and Settings privacy");
  await status(settings, "Ready for offline use");
  assert.equal(await settings.eval('document.documentElement.dataset.theme'), "dark");
  await settings.eval('history.back()');
  await until(() => settings.eval('document.querySelector("h1").textContent === "Utility catalog"'), "history back");
  await settings.eval('history.forward()');
  await status(settings, "Ready for offline use");
  await settings.eval('document.querySelector("#app-theme").value = "system"; document.querySelector("#app-theme").dispatchEvent(new Event("change"))');
  assert.equal(await settings.eval('document.documentElement.hasAttribute("data-theme")'), false);
  await settings.eval('document.querySelector("#app-theme").value = "light"; document.querySelector("#app-theme").dispatchEvent(new Event("change"))');
  await settings.eval('[...document.links].find(link => link.textContent === "Design System showcase").click()');
  await until(() => settings.eval('document.readyState === "complete" && document.querySelector("h1")?.textContent === "Design system"'), "offline showcase");
  await settings.eval('document.querySelector(".pt-utility-card").focus()');
  await press("Enter", 13);
  await until(() => settings.eval('location.hash === "#files"'), "showcase utility card navigation");
  await settings.eval('document.querySelector("#files .pt-back-link").focus()');
  await press("Enter", 13);
  await until(() => settings.eval('location.hash === "#foundations"'), "showcase back navigation");
  await settings.eval('document.querySelector("#preview-summary-tab").focus()');
  await settings.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await until(() => settings.eval('document.activeElement.id === "preview-details-tab"'), "keyboard showcase tabs");
  await testShowcaseControls(settings);
  await settings.open(`${subpath}#/settings`);
  await status(settings, "Ready for offline use");
  assert.equal(await settings.eval('document.documentElement.dataset.theme'), "light");
  console.log("PASS cold offline deep-link before utility visit, conversion, resize, download, Settings, themes, history, focus, sizes and showcase");

  const json = await tab();
  await testJsonViewer(json, subpath, until, downloads, origin, () =>
    send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }));
  if (process.env.JSON_BENCHMARK) await benchmarkJsonViewer(json);
  await json.close();
  offline = false;
  const root = await tab();
  await root.open("/#/settings");
  await status(root, "Reopen this page");
  await root.close();
  const rootOffline = await tab();
  offline = true;
  await rootOffline.open("/#/settings");
  await status(rootOffline, "Ready for offline use");
  assert.equal(await controlled(rootOffline, "/"), true);
  offline = false;

  const currentCache = await settings.eval(`(async () => (await caches.keys()).find(name => name.includes(${JSON.stringify(encodeURIComponent(origin + subpath))})))()`);
  await settings.eval(`caches.delete(${JSON.stringify(currentCache)})`);
  await settings.eval('window.dispatchEvent(new Event("pageshow"))');
  await status(settings, "Offline setup failed");
  offline = true;
  const evicted = await tab();
  await evicted.open(subpath);
  await until(() => evicted.eval('document.body?.textContent.includes("Personal Toolbox could not load its saved files")'), "cold recovery after eviction");
  await evicted.close();
  offline = false;
  await retryOffline(settings);
  await status(settings, "Ready for offline use");
  await settings.eval(`(async () => {
    await caches.open("pwa-smoke-unrelated");
    localStorage.setItem("pwa-smoke-unrelated", "keep");
    await new Promise((resolve, reject) => {
      const db = indexedDB.open("pwa-smoke-unrelated", 1);
      db.onsuccess = () => { db.result.close(); resolve(); };
      db.onerror = reject;
    });
  })()`);
  const keysBeforeUpdate = await settings.eval('caches.keys()');
  console.log("PASS root hosting and scope isolation, eviction status and online cache repair");

  // Keep the worker entry byte-for-byte unchanged while changing its former dependency URLs.
  const mixed = new Map(original);
  for (const path of ["offline/worker.js", "offline/worker-assets.js"]) {
    mixed.set(path, Buffer.from('throw new Error("Mixed worker script");\n'));
  }
  projectFiles = mixed;
  malfunction = { name: "utilities/image-converter/styles.css", status: 404, body: "" };
  const requestStart = requests.length;
  await updateWorker(settings);
  const updateRequests = requests.slice(requestStart).filter(({ path }) => path.startsWith(subpath));
  assert.ok(updateRequests.some(({ path, worker }) => path === subpath + "sw.js" && worker === "script"));
  assert.ok(updateRequests.every(({ path }) => path === subpath + "sw.js"));
  assert.deepEqual(await settings.eval('caches.keys()'), keysBeforeUpdate);
  assert.equal(await settings.eval('(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))()'), false);
  console.log("PASS unchanged worker ignores independently changed legacy worker modules");

  let unblock;
  const stalled = new Promise((resolve) => { unblock = resolve; });
  try {
    projectFiles = release(nextVersion);
    malfunction = { name: "utilities/image-converter/styles.css", status: 200, body: "/* stale or mixed deployment */", wait: stalled };
    await settings.eval('void navigator.serviceWorker.getRegistration().then(registration => registration.update()).catch(() => {})');
    await until(() => settings.eval('(async () => Boolean((await navigator.serviceWorker.getRegistration()).installing))()'), "installing replacement worker");
    await status(settings, "Ready for offline use");
    assert.equal(await converter.eval('document.querySelector("#converter-results a[download]").href'), resultURL);
  } finally {
    unblock();
  }
  await until(() => settings.eval('(async () => !(await navigator.serviceWorker.getRegistration()).installing)()'), "failed replacement worker discarded");
  assert.equal(await settings.eval('(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))()'), false);
  assert.deepEqual(await settings.eval('caches.keys()'), keysBeforeUpdate);
  offline = true;
  const failedUpdateOffline = await tab();
  await failedUpdateOffline.open(`${subpath}#/settings`);
  await status(failedUpdateOffline, "Ready for offline use");
  assert.match(await failedUpdateOffline.eval('document.querySelector("#app-main").textContent'), new RegExp(`Version ${appVersion.replaceAll(".", "\\.")}`));
  await failedUpdateOffline.close();

  offline = false;
  malfunction = undefined;
  await settings.eval('void navigator.serviceWorker.getRegistration().then(registration => registration.update()).catch(() => {})');
  await status(settings, "Update available");
  assert.equal(await converter.eval('document.querySelector("#converter-results a[download]").href'), resultURL);
  await settings.close();
  offline = true;
  const pinned = await tab();
  await pinned.open(`${subpath}#/settings`);
  await status(pinned, "Update available");
  assert.ok((await pinned.eval('document.querySelector("#app-main").textContent')).includes(`Version ${appVersion}`));
  await pinned.close();
  await converter.close();
  await until(() => rootOffline.eval(`(async () => {
    const registration = await navigator.serviceWorker.getRegistration(${JSON.stringify(subpath)});
    return registration?.active?.state === "activated" && !registration.waiting && !(await caches.keys()).includes(${JSON.stringify(currentCache)});
  })()`), "activation after project clients close");
  const activated = await tab();
  await activated.open(`${subpath}#/settings`);
  await status(activated, "Ready for offline use");
  assert.ok((await activated.eval('document.querySelector("#app-main").textContent')).includes(`Version ${nextVersion}`));
  const cacheKeys = await activated.eval('caches.keys()');
  assert.ok(!cacheKeys.includes(currentCache));
  assert.ok(keysBeforeUpdate.filter((key) => key !== currentCache).every((key) => cacheKeys.includes(key)));
  assert.deepEqual(await activated.eval('Object.keys(localStorage).sort()'), ["personal-toolbox.theme", "pwa-smoke-unrelated"]);
  assert.deepEqual(await activated.eval('(async () => (await indexedDB.databases()).map(db => db.name))()'), ["pwa-smoke-unrelated"]);
  const inventory = await activated.eval(`(async () => {
    const name = (await caches.keys()).find(name => name.includes(${JSON.stringify(encodeURIComponent(origin + subpath))}));
    return (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname).sort();
  })()`);
  assert.deepEqual(inventory, assetPaths.map((path) => subpath + path).sort());

  offline = false;
  projectFiles = release(evictedVersion);
  await updateWorker(activated);
  await status(activated, "Update available");
  const waitingCache = (await activated.eval('caches.keys()')).find((key) => !cacheKeys.includes(key));
  assert.ok(waitingCache);
  assert.equal(await activated.eval(`caches.delete(${JSON.stringify(waitingCache)})`), true);
  await activated.eval('window.dispatchEvent(new Event("pageshow"))');
  await status(activated, "Ready for offline use");

  offline = true;
  await activated.close();
  await until(() => rootOffline.eval(`(async () => {
    const registration = await navigator.serviceWorker.getRegistration(${JSON.stringify(subpath)});
    return registration?.active?.state === "activated" && !registration.waiting;
  })()`), "activation after waiting cache eviction");
  assert.deepEqual(await rootOffline.eval('caches.keys()'), cacheKeys);
  const recovered = await tab();
  await recovered.open(subpath);
  await until(() => recovered.eval('document.body?.textContent.includes("Personal Toolbox could not load its saved files")'), "missing activated release reported offline");
  offline = false;
  await recovered.open(`${subpath}index.html#/settings`);
  await status(recovered, "Offline setup failed");
  assert.ok((await recovered.eval('document.querySelector("#app-main").textContent')).includes(`Version ${evictedVersion}`));
  await retryOffline(recovered);
  await status(recovered, "Ready for offline use");
  assert.ok((await recovered.eval('caches.keys()')).includes(waitingCache));
  await recovered.close();
  offline = true;
  const repaired = await tab();
  await repaired.open(`${subpath}#/settings`);
  await status(repaired, "Ready for offline use");
  assert.ok((await repaired.eval('document.querySelector("#app-main").textContent')).includes(`Version ${evictedVersion}`));
  console.log("PASS waiting-cache eviction preserves older caches and restores the activated release after reconnecting");

  if (previousFiles) {
    offline = false;
    projectFiles = previousFiles;
    const { browserContextId: updateContext } = await send("Target.createBrowserContext");
    const old = await tab(updateContext);
    await old.open(`${subpath}#/settings`);
    await status(old, "Reopen this page");
    await old.open(`${subpath}index.html#/settings`);
    await status(old, "Ready for offline use");
    assert.match(await old.eval('document.querySelector("#app-main").textContent'), new RegExp(`Version ${previousVersion.replaceAll(".", "\\.")}`));
    const [oldCache] = await old.eval("caches.keys()");
    assert.ok(oldCache.includes(`:${previousVersion}:`));

    let finishInstall;
    const wait = new Promise((resolve) => { finishInstall = resolve; });
    try {
      projectFiles = original;
      malfunction = { name: "utilities/image-converter/styles.css", status: 404, body: "", wait };
      await old.eval('void navigator.serviceWorker.getRegistration().then(registration => registration.update()).catch(() => {})');
      await until(() => old.eval('(async () => Boolean((await navigator.serviceWorker.getRegistration()).installing))()'), "replacement installing over previous release");
      await status(old, "Ready for offline use");
      assert.ok((await old.eval("caches.keys()")).includes(oldCache));
    } finally {
      finishInstall();
    }
    await until(() => old.eval('(async () => !(await navigator.serviceWorker.getRegistration()).installing)()'), "failed replacement install finished");
    offline = true;
    const oldOffline = await tab(updateContext);
    await oldOffline.open(`${subpath}#/settings`);
    await status(oldOffline, "Ready for offline use");
    assert.match(await oldOffline.eval('document.querySelector("#app-main").textContent'), new RegExp(`Version ${previousVersion.replaceAll(".", "\\.")}`));
    await oldOffline.close();

    offline = false;
    malfunction = undefined;
    await updateWorker(old);
    await status(old, "Update available");
    assert.match(await old.eval('document.querySelector("#app-main").textContent'), new RegExp(`Version ${previousVersion.replaceAll(".", "\\.")}`));
    assert.ok((await old.eval("caches.keys()")).includes(oldCache));
    await old.close();
    const observer = await tab(updateContext);
    await observer.open("/#/settings");
    await until(() => observer.eval(`(async () => {
      const registration = await navigator.serviceWorker.getRegistration(${JSON.stringify(subpath)});
      return registration?.active?.state === "activated" && !registration.waiting &&
        !(await caches.keys()).includes(${JSON.stringify(oldCache)});
    })()`), "replacement activated after previous client closed");
    offline = true;
    const updated = await tab(updateContext);
    await updated.open(`${subpath}#/settings`);
    await status(updated, "Ready for offline use");
    assert.ok((await updated.eval('document.querySelector("#app-main").textContent')).includes(`Version ${appVersion}`));
    assert.ok(!(await updated.eval("caches.keys()")).includes(oldCache));
    await updated.eval('document.querySelector(".pt-back-link").click()');
    await until(() => updated.eval('document.querySelector(".shell-catalog a") !== null'), "refined catalog after offline upgrade");
    const pdfFromUpdate = await tab(updateContext);
    await testPdfCold(pdfFromUpdate, subpath, until);
    await send("Target.disposeBrowserContext", { browserContextId: updateContext });
    console.log(`PASS original v${previousVersion} assets stay usable offline through a failed v${appVersion} install, then update after the old client closes`);
  }

  projectFiles = original;
  offline = false;
  const { browserContextId: pdfContext } = await send("Target.createBrowserContext");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, browserContextId: pdfContext });
  const pdf = await tab(pdfContext);
  await testPdfUI(pdf, subpath, until, async (page, name) => {
    await page.eval('document.querySelector(".pdf-download").click()');
    await until(async () => (await readdir(downloads)).includes(name), "PDF downloaded");
    assert.equal((await readFile(join(downloads, name))).subarray(0, 5).toString(), "%PDF-");
  });
  await prepareA4Scan(pdf);
  await testA4Thumbnail(pdf, until);
  const rendererRss = async () => {
    if (process.platform !== "linux") return 0;
    const { processInfo } = await send("SystemInfo.getProcessInfo");
    const totals = await Promise.all(processInfo.filter(({ type }) => type === "renderer").map(async ({ id }) => {
      const status = await readFile(`/proc/${id}/status`, "utf8").catch(() => "");
      return Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0);
    }));
    return totals.reduce((sum, memory) => sum + memory, 0);
  };
  const rssBeforeKiB = await rendererRss();
  let rssPeakKiB = rssBeforeKiB;
  let sampling = true;
  const samples = (async () => {
    while (sampling) {
      rssPeakKiB = Math.max(rssPeakKiB, await rendererRss());
      await delay(25);
    }
  })();
  try {
    const benchmark = await compressA4Scan(pdf);
    console.log("PASS bounded 300 DPI A4 JPEG compression", { ...benchmark, rssBeforeKiB, rssPeakKiB });
  } finally {
    sampling = false;
    await samples;
  }
  await pdf.close();
  const pdfSettings = await tab(pdfContext);
  await pdfSettings.open(`${subpath}index.html#/settings`);
  await status(pdfSettings, "Ready for offline use");
  await pdfSettings.close();
  offline = true;
  const pdfOffline = await tab(pdfContext);
  await testPdfCold(pdfOffline, subpath, until);
  await send("Target.disposeBrowserContext", { browserContextId: pdfContext });

  assert.ok(requests.every(({ method }) => method === "GET"));
  assert.ok(pageRequests.every(({ url }) => url.startsWith(origin + "/") || /^(?:about:blank|blob:|data:)/.test(url)));
  assert.deepEqual(browserErrors, []);
  console.log("PASS incomplete and stale update, failed update offline fallback, waiting with multiple clients, session preservation, activation and cleanup, local requests and storage boundaries");
} finally {
  socket?.close();
  if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
    const closed = once(browser, "exit");
    browser.kill();
    await closed;
  }
  server.closeAllConnections();
  server.close();
  await rm(workspace, { recursive: true, force: true, maxRetries: 5 });
}
