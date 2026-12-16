import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { makeRelease, previewServer } from "./server.mjs";

const workspace = await mkdtemp(join(tmpdir(), "pdf-validation-browser-"));
const scope = "/personal-toolbox/dev/pdf-validation/";
const state = { release: await makeRelease() };
const requests = [];
const observerPath = "/validation-observer";
const server = previewServer(state, { scope, observerPath, onRequest: (request) => requests.push(request.url) });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(process.env.CHROMIUM ?? "chromium", ["--headless", "--no-sandbox",
  "--disable-dev-shm-usage", "--disable-background-networking", "--no-first-run",
  "--remote-debugging-port=0", `--user-data-dir=${workspace}`, "about:blank"],
{ stdio: ["ignore", "ignore", "pipe"] });
let browserLog = "";
browser.stderr.on("data", (chunk) => { browserLog += chunk; });

async function until(check, label, timeout = 20_000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(50);
  } while (Date.now() < end);
  throw new Error(`Timed out: ${label}`);
}

const pending = new Map();
let socket;
let requestId = 0;
const network = [];
const workerTypes = new Set();
const violations = [];
const errors = [];
const detached = new Set();

function send(method, params = {}, sessionId) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timeout: ${method}`));
    }, 60_000);
    pending.set(id, { resolve, reject, timer, sessionId });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
}
const attachmentTasks = new Set();
function event({ data }) {
  const message = JSON.parse(data);
  const { params } = message;
  if (message.method === "Target.attachedToTarget" && params.waitingForDebugger) {
    workerTypes.add(params.targetInfo.type);
    const task = send("Network.enable", {}, params.sessionId)
      .then(() => {
        if (!detached.has(params.sessionId)) return send("Runtime.runIfWaitingForDebugger", {}, params.sessionId);
      })
      .catch((error) => { if (!detached.has(params.sessionId)) errors.push(error.message); })
      .finally(() => attachmentTasks.delete(task));
    attachmentTasks.add(task);
  }
  if (message.method === "Target.detachedFromTarget") {
    detached.add(params.sessionId);
    for (const [id, reply] of pending) {
      if (reply.sessionId !== params.sessionId) continue;
      clearTimeout(reply.timer);
      pending.delete(id);
      reply.resolve();
    }
  }
  if (message.method === "Network.requestWillBeSent") network.push(params.request.url);
  if (message.method === "Log.entryAdded" && params.entry.source === "security") violations.push(params.entry.text);
  const reply = pending.get(message.id);
  if (reply) {
    pending.delete(message.id);
    clearTimeout(reply.timer);
    if (message.error) reply.reject(new Error(message.error.message));
    else reply.resolve(message.result);
  }
}

async function tab() {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  await Promise.all([cdp("Page.enable"), cdp("Runtime.enable"), cdp("Network.enable"), cdp("Log.enable"),
    cdp("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true,
      filter: [{ type: "worker" }] })]);
  return {
    cdp,
    async eval(expression) {
      const { result, exceptionDetails } = await cdp("Runtime.evaluate", {
        expression, awaitPromise: true, returnByValue: true, userGesture: true,
      });
      if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
      return result.value;
    },
    async open(path = scope) {
      const result = await cdp("Page.navigate", { url: origin + path });
      assert.equal(result.errorText, undefined);
      const ready = path === scope ? "document.getElementById('load')" : "document.title === 'Validation observer'";
      await until(() => this.eval(`document.readyState === 'complete' && Boolean(${ready})`), "page navigation");
    },
    click: (id) => cdp("Runtime.evaluate", { expression: `document.getElementById(${JSON.stringify(id)}).click()` }),
    close: () => send("Target.closeTarget", { targetId }),
  };
}

async function browserScenarios() {
  const { PDFArray, PDFName, PDFRawStream, decodePDFRawStream } =
    await import("./vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js");
  const { inspect } = await import("./edit.js");
  const { openPreview } = await import("./preview.js");
  const scopeUrl = new URL("./edit-worker.js", location.href);

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }
  function same(a, b, message) {
    check(JSON.stringify(a) === JSON.stringify(b), `${message}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
  function worker(message) {
    const client = new Worker(scopeUrl, { type: "module" });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => close(reject, new Error("Editor worker timeout")), 20_000);
      function close(complete, value) {
        clearTimeout(timer);
        client.terminate();
        complete(value);
      }
      client.onmessage = ({ data }) => data.error ? close(reject, new Error(data.error)) : close(resolve, data);
      client.onerror = ({ message: text }) => close(reject, new Error(text));
      client.postMessage(message);
    });
  }
  const fixture = async (id) => (await worker({ fixture: id })).bytes;
  const settings = { operation: "compress", compression: "images", edge: 800, quality: 0.72, gray: false };
  const run = (buffers, extra) => worker({ buffers, settings: { ...settings, ...extra } });
  const get = (dict, name) => dict.get(PDFName.of(name));
  const images = (doc) => doc.context.enumerateIndirectObjects()
    .filter(([, stream]) => stream instanceof PDFRawStream && String(get(stream.dict, "Subtype")) === "/Image");
  const text = new TextDecoder();
  const commands = (doc, page) => {
    const contents = page.node.Contents();
    return (contents instanceof PDFArray ? contents.asArray() : [contents])
      .map((ref) => text.decode(decodePDFRawStream(doc.context.lookup(ref)).decode()));
  };
  const geometry = (doc) => doc.getPages().map((page) => [
    page.getMediaBox(), page.getCropBox(), page.getRotation().angle, String(get(page.node, "UserUnit")),
  ]);
  const digest = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();

  const mixed = await fixture("mixed");
  const scan = await fixture("scan");
  const vectors = await fixture("vectors");
  const compact = await fixture("compact");
  const vectorResult = (await run([vectors], { compression: "lossless" })).outputs[0];
  const mixedResult = (await run([mixed])).outputs[0];
  const grayResult = (await run([mixed], { gray: true })).outputs[0];
  const scanResult = (await run([scan])).outputs[0];
  const compactResult = (await run([compact], { compression: "lossless" })).outputs[0];
  check(vectorResult.bytes.length < vectors.length, "Lossless structural optimization did not reduce size");
  check(mixedResult.bytes.length < mixed.length && mixedResult.replaced.length === 2, `Two eligible mixed image references must shrink: ${JSON.stringify({ replaced: mixedResult.replaced, skipped: mixedResult.skipped, candidate: mixedResult.candidate, original: mixed.length })}`);
  check(scanResult.bytes.length < scan.length && scanResult.replaced.length === 1, "JPEG-only benchmark must shrink");
  check(grayResult.replaced.length === 2 && grayResult.bytes.length < mixed.length, "Grayscale must shrink both eligible images");
  check(compactResult.retained, "Expected original bytes to be retained");
  same(await digest(compact), await digest(compactResult.bytes), "Retained bytes were altered");

  const vectorInput = await inspect(vectors);
  const vectorOutput = await inspect(vectorResult.bytes);
  same(geometry(vectorInput), geometry(vectorOutput), "Lossless optimizer changed page geometry");
  for (const [index, page] of vectorInput.getPages().entries()) {
    same(commands(vectorInput, page), commands(vectorOutput, vectorOutput.getPage(index)),
      "Lossless optimizer changed page stream bytes");
  }
  const before = await inspect(mixed);
  const after = await inspect(mixedResult.bytes);
  const grayscale = await inspect(grayResult.bytes);
  same(geometry(before), geometry(after), "Image optimizer changed geometry");
  same(geometry(before), geometry(grayscale), "Grayscale changed geometry");
  for (const [index, page] of before.getPages().entries()) {
    same(commands(before, page), commands(after, after.getPage(index)), "Text, vector, inline image, or placement commands altered");
    same(commands(before, page), commands(grayscale, grayscale.getPage(index)), "Grayscale altered drawing commands");
  }
  const stored = new Map(images(after).map(([ref, object]) => [String(ref), object]));
  for (const [ref, stream] of images(before)) {
    if (mixedResult.replaced.some((entry) => entry.ref === String(ref))) continue;
    const target = stored.get(String(ref));
    check(target && stream.dict.toString() === target.dict.toString(), "Skipped image dictionary changed");
    same(await digest(stream.getContents()), await digest(target.getContents()), "Skipped image stream changed");
  }
  const [sharedRef] = mixedResult.replaced;
  const owners = after.getPages().map((page) => page.node.Resources().lookup(PDFName.of("XObject")));
  check(owners.every((dict) => dict.values().some((ref) => String(ref) === sharedRef.ref)), "Shared reference was broken");
  same([sharedRef.width, sharedRef.height, sharedRef.resultWidth, sharedRef.resultHeight], [1600, 1200, 800, 600], "Image resolution");
  const grayStream = images(grayscale).find(([ref]) => String(ref) === sharedRef.ref)[1];
  const grayBitmap = await createImageBitmap(new Blob([grayStream.getContents()], { type: "image/jpeg" }));
  const probe = new OffscreenCanvas(grayBitmap.width, grayBitmap.height);
  const probeContext = probe.getContext("2d");
  probeContext.drawImage(grayBitmap, 0, 0);
  for (const [x, y] of [[5, 5], [500, 60], [5, 500], [500, 500]]) {
    const [r, g, b] = probeContext.getImageData(x, y, 1, 1).data;
    check(Math.max(r, g, b) - Math.min(r, g, b) <= 2, "Grayscale pixels retain color");
  }
  grayBitmap.close();
  probe.width = probe.height = 0;

  async function render(bytes) {
    const session = openPreview(bytes.slice());
    try {
      const pdf = await session.ready;
      const pages = [];
      for (let index = 1; index <= pdf.numPages; index++) {
        const page = await pdf.getPage(index);
        const text = (await page.getTextContent()).items.map(({ str }) => str).join("");
        const canvas = document.createElement("canvas");
        await session.thumbnail(pdf, index, canvas);
        const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        const ink = data.some((value, i) => i % 4 !== 3 && value < 170);
        check(ink, "Blank thumbnail");
        pages.push({ text, width: canvas.width, height: canvas.height, rotation: page.rotate });
        canvas.width = canvas.height = 0;
      }
      return pages;
    } finally {
      session.close();
    }
  }

  const placements = [
    { matrix: [288, 0, 0, 216], userUnit: 1 }, { matrix: [0, 144, -108, 0], userUnit: 1.25 },
  ];
  const dpi = placements.map(({ matrix, userUnit }, index) => {
    check(commands(before, before.getPage(index)).some((source) => source.includes(matrix.join(" ") + " ")),
      "DPI example placement missing");
    const [a, b, c, d] = matrix;
    const inches = [Math.hypot(a, b), Math.hypot(c, d)].map((size) => size * userUnit / 72);
    return {
      inches, input: [sharedRef.width / inches[0], sharedRef.height / inches[1]],
      capped: [sharedRef.resultWidth / inches[0], sharedRef.resultHeight / inches[1]],
      pixelsFor150: inches.map((size) => Math.ceil(size * 150)),
    };
  });
  const inputPreview = await render(mixed);
  const activePreview = await render(await fixture("active"));
  check(activePreview[0].text.includes("Synthetic action"), "Display-only rendering of active fixture failed");
  same(inputPreview, await render(mixedResult.bytes), "Rendering dimensions, text, or orientation changed");
  same(inputPreview, await render(grayResult.bytes), "Grayscale changed thumbnail dimensions or text");
  const joined = (await run([mixed, scan], { operation: "merge" })).outputs[0];
  same((await render(joined.bytes)).map(({ text }) => text),
    ["Synthetic selectable alpha", "Synthetic selectable beta", "Synthetic selectable scan"], "Merge with compression");
  const extracted = (await run([mixed], { operation: "extract", compression: "none" })).outputs[0];
  same(await render(extracted.bytes), [inputPreview[0]], "Extraction");
  const rotated = (await run([mixed], { operation: "rotate", compression: "none" })).outputs[0];
  same((await render(rotated.bytes)).map(({ rotation }) => rotation), [90, 90], "Rotation");
  const split = (await run([mixed], { operation: "split", compression: "none" })).outputs;
  same(await Promise.all(split.map(({ bytes }) => render(bytes))), inputPreview.map((entry) => [entry]), "Splitting");
  const rejected = {};
  for (const [id, pattern] of [
    ["encrypted", /encryp|password/i], ["signed", /signature/i],
    ["active", /active action/i], ["malformed", /end marker/i],
  ]) {
    try {
      await run([await fixture(id)]);
    } catch (error) {
      rejected[id] = error.message;
    }
    check(pattern.test(rejected[id] ?? ""), `Expected a structured rejection for ${id}: ${rejected[id]}`);
  }
  try {
    await run([new Uint8Array(24 * 1024 * 1024 + 1)]);
    throw new Error("Over-limit input was accepted");
  } catch (error) {
    check(/limit exceeded/i.test(error.message), error.message);
  }

  const benchmark = (source, result) => ({ original: source.length, resulting: result.bytes.length,
    candidate: result.candidate, changed: result.replaced.length, skipped: result.skipped });
  return {
    benchmark: {
      "vector lossless": benchmark(vectors, vectorResult), "mixed color": benchmark(mixed, mixedResult),
      "mixed grayscale": benchmark(mixed, grayResult), "JPEG scan": benchmark(scan, scanResult),
      "compact lossless": benchmark(compact, compactResult),
      "merge with compression": { original: mixed.length + scan.length, baseline: joined.baseline, resulting: joined.bytes.length },
    },
    rejected,
    inputPreview,
    inspect: { dimensions: mixedResult.replaced, sharedRef: sharedRef.ref, dpi },
    pdfs: { original: mixed.toBase64(), color: mixedResult.bytes.toBase64(), gray: grayResult.bytes.toBase64() },
  };
}

try {
  const url = await until(() => browserLog.match(/DevTools listening on (ws:\/\/\S+)/)?.[1], "Chrome");
  socket = new WebSocket(url);
  socket.addEventListener("message", event);
  await once(socket, "open");
  const version = await send("Browser.getVersion");
  const downloads = join(workspace, "downloads");
  await mkdir(downloads);
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const page = await tab();
  await page.open();
  assert.ok(requests.every((path) => !path.includes("/vendor/")), "PDF libraries were requested before opening the validation workflow.");
  const policy = await page.eval('document.querySelector("meta[http-equiv=Content-Security-Policy]").content');
  assert.equal(policy, "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'");
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 320, height: 700, deviceScaleFactor: 2, mobile: true });
  assert.equal(await page.eval("document.documentElement.scrollWidth <= innerWidth"), true);
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 375, height: 720, deviceScaleFactor: 2, mobile: true });
  await page.click("load");
  await until(() => page.eval('document.getElementById("load").disabled'), "start specimen worker");
  await page.click("cancel");
  await until(() => page.eval('document.getElementById("status").textContent === "Canceled."'), "cancel fixture");
  await page.click("load");
  await until(() => page.eval('document.getElementById("inputs").textContent.includes("mixed.pdf")'), "fixture input");
  await page.click("preview");
  await until(() => page.eval('document.getElementById("status").textContent.includes("Rendered 2")'), "UI thumbnails");
  await page.click("run");
  await until(() => page.eval('Boolean(document.querySelector("#outputs a[href^=blob]"))'), "UI export");
  const urlBeforeClear = await page.eval('document.querySelector("#outputs a").href');
  await page.eval('document.querySelector("#outputs a").click()');
  const downloaded = await until(async () => (await readdir(downloads)).find((path) => path.endsWith(".pdf")), "local PDF saved");
  assert.equal((await readFile(join(downloads, downloaded))).subarray(0, 5).toString(), "%PDF-");
  await page.eval(`(window.revoked = [], URL.revokeObjectURL = (original => url => {
    window.revoked.push(url);
    original.call(URL, url);
  })(URL.revokeObjectURL))`);
  await page.click("clear");
  assert.deepEqual(await page.eval("window.revoked"), [urlBeforeClear]);
  assert.equal(await page.eval('document.querySelectorAll("#thumbnails canvas").length'), 0);
  assert.equal(await page.eval("document.documentElement.scrollWidth <= innerWidth"), true);

  const report = await page.eval(`(${browserScenarios.toString()})()`);
  const dump = process.env.PDF_VALIDATION_OUTPUT;
  if (dump) {
    await mkdir(dump, { recursive: true });
    for (const [name, data] of Object.entries(report.pdfs)) await writeFile(join(dump, `${name}.pdf`), Buffer.from(data, "base64"));
  }
  delete report.pdfs;
  console.log(JSON.stringify({ browser: version.product, ...report }, null, 2));

  await page.click("offline");
  await until(() => page.eval('navigator.serviceWorker.getRegistration().then(r => r?.active?.state === "activated")'),
    "validation release activation", 40_000).catch(async (error) => {
    console.error(await page.eval('document.getElementById("offline-status").textContent'));
    throw error;
  });
  const previous = await page.eval("caches.keys()");
  assert.equal(previous.length, 1);
  assert.ok(previous[0].includes(encodeURIComponent(origin + scope)));
  const cached = await page.eval("(async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r => r.url))()");
  assert.deepEqual(new Set(cached), new Set(state.release.assets.map(([path]) => origin + scope + path)));
  await page.open();
  await until(() => page.eval('document.getElementById("offline-status").textContent.includes("Ready for offline use")'), "offline ready");
  const altered = "./vendor/pdfjs-6.5.438/legacy/build/pdf.min.mjs?different";
  assert.equal(await page.eval(`import(${JSON.stringify(altered)}).then(() => true, () => false)`), false);
  assert.ok(requests.includes(scope + altered.slice(2)), "The modified asset URL was served from cache.");

  state.release = await makeRelease("0.0.2");
  state.corrupt = "vendor/pdfjs-6.5.438/legacy/build/pdf.worker.min.mjs";
  const update = () => page.eval("navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true).catch(() => false)");
  await update();
  await until(() => requests.filter((path) => path === scope + state.corrupt).length >= 2, "bad update fetched worker bytes");
  await until(() => page.eval("navigator.serviceWorker.getRegistration().then(r => !r.installing)"), "bad update rejected");
  assert.deepEqual(await page.eval("caches.keys()"), previous);
  state.corrupt = undefined;
  state.badMime = "vendor/pdfjs-6.5.438/cmaps/78-EUC-H.bcmap";
  await update();
  await until(() => requests.filter((path) => path === scope + state.badMime).length >= 3, "bad MIME update fetched CMap");
  await until(() => page.eval("navigator.serviceWorker.getRegistration().then(r => !r.installing)"), "bad MIME update rejected");
  assert.deepEqual(await page.eval("caches.keys()"), previous);
  state.badMime = undefined;
  await update();
  await until(() => page.eval("navigator.serviceWorker.getRegistration().then(r => r.waiting?.state === 'installed')"), "valid update waiting", 40_000);
  const offlinePage = await tab();
  await offlinePage.open(observerPath);
  const unrelated = "personal-toolbox:assets:other-validation-scope:0.0.1:" + "1".repeat(64);
  await offlinePage.eval(`caches.open(${JSON.stringify(unrelated)}).then(() => true)`);
  await page.close();
  await until(async () => {
    const keys = await offlinePage.eval("caches.keys()");
    return keys.length === 2 && keys.includes(unrelated) && keys.some((key) => key.includes(":0.0.2:"));
  }, "activation after prior client closed");
  state.offline = true;
  await offlinePage.open();
  await offlinePage.click("load");
  await until(() => offlinePage.eval('document.getElementById("inputs").textContent.includes("mixed.pdf")'), "offline fixture");
  await offlinePage.click("preview");
  await until(() => offlinePage.eval('document.getElementById("status").textContent.includes("Rendered 2")'), "offline render");
  await offlinePage.click("run");
  await until(() => offlinePage.eval('Boolean(document.querySelector("#outputs a[href^=blob]"))'), "offline export");
  await offlinePage.close();

  await Promise.all(attachmentTasks);
  assert.ok(workerTypes.has("worker"), "Worker requests were not observed.");
  assert.deepEqual(network.filter((url) => !url.startsWith(origin + scope) && !url.startsWith("blob:") && url !== "about:blank" && url !== origin + observerPath), []);
  assert.deepEqual(violations, []);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    CSP: "unchanged, zero security log violations", externalRequests: 0, descendantTargets: [...workerTypes],
    offline: "exact precache set, query miss, SHA-256 rejection, MIME rejection, waiting update, offline reopen/render/export",
    sizes: { runtimeBytes: state.release.runtimeBytes, vendorBytes: state.release.vendorBytes,
      extraNoticeAndSourceBytes: state.release.noticeBytes, precachedAssets: state.release.assets.length },
    ui: "320 and 375 CSS pixels, cancel, thumbnails, PDF downloaded, clear and revoke",
  }, null, 2));
} catch (error) {
  console.error({ violations, errors, requestTail: requests.slice(-12), browserTail: browserLog.slice(-2500) });
  throw error;
} finally {
  socket?.close();
  browser.kill("SIGKILL");
  await once(browser, "exit").catch(() => {});
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(workspace, { recursive: true, force: true });
}
