import { getDocument, PDFWorker } from "../../dev/pdf-validation/vendor/pdfjs-6.5.438/legacy/build/pdf.min.mjs";
import { limits } from "./limits.js";

// PDF.js 6.5.438 MessageHandler StreamKind.ERROR. The display API can finish
// a canvas when its operator stream fails after rendering has already started.
const streamErrorKind = 5;

export function openPreview(bytes) {
  const worker = new Worker(new URL("../../dev/pdf-validation/vendor/pdfjs-6.5.438/legacy/build/pdf.worker.min.mjs", import.meta.url),
    { type: "module", name: "PDF thumbnail renderer" });
  let streamError;
  worker.addEventListener("message", ({ data }) => {
    if (data?.stream === streamErrorKind) streamError = data.reason;
  });
  const transport = PDFWorker.create({ port: worker });
  const task = getDocument({
    data: bytes,
    worker: transport,
    useWorkerFetch: true,
    cMapUrl: new URL("../../dev/pdf-validation/vendor/pdfjs-6.5.438/cmaps/", import.meta.url).href,
    standardFontDataUrl: new URL("../../dev/pdf-validation/vendor/pdfjs-6.5.438/standard_fonts/", import.meta.url).href,
    wasmUrl: new URL("../../dev/pdf-validation/vendor/pdfjs-6.5.438/wasm/", import.meta.url).href,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    disableWorkerRendering: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableWebGPU: false,
    maxImageSize: limits.imagePixels,
    canvasMaxAreaInBytes: 16_000_000,
    stopAtErrors: true,
  });
  // This entry uses only the display API. There is no viewer, scripting
  // manager, annotation layer, navigation service, or PDF URL loading.
  let reject;
  const failed = new Promise((_, onError) => { reject = onError; });
  worker.addEventListener("error", () => reject(new Error("The PDF preview worker could not start.")), { once: true });
  const ready = Promise.race([task.promise, failed]);
  let render;
  let closing;
  return {
    ready,
    async thumbnail(document, index, canvas, rotation) {
      streamError = undefined;
      const page = await Promise.race([document.getPage(index), failed]);
      const angle = (page.rotate + rotation) % 360;
      const base = page.getViewport({ scale: 1, rotation: angle });
      if (!Number.isFinite(base.width) || !Number.isFinite(base.height) || base.width < 1 || base.height < 1) {
        throw new Error("Invalid page geometry.");
      }
      const viewport = page.getViewport({ scale: limits.thumbnailEdge / Math.max(base.width, base.height), rotation: angle });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      render = page.render({ canvas, viewport, annotationMode: 0 });
      try {
        await Promise.race([render.promise, failed]);
        if (streamError) throw new Error(streamError.message || "The page could not be completely rendered.");
        // PDF.js 6.5.438 can resolve a failed external image as null even
        // with stopAtErrors. Only show the canvas when its objects decoded.
        for (const objects of [page.objs, page.commonObjs]) {
          for (const [, object] of objects) {
            if (object === null) throw new Error("The page contains an image that could not be decoded.");
          }
        }
      } finally {
        render = undefined;
        page.cleanup();
      }
    },
    close() {
      if (closing) return closing;
      reject(new DOMException("Canceled.", "AbortError"));
      render?.cancel();
      closing = new Promise((resolve) => {
        let deadline = setTimeout(stop, 250);
        function stop() {
          if (!deadline) return;
          clearTimeout(deadline);
          deadline = undefined;
          try {
            worker.terminate();
            transport.destroy();
          } finally {
            resolve();
          }
        }
        task.destroy().catch(() => {}).then(stop).catch(() => {});
      });
      return closing;
    },
  };
}
