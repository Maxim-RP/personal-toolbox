import { limits } from "./limits.js";

export function runWorker(data, signal, progress) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module", name: "PDF Tools" });
  return new Promise((resolve, reject) => {
    const onAbort = () => finish(reject, signal.reason);
    const timer = setTimeout(() => finish(reject, new Error("Processing timed out. Try fewer or smaller PDFs.")), limits.jobTimeMs);
    function finish(complete, value) {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
      complete(value);
    }
    signal.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = ({ data: message }) => {
      if (message.progress) progress?.(message.progress);
      else if (message.error) finish(reject, new Error(message.error));
      else finish(resolve, message.result);
    };
    worker.onerror = () => finish(reject, new Error("PDF Tools could not start its worker. Reconnect and try again."));
    try {
      worker.postMessage(data);
    } catch (error) {
      finish(reject, error);
    }
  });
}
