// The PDF's image dictionary sets the color interpretation. Browser decoders
// may also honor application markers, so limit source JPEGs to plain JFIF-like
// baseline data with no EXIF, ICC or Adobe transform marker.
function segments(bytes) {
  if (bytes[0] !== 255 || bytes[1] !== 216) return;
  const result = [];
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset] !== 255) return;
    const marker = bytes[offset + 1];
    if (marker === 255) {
      offset++;
      continue;
    }
    const length = bytes[offset + 2] * 256 + bytes[offset + 3];
    if (length < 2 || offset + 2 + length > bytes.length) return;
    const end = offset + 2 + length;
    result.push({ marker, offset, end });
    if (marker === 218) return result;
    offset = end;
  }
}

export function jpegInfo(bytes) {
  let info;
  for (const { marker, offset, end } of segments(bytes) ?? []) {
    if ([225, 226, 238].includes(marker)) return;
    const frame = marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker);
    if (frame) {
      if (info || marker !== 192 || end - offset < 11 || bytes[offset + 4] !== 8) return;
      info = {
        height: bytes[offset + 5] * 256 + bytes[offset + 6],
        width: bytes[offset + 7] * 256 + bytes[offset + 8],
        components: bytes[offset + 9],
      };
    }
  }
  return info;
}

// Only call for fresh bytes from our own sRGB canvas, never for input data.
// Chromium inserts an sRGB ICC segment. The replacement uses the PDF's
// DeviceRGB or DeviceGray dictionary instead, so drop that redundant marker.
export function canvasJpegBytes(bytes) {
  const remove = (segments(bytes) ?? []).filter(({ marker, offset, end }) => marker === 226 &&
    end - offset >= 18 && String.fromCharCode(...bytes.subarray(offset + 4, offset + 16)) === "ICC_PROFILE\0");
  if (!remove.length) return bytes;
  const normalized = new Uint8Array(bytes.length - remove.reduce((sum, { offset, end }) => sum + end - offset, 0));
  let source = 0;
  let target = 0;
  for (const { offset, end } of remove) {
    normalized.set(bytes.subarray(source, offset), target);
    target += offset - source;
    source = end;
  }
  normalized.set(bytes.subarray(source), target);
  return normalized;
}
