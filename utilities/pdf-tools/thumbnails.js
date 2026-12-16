import { limits } from "./limits.js";

export function observeThumbnails(file, items) {
  const operation = new AbortController();
  const waiting = new Map(items.map((item) => [item.canvas, item]));
  const visible = new Set();
  let active;
  let reader;
  let timer;

  function stop() {
    clearTimeout(timer);
    operation.abort();
    observer?.disconnect();
    visible.clear();
    for (const { canvas } of items) canvas.width = canvas.height = 0;
    reader?.close();
    reader = undefined;
  }

  async function render() {
    if (active || !visible.size || operation.signal.aborted) return;
    active = true;
    try {
      timer = setTimeout(() => {
        stop();
        for (const { canvas, status } of items) {
          canvas.hidden = true;
          status.hidden = false;
          status.textContent = "Preview unavailable.";
        }
      }, limits.jobTimeMs);
      if (!reader) {
        const { openPreview } = await import("./preview.js");
        const bytes = new Uint8Array(await file.arrayBuffer());
        operation.signal.throwIfAborted();
        reader = openPreview(bytes);
      }
      const document = await reader.ready;
      while (visible.size && !operation.signal.aborted) {
        const canvas = visible.values().next().value;
        visible.delete(canvas);
        observer?.unobserve(canvas);
        const { index, rotation, status } = waiting.get(canvas);
        try {
          await reader.thumbnail(document, index + 1, canvas, rotation);
          if (!operation.signal.aborted) status.hidden = true;
        } catch {
          canvas.hidden = true;
          status.textContent = "Preview unavailable.";
        }
      }
    } catch {
      if (!operation.signal.aborted) {
        for (const { canvas, status } of items) {
          canvas.hidden = true;
          status.textContent = "Preview unavailable.";
        }
        stop();
      }
    } finally {
      clearTimeout(timer);
      active = false;
    }
  }

  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visible.add(target);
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
