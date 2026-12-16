export const limits = {
  files: 12,
  fileBytes: 50 * 1024 ** 2,
  batchBytes: 100 * 1024 ** 2,
  resultBytes: 64 * 1024 ** 2,
  side: 8192,
  pixels: 64_000_000,
};

const jpeg = { name: "JPEG", type: "image/jpeg" };
const png = { name: "PNG", type: "image/png" };
const webp = { name: "WebP", type: "image/webp" };
const heif = { name: "HEIC/HEIF", type: "image/heif" };

// A synthetic 16 × 16 HEIC still. Probe only after a HEIC/HEIF decode fails.
const heicProbe = "AAAAGGZ0eXBoZWljAAAAAG1pZjFoZWljAAABOm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAA"
  + "AAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABWgAAABQAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAA"
  + "AAABAABodmMxAAAAAL5pcHJwAAAAoGlwY28AAAB0aHZjQwEBYAAAAJAAAAAAAB7wAPz9+PgAAA8DoAABABhAAQwB//8B"
  + "YAAAAwCQAAADAAADAB6VmAmhAAEAKEIBAQFgAAADAJAAAAMAAAMAHqCIRZZWaryvAWgIAAADAAgAAAMAyECiAAEABkQB"
  + "wXPQiQAAABRpc3BlAAAAAAAAABAAAAAQAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAcbWRh"
  + "dAAAABAoAa8dgPAOCP/DTaNnYbyY";

function invalid() {
  throw new Error("The image is incomplete or corrupt.");
}

function animated() {
  throw new Error("Animated images and image sequences are unsupported.");
}

export function checkDimensions(width, height) {
  if (!width || !height) invalid();
  if (width > limits.side || height > limits.side || width * height > limits.pixels) {
    throw new Error("The image exceeds 64 megapixels or 8,192 pixels per side.");
  }
}

function tag(view, offset) {
  return String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1),
    view.getUint8(offset + 2), view.getUint8(offset + 3),
  );
}

function jpegScanEnd(bytes, start) {
  let hasData = false;
  for (let offset = start; offset < bytes.length;) {
    const markerStart = bytes.indexOf(0xff, offset);
    if (markerStart < 0) break;
    hasData ||= markerStart > offset;
    offset = markerStart + 1;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0) {
      hasData = true; // An escaped 0xff is part of the scan data.
    } else if (marker < 0xd0 || marker > 0xd7) {
      if (hasData) return markerStart;
      break;
    }
  }
  invalid();
}

function checkJpeg(view) {
  const bytes = new Uint8Array(view.buffer);
  let offset = 2;
  let components = 0;
  let scanned = false;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) invalid();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9 && scanned) return offset;
    // A second SOI cannot terminate the primary scan. In particular, do not
    // search past it for the EOI of an appended auxiliary JPEG.
    if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd9) || offset + 2 > bytes.length) invalid();
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) invalid();
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (components || length < 8) invalid();
      if (![0xc0, 0xc1, 0xc2].includes(marker) || view.getUint8(offset + 2) !== 8) {
        throw new Error("This specialized JPEG encoding is unsupported.");
      }
      checkDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
      components = bytes[offset + 7];
      if (!components || length !== 8 + 3 * components) invalid();
    }
    if (marker === 0xda) {
      const scanComponents = bytes[offset + 2];
      if (!scanComponents || scanComponents > components || length !== 6 + 2 * scanComponents) invalid();
      scanned = true;
      offset = jpegScanEnd(bytes, offset + length);
    } else {
      offset += length;
    }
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

function heifReader(file, signal) {
  let buffer;
  let start;

  async function bytes(offset, length) {
    signal.throwIfAborted();
    if (offset + length > file.size) invalid();
    if (!buffer || offset < start || offset + length > start + buffer.byteLength) {
      // Read small windows of metadata and skip over compressed image data.
      buffer = await file.slice(offset, offset + 64 * 1024).arrayBuffer();
      start = offset;
      signal.throwIfAborted();
    }
    return new DataView(buffer, offset - start, length);
  }

  async function* boxes(parent, skip = 0) {
    let offset = parent.start + skip;
    while (offset + 8 <= parent.end) {
      const view = await bytes(offset, Math.min(16, parent.end - offset));
      const kind = tag(view, 4);
      let length = view.getUint32(0);
      let header = 8;
      if (length === 1) {
        if (view.byteLength < 16 || view.getUint32(8) !== 0) invalid();
        length = view.getUint32(12);
        header = 16;
      } else if (length === 0) {
        length = parent.end - offset;
      }
      const end = offset + length;
      if (length < header || end > parent.end) invalid();
      yield { kind, start: offset + header, end };
      offset = end;
    }
    if (offset !== parent.end) invalid();
  }

  return { bytes, boxes };
}

function heifFormat(view) {
  const brands = new Set([tag(view, 0)]);
  // The second field is a version, followed by compatible brands.
  for (let offset = 8; offset < view.byteLength; offset += 4) brands.add(tag(view, offset));
  if (brands.has("avif") || brands.has("avis")) {
    throw new Error("AVIF input is unsupported.");
  }
  if (["msf1", "hevc", "hevx", "hevm", "hevs"].some((brand) => brands.has(brand))) animated();
  const isHeic = ["heic", "heix", "heim", "heis"].some((brand) => brands.has(brand));
  if (!isHeic && !brands.has("mif1") && !brands.has("mif2")) {
    throw new Error("This container is unsupported. Choose a JPEG, PNG, WebP, or HEIC/HEIF image.");
  }
  return isHeic ? { ...heif, type: "image/heic" } : heif;
}

async function checkHeif(file, signal) {
  const { bytes, boxes } = heifReader(file, signal);
  let format;
  let hasImage = false;
  for await (const box of boxes({ start: 0, end: file.size })) {
    if (box.kind === "ftyp") {
      const length = box.end - box.start;
      if (format || length < 8 || length > 4096 || length % 4) invalid();
      format = heifFormat(await bytes(box.start, length));
    }
    if (box.kind === "moov") animated();
    if (box.kind !== "meta") continue;

    let hasDimensions = false;
    const itemTables = new Set();
    for await (const property of boxes(box, 4)) {
      const length = property.end - property.start;
      if (property.kind === "pitm" && length >= 6) itemTables.add("pitm");
      if (property.kind === "iinf" && length >= 6) itemTables.add("iinf");
      if (property.kind === "iloc" && length >= 8) itemTables.add("iloc");
      if (property.kind !== "iprp") continue;
      for await (const definitions of boxes(property)) {
        if (definitions.kind !== "ipco") continue;
        // A tiled image has extents for the composed image and for its tiles.
        // Auxiliary images may have their own extents as well.
        for await (const size of boxes(definitions)) {
          if (size.kind !== "ispe") continue;
          if (size.end - size.start < 12) invalid();
          const view = await bytes(size.start, 12);
          checkDimensions(view.getUint32(4), view.getUint32(8));
          hasDimensions = true;
        }
      }
    }
    hasImage ||= hasDimensions && itemTables.size === 3;
  }
  if (!format || !hasImage) invalid();
  return format;
}

export async function inspectImage(file, signal) {
  if (!file.size) invalid();
  if (file.size > limits.fileBytes) throw new Error("The file exceeds the 50 MiB per-image limit.");

  const prefix = new DataView(await file.slice(0, 12).arrayBuffer());
  signal.throwIfAborted();
  const size = prefix.byteLength;
  if (size >= 8 && tag(prefix, 4) === "ftyp") return checkHeif(file, signal);
  const isJpeg = size >= 2 && prefix.getUint16(0) === 0xffd8;
  const isPng = size >= 8 && prefix.getUint32(0) === 0x89504e47 && prefix.getUint32(4) === 0x0d0a1a0a;
  const isWebp = size >= 12 && tag(prefix, 0) === "RIFF" && tag(prefix, 8) === "WEBP";
  if (!isJpeg && !isPng && !isWebp) {
    if (size >= 6 && tag(prefix, 0) === "GIF8") {
      throw new Error("GIF input is unsupported. Choose a still JPEG, PNG, WebP, or HEIC/HEIF image.");
    }
    throw new Error("Unsupported image format. Choose a still JPEG, PNG, WebP, or HEIC/HEIF image.");
  }

  // Scan these formats for dimensions, animation and truncated data before decoding.
  const view = new DataView(await file.arrayBuffer());
  signal.throwIfAborted();
  if (isJpeg) {
    return { ...jpeg, end: checkJpeg(view) };
  }
  if (isPng) {
    checkPng(view);
    return png;
  }
  return checkWebp(view);
}

async function heicDecodingUnavailable(signal) {
  signal.throwIfAborted();
  try {
    const bytes = Uint8Array.from(atob(heicProbe), (byte) => byte.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/heic" }));
    bitmap.close();
    return false;
  } catch (error) {
    // A definite decode failure on a known-good image indicates missing support.
    // Other errors can reflect memory pressure or browser state.
    return error.name === "InvalidStateError" || error.name === "NotSupportedError";
  }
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
      // Hand the native decoder only the validated primary JPEG codestream.
      : file.slice(0, end ?? file.size, type);
    bitmap = await createImageBitmap(source, {
      imageOrientation: "from-image",
    });
  } catch {
    signal.throwIfAborted();
    if (format.name === heif.name) {
      const unavailable = await heicDecodingUnavailable(signal);
      signal.throwIfAborted();
      if (unavailable) throw new Error("Native HEIC/HEIF decoding is unavailable in this browser.");
    }
    throw new Error(`The browser could not decode this ${format.name} image. The image data may be damaged, the encoding may be unsupported, or available memory may be too low.`);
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
