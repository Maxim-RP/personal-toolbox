import { decodeImage } from "./image-files.js";

export const outputFormats = [
  { type: "image/jpeg", name: "JPEG", extension: "jpg", quality: true },
  { type: "image/png", name: "PNG", extension: "png", quality: false },
  { type: "image/webp", name: "WebP", extension: "webp", quality: true },
];

function encode(canvas, format, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === format.type && blob.size > 0) resolve(blob);
      else reject(new Error(`The browser could not encode this image as ${format.name}.`));
    }, format.type, quality);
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

function fit(width, height, maxWidth, maxHeight) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function draw(context, source, width, height) {
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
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

export async function convertImage(item, settings, signal) {
  const decoded = await decodeImage(item.file, item.format, signal);
  let bitmap = decoded.bitmap;
  const canvas = document.createElement("canvas");
  let preview;
  try {
    signal.throwIfAborted();
    const { width, height } = fit(decoded.width, decoded.height, settings.maxWidth, settings.maxHeight);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: settings.format.type !== "image/jpeg" });
    if (!context) throw new Error("The browser could not allocate a canvas for this image.");

    if (settings.format.type === "image/jpeg") {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
    }
    const orientation = item.format.orientation;
    const transform = orientationTransforms[orientation];
    if (transform) {
      const [a, b, c, d, x, y] = transform;
      context.setTransform(a, b, c, d, x * width, y * height);
    }
    if (orientation >= 5) draw(context, bitmap, height, width);
    else draw(context, bitmap, width, height);
    bitmap.close();
    bitmap = undefined;

    const blob = await encode(canvas, settings.format, settings.quality);
    signal.throwIfAborted();

    // A small canvas can show the rendered image without expanding the image CSP.
    const size = fit(width, height, 96, 96);
    preview = document.createElement("canvas");
    preview.width = size.width;
    preview.height = size.height;
    const previewContext = preview.getContext("2d");
    if (previewContext) draw(previewContext, canvas, size.width, size.height);
    else {
      preview.width = preview.height = 0;
      preview = undefined;
    }
    return { blob, width, height, preview };
  } catch (error) {
    if (preview) preview.width = preview.height = 0;
    throw error;
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
  }
}
