import { bindFileDrop } from "../ui/file-drop.js";
import { convertImage, detectEncoders, fit, outputFormats } from "./image-converter/canvas.js";
import { decodeImage, inspectImage, limits } from "./image-converter/image-files.js";

const sprite = new URL("../ui/icons.svg", import.meta.url);
const stylesheet = new URL("./image-converter/styles.css", import.meta.url);
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const defaultBound = 1920;

function element(tag, classes, text = "") {
  const node = document.createElement(tag);
  node.className = classes;
  node.textContent = text;
  return node;
}

function fileSize(bytes) {
  if (bytes < 1024) return `${number.format(bytes)} B`;
  if (bytes < 1024 ** 2) return `${number.format(bytes / 1024)} KiB`;
  return `${number.format(bytes / 1024 ** 2)} MiB`;
}

function sizeChange(original, converted) {
  if (converted === original) return "Same size";
  const percent = 100 * Math.abs(converted / original - 1);
  return `${percent < 0.1 ? "<0.1" : number.format(percent)}% ${converted < original ? "smaller" : "larger"}`;
}

function outputName(item, items, extension) {
  const dot = item.file.name.lastIndexOf(".");
  const base = dot > 0 ? item.file.name.slice(0, dot) : item.file.name;
  let stem = [...base.normalize("NFC").replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, "_").trim()]
    .slice(0, 60).join("").replace(/[ .]+$/, "") || "image";
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem)) stem = `_${stem}`;

  const used = new Set(items.flatMap((other) =>
    other !== item && other.result ? [other.result.name.toLowerCase()] : []));
  let name = `${stem}.${extension}`;
  for (let suffix = 2; used.has(name.toLowerCase()); suffix++) {
    name = `${stem} (${suffix}).${extension}`;
  }
  return name;
}

function setStatus(node, message, tone = "") {
  node.className = tone ? `pt-status pt-status--${tone}` : "pt-status";
  node.textContent = message;
}

export function mount(container) {
  const root = element("div", "image-converter pt-stack");
  root.innerHTML = `
    <div class="converter-workspace pt-stack">
      <section class="pt-card pt-stack" aria-labelledby="converter-files-heading">
        <h2 id="converter-files-heading">Images</h2>
        <div class="pt-drop-zone pt-stack">
          <div class="pt-cluster">
            <svg class="pt-icon" aria-hidden="true"><use data-icon="upload"/></svg>
            <label for="converter-input">Choose images</label>
          </div>
          <input class="pt-file-input" id="converter-input" type="file" multiple
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
            aria-describedby="converter-input-help converter-input-limits">
          <p class="pt-muted pt-small" id="converter-input-help">
            Drop still HEIC, HEIF, JPEG, PNG, or WebP images here. HEIC/HEIF decoding depends on your browser.
          </p>
        </div>
        <p class="pt-muted pt-small" id="converter-input-limits">
          Up to 12 images, 50 MiB per file, and 100 MiB total. Each image can be up to 64 megapixels and 8,192 pixels per side.
        </p>
        <p class="pt-status" id="converter-selection-status" role="status" aria-atomic="true"></p>
        <ul class="pt-file-list" id="converter-rejected" role="list" aria-label="Images that could not be added" hidden></ul>
        <div class="pt-empty" id="converter-no-files"><p>No images selected</p></div>
        <ul class="pt-file-list" id="converter-files" role="list" aria-label="Selected images" hidden></ul>
        <div class="pt-cluster" id="converter-file-actions" hidden>
          <button type="button" class="pt-button pt-button--text" id="converter-clear">Clear all</button>
        </div>
      </section>

      <form class="pt-card pt-stack" aria-labelledby="converter-settings-heading">
        <h2 id="converter-settings-heading">Conversion settings</h2>
        <fieldset class="pt-options pt-stack" id="converter-controls" aria-labelledby="converter-settings-heading">
          <fieldset class="pt-options" aria-describedby="converter-encoding-status">
            <legend>Output format</legend>
            <div class="pt-segments">
              ${outputFormats.map(({ type, name }) => `
                <label class="pt-button pt-segment">
                  <input type="radio" name="converter-format" value="${type}" disabled>
                  <span>${name}</span>
                </label>`).join("")}
            </div>
          </fieldset>
          <p class="pt-status" id="converter-encoding-status" role="status">Checking available output formats…</p>
          <p class="pt-muted pt-small" id="converter-jpeg-note" hidden>JPEG uses a white background for transparent areas.</p>
          <div class="pt-field" id="converter-quality-field" hidden>
            <div class="converter-quality-label">
              <label for="converter-quality">Quality</label>
              <span class="pt-muted" id="converter-quality-value" aria-hidden="true">85%</span>
            </div>
            <input id="converter-quality" class="pt-range" type="range" min="1" max="100" value="85">
          </div>
          <div>
            <label class="pt-choice"><input id="converter-resize" type="checkbox"> Resize images</label>
            <div class="pt-stack" id="converter-size-fields" hidden>
              <div class="converter-dimensions">
                <div class="pt-field">
                  <label for="converter-width">Maximum width</label>
                  <input class="pt-control" id="converter-width" type="number" inputmode="numeric" min="1" max="8192"
                    required value="${defaultBound}" aria-describedby="converter-resize-lock converter-resize-help" disabled>
                </div>
                <div class="pt-field">
                  <label for="converter-height">Maximum height</label>
                  <input class="pt-control" id="converter-height" type="number" inputmode="numeric" min="1" max="8192"
                    required value="${defaultBound}" aria-describedby="converter-resize-lock converter-resize-help" disabled>
                </div>
              </div>
              <p class="pt-small pt-muted pt-cluster" id="converter-resize-lock" hidden>
                <svg class="pt-icon" aria-hidden="true"><use data-icon="lock"/></svg> Aspect ratio locked
              </p>
              <p class="pt-small pt-muted" id="converter-resize-help"></p>
            </div>
          </div>
        </fieldset>
        <div class="pt-cluster">
          <button class="pt-button pt-button--primary" type="submit" id="converter-start" aria-disabled="true">Convert images</button>
          <button class="pt-button" type="button" id="converter-retry" hidden>Retry failed</button>
          <button class="pt-button" type="button" id="converter-cancel" hidden>Cancel conversion</button>
        </div>
        <div class="pt-stack converter-progress" id="converter-progress-group" hidden>
          <label for="converter-progress">Batch progress</label>
          <progress class="pt-progress" id="converter-progress" max="1" value="0"></progress>
        </div>
        <p class="pt-status" id="converter-run-status" role="status" aria-atomic="true"></p>
      </form>
    </div>

    <section class="pt-card pt-stack" aria-labelledby="converter-results-heading">
      <h2 id="converter-results-heading">Results</h2>
      <div class="pt-empty" id="converter-no-results"><p>Converted images will appear here.</p></div>
      <ul class="pt-file-list" id="converter-results" role="list" aria-label="Converted images" hidden></ul>
    </section>

    <aside class="pt-privacy pt-small" aria-label="Image conversion privacy">
      <svg class="pt-icon" aria-hidden="true"><use data-icon="lock"/></svg>
      <p>Images and results stay in this browser session. Conversion removes original metadata.</p>
    </aside>
  `;

  for (const use of root.querySelectorAll("[data-icon]")) {
    use.setAttribute("href", `${sprite}#${use.dataset.icon}`);
  }
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = stylesheet;
  container.append(link, root);

  const get = (name) => root.querySelector(`#converter-${name}`);
  const picker = get("input");
  const fileList = get("files");
  const rejected = get("rejected");
  const clear = get("clear");
  const selectionStatus = get("selection-status");
  const form = root.querySelector("form");
  const controls = get("controls");
  const radios = [...form.querySelectorAll("input[type=radio]")];
  const quality = get("quality");
  const resize = get("resize");
  const dimensionInputs = { width: get("width"), height: get("height") };
  const { width: widthInput, height: heightInput } = dimensionInputs;
  const resizeHelp = get("resize-help");
  const resizeLock = get("resize-lock");
  const start = get("start");
  const retry = get("retry");
  const cancel = get("cancel");
  const progress = get("progress");
  const runStatus = get("run-status");
  const resultList = get("results");

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const items = [];
  let checking = false;
  let activeRun;
  let inputBytes = 0;
  let resultBytes = 0;
  let resizeReference;
  let linkedEdit;
  let linkedDimensions;
  let bounds = { width: widthInput.value, height: heightInput.value };

  function selectedFormat() {
    return outputFormats.find((format) => format.type === radios.find((radio) => radio.checked)?.value);
  }

  function updateSettings() {
    const format = selectedFormat();
    const usesQuality = Boolean(format?.quality);
    quality.disabled = !usesQuality;
    get("quality-field").hidden = !usesQuality;
    get("jpeg-note").hidden = format?.type !== "image/jpeg";
    get("size-fields").hidden = widthInput.disabled = heightInput.disabled = !resize.checked;
  }

  function writeDimensions({ width, height }) {
    widthInput.value = width;
    heightInput.value = height;
  }

  function linkDimensions(axis, pixels) {
    const { width, height } = resizeReference;
    return fit(width, height, axis === "width" ? pixels : Infinity, axis === "height" ? pixels : Infinity);
  }

  function updateResizeSelection() {
    const first = items[0];
    const sameRatio = first && items.every(({ width, height }) => width * first.height === height * first.width);
    const reference = sameRatio ? items.reduce((largest, item) => item.width > largest.width ? item : largest) : undefined;

    resizeLock.hidden = !reference;
    resizeHelp.textContent = reference
      ? items.length === 1
        ? "Enter whole pixels from 1 to 8,192. Dimensions are capped at the original size."
        : "Enter whole pixels from 1 to 8,192. Images already within these dimensions keep their original resolution."
      : "Enter whole pixels from 1 to 8,192. Each image fits within both limits, keeps its own proportions, and scales down only.";
    if (reference?.width === resizeReference?.width && reference?.height === resizeReference?.height) return;

    if (!resizeReference) bounds = { width: widthInput.value, height: heightInput.value };
    resizeReference = reference;
    for (const [axis, input] of Object.entries(dimensionInputs)) {
      const label = axis === "width" ? "Width" : "Height";
      input.labels[0].textContent = reference ? label : `Maximum ${axis}`;
    }
    if (!reference) {
      linkedEdit = linkedDimensions = undefined;
      writeDimensions(bounds);
      return;
    }
    const bound = (value) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= limits.side
      ? Number(value) : defaultBound;
    linkedDimensions = linkedEdit
      ? linkDimensions(linkedEdit.axis, linkedEdit.pixels)
      : fit(reference.width, reference.height, bound(bounds.width), bound(bounds.height));
    writeDimensions(linkedDimensions);
  }

  function editLinkedDimension(axis, commit) {
    const input = dimensionInputs[axis];
    if (!resizeReference || !input.validity.valid) return;
    linkedEdit = { axis, pixels: input.valueAsNumber };
    linkedDimensions = linkDimensions(axis, linkedEdit.pixels);
    const other = axis === "width" ? "height" : "width";
    dimensionInputs[other].value = linkedDimensions[other];
    if (commit) input.value = linkedDimensions[axis];
  }

  function refresh() {
    const busy = checking || Boolean(activeRun);
    const hasFiles = items.length > 0;
    const hasRejections = rejected.childElementCount > 0;
    const hasFailures = items.some((item) => item.error.textContent);
    const hasResults = resultList.childElementCount > 0;

    // Keep focus on the picker when it starts a check. The drop binding also
    // calls addFiles while it is checking, so that handler guards re-entry.
    picker.setAttribute("aria-disabled", String(busy));
    clear.disabled = busy;
    controls.disabled = Boolean(activeRun);
    for (const item of items) item.remove.disabled = busy;
    start.setAttribute("aria-disabled", String(busy || !hasFiles || !selectedFormat()));
    retry.setAttribute("aria-disabled", start.getAttribute("aria-disabled"));
    if ((!activeRun && document.activeElement === cancel) || (!hasFailures && document.activeElement === retry)) {
      start.focus();
    }

    retry.hidden = !hasFailures;
    cancel.hidden = !activeRun;
    get("progress-group").hidden = !activeRun;
    get("no-files").hidden = hasFiles || checking;
    fileList.hidden = !hasFiles;
    rejected.hidden = !hasRejections;
    get("file-actions").hidden = !hasFiles && !hasRejections;
    get("no-results").hidden = hasResults;
    resultList.hidden = !hasResults;
  }

  async function checkEncoders() {
    const supported = await detectEncoders(signal);
    if (signal.aborted) return;
    for (const radio of radios) radio.disabled = !supported.has(radio.value);
    const first = radios.find((radio) => !radio.disabled);
    if (first) first.checked = true;
    const unavailable = outputFormats.filter(({ type }) => !supported.has(type)).map(({ name }) => name);
    setStatus(get("encoding-status"),
      unavailable.length ? `This browser cannot encode ${unavailable.join(", ")}.` : "",
      unavailable.length ? "warning" : "");
    updateSettings();
    refresh();
  }

  function createItem(file, format, width, height) {
    const row = element("li", "pt-file-item converter-file-row");
    const details = element("div", "pt-file-item__details");
    const name = element("strong", "", file.name);
    name.dir = "auto";
    const meta = element("p", "pt-muted pt-small", `${format.name} · ${width} × ${height} px · ${fileSize(file.size)}`);
    const error = element("p", "pt-field-error");
    const remove = element("button", "pt-button pt-button--text", "Remove");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${file.name}`);
    details.append(name, meta, error);
    row.append(details, remove);
    return { file, format, width, height, row, remove, error, result: undefined };
  }

  function rejectFile(file, message) {
    const row = element("li", "pt-status pt-status--error pt-small");
    const name = element("strong", "", file.name);
    name.dir = "auto";
    row.append(name, document.createTextNode(` · ${message}`));
    rejected.append(row);
  }

  async function addFiles(files) {
    picker.value = "";
    if (checking || activeRun || signal.aborted) return;
    const skipped = Math.max(0, files.length - limits.files);
    files = files.slice(0, limits.files);
    checking = true;
    rejected.replaceChildren();
    setStatus(runStatus, "");
    setStatus(selectionStatus, "Checking images…");
    refresh();

    let added = 0;
    let refused = 0;
    for (const file of files) {
      if (signal.aborted) return;
      try {
        if (items.length >= limits.files) throw new Error("The selection is limited to 12 images.");
        if (inputBytes + file.size > limits.batchBytes) throw new Error("The selection exceeds 100 MiB in total.");
        const format = await inspectImage(file, signal);
        const { bitmap, width, height } = await decodeImage(file, format, signal);
        bitmap.close();
        if (signal.aborted) return;
        const item = createItem(file, format, width, height);
        items.push(item);
        inputBytes += file.size;
        fileList.append(item.row);
        added++;
      } catch (error) {
        if (signal.aborted) return;
        rejectFile(file, error.message);
        refused++;
      }
    }

    if (skipped) {
      rejected.append(element("li", "pt-status pt-status--warning pt-small",
        `Only the first 12 files in a selection are checked. ${skipped} more skipped.`));
    }
    const summary = [`${added} added`, `${items.length} selected`];
    if (refused) summary.push(`${refused} could not be added`);
    if (skipped) summary.push(`${skipped} skipped`);
    setStatus(selectionStatus, `${summary.join(". ")}.`, refused || skipped ? "warning" : "success");
    checking = false;
    if (added) updateResizeSelection();
    refresh();
  }

  function releaseResult(item) {
    if (!item.result) return;
    const { url, preview, bytes, row } = item.result;
    URL.revokeObjectURL(url);
    if (preview) preview.width = preview.height = 0;
    resultBytes -= bytes;
    row.remove();
    item.result = undefined;
  }

  function displayResult(item, image, format) {
    const { blob, width, height, preview } = image;
    const priorBytes = item.result?.bytes ?? 0;
    if (resultBytes - priorBytes + blob.size > limits.resultBytes) {
      throw new Error("Results are limited to 64 MiB total. Save and remove earlier images, or use Resize images to make this output smaller.");
    }
    const filename = outputName(item, items, format.extension);
    const row = element("li", "pt-file-item converter-result-row");
    if (preview) {
      const thumbnail = element("div", "converter-thumbnail");
      thumbnail.setAttribute("aria-hidden", "true");
      thumbnail.append(preview);
      row.append(thumbnail);
    }
    const details = element("div", "pt-file-item__details");
    const name = element("strong", "", filename);
    name.dir = "auto";
    const previous = element("p", "pt-muted pt-small", "Previous conversion result");
    previous.hidden = true;
    details.append(name, previous,
      element("p", "pt-muted pt-small", `${format.name} · ${width} × ${height} px`),
      element("p", "pt-muted pt-small",
        `Original ${fileSize(item.file.size)} · Converted ${fileSize(blob.size)} · ${sizeChange(item.file.size, blob.size)}`));
    const download = element("a", "pt-button converter-download", "Download");
    download.download = filename;
    download.setAttribute("aria-label", `Download ${filename}`);
    row.append(details, download);

    const url = URL.createObjectURL(blob);
    download.href = url;
    const focused = item.result?.row.contains(document.activeElement);
    const nextResult = items.slice(items.indexOf(item) + 1).find((other) => other.result);
    releaseResult(item);
    resultList.insertBefore(row, nextResult?.result.row ?? null);
    resultList.hidden = false;
    get("no-results").hidden = true;
    if (focused) download.focus();
    item.result = { row, url, bytes: blob.size, preview, name: filename, previous };
    resultBytes += blob.size;
  }

  async function run(retryOnly = false) {
    if (start.getAttribute("aria-disabled") === "true" || !form.reportValidity()) return;
    const queue = retryOnly ? items.filter((item) => item.error.textContent) : [...items];
    if (!queue.length) return;
    const format = selectedFormat();
    if (resize.checked && resizeReference) writeDimensions(linkedDimensions);
    const settings = {
      format,
      quality: format.quality ? quality.valueAsNumber / 100 : undefined,
      resize: resize.checked,
      linkedDimensions: resize.checked ? linkedDimensions : undefined,
      maxWidth: resize.checked ? widthInput.valueAsNumber : Infinity,
      maxHeight: resize.checked ? heightInput.valueAsNumber : Infinity,
    };

    activeRun = new AbortController();
    const runSignal = activeRun.signal;
    let converted = 0;
    let failed = 0;
    progress.max = queue.length;
    progress.value = 0;
    cancel.setAttribute("aria-disabled", "false");
    if (controls.contains(document.activeElement)) start.focus();
    refresh();

    for (const [index, item] of queue.entries()) {
      if (runSignal.aborted) break;
      setStatus(runStatus, `Converting image ${index + 1} of ${queue.length}…`);
      // Give the browser a task boundary for painting and handling cancel.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (runSignal.aborted) break;
      let image;
      try {
        image = await convertImage(item, settings, runSignal);
        runSignal.throwIfAborted();
        displayResult(item, image, format);
        item.error.textContent = "";
        converted++;
      } catch (error) {
        if (image?.preview) image.preview.width = image.preview.height = 0;
        if (runSignal.aborted) break;
        item.error.textContent = error.message;
        if (item.result) item.result.previous.hidden = false;
        failed++;
      }
      progress.value = converted + failed;
    }

    if (signal.aborted) return;
    const remaining = queue.slice(converted + failed);
    for (const item of remaining) {
      if (item.result) item.result.previous.hidden = false;
    }
    const kept = queue.filter((item) => item.result && !item.result.previous.hidden).length;
    const summary = [runSignal.aborted ? "Conversion canceled" : "Conversion complete", `${converted} converted`];
    if (failed) summary.push(`${failed} failed`);
    if (remaining.length) summary.push(`${remaining.length} remaining`);
    if (kept) summary.push(`${kept} previous ${kept === 1 ? "result" : "results"} kept`);
    setStatus(runStatus, `${summary.join(". ")}.`, failed || runSignal.aborted ? "warning" : "success");
    activeRun = undefined;
    refresh();
  }

  const dropZone = root.querySelector(".pt-drop-zone");
  const unbindDrop = bindFileDrop(dropZone, picker, addFiles);
  for (const event of ["click", "dragenter", "dragover", "drop"]) {
    dropZone.addEventListener(event, (interaction) => {
      if (picker.getAttribute("aria-disabled") !== "true") return;
      interaction.preventDefault();
      interaction.stopPropagation();
    }, { capture: true, signal });
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void run();
  }, { signal });
  retry.addEventListener("click", () => void run(true), { signal });
  cancel.addEventListener("click", () => {
    if (!activeRun || activeRun.signal.aborted) return;
    activeRun.abort();
    cancel.setAttribute("aria-disabled", "true");
    setStatus(runStatus, "Canceling conversion…");
  }, { signal });
  form.addEventListener("change", updateSettings, { signal });
  for (const [axis, input] of Object.entries(dimensionInputs)) {
    input.addEventListener("input", () => editLinkedDimension(axis, false), { signal });
    input.addEventListener("change", () => editLinkedDimension(axis, true), { signal });
  }
  quality.addEventListener("input", () => {
    get("quality-value").textContent = `${quality.value}%`;
    quality.setAttribute("aria-valuetext", `${quality.value}%`);
  }, { signal });
  quality.setAttribute("aria-valuetext", `${quality.value}%`);

  fileList.addEventListener("click", (event) => {
    const index = items.findIndex((item) => item.remove === event.target);
    if (index < 0 || checking || activeRun) return;
    const [item] = items.splice(index, 1);
    releaseResult(item);
    inputBytes -= item.file.size;
    item.row.remove();
    setStatus(selectionStatus, `Image removed. ${items.length} selected.`);
    setStatus(runStatus, "");
    updateResizeSelection();
    refresh();
    (items[index]?.remove ?? items[index - 1]?.remove ?? picker).focus();
  }, { signal });

  clear.addEventListener("click", () => {
    for (const item of items) releaseResult(item);
    items.length = 0;
    inputBytes = 0;
    picker.value = "";
    fileList.replaceChildren();
    rejected.replaceChildren();
    setStatus(selectionStatus, "Selection cleared.");
    setStatus(runStatus, "");
    updateResizeSelection();
    refresh();
    picker.focus();
  }, { signal });

  updateResizeSelection();
  void checkEncoders().catch(() => {
    if (!signal.aborted) setStatus(get("encoding-status"), "Output formats could not be checked.", "error");
  });

  return () => {
    lifetime.abort();
    unbindDrop();
    activeRun?.abort();
    activeRun = undefined;
    picker.value = "";
    for (const item of items) releaseResult(item);
    items.length = 0;
    link.remove();
    root.remove();
  };
}
