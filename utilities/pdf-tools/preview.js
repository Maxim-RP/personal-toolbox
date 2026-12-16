import { getDocument, PDFWorker } from "../../dev/pdf-validation/vendor/pdfjs-6.5.438/legacy/build/pdf.min.mjs";
import { limits } from "./limits.js";

export function openPreview(bytes) {
  const worker = new Worker(new URL("../../dev/pdf-validation/vendor/pdfjs-6.5.438/legacy/build/pdf.worker.min.mjs", import.meta.url),
    { type: "module", name: "PDF thumbnail renderer" });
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
  return {
    ready,
    async thumbnail(document, index, canvas, rotation) {
      const page = await document.getPage(index);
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
        await render.promise;
      } finally {
        page.cleanup();
      }
    },
    close() {
      reject(new DOMException("Canceled.", "AbortError"));
      render?.cancel();
      const stop = () => {
        worker.terminate();
        transport.destroy();
      };
      const deadline = setTimeout(stop, 250);
      return task.destroy().catch(() => {}).finally(() => {
        clearTimeout(deadline);
        stop();
      });
    },
  };
}
