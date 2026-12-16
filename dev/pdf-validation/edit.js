import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, degrees,
} from "./vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js";
import { limits } from "./limits.js";
import { canvasJpegBytes, jpegInfo } from "./jpeg.js";

const name = (key) => PDFName.of(key);
const get = (dict, key) => dict.get(name(key));
const keyName = (value) => value instanceof PDFName ? value.decodeText() : "";
const number = (dict, key) => dict.lookupMaybe(name(key), PDFNumber)?.asNumber();
const activeKeys = ["JS", "JavaScript", "AA", "OpenAction", "RichMediaContent", "Launch"];
const colorKeys = ["DefaultRGB", "DefaultGray"];
const imageKeys = new Set([
  "Type", "Subtype", "Width", "Height", "ColorSpace", "BitsPerComponent", "Filter",
  "Interpolate", "Length", "Intent",
]);

function dictionaries(context) {
  const values = context.enumerateIndirectObjects().map(([, object]) => object);
  const seen = new Set();
  const result = [];
  while (values.length) {
    const value = values.pop();
    if (seen.has(value)) continue;
    seen.add(value);
    if (value instanceof PDFRawStream) values.push(value.dict);
    if (value instanceof PDFDict) {
      result.push(value);
      values.push(...value.values());
    }
    if (value instanceof PDFArray) values.push(...value.asArray());
  }
  return result;
}

export async function inspect(bytes) {
  if (!bytes.length || !new TextDecoder().decode(bytes.subarray(0, 8)).startsWith("%PDF-")) {
    throw new Error("Missing PDF header.");
  }
  if (bytes.length > limits.inputBytes) throw new Error("PDF exceeds the input limit.");
  const tail = new TextDecoder().decode(bytes.subarray(-4096));
  if (!/startxref\s+\d+\s+%%EOF\s*$/.test(tail)) throw new Error("Missing PDF end marker.");
  let document;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  } catch (error) {
    if (/encrypted|password/i.test(error.message)) throw new Error("Encrypted PDFs are outside this validation.");
    throw error;
  }
  if (document.isEncrypted || document.context.trailerInfo.Encrypt) {
    throw new Error("Encrypted PDFs are outside this validation.");
  }
  for (const dict of dictionaries(document.context)) {
    if (get(dict, "ByteRange") || get(dict, "DocMDP") ||
        keyName(get(dict, "Type")) === "Sig" || keyName(get(dict, "FT")) === "Sig") {
      throw new Error("PDF contains a signature or signature field. Export was stopped.");
    }
    if (activeKeys.some((key) => get(dict, key)) ||
        ["Launch", "SubmitForm", "ImportData", "GoToR", "GoToE", "Rendition"].includes(keyName(get(dict, "S")))) {
      throw new Error("PDF contains an active action. Export and preview were stopped.");
    }
  }
  const pages = document.getPageCount();
  if (!pages || pages > limits.pages) throw new Error("PDF exceeds the page limit or has no pages.");
  return document;
}

function maskReferences(document) {
  const masks = new Set();
  for (const dict of dictionaries(document.context)) {
    for (const key of ["Mask", "SMask", "G"]) {
      const value = get(dict, key);
      if (value instanceof PDFRef) masks.add(value);
    }
    const alternates = dict.lookupMaybe(name("Alternates"), PDFArray);
    for (const alternative of alternates?.asArray() ?? []) {
      const entry = document.context.lookup(alternative);
      const ref = entry instanceof PDFDict && get(entry, "Image");
      if (ref instanceof PDFRef) masks.add(ref);
    }
  }
  return masks;
}

async function inflateBounded(bytes, expected) {
  const input = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  const reader = input.getReader();
  const result = new Uint8Array(expected);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return offset === expected ? result : undefined;
      if (offset + value.length > expected) return;
      result.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function drawImage(stream, context, width, height, components, filter) {
  const bytes = stream.getContents();
  if (filter === "DCTDecode") {
    const header = jpegInfo(bytes);
    if (header?.width !== width || header.height !== height || header.components !== components) return false;
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }), { imageOrientation: "none" });
    try {
      if (bitmap.width !== width || bitmap.height !== height) return false;
      context.drawImage(bitmap, 0, 0, context.canvas.width, context.canvas.height);
      return true;
    } finally {
      bitmap.close();
    }
  }

  const pixels = await inflateBounded(bytes, width * height * components);
  if (!pixels) return false;
  const canvas = new OffscreenCanvas(width, height);
  try {
    const source = canvas.getContext("2d", { alpha: false });
    const data = source.createImageData(width, height);
    for (let sourceIndex = 0, targetIndex = 0; sourceIndex < pixels.length;
      sourceIndex += components, targetIndex += 4) {
      data.data[targetIndex] = pixels[sourceIndex];
      data.data[targetIndex + 1] = pixels[sourceIndex + (components === 3 ? 1 : 0)];
      data.data[targetIndex + 2] = pixels[sourceIndex + (components === 3 ? 2 : 0)];
      data.data[targetIndex + 3] = 255;
    }
    source.putImageData(data, 0, 0);
    context.drawImage(canvas, 0, 0, context.canvas.width, context.canvas.height);
    return true;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

function grayscale(context) {
  const { width, height } = context.canvas;
  const data = context.getImageData(0, 0, width, height);
  for (let i = 0; i < data.data.length; i += 4) {
    const gray = 0.2126 * data.data[i] + 0.7152 * data.data[i + 1] + 0.0722 * data.data[i + 2];
    data.data[i] = data.data[i + 1] = data.data[i + 2] = gray;
  }
  context.putImageData(data, 0, 0);
}

async function replaceImages(document, { edge, quality, gray }) {
  const report = { replaced: [], skipped: {} };
  const maskRefs = maskReferences(document);
  const overridden = dictionaries(document.context).some((dict) => colorKeys.some((key) => get(dict, key)));
  const skip = (reason) => { report.skipped[reason] = (report.skipped[reason] ?? 0) + 1; };
  for (const [ref, stream] of document.context.enumerateIndirectObjects()) {
    if (!(stream instanceof PDFRawStream) || keyName(get(stream.dict, "Subtype")) !== "Image") continue;
    const { dict } = stream;
    if (maskRefs.has(ref) || ["ImageMask", "Mask", "SMask", "SMaskInData", "Matte"].some((key) => get(dict, key))) {
      skip("image or transparency mask");
      continue;
    }
    const color = keyName(get(dict, "ColorSpace"));
    if (overridden || !["DeviceRGB", "DeviceGray"].includes(color)) {
      skip("color space");
      continue;
    }
    const filter = keyName(get(dict, "Filter"));
    if (get(dict, "Decode") || get(dict, "DecodeParms") || !["DCTDecode", "FlateDecode"].includes(filter)) {
      skip("encoding or decode parameters");
      continue;
    }
    const width = number(dict, "Width");
    const height = number(dict, "Height");
    if (!dict.keys().every((key) => imageKeys.has(key.decodeText())) ||
        number(dict, "BitsPerComponent") !== 8 ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
        width < 1 || height < 1 || width * height > limits.imagePixels) {
      skip("image attributes or pixel limit");
      continue;
    }
    const scale = Math.min(1, edge / Math.max(width, height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    try {
      const context = canvas.getContext("2d", { alpha: false, willReadFrequently: gray, colorSpace: "srgb" });
      if (!await drawImage(stream, context, width, height, color === "DeviceRGB" ? 3 : 1, filter)) {
        skip("image header or decoded dimensions");
        continue;
      }
      if (gray) grayscale(context);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      const jpeg = canvasJpegBytes(new Uint8Array(await blob.arrayBuffer()));
      const header = jpegInfo(jpeg);
      if (blob.type !== "image/jpeg" || header?.width !== canvas.width || header.height !== canvas.height ||
          ![1, 3].includes(header.components)) {
        skip("browser JPEG encoder output");
        continue;
      }
      if (jpeg.length >= stream.getContentsSize()) {
        skip("no image size benefit");
        continue;
      }
      // Replace the object at the same reference. Every use keeps its own PDF transformation.
      const replacement = dict.clone(document.context);
      replacement.set(name("Width"), PDFNumber.of(header.width));
      replacement.set(name("Height"), PDFNumber.of(header.height));
      replacement.set(name("ColorSpace"), name(header.components === 3 ? "DeviceRGB" : "DeviceGray"));
      replacement.set(name("Filter"), name("DCTDecode"));
      document.context.assign(ref, PDFRawStream.of(replacement, jpeg));
      report.replaced.push({ ref: String(ref), width, height, resultWidth: header.width,
        resultHeight: header.height, originalBytes: stream.getContentsSize(), resultBytes: jpeg.length });
    } catch (error) {
      skip(`image decode or encode failed (${error.name})`);
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  return report;
}

async function save(document) {
  return document.save({ useObjectStreams: true, updateFieldAppearances: false });
}

export async function runJob(buffers, { operation, compression, edge, quality, gray }) {
  if (!buffers.length || buffers.length > limits.files ||
      buffers.reduce((sum, bytes) => sum + bytes.length, 0) > limits.inputBytes) throw new Error("Input limit exceeded.");
  const documents = [];
  let pageCount = 0;
  for (const bytes of buffers) {
    const document = await inspect(bytes);
    pageCount += document.getPageCount();
    if (pageCount > limits.pages) throw new Error("Batch page limit exceeded.");
    documents.push(document);
  }

  const jobs = [];
  if (operation === "merge") {
    jobs.push(documents.map((document) => [document, document.getPageIndices()]));
  } else if (operation === "extract") {
    jobs.push([[documents[0], [0]]]);
  } else if (operation === "split") {
    for (const index of documents[0].getPageIndices()) jobs.push([[documents[0], [index]]]);
  } else if (operation === "rotate" || operation === "compress") {
    jobs.push(null);
  } else {
    throw new Error("Unknown validation operation.");
  }

  const outputs = [];
  let resultBytes = 0;
  for (const sources of jobs) {
    let output = documents[0];
    if (sources) {
      output = await PDFDocument.create({ updateMetadata: false });
      for (const [source, indices] of sources) {
        for (const page of await output.copyPages(source, indices)) output.addPage(page);
      }
    }
    if (operation === "rotate") {
      const page = output.getPage(0);
      page.setRotation(degrees((page.getRotation().angle + 90) % 360));
    }

    // Compression-only starts from the original bytes. An edited output has its own baseline.
    const original = operation === "compress" ? buffers[0] : await save(output);
    const report = compression === "images"
      ? await replaceImages(output, { edge, quality, gray }) : { replaced: [], skipped: {} };
    const candidate = compression === "none" ? original : await save(output);
    const retained = candidate.length >= original.length;
    const bytes = retained ? original : candidate;
    resultBytes += bytes.length;
    if (resultBytes > limits.resultBytes) throw new Error("Output exceeds the retained-result limit.");
    outputs.push({ bytes, baseline: original.length, candidate: candidate.length, retained,
      ...report, replaced: retained ? [] : report.replaced });
  }
  return { pageCount, outputs };
}
