export const limits = {
  files: 12,
  fileBytes: 25 * 1024 ** 2,
  batchBytes: 100 * 1024 ** 2,
  resultBytes: 64 * 1024 ** 2,
  side: 8192,
  pixels: 16_000_000,
};

const jpeg = { name: "JPEG", type: "image/jpeg" };
const png = { name: "PNG", type: "image/png" };
const webp = { name: "WebP", type: "image/webp" };
const heif = { name: "HEIC/HEIF", type: "image/heif" };

function invalid() {
  throw new Error("The image is incomplete or corrupt.");
}

function animated() {
  throw new Error("Animated images and image sequences are unsupported.");
}

export function checkDimensions(width, height) {
  if (!width || !height) invalid();
  if (width > limits.side || height > limits.side || width * height > limits.pixels) {
    throw new Error("The image exceeds the limit of 16 megapixels or 8,192 pixels per side.");
  }
}

function tag(view, offset) {
  return String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1),
    view.getUint8(offset + 2), view.getUint8(offset + 3),
  );
}

function checkJpeg(view) {
  let offset = 2;
  let frame = false;
  while (offset + 3 < view.byteLength) {
    if (view.getUint8(offset++) !== 0xff) invalid();
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset + 3 > view.byteLength) invalid();

    const marker = view.getUint8(offset++);
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) invalid();
    if (marker === 0xda && frame) {
      // A decoder may accept a truncated scan. Require an end-of-image marker too.
      for (let end = view.byteLength - 2; end >= offset + length; end--) {
        if (view.getUint16(end) === 0xffd9) return;
      }
      break;
    }
    if (marker === 0xe2 && length >= 6 && tag(view, offset + 2) === "MPF\0") {
      throw new Error("Multi-picture JPEG files are unsupported.");
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (frame || length < 8) invalid();
      if (![0xc0, 0xc1, 0xc2].includes(marker) || view.getUint8(offset + 2) !== 8) {
        throw new Error("This specialized JPEG encoding is unsupported.");
      }
      checkDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
      frame = true;
    }
    offset += length;
  }
  invalid();
}

function checkPng(view) {
  if (view.byteLength < 33 || view.getUint32(8) !== 13 || tag(view, 12) !== "IHDR") invalid();
  checkDimensions(view.getUint32(16), view.getUint32(20));

  let hasPixels = false;
  for (let offset = 33; offset + 12 <= view.byteLength;) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > view.byteLength) invalid();
    const chunk = tag(view, offset + 4);
    if (chunk === "acTL" || chunk === "fcTL" || chunk === "fdAT") animated();
    if (chunk === "IDAT") hasPixels = true;
    if (chunk === "IEND" && hasPixels && length === 0) return;
    offset = end;
  }
  invalid();
}

function littleUint24(view, offset) {
  return view.getUint8(offset) + 256 * view.getUint16(offset + 1, true);
}

function exifOrientation(view, start, end) {
  // WebP files can contain a TIFF header directly or an Exif identifier first.
  if (end - start >= 6 && tag(view, start) === "Exif" && view.getUint16(start + 4) === 0) start += 6;
  if (end - start < 8) return 1;
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return 1;
  const littleEndian = order === 0x4949;
  if (view.getUint16(start + 2, littleEndian) !== 42) return 1;
  const offset = view.getUint32(start + 4, littleEndian);
  const directory = start + offset;
  if (offset < 8 || directory + 2 > end) return 1;

  const count = view.getUint16(directory, littleEndian);
  if (directory + 2 + count * 12 > end) return 1;
  for (let index = 0; index < count; index++) {
    const entry = directory + 2 + index * 12;
    if (view.getUint16(entry, littleEndian) !== 0x0112) continue;
    if (view.getUint16(entry + 2, littleEndian) !== 3 || view.getUint32(entry + 4, littleEndian) !== 1) return 1;
    const orientation = view.getUint16(entry + 8, littleEndian);
    return orientation >= 1 && orientation <= 8 ? orientation : 1;
  }
  return 1;
}

function checkWebp(view) {
  const end = view.getUint32(4, true) + 8;
  if (end > view.byteLength || end < 20) invalid();
  let hasPixels = false;
  let extended = false;
  let exif;
  let offset = 12;
  for (; offset + 8 <= end;) {
    const chunkStart = offset;
    const chunk = tag(view, offset);
    const length = view.getUint32(offset + 4, true);
    const data = offset + 8;
    offset = data + length + (length % 2);
    if (offset > end) invalid();

    if (chunk === "ANIM" || chunk === "ANMF") animated();
    if (chunk === "VP8X") {
      if (chunkStart !== 12 || length !== 10) invalid();
      extended = true;
      if (view.getUint8(data) & 0x02) animated();
      checkDimensions(littleUint24(view, data + 4) + 1, littleUint24(view, data + 7) + 1);
    }
    if (chunk === "EXIF") {
      if (exif) invalid();
      exif = { start: chunkStart, end: offset, orientation: exifOrientation(view, data, data + length) };
    }
    if (chunk === "VP8 ") {
      if (length < 10 || view.getUint8(data) & 1 || view.getUint8(data + 3) !== 0x9d
        || view.getUint16(data + 4) !== 0x012a) invalid();
      checkDimensions(view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff);
      hasPixels = true;
    }
    if (chunk === "VP8L") {
      if (length < 5 || view.getUint8(data) !== 0x2f) invalid();
      const bits = view.getUint32(data + 1, true);
      checkDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
      hasPixels = true;
    }
  }
  if (!hasPixels || offset !== end) invalid();
  if (!exif || exif.orientation === 1) return webp;

  // Decode the pixels without the orientation tag, so engines that understand
  // WebP Exif and engines that ignore it receive the same unrotated input.
  const header = new DataView(view.buffer.slice(0, extended ? 21 : 12));
  header.setUint32(4, end - 8 - (exif.end - exif.start), true);
  if (extended) header.setUint8(20, header.getUint8(20) & ~0x08);
  return { ...webp, orientation: exif.orientation, exif, header: header.buffer, end };
}

function* boxes(view, start, end) {
  let offset = start;
  while (offset + 8 <= end) {
    const kind = tag(view, offset + 4);
    let length = view.getUint32(offset);
    let header = 8;
    if (length === 1) {
      if (offset + 16 > end || view.getUint32(offset + 8) !== 0) invalid();
      length = view.getUint32(offset + 12);
      header = 16;
    } else if (length === 0) {
      length = end - offset;
    }
    const next = offset + length;
    if (length < header || next > end) invalid();
    yield { kind, start: offset + header, end: next };
    offset = next;
  }
  if (offset !== end) invalid();
}

function* childBoxes(view, parent, kind, skip = 0) {
  if (parent.start + skip > parent.end) invalid();
  for (const box of boxes(view, parent.start + skip, parent.end)) {
    if (box.kind === kind) yield box;
  }
}

function checkHeif(view) {
  const brands = new Set();
  const container = { start: 0, end: view.byteLength };
  for (const box of childBoxes(view, container, "ftyp")) {
    const length = box.end - box.start;
    if (brands.size || length < 8 || length > 4096 || length % 4) invalid();
    brands.add(tag(view, box.start));
    // The second field is a version, followed by compatible brands.
    for (let offset = box.start + 8; offset < box.end; offset += 4) {
      brands.add(tag(view, offset));
    }
  }
  if (brands.has("avif") || brands.has("avis")) {
    throw new Error("AVIF input is unsupported.");
  }
  if (["msf1", "hevc", "hevx", "hevm", "hevs"].some((brand) => brands.has(brand))) animated();
  const isHeic = ["heic", "heix", "heim", "heis"].some((brand) => brands.has(brand));
  if (!isHeic && !brands.has("mif1") && !brands.has("mif2")) {
    throw new Error("This container is unsupported. Choose a JPEG, PNG, WebP, or HEIC/HEIF image.");
  }
  if (!childBoxes(view, container, "moov").next().done) animated();

  let hasDimensions = false;
  for (const meta of childBoxes(view, container, "meta")) {
    for (const properties of childBoxes(view, meta, "iprp", 4)) {
      for (const definitions of childBoxes(view, properties, "ipco")) {
        for (const size of childBoxes(view, definitions, "ispe")) {
          if (size.end - size.start < 12) invalid();
          checkDimensions(view.getUint32(size.start + 4), view.getUint32(size.start + 8));
          hasDimensions = true;
        }
      }
    }
  }
  if (!hasDimensions) invalid();
  return isHeic ? { ...heif, type: "image/heic" } : heif;
}

export async function inspectImage(file, signal) {
  if (!file.size) invalid();
  if (file.size > limits.fileBytes) throw new Error("The file exceeds the 25 MiB per-image limit.");

  // Inspect bytes before the native decoder allocates a full-size image.
  const view = new DataView(await file.arrayBuffer());
  signal.throwIfAborted();
  const size = view.byteLength;
  if (size >= 2 && view.getUint16(0) === 0xffd8) {
    checkJpeg(view);
    return jpeg;
  }
  if (size >= 8 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    checkPng(view);
    return png;
  }
  if (size >= 12 && tag(view, 0) === "RIFF" && tag(view, 8) === "WEBP") {
    return checkWebp(view);
  }
  if (size >= 12 && tag(view, 4) === "ftyp") return checkHeif(view);
  if (size >= 6 && tag(view, 0) === "GIF8") {
    throw new Error("GIF input is unsupported. Choose a still JPEG, PNG, WebP, or HEIC/HEIF image.");
  }
  throw new Error("Unsupported image format. Choose a still JPEG, PNG, WebP, or HEIC/HEIF image.");
}

export async function decodeImage(file, format, signal) {
  signal.throwIfAborted();
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser does not support the native image decoder needed by Image Converter.");
  }
  let bitmap;
  try {
    const { exif, header, end, type } = format;
    const source = exif
      ? new Blob([header, file.slice(header.byteLength, exif.start), file.slice(exif.end, end)], { type })
      : file.slice(0, file.size, type);
    bitmap = await createImageBitmap(source, {
      imageOrientation: "from-image",
    });
  } catch {
    throw new Error(format.name === heif.name
      ? "This HEIC/HEIF image could not be decoded. It may be damaged or use an encoding this browser does not support."
      : `This ${format.name} image could not be decoded. It may be damaged or unsupported by this browser.`);
  }

  try {
    signal.throwIfAborted();
    checkDimensions(bitmap.width, bitmap.height);
    const swap = format.orientation >= 5;
    return {
      bitmap,
      width: swap ? bitmap.height : bitmap.width,
      height: swap ? bitmap.width : bitmap.height,
    };
  } catch (error) {
    bitmap.close();
    throw error;
  }
}
