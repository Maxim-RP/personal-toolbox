import assert from "node:assert/strict";
import { describeToolboxPDF, makeToolboxPDF } from "./pdf-fixtures.mjs";
import { PDFDocument } from "../dev/pdf-validation/vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js";

const route = "#/utilities/pdf-tools";
const click = (page, selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click()`);
const select = (page, selector, value) => page.eval(`(node => {
  node.value = ${JSON.stringify(value)};
  node.dispatchEvent(new Event("change", { bubbles: true }));
})(document.querySelector(${JSON.stringify(selector)}))`);

async function add(page, wait, files, count) {
  await page.eval(`(() => {
    const input = document.getElementById("pdf-input");
    const transfer = new DataTransfer();
    for (const [name, data] of ${JSON.stringify(files)}) {
      transfer.items.add(new File([Uint8Array.fromBase64(data)], name, { type: "application/pdf" }));
    }
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await wait(() => page.eval(`document.querySelectorAll(".pdf-doc").length === ${count}
    && document.getElementById("pdf-cancel").hidden`), "PDF document selection complete");
}

async function outputs(page, wait, count) {
  await click(page, "#pdf-run");
  await wait(() => page.eval(`document.querySelectorAll(".pdf-result").length === ${count}`), "PDF result ready");
  const encoded = await page.eval(`Promise.all([...document.querySelectorAll(".pdf-download")].map(async (link) =>
    new Uint8Array(await window.pdfBlobs.get(link.href).arrayBuffer()).toBase64()))`);
  return Promise.all(encoded.map((value) => describeToolboxPDF(Buffer.from(value, "base64"))));
}

const instrumentation = `(() => {
  window.pdfBlobs = new Map();
  window.pdfWorkers = [];
  window.pdfRevoked = [];
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => {
    const url = create(blob);
    window.pdfBlobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    window.pdfBlobs.delete(url);
    window.pdfRevoked.push(url);
    revoke(url);
  };
  window.Worker = class extends Worker {
    constructor(url, options) {
      super(url, options);
      window.pdfWorkers.push({ url: String(url), worker: this });
    }
    postMessage(data, ...transfer) {
      if (window.holdPdfPreview && data?.previewPage !== undefined) {
        window.pdfWorkers.find(({ worker }) => worker === this).previewHeld = true;
        return;
      }
      return super.postMessage(data, ...transfer);
    }
    terminate() {
      const row = window.pdfWorkers.find(({ worker }) => worker === this);
      if (row) row.terminated = true;
      return super.terminate();
    }
  };
  Object.defineProperties(navigator, {
    canShare: { configurable: true, value: ({ files }) =>
      window.shareBehavior !== "unsupported" && files.length === 1 && files[0] instanceof File },
    share: { configurable: true, value: async ({ files }) => {
      if (window.shareBehavior === "cancel") throw new DOMException("Canceled", "AbortError");
      const [file] = files;
      const active = navigator.userActivation.isActive;
      window.pdfShared = { filename: file.name, type: file.type, size: file.size, active,
        header: await file.slice(0, 5).text() };
    } },
  });
})()`;

export async function testPdfUI(page, subpath, wait, saveFile) {
  const alpha = await makeToolboxPDF(["Alpha", "Beta"], true);
  const gamma = await makeToolboxPDF(["Gamma"], true);
  const encode = (name, bytes) => [name, Buffer.from(bytes).toString("base64")];
  const a = encode("a.pdf", alpha);
  const b = encode("b.pdf", gamma);
  await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: instrumentation });
  await page.open(subpath + route);
  await wait(() => page.eval('Boolean(document.getElementById("pdf-input"))'), "PDF Tools mounted");
  assert.deepEqual(await page.eval('[document.getElementById("pdf-page-options").open, document.getElementById("pdf-compression").open, document.getElementById("pdf-preset").value]'), [false, false, "none"]);
  for (const [width, theme] of [[320, "dark"], [375, "light"]]) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 2, mobile: true });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    assert.ok(await page.eval("document.documentElement.scrollWidth <= innerWidth"));
  }

  await add(page, wait, [a], 1);
  await add(page, wait, [b, ["unreadable.pdf", "bm90IGEgcGRm"]], 2);
  assert.match(await page.eval('document.getElementById("pdf-errors").textContent'), /unreadable\.pdf.*PDF header/);
  const form = await PDFDocument.load(gamma);
  const field = form.getForm().createTextField("Example");
  field.addToPage(form.getPage(0), { x: 16, y: 80, width: 100, height: 24 });
  await add(page, wait, [encode("extra.pdf", await form.save())], 3);
  assert.match(await page.eval('document.getElementById("pdf-feature-warning").textContent'), /forms/);
  assert.equal(await page.eval('document.getElementById("pdf-run").getAttribute("aria-describedby")'), "pdf-feature-warning");
  await click(page, 'button[aria-label="Remove extra.pdf"]');
  assert.equal(await page.eval('document.getElementById("pdf-feature-warning").hidden'), true);
  await click(page, 'button[aria-label="Move up b.pdf"]');
  assert.match(await page.eval("document.activeElement.getAttribute('aria-label')"), /b\.pdf/);
  const [merged] = await outputs(page, wait, 1);
  assert.deepEqual(merged.pages.map(({ text }) => text), ["Gamma", "Alpha", "Beta"]);
  assert.deepEqual(merged.imageHashes, [
    ...(await describeToolboxPDF(alpha)).imageHashes, ...(await describeToolboxPDF(gamma)).imageHashes,
  ].sort());
  assert.equal(await page.eval('window.pdfWorkers.some(({ url }) => url.includes("pdf.worker.min.mjs"))'), false);
  assert.equal(await page.eval('document.activeElement.id'), "pdf-result-title");

  await page.eval(`(() => {
    const input = document.querySelector(".pdf-result input");
    input.value = 'iPhone copy.PDF';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click(page, ".pdf-share");
  await wait(() => page.eval("Boolean(window.pdfShared)"), "native file share invocation");
  assert.deepEqual(await page.eval("window.pdfShared"), {
    filename: "iPhone copy.pdf", type: "application/pdf",
    size: await page.eval("window.pdfBlobs.values().next().value.size"), active: true, header: "%PDF-",
  });
  await page.eval('window.shareBehavior = "cancel"');
  await click(page, ".pdf-share");
  assert.equal(await page.eval('document.querySelector(".pdf-share-status").hidden'), true);
  await saveFile(page, "iPhone copy.pdf");

  await click(page, "#pdf-page-options summary");
  const option = await page.eval('[...document.getElementById("pdf-page-document").options].find(o => o.text === "a.pdf").value');
  await select(page, "#pdf-page-document", option);
  await wait(() => page.eval('Boolean(document.querySelector(".pdf-thumbnail span[hidden]"))'), "lazy page thumbnails");
  await click(page, 'button[aria-label="Move page 2 up"]');
  await click(page, 'button[aria-label="Rotate page 2 clockwise"]');
  await click(page, 'button[aria-label="Remove page 1"]');
  await select(page, "#pdf-operation", "extract");
  await click(page, "#pdf-compression summary");
  await select(page, "#pdf-preset", "lossless");
  await page.eval('window.shareBehavior = "unsupported"');
  const [extracted] = await outputs(page, wait, 1);
  assert.deepEqual(extracted.pages.map(({ text, rotation }) => [text, rotation]), [["Gamma", 0], ["Beta", 180]]);
  assert.ok(await page.eval('document.querySelector(".pdf-share").hidden && !document.querySelector(".pdf-download").hidden'));
  await select(page, "#pdf-operation", "split");
  const split = await outputs(page, wait, 2);
  assert.deepEqual(split.map(({ pages }) => pages.map(({ text }) => text)), [["Gamma"], ["Beta"]]);
  assert.ok(await page.eval("document.documentElement.scrollWidth <= innerWidth"));

  await click(page, "#pdf-page-options summary");
  await page.eval(`(() => {
    document.getElementById("pdf-run").click();
    document.getElementById("pdf-cancel").click();
  })()`);
  await wait(() => page.eval('document.getElementById("pdf-status").textContent === "Canceled."'), "PDF cancellation");
  assert.ok(await page.eval('window.pdfWorkers.filter(({ url }) => url.endsWith("/worker.js")).every(({ terminated }) => terminated)'));
  assert.ok(await page.eval('window.pdfRevoked.length >= 2 && document.getElementById("pdf-result").hidden'));
  console.log("PASS PDF merge, ordering, page editing, compressed split, responsive layout, share File, cancel, download and cleanup");
}

export async function testPdfCold(page, subpath, wait) {
  await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: instrumentation });
  await page.open(subpath + route);
  await wait(() => page.eval('Boolean(document.getElementById("pdf-input"))'), "PDF Tools mounted offline");
  const pdf = await makeToolboxPDF(["Offline"]);
  await add(page, wait, [["offline.pdf", Buffer.from(pdf).toString("base64")]], 1);
  const [result] = await outputs(page, wait, 1);
  assert.deepEqual(result, await describeToolboxPDF(pdf));
  await click(page, "#pdf-page-options summary");
  await wait(() => page.eval('Boolean(document.querySelector(".pdf-thumbnail span[hidden]"))'), "offline PDF.js thumbnail");
  console.log("PASS cold offline PDF Tools startup, local export and PDF.js thumbnail");
}

export async function prepareA4Scan(page) {
  await page.eval(`(async () => {
    const { PDFDocument } = await import("./dev/pdf-validation/vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js");
    const { canvasJpegBytes } = await import("./utilities/pdf-tools/jpeg.js");
    const canvas = new OffscreenCanvas(2480, 3508);
    const context = canvas.getContext("2d", { colorSpace: "srgb" });
    context.fillStyle = "#fffbe9";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 60; y < 3440; y += 30) {
      context.fillStyle = y % 90 ? "#1c252a" : "#374b7b";
      for (let x = 70; x < 2370; x += 87) context.fillRect(x, y, 18 + (x * y) % 65, 12);
    }
    const jpeg = canvasJpegBytes(new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.96 })).arrayBuffer()));
    canvas.width = canvas.height = 0;
    const document = await PDFDocument.create({ updateMetadata: false });
    const output = document.addPage([595.28, 841.89]);
    output.drawImage(await document.embedJpg(jpeg), { width: 595.28, height: 841.89 });
    window.scan = new File([await document.save({ useObjectStreams: false })], "a4.pdf", { type: "application/pdf" });
  })()`);
}

export async function testA4Thumbnail(page, wait) {
  await page.eval(`(async () => {
    const { PDFDocument } = await import("./dev/pdf-validation/vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js");
    async function rasterPDF(width, filename, broken = false) {
      const doc = await PDFDocument.create({ updateMetadata: false });
      const page = doc.addPage([612, 792]);
      page.drawRectangle({ x: 25, y: 25, width: 420, height: 600 });
      const data = new Uint8Array(width * width * 3);
      for (let i = 0; i < data.length; i += 3) data[i] = 192;
      const dict = { Type: "XObject", Subtype: "Image", Width: width, Height: width, ColorSpace: "DeviceRGB", BitsPerComponent: 8 };
      const stream = broken ? doc.context.stream(Uint8Array.of(255, 216, 255, 217), { ...dict, Filter: "DCTDecode" })
        : doc.context.flateStream(data, dict);
      const ref = page.node.newXObject("Scan", doc.context.register(stream));
      page.node.addContentStream(doc.context.register(doc.context.flateStream("q 450 0 0 450 30 180 cm " + ref + " Do Q")));
      return new File([await doc.save({ useObjectStreams: false })], filename, { type: "application/pdf" });
    }
    const overLimit = await rasterPDF(2048, "large-flate.pdf");
    const noSavings = await rasterPDF(8, "small-color.pdf");
    const broken = await rasterPDF(64, "broken-image.pdf", true);
    window.smallColor = noSavings;
    for (const _ of document.querySelectorAll(".pdf-doc")) {
      document.querySelector('.pdf-doc button[aria-label^="Remove "]').click();
    }
    const transfer = new DataTransfer();
    for (const file of [window.scan, overLimit, noSavings, broken]) transfer.items.add(file);
    const input = document.getElementById("pdf-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await wait(() => page.eval('document.querySelectorAll(".pdf-doc").length === 4 && document.getElementById("pdf-cancel").hidden'),
    "A4 thumbnail fixtures added");
  async function showPages() {
    await click(page, "#pdf-page-options summary");
    await page.eval('document.querySelector(".pdf-thumbnail").scrollIntoView()');
  }
  async function choosePageDocument(name) {
    const value = await page.eval(`[...document.getElementById("pdf-page-document").options]
      .find(option => option.text === ${JSON.stringify(name)}).value`);
    await select(page, "#pdf-page-document", value);
    await page.eval('document.querySelector(".pdf-thumbnail").scrollIntoView()');
  }
  await select(page, "#pdf-operation", "merge");
  await select(page, "#pdf-preset", "none");
  await page.eval("window.holdPdfPreview = true");
  await showPages();
  await wait(() => page.eval('window.pdfWorkers.some(({ previewHeld }) => previewHeld)'), "A4 preview reached the bounded retry");
  assert.equal(await page.eval('getComputedStyle(document.querySelector(".pdf-thumbnail canvas")).visibility'), "hidden");
  await click(page, "#pdf-page-options summary");
  await wait(() => page.eval('window.pdfWorkers.some(({ previewHeld, terminated }) => previewHeld && terminated)'), "closed A4 preview worker canceled");
  await page.eval("window.holdPdfPreview = false");
  await showPages();

  await wait(() => page.eval('Boolean(document.querySelector(".pdf-thumbnail span[hidden]"))'), "A4 JPEG thumbnail rendered");
  const pixelCheck = await page.eval(`(() => {
    const canvas = document.querySelector(".pdf-thumbnail canvas");
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    let paper = 0;
    let ink = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b, a] = pixels.subarray(i, i + 4);
      if (a === 255 && r > 225 && g > 225 && r - b > 8) paper++;
      if (a === 255 && r < 180 && g < 180 && b < 190) ink++;
    }
    return { width, height, paper, ink };
  })()`);
  assert.deepEqual([pixelCheck.width, pixelCheck.height], [136, 192]);
  assert.equal(await page.eval('getComputedStyle(document.querySelector(".pdf-thumbnail canvas")).visibility'), "visible");
  assert.ok(pixelCheck.paper > 10_000 && pixelCheck.ink > 2_500,
    `The thumbnail must contain the scan's warm paper and dark ink: ${JSON.stringify(pixelCheck)}`);
  await wait(() => page.eval('window.pdfWorkers.every(({ terminated }) => terminated)'), "A4 retry worker cleanup");

  await choosePageDocument("large-flate.pdf");
  await wait(() => page.eval(`document.querySelector(".pdf-thumbnail span")?.textContent === "Preview unavailable." &&
    document.querySelector(".pdf-thumbnail canvas").hidden`), "large Flate rejected without a partial thumbnail");
  await choosePageDocument("broken-image.pdf");
  await wait(() => page.eval(`document.querySelector(".pdf-thumbnail span")?.textContent === "Preview unavailable." &&
    document.querySelector(".pdf-thumbnail canvas").hidden`), "image decode failure rejected without a partial thumbnail");
  await click(page, "#pdf-page-options summary");
  await click(page, 'button[aria-label="Remove broken-image.pdf"]');
  await click(page, 'button[aria-label="Remove a4.pdf"]');
  await click(page, 'button[aria-label="Remove small-color.pdf"]');
  const [unblocked] = await outputs(page, wait, 1);
  assert.equal(unblocked.pages.length, 1);
  assert.equal(unblocked.imageHashes.length, 1);

  await page.eval(`(() => {
    const input = document.getElementById("pdf-input");
    const data = new DataTransfer();
    data.items.add(window.smallColor);
    input.files = data.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await wait(() => page.eval('document.querySelectorAll(".pdf-doc").length === 2 && document.getElementById("pdf-cancel").hidden'),
    "color fixture added");
  await click(page, 'button[aria-label="Remove large-flate.pdf"]');
  await select(page, "#pdf-preset", "custom");
  await page.eval('document.getElementById("pdf-gray").checked = true');
  const [color] = await outputs(page, wait, 1);
  const original = await page.eval('window.smallColor.arrayBuffer().then(buffer => new Uint8Array(buffer).toBase64())');
  const { imageHashes } = await describeToolboxPDF(Buffer.from(original, "base64"));
  assert.deepEqual(color.imageHashes, imageHashes);
  const notice = await page.eval('document.querySelector(".pdf-result-notice").textContent');
  assert.match(notice, /recompression didn’t make it smaller/);
  assert.match(notice, /No images were converted to grayscale/);
  console.log("PASS A4 preview raster pixels, cancellation, unavailable state, independent export, and grayscale feedback", pixelCheck);
}

export async function compressA4Scan(page) {
  const benchmark = await page.eval(`(async () => {
    const { runWorker } = await import("./utilities/pdf-tools/jobs.js");
    const { PDFDocument, PDFName, PDFRawStream } = await import("./dev/pdf-validation/vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js");
    const [result] = await runWorker({ files: [window.scan],
      groups: [[{ source: 0, index: 0, rotation: 0 }]],
      settings: { mode: "images", edge: 1800, quality: 0.82, gray: true },
    }, new AbortController().signal);
    const pdf = await PDFDocument.load(result.bytes);
    const [, image] = pdf.context.enumerateIndirectObjects().find(([, object]) =>
      object instanceof PDFRawStream && String(object.dict.get(PDFName.of("Subtype"))) === "/Image");
    return { original: window.scan.size, resulting: result.bytes.length, changed: result.changedImages,
      dimensions: ["Width", "Height"].map(key => Number(String(image.dict.get(PDFName.of(key))))) };
  })()`);
  assert.equal(benchmark.changed, 1);
  assert.deepEqual(benchmark.dimensions, [1273, 1800]);
  assert.ok(benchmark.resulting < benchmark.original);
  return benchmark;
}
