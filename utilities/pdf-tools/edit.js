import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, degrees,
} from "../../dev/pdf-validation/vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js";
import { limits } from "./limits.js";
import { canvasJpegBytes, jpegInfo } from "./jpeg.js";

const name = (key) => PDFName.of(key);
const get = (dict, key) => dict.get(name(key));
const keyName = (value) => value instanceof PDFName ? value.decodeText() : "";
const number = (dict, key) => {
  const value = dict.lookup(name(key));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
};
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
    throw new Error("This file does not have a PDF header.");
  }
  if (bytes.length > limits.inputBytes) throw new Error("PDF exceeds the input limit.");
  const tail = new TextDecoder().decode(bytes.subarray(-4096));
  if (!/startxref\s+\d+\s+%%EOF\s*$/.test(tail)) throw new Error("This PDF is incomplete or damaged.");
  let document;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  } catch (error) {
    if (/encrypted|password/i.test(error.message)) throw new Error("Encrypted PDFs can’t be processed.");
    throw new Error("This PDF could not be read.");
  }
  if (document.isEncrypted || document.context.trailerInfo.Encrypt) {
    throw new Error("Encrypted PDFs can’t be processed.");
  }
  const features = new Set();
  for (const dict of dictionaries(document.context)) {
    if (get(dict, "ByteRange") || get(dict, "DocMDP") ||
        keyName(get(dict, "Type")) === "Sig" || keyName(get(dict, "FT")) === "Sig") {
      throw new Error("PDF contains a signature or signature field. Export was stopped.");
    }
    if (activeKeys.some((key) => get(dict, key)) ||
        ["Launch", "SubmitForm", "ImportData", "GoToR", "GoToE", "Rendition"].includes(keyName(get(dict, "S")))) {
      throw new Error("This PDF contains actions that PDF Tools cannot process.");
    }
    if (get(dict, "AcroForm") || get(dict, "XFA")) features.add("forms");
    const annotations = dict.lookup(name("Annots"));
    if (annotations && (!(annotations instanceof PDFArray) || annotations.size())) features.add("annotations");
    if (get(dict, "Outlines")) features.add("bookmarks");
    if (keyName(get(dict, "Subtype")) === "Link" && (get(dict, "Dest") || get(dict, "A"))) features.add("links");
    if (get(dict, "OCProperties")) features.add("layers");
    if (get(dict, "EmbeddedFiles") || get(dict, "EF") || get(dict, "AF")) features.add("attachments");
    if (get(dict, "StructTreeRoot")) features.add("accessibility tags");
  }
  const pages = document.getPageCount();
  if (!pages || pages > limits.pages) throw new Error("Use PDFs with 1 to 60 pages.");
  return { document, pageCount: pages, features: [...features] };
}

function maskReferences(document) {
  const masks = new Set();
  for (const dict of dictionaries(document.context)) {
    for (const key of ["Mask", "SMask", "G"]) {
      const value = get(dict, key);
      if (value instanceof PDFRef) masks.add(value);
    }
    const alternates = dict.lookup(name("Alternates"));
    if (!(alternates instanceof PDFArray)) continue;
    for (const alternative of alternates.asArray()) {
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
    const blob = new Blob([bytes], { type: "image/jpeg" });
    const target = context.canvas;
    // A native decoder may still allocate a full-size bitmap internally.
    // Header checks bound that peak, and only one bitmap is active at a time.
    const options = { imageOrientation: "none", resizeWidth: target.width, resizeHeight: target.height,
      resizeQuality: "high" };
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob, options);
    } catch (error) {
      // Retry only when an older implementation rejects the resize options.
      if (!(error instanceof TypeError)) throw error;
      bitmap = await createImageBitmap(blob);
    }
    try {
      const expected = bitmap.width === target.width && bitmap.height === target.height;
      if (!expected && (bitmap.width !== width || bitmap.height !== height)) return false;
      context.drawImage(bitmap, 0, 0, target.width, target.height);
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

async function replaceImages(document, { edge, quality, gray, thumbnail = false }) {
  const report = { replaced: [], skipped: {} };
  const maskRefs = maskReferences(document);
  const overridden = dictionaries(document.context).some((dict) => colorKeys.some((key) => get(dict, key)));
  const skip = (reason) => { report.skipped[reason] = (report.skipped[reason] ?? 0) + 1; };
  const images = document.context.enumerateIndirectObjects().filter(([, stream]) =>
    stream instanceof PDFRawStream && keyName(get(stream.dict, "Subtype")) === "Image");
  const candidates = thumbnail ? images.filter(([, { dict }]) =>
    number(dict, "Width") * number(dict, "Height") > limits.imagePixels) : images;
  // The preview retry is for a page with one large scan. Leave the PDF.js
  // raster limit in place for everything else, including inline images.
  if (thumbnail && candidates.length !== 1) return report;
  for (const [ref, stream] of candidates) {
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
    const pixelLimit = filter === "DCTDecode" ? limits.jpegPixels : limits.imagePixels;
    if (!dict.keys().every((key) => imageKeys.has(key.decodeText())) ||
        number(dict, "BitsPerComponent") !== 8 ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
        width < 1 || height < 1) {
      skip("unsupported image attributes");
      continue;
    }
    if (width > limits.imageSide || height > limits.imageSide || width * height > pixelLimit) {
      skip("source image exceeds the size limit");
      continue;
    }
    const scale = Math.min(1, edge / Math.max(width, height));
    let canvas;
    try {
      canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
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
      if (!thumbnail && jpeg.length >= stream.getContentsSize()) {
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
    } catch {
      skip("browser could not decode or encode the image");
    } finally {
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
  return report;
}

export function isUnchanged(pages, pageCount) {
  return pages.length === pageCount && pages.every((page, index) =>
    page.source === pages[0].source && page.index === index && !page.rotation);
}

async function assemble(sources, pages) {
  const output = await PDFDocument.create({ updateMetadata: false });
  const bySource = new Map();
  pages.forEach(({ source, index, rotation }, position) => {
    if (!bySource.has(source)) bySource.set(source, []);
    bySource.get(source).push({ index, rotation, position });
  });
  const ordered = [];
  for (const [source, entries] of bySource) {
    const copies = await output.copyPages(sources[source].document, entries.map(({ index }) => index));
    entries.forEach(({ rotation, position }, index) => {
      const page = copies[index];
      if (rotation) page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
      ordered[position] = page;
    });
  }
  for (const page of ordered) output.addPage(page);
  return output;
}

const save = (document, useObjectStreams) => document.save({ useObjectStreams, updateFieldAppearances: false });

export async function preparePagePreview(file, index) {
  const source = await inspect(new Uint8Array(await file.arrayBuffer()));
  if (source.features.includes("layers") || get(source.document.catalog, "OutputIntents")) {
    throw new Error("Cannot safely copy this page for preview.");
  }
  const page = await assemble([source], [{ source: 0, index, rotation: 0 }]);
  const { replaced } = await replaceImages(page, { thumbnail: true, edge: limits.thumbnailEdge * 4, quality: 0.85 });
  if (!replaced.length) throw new Error("Cannot safely reduce the image for preview.");
  const bytes = await save(page, true);
  if (bytes.length > limits.inputBytes) throw new Error("The page preview exceeds the size limit.");
  return bytes;
}

export async function exportPDF(files, groups, settings, progress = () => {}) {
  const inputBytes = files.reduce((total, file) => total + file.size, 0);
  if (!files.length || files.length > limits.files || inputBytes > limits.inputBytes) {
    throw new Error("The selected documents exceed the file limit.");
  }
  const sources = [];
  let pageCount = 0;
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const info = await inspect(bytes);
    pageCount += info.pageCount;
    if (pageCount > limits.pages) throw new Error("Use at most 60 pages per job.");
    sources.push({ ...info, bytes });
  }

  const outputs = [];
  const used = new Set();
  let outputBytes = 0;
  for (const pages of groups) {
    if (!pages.length) throw new Error("Choose at least one page.");
    for (const { source, index, rotation } of pages) {
      const key = `${source}:${index}`;
      if (!Number.isInteger(index) || index < 0 || !(index < sources[source]?.pageCount) ||
          ![0, 90, 180, 270].includes(rotation) || used.has(key)) {
        throw new Error("Check the selected pages.");
      }
      used.add(key);
    }
    progress(outputs.length + 1, groups.length);
    const first = sources[pages[0].source];
    const unchanged = isUnchanged(pages, first.pageCount);
    const output = unchanged ? first.document : await assemble(sources, pages);
    const baseline = unchanged ? first.bytes : await save(output, false);
    const report = settings.mode === "images"
      ? await replaceImages(output, settings) : { replaced: [], skipped: {} };
    const candidate = settings.mode !== "none" ? await save(output, true) : baseline;
    const retained = settings.mode !== "none" && candidate.length >= baseline.length;
    const bytes = retained ? baseline : candidate;
    outputBytes += bytes.length;
    if (outputBytes > limits.resultBytes) throw new Error("The results exceed 24 MiB. Try fewer pages.");
    outputs.push({ bytes, baseline: baseline.length, pages: pages.length, unchanged, retained,
      skipped: report.skipped, changedImages: retained ? 0 : report.replaced.length });
  }
  return outputs;
}
