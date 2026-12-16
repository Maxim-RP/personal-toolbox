import { decodeImage } from "./image-files.js";

export const outputFormats = [
  { type: "image/jpeg", name: "JPEG", extension: "jpg", quality: true },
  { type: "image/png", name: "PNG", extension: "png", quality: false },
  { type: "image/webp", name: "WebP", extension: "webp", quality: true },
];

function encode(canvas, format, quality) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error(`The browser could not encode this image as ${format.name}.`));
    try {
      canvas.toBlob((blob) => {
        if (blob?.type === format.type && blob.size > 0) resolve(blob);
        else fail();
      }, format.type, quality);
    } catch {
      fail();
    }
  });
}

export async function detectEncoders(signal) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const supported = new Set();
  try {
    for (const format of outputFormats) {
      signal.throwIfAborted();
      try {
        await encode(canvas, format, 0.85);
        supported.add(format.type);
      } catch {
        // Some browsers return a PNG when the requested encoder is unavailable.
      }
    }
    return supported;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function fit(width, height, maxWidth, maxHeight) {
  if (width <= maxWidth && height <= maxHeight) return { width, height };
  if (maxWidth / width <= maxHeight / height) {
    return { width: maxWidth, height: Math.max(1, Math.round(height * maxWidth / width)) };
  }
  return { width: Math.max(1, Math.round(width * maxHeight / height)), height: maxHeight };
}

const orientationTransforms = [
  null, null,
  [-1, 0, 0, 1, 1, 0],   // Horizontal mirror
  [-1, 0, 0, -1, 1, 1],  // 180°
  [1, 0, 0, -1, 0, 1],   // Vertical mirror
  [0, 1, 1, 0, 0, 0],    // Main diagonal mirror
  [0, 1, -1, 0, 1, 0],   // 90° clockwise
  [0, -1, -1, 0, 1, 1],  // Opposite diagonal mirror
  [0, -1, 1, 0, 0, 1],   // 90° counterclockwise
];

function draw(canvas, bitmap, { width, height }, format, orientation) {
  try {
    canvas.width = width;
    canvas.height = height;
    const isJpeg = format.type === "image/jpeg";
    const context = canvas.getContext("2d", { alpha: !isJpeg });
    if (!context || context.isContextLost?.()) throw new Error();

    if (isJpeg) {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
    }
    const transform = orientationTransforms[orientation];
    if (transform) {
      const [a, b, c, d, x, y] = transform;
      context.setTransform(a, b, c, d, x * width, y * height);
    }
    context.imageSmoothingQuality = "high";
    if (orientation >= 5) context.drawImage(bitmap, 0, 0, height, width);
    else context.drawImage(bitmap, 0, 0, width, height);
    if (context.isContextLost?.()) throw new Error();
  } catch {
    throw new Error("The browser could not allocate a canvas or render this image.");
  }
}

function makePreview(bitmap, dimensions, format, orientation) {
  const preview = document.createElement("canvas");
  try {
    draw(preview, bitmap, fit(dimensions.width, dimensions.height, 96, 96), format, orientation);
    return preview;
  } catch {
    preview.width = preview.height = 0;
  }
}

export async function convertImage(item, settings, signal) {
  const decoded = await decodeImage(item.file, item.format, signal);
  let bitmap = decoded.bitmap;
  const canvas = document.createElement("canvas");
  let preview;
  try {
    signal.throwIfAborted();
    const { width, height } = decoded;
    const linked = settings.linkedDimensions;
    // The pair is already rounded. Fitting it as two bounds would apply the
    // rounding a second time and could change the dimension the user entered.
    const dimensions = linked
      ? { width: Math.min(width, linked.width), height: Math.min(height, linked.height) }
      : fit(width, height, settings.maxWidth, settings.maxHeight);
    const orientation = item.format.orientation;
    draw(canvas, bitmap, dimensions, settings.format, orientation);
    // Draw the preview from the bitmap rather than snapshotting the output canvas.
    preview = makePreview(bitmap, dimensions, settings.format, orientation);
    bitmap.close();
    bitmap = undefined;

    // toBlob snapshots the pixels before returning. Release our canvas while
    // the browser completes the encode and delivers the Blob.
    const encoding = encode(canvas, settings.format, settings.quality);
    canvas.width = canvas.height = 0;
    const blob = await encoding;
    signal.throwIfAborted();
    return { blob, ...dimensions, preview };
  } catch (error) {
    if (preview) preview.width = preview.height = 0;
    signal.throwIfAborted();
    const advice = settings.resize ? "Try smaller resize dimensions." : "Enable Resize images to try a smaller output.";
    throw new Error(`${error.message} ${advice}`);
  } finally {
    bitmap?.close();
    if (canvas.width || canvas.height) canvas.width = canvas.height = 0;
  }
}
