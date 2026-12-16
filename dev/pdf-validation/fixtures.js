import {
  PDFDocument, PDFName, PDFString, StandardFonts, degrees, rgb,
} from "./vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js";

import { canvasJpegBytes } from "./jpeg.js";

const key = (text) => PDFName.of(text);
const width = 1600;
const height = 1200;

function colorPattern() {
  const pixels = new Uint8Array(width * height * 3);
  let seed = 41;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const i = (y * width + x) * 3;
      pixels[i] = (x < width / 2 ? 150 : 16) + (seed >>> 26);
      pixels[i + 1] = (y < height / 2 ? 95 : 16) + ((seed >>> 18) & 63);
      pixels[i + 2] = (x < width / 2 ? 16 : 150) + ((seed >>> 10) & 63);
    }
  }
  return pixels;
}

async function jpegPattern(pixels) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { colorSpace: "srgb" });
  const frame = context.createImageData(width, height);
  for (let i = 0, j = 0; i < pixels.length; i += 3, j += 4) {
    frame.data.set(pixels.subarray(i, i + 3), j);
    frame.data[j + 3] = 255;
  }
  context.putImageData(frame, 0, 0);
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.96 });
  canvas.width = canvas.height = 0;
  return canvasJpegBytes(new Uint8Array(await jpeg.arrayBuffer()));
}

function image(document, pixels, options = {}) {
  const { width: w = width, height: h = height, jpeg = false, ...rest } = options;
  const dict = { Type: "XObject", Subtype: "Image", Width: w, Height: h,
    BitsPerComponent: 8, ColorSpace: "DeviceRGB", ...rest };
  const stream = jpeg ? document.context.stream(pixels, { ...dict, Filter: "DCTDecode" })
    : document.context.flateStream(pixels, dict);
  return document.context.register(stream);
}

async function page(document, title, size = [612, 792]) {
  const result = document.addPage(size);
  const font = await document.embedFont(StandardFonts.Helvetica);
  result.drawText(title, { x: 40, y: 440, size: 18, font });
  result.drawRectangle({ x: 40, y: 380, width: 184, height: 28, borderWidth: 3, borderColor: rgb(0.1, 0.3, 0.7) });
  result.drawLine({ start: { x: 40, y: 404 }, end: { x: 224, y: 382 }, thickness: 2, color: rgb(0.1, 0.3, 0.7) });
  return result;
}

function place(document, page, ref, matrix) {
  const id = page.node.newXObject("FixtureImage", ref);
  page.node.addContentStream(document.context.register(
    document.context.flateStream(`q ${matrix.join(" ")} cm ${id} Do Q\n`),
  ));
}

const fresh = () => PDFDocument.create({ updateMetadata: false });
const save = (document, useObjectStreams = false) => document.save({ useObjectStreams, updateFieldAppearances: false });

async function mixed(pixels, jpeg) {
  const doc = await fresh();
  const first = await page(doc, "Synthetic selectable alpha");
  const second = await page(doc, "Synthetic selectable beta", [432, 576]);
  second.setCropBox(12, 14, 400, 526);
  second.setRotation(degrees(90));
  second.node.set(key("UserUnit"), doc.context.obj(1.25));
  const shared = image(doc, pixels);
  place(doc, first, shared, [288, 0, 0, 216, 40, 100]);
  place(doc, second, shared, [0, 144, -108, 0, 245, 100]);
  const independent = image(doc, jpeg, { jpeg: true });
  place(doc, first, independent, [96, 0, 0, 72, 350, 100]);

  const alpha = new Uint8Array(64 * 64).fill(160);
  const mask = image(doc, alpha, { width: 64, height: 64, ColorSpace: "DeviceGray" });
  const tile = pixels.slice(0, 64 * 64 * 3);
  place(doc, first, image(doc, tile, { width: 64, height: 64, SMask: mask }), [48, 0, 0, 48, 350, 200]);
  place(doc, first, image(doc, tile, {
    width: 64, height: 64, ColorSpace: ["CalRGB", { WhitePoint: [0.9505, 1, 1.089] }],
  }), [48, 0, 0, 48, 405, 200]);
  place(doc, first, image(doc, tile, {
    width: 64, height: 64, DecodeParms: { Predictor: 1 },
  }), [48, 0, 0, 48, 460, 200]);
  // One synthetic inline image remains in its original page-content stream.
  first.node.addContentStream(doc.context.register(doc.context.flateStream(
    "q 12 0 0 12 350 266 cm BI /W 1 /H 1 /CS /RGB /BPC 8 ID pQR EI Q\n",
  )));
  return save(doc);
}

async function scan(jpeg) {
  const doc = await fresh();
  const target = await page(doc, "Synthetic selectable scan");
  place(doc, target, image(doc, jpeg, { jpeg: true }), [504, 0, 0, 378, 40, 5]);
  return save(doc);
}

async function vectors() {
  const doc = await fresh();
  for (let i = 1; i <= 16; i++) await page(doc, `Synthetic vector page ${i}`);
  return save(doc);
}

async function compact() {
  const doc = await fresh();
  await page(doc, "Synthetic compact sample");
  return save(doc, true);
}

async function encrypted() {
  const doc = await fresh();
  await page(doc, "Synthetic encrypted sample");
  doc.encrypt({ userPassword: "synthetic-only", ownerPassword: "synthetic-owner", algorithm: "AES-128" });
  return save(doc);
}

async function active() {
  const doc = await fresh();
  await page(doc, "Synthetic action should remain inert");
  const action = doc.context.obj({ S: "JavaScript",
    JS: PDFString.of('app.launchURL("https://pdf-validation.invalid/sentinel");') });
  doc.catalog.set(key("OpenAction"), action);
  return save(doc);
}

export async function makeFixture(id) {
  if (id === "mixed") {
    const pixels = colorPattern();
    return mixed(pixels, await jpegPattern(pixels));
  }
  if (id === "scan") return scan(await jpegPattern(colorPattern()));
  if (id === "vectors") return vectors();
  if (id === "compact") return compact();
  if (id === "signed") return (await import("./signed-sample.js")).signedSample();
  if (id === "encrypted") return encrypted();
  if (id === "active") return active();
  if (id === "malformed") return new TextEncoder().encode("%PDF-1.7\ntruncated synthetic sample");
  throw new Error("Unknown synthetic fixture.");
}
