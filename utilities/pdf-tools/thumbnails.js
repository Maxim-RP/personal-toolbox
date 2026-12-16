import { runWorker } from "./jobs.js";
import { limits } from "./limits.js";

export function observeThumbnails(file, items) {
  const operation = new AbortController();
  const { signal } = operation;
  const waiting = new Map(items.map((item) => [item.canvas, item]));
  const visible = new Set();
  let active;
  let reader;
  let timer;

  async function closeReader() {
    const current = reader;
    reader = undefined;
    await current?.close();
  }

  function stop() {
    clearTimeout(timer);
    operation.abort();
    observer?.disconnect();
    visible.clear();
    for (const { canvas, status } of items) {
      canvas.width = canvas.height = 0;
      status.hidden = false;
    }
    void closeReader();
  }

  function unavailable({ canvas, status }) {
    canvas.hidden = true;
    canvas.width = canvas.height = 0;
    status.hidden = false;
    status.textContent = "Preview unavailable.";
  }

  async function renderPage({ canvas, index, rotation }) {
    const { openPreview } = await import("./preview.js");
    if (!reader) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      reader = openPreview(bytes);
    }
    const document = await reader.ready;
    signal.throwIfAborted();
    try {
      await reader.thumbnail(document, index + 1, canvas, rotation);
    } catch (error) {
      // PDF.js 6.5.438 reports this when strict rendering hits maxImageSize.
      if (error.message !== "Image exceeded maximum allowed size and was removed.") throw error;
      await closeReader();
      const bytes = await runWorker({ file, previewPage: index }, signal);
      signal.throwIfAborted();
      reader = openPreview(bytes);
      try {
        const page = await reader.ready;
        signal.throwIfAborted();
        await reader.thumbnail(page, 1, canvas, rotation);
      } finally {
        await closeReader();
      }
    }
  }

  async function render() {
    if (active || !visible.size || signal.aborted) return;
    active = true;
    try {
      while (visible.size && !signal.aborted) {
        const canvas = visible.values().next().value;
        visible.delete(canvas);
        observer?.unobserve(canvas);
        const item = waiting.get(canvas);
        timer = setTimeout(() => {
          stop();
          for (const thumbnail of items) unavailable(thumbnail);
        }, limits.jobTimeMs);
        try {
          await renderPage(item);
          if (!signal.aborted) item.status.hidden = true;
        } catch {
          await closeReader();
          if (!signal.aborted) unavailable(item);
        } finally {
          clearTimeout(timer);
          waiting.delete(canvas);
        }
      }
    } finally {
      active = false;
    }
  }

  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && waiting.has(target)) visible.add(target);
      else visible.delete(target);
    }
    void render();
  }, { rootMargin: "160px 0px" }) : undefined;
  if (observer) {
    for (const { canvas } of items) observer.observe(canvas);
  } else {
    for (const { canvas } of items.slice(0, 4)) visible.add(canvas);
    void render();
  }
  return stop;
}
