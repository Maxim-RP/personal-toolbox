import { getDocument, PDFWorker } from "./vendor/pdfjs-6.5.438/legacy/build/pdf.min.mjs";
import { limits } from "./limits.js";

export function openPreview(bytes) {
  const worker = new Worker(new URL("./vendor/pdfjs-6.5.438/legacy/build/pdf.worker.min.mjs", import.meta.url),
    { type: "module", name: "PDF validation renderer" });
  const transport = PDFWorker.create({ port: worker });
  const task = getDocument({
    data: bytes,
    worker: transport,
    useWorkerFetch: true,
    cMapUrl: new URL("./vendor/pdfjs-6.5.438/cmaps/", import.meta.url).href,
    standardFontDataUrl: new URL("./vendor/pdfjs-6.5.438/standard_fonts/", import.meta.url).href,
    wasmUrl: new URL("./vendor/pdfjs-6.5.438/wasm/", import.meta.url).href,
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
  const failed = new Promise((_, reject) => {
    worker.addEventListener("error", () => reject(new Error("PDF.js could not start its local worker.")), { once: true });
  });
  const ready = Promise.race([task.promise, failed]);
  let render;
  return {
    ready,
    async thumbnail(document, index, canvas) {
      const page = await document.getPage(index);
      const base = page.getViewport({ scale: 1 });
      if (!Number.isFinite(base.width) || !Number.isFinite(base.height) || base.width < 1 || base.height < 1) {
        throw new Error("Invalid page geometry.");
      }
      const viewport = page.getViewport({ scale: limits.thumbnailEdge / Math.max(base.width, base.height) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      render = page.render({ canvas, viewport, annotationMode: 0 });
      await render.promise;
      page.cleanup();
    },
    close() {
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
