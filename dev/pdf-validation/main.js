import { limits } from "./limits.js";

const field = (id) => document.getElementById(id);
const files = field("files");
const inputs = field("inputs");
const outputs = field("outputs");
const status = field("status");
const thumbs = field("thumbnails");
const entries = [];
const urls = [];
let job;

const format = (bytes) => `${bytes.toLocaleString("en")} bytes`;
const cancelled = () => new DOMException("Canceled.", "AbortError");

function releaseResults() {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  outputs.replaceChildren();
}

function releaseThumbnails() {
  for (const canvas of thumbs.querySelectorAll("canvas")) canvas.width = canvas.height = 0;
  thumbs.replaceChildren();
}

function showEntries() {
  inputs.replaceChildren(...entries.map((file) => {
    const row = document.createElement("li");
    row.className = "pt-file-item";
    row.textContent = `${file.name} (${format(file.size)})`;
    return row;
  }));
}

function addFiles(newFiles) {
  const combined = [...entries, ...newFiles];
  if (combined.length > limits.files ||
      combined.reduce((sum, file) => sum + file.size, 0) > limits.inputBytes) {
    throw new Error("Use at most 8 files and 24 MiB per batch.");
  }
  entries.push(...newFiles);
  showEntries();
  status.textContent = `${entries.length} synthetic PDF(s) ready.`;
}

async function action(message, perform) {
  if (job) return;
  const controller = new AbortController();
  const { signal } = controller;
  job = controller;
  const timer = setTimeout(() => controller.abort(new Error("Validation timed out. Try a smaller PDF.")), limits.jobTimeMs);
  status.textContent = message;
  for (const id of ["files", "load", "preview", "run"]) field(id).disabled = true;
  field("cancel").disabled = false;
  try {
    await perform(signal);
    signal.throwIfAborted();
  } catch (error) {
    if (error.name !== "AbortError") status.textContent = error.message;
    else status.textContent = "Canceled.";
  } finally {
    clearTimeout(timer);
    job = undefined;
    for (const id of ["files", "load", "preview", "run"]) field(id).disabled = false;
    field("cancel").disabled = true;
  }
}

function callWorker(message, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./edit-worker.js", import.meta.url), { type: "module", name: "PDF validation editor" });
  return new Promise((resolve, reject) => {
    const stop = () => reply(reject, signal.reason);
    function reply(complete, value) {
      signal.removeEventListener("abort", stop);
      worker.terminate();
      complete(value);
    }
    signal.addEventListener("abort", stop, { once: true });
    worker.onmessage = ({ data }) => data.error ? reply(reject, new Error(data.error)) : reply(resolve, data);
    worker.onerror = (error) => reply(reject, new Error(error.message || "PDF worker could not start."));
    try {
      worker.postMessage(message, message.buffers?.map(({ buffer }) => buffer) ?? []);
    } catch (error) {
      reply(reject, error);
    }
  });
}

async function buffersFor(selected, signal) {
  if (!selected.length) throw new Error("Add a synthetic PDF first.");
  const buffers = [];
  for (const file of selected) {
    signal.throwIfAborted();
    buffers.push(new Uint8Array(await file.arrayBuffer()));
  }
  signal.throwIfAborted();
  return buffers;
}

files.addEventListener("change", () => {
  try {
    addFiles(Array.from(files.files));
  } catch (error) {
    status.textContent = error.message;
  } finally {
    files.value = "";
  }
});

field("load").addEventListener("click", () => action("Generating synthetic PDF…", async (signal) => {
  const fixture = field("fixture").value;
  const { bytes } = await callWorker({ fixture }, signal);
  addFiles([new File([bytes], `${fixture}.pdf`, { type: "application/pdf" })]);
}));

field("clear").addEventListener("click", () => {
  job?.abort(cancelled());
  entries.length = 0;
  showEntries();
  releaseThumbnails();
  releaseResults();
  status.textContent = "Cleared.";
});
field("cancel").addEventListener("click", () => job?.abort(cancelled()));

field("preview").addEventListener("click", () => action("Rendering page thumbnails…", async (signal) => {
  releaseThumbnails();
  const selected = entries.slice(0, 1);
  await callWorker({ inspect: true, buffers: await buffersFor(selected, signal) }, signal);
  const { openPreview } = await import("./preview.js");
  const [bytes] = await buffersFor(selected, signal);
  const session = openPreview(bytes);
  let stop;
  const interruption = new Promise((_, reject) => { stop = () => reject(signal.reason); });
  signal.addEventListener("abort", stop, { once: true });
  try {
    const document = await Promise.race([session.ready, interruption]);
    const pages = Math.min(document.numPages, 8);
    for (let index = 1; index <= pages; index++) {
      signal.throwIfAborted();
      const canvas = window.document.createElement("canvas");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Page ${index}`);
      thumbs.append(canvas);
      await Promise.race([session.thumbnail(document, index, canvas), interruption]);
    }
    status.textContent = `Rendered ${pages} of ${document.numPages} page thumbnail(s).`;
  } catch (error) {
    releaseThumbnails();
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
    session.close();
  }
}));

function settings() {
  for (const id of ["edge", "quality"]) {
    if (!field(id).reportValidity() || !field(id).value) throw new Error("Enter valid image settings.");
  }
  return {
    operation: field("operation").value,
    compression: field("compression").value,
    edge: field("edge").valueAsNumber,
    quality: field("quality").valueAsNumber / 100,
    gray: field("gray").checked,
  };
}

function showOutput(result, index, operation) {
  const row = document.createElement("li");
  row.className = "pt-stack";
  const download = document.createElement("a");
  download.className = "pt-button";
  download.textContent = `Download PDF ${index + 1}`;
  download.download = `validation-${index + 1}.pdf`;
  download.href = URL.createObjectURL(new Blob([result.bytes], { type: "application/pdf" }));
  urls.push(download.href);
  const info = document.createElement("span");
  const before = operation === "compress" ? "Original" : "Edited PDF before compression";
  info.textContent = `${before} ${format(result.baseline)} → ${format(result.bytes.length)}. ${result.replaced.length} image object(s) changed.`;
  if (result.retained) info.textContent += ` Kept ${operation === "compress" ? "original" : "edited baseline"}.`;
  const detail = Object.entries(result.skipped).map(([reason, count]) => `${count} ${reason}`).join(", ");
  if (detail) info.textContent += ` Skipped ${detail}.`;
  row.append(info, download);
  outputs.append(row);
}

field("run").addEventListener("click", () => action("Processing PDFs…", async (signal) => {
  releaseResults();
  const options = settings();
  const selected = options.operation === "merge" ? entries : entries.slice(0, 1);
  const result = await callWorker({ buffers: await buffersFor(selected, signal), settings: options }, signal);
  result.outputs.forEach((output, index) => showOutput(output, index, options.operation));
  status.textContent = `Created ${result.outputs.length} downloadable PDF(s).`;
}));

const workerUrl = new URL("./sw.js", import.meta.url);
const offlineScope = new URL("./", workerUrl).href;
const offlineStatus = field("offline-status");
async function showOffline() {
  const registration = await navigator.serviceWorker.getRegistration(offlineScope);
  if (registration?.scope !== offlineScope) {
    offlineStatus.textContent = "";
    return;
  }
  const controller = navigator.serviceWorker.controller;
  if (!controller || controller.scriptURL !== workerUrl.href) {
    offlineStatus.textContent = registration ? "Once setup finishes, close and reopen this page." : "";
    return;
  }
  const channel = new MessageChannel();
  const timeout = setTimeout(() => {
    channel.port1.close();
    offlineStatus.textContent = "Could not check the saved validation assets.";
  }, 3000);
  channel.port1.onmessage = ({ data }) => {
    clearTimeout(timeout);
    channel.port1.close();
    offlineStatus.textContent = data.complete ? "Ready for offline use." : "Offline assets are incomplete.";
  };
  controller.postMessage("offline-status", [channel.port2]);
}
field("offline").addEventListener("click", async () => {
  try {
    const registration = await navigator.serviceWorker.register(workerUrl, { scope: offlineScope, type: "module", updateViaCache: "none" });
    offlineStatus.textContent = registration.waiting
      ? "Update waiting. Close all harness tabs, then reopen."
      : "Preparing offline assets. Close and reopen this page when setup finishes.";
    registration.installing?.addEventListener("statechange", ({ target }) => {
      if (target.state === "redundant") offlineStatus.textContent = "Offline setup failed. Reconnect and try again.";
      if (target.state === "installed") offlineStatus.textContent = "Assets downloaded. Close and reopen this page.";
    });
    await showOffline();
  } catch (error) {
    offlineStatus.textContent = error.message;
  }
});
if ("serviceWorker" in navigator) showOffline().catch(() => {});
else field("offline").disabled = true;
window.addEventListener("pagehide", ({ persisted }) => {
  if (persisted) return;
  job?.abort(cancelled());
  releaseThumbnails();
  releaseResults();
});
