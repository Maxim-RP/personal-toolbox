import { bindFilePicker } from "../ui/file-drop.js";
import { createIcon, createIconButton } from "../ui/icon-button.js";
import { runWorker } from "./pdf-tools/jobs.js";
import { limits } from "./pdf-tools/limits.js";
import { observeThumbnails } from "./pdf-tools/thumbnails.js";
import { showResults, size } from "./pdf-tools/results.js";

const stylesheet = new URL("./pdf-tools/styles.css", import.meta.url);

const modes = {
  merge: "Merge PDF",
  extract: "Extract pages",
  split: "Split PDF",
};
const presets = {
  none: { mode: "none" },
  lossless: { mode: "lossless" },
  balanced: { mode: "images", edge: 1800, quality: 0.82 },
  small: { mode: "images", edge: 1200, quality: 0.65 },
};

function actionButton(icon, label, action, signal, disabled = false) {
  const button = createIconButton(icon, label);
  button.disabled = disabled;
  button.addEventListener("click", action, { signal });
  return button;
}

function move(list, index, offset) {
  const [item] = list.splice(index, 1);
  list.splice(index + offset, 0, item);
}

export function mount(container) {
  const root = document.createElement("div");
  root.className = "pdf-tools pt-stack";
  root.innerHTML = `
    <section class="pt-card pt-stack pdf-document-panel" aria-labelledby="pdf-documents-title">
      <h2 id="pdf-documents-title">Documents</h2>
      <div class="pt-drop-zone" id="pdf-drop-zone">
        <button id="pdf-add" class="pt-button" type="button" aria-describedby="pdf-input-help pdf-input-limits">Add PDF documents</button>
        <input id="pdf-input" type="file" accept=".pdf,application/pdf" multiple hidden>
        <p id="pdf-input-help" class="pt-small pt-muted">Drop PDF documents here.</p>
      </div>
      <p id="pdf-input-limits" class="pt-small pt-muted">Up to 8 files, 60 pages and 24 MiB total.</p>
      <ol class="pt-file-list" id="pdf-documents" aria-label="Document order" role="list" hidden></ol>
    </section>
    <details class="pt-card pdf-disclosure" id="pdf-page-options">
      <summary><span>Page options</span><span class="pt-small pt-muted" id="pdf-page-summary">All pages</span></summary>
      <div class="pt-stack pdf-option-body">
        <label class="pt-field">Output
          <select id="pdf-operation" class="pt-control">
            <option value="merge">Merge into one PDF</option>
            <option value="extract">Extract selected pages into one PDF</option>
            <option value="split">Split into separate PDFs</option>
          </select>
        </label>
        <label class="pt-field">Pages from
          <select id="pdf-page-document" class="pt-control"></select>
        </label>
        <div class="pt-cluster" id="pdf-page-actions">
          <button type="button" class="pt-button pt-button--text" id="pdf-select-all">Select all pages</button>
          <button type="button" class="pt-button pt-button--text" id="pdf-select-none">Clear selection</button>
        </div>
        <p class="pt-muted pt-small" id="pdf-split-help" hidden>Choose where each PDF ends. With no breaks marked, each selected page becomes its own PDF.</p>
        <ol class="pt-file-list" id="pdf-pages" aria-label="Page order" role="list"></ol>
      </div>
    </details>
    <details class="pt-card pdf-disclosure" id="pdf-compression">
      <summary><span>Compression</span><span class="pt-small pt-muted" id="pdf-compression-summary">None</span></summary>
      <div class="pt-stack pdf-option-body">
        <label class="pt-field">Compression preset
          <select id="pdf-preset" class="pt-control" aria-describedby="pdf-preset-help">
            <option value="none">None</option><option value="lossless">Lossless</option>
            <option value="balanced">Balanced</option><option value="small">Small file size</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        <p class="pt-muted pt-small" id="pdf-preset-help"></p>
        <div class="pt-cluster" id="pdf-custom" hidden>
          <label class="pt-field">JPEG quality (%)
            <input id="pdf-quality" class="pt-control" type="number" value="82" min="10" max="100" step="1" inputmode="numeric" required>
          </label>
          <label class="pt-field">Maximum image edge (px)
            <input id="pdf-edge" class="pt-control" type="number" value="1800" min="128" max="2400" step="1" inputmode="numeric" required>
          </label>
          <label class="pt-choice"><input type="checkbox" id="pdf-gray"> Convert eligible images to grayscale</label>
        </div>
      </div>
    </details>
    <div class="pt-stack pdf-submit">
      <p class="pt-status pt-status--warning" id="pdf-feature-warning" hidden></p>
      <button type="button" id="pdf-run" class="pt-button pt-button--primary" disabled>Merge PDF</button>
      <button type="button" id="pdf-cancel" class="pt-button" hidden>Cancel</button>
      <p class="pt-status" id="pdf-status" role="status" aria-atomic="true" hidden></p>
      <ul class="pt-stack pdf-errors" id="pdf-errors" aria-label="Files that could not be added" hidden></ul>
    </div>
    <section class="pt-stack" id="pdf-result" aria-labelledby="pdf-result-title" hidden>
      <h2 id="pdf-result-title" tabindex="-1">Result</h2>
      <div class="pt-stack" id="pdf-output"></div>
    </section>
    <p class="pt-muted pt-small">Your PDFs stay on this device.</p>`;

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = stylesheet;
  container.append(link, root);

  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const field = (id) => root.querySelector(`#pdf-${id}`);
  const entries = [];
  let nextId = 0;
  let job;
  let stopThumbnails;
  let releaseResults;
  let rows = new AbortController();
  let pageRows = new AbortController();
  const documents = field("documents");
  const pages = field("pages");
  const source = field("page-document");
  const picker = field("input");
  const add = field("add");
  add.prepend(createIcon("upload"));
  for (const summary of root.querySelectorAll(".pdf-disclosure > summary")) summary.append(createIcon("chevron-down"));
  const options = field("page-options");
  const selectPreset = field("preset");
  const selectOperation = field("operation");
  const status = field("status");
  const run = field("run");

  function announce(message, tone = "", quiet = false) {
    status.className = quiet ? "pdf-announcement" : tone ? `pt-status pt-status--${tone}` : "pt-status";
    status.hidden = !message;
    status.textContent = message;
  }

  function resultReset() {
    releaseResults?.();
    releaseResults = undefined;
    field("result").hidden = true;
  }

  function groups() {
    const selected = entries.flatMap((entry, source) => entry.pages.filter((page) => page.selected)
      .map(({ index, rotation, splitAfter }) => ({ source, index, rotation, splitAfter })));
    if (!selected.length) return [];
    if (selectOperation.value !== "split") return [selected];
    if (!selected.some(({ splitAfter }) => splitAfter)) return selected.map((page) => [page]);
    const sections = [];
    let start = 0;
    selected.forEach((page, index) => {
      if (page.splitAfter || index === selected.length - 1) {
        sections.push(selected.slice(start, index + 1));
        start = index + 1;
      }
    });
    return sections;
  }

  function featuresFor(sections) {
    const [group] = sections;
    if (!group) return [];
    const entry = entries[group[0].source];
    const original = sections.length === 1 && group.length === entry.pages.length &&
      group.every((page, index) => page.source === group[0].source && page.index === index && !page.rotation) &&
      group.length === entry.pageCount && selectPreset.value === "none";
    return original ? [] : [...new Set(sections.flatMap((section) =>
      section.flatMap(({ source }) => entries[source].features)))];
  }

  function refreshControls() {
    const sections = groups();
    run.textContent = modes[selectOperation.value];
    run.disabled = Boolean(job) || !sections.length;
    add.disabled = picker.disabled = Boolean(job) || entries.length >= limits.files;
    selectPreset.disabled = Boolean(job);
    for (const id of ["quality", "edge", "gray"]) field(id).disabled = Boolean(job);
    field("cancel").hidden = !job;
    documents.hidden = !entries.length;
    const total = entries.reduce((sum, entry) => sum + entry.pageCount, 0);
    const selected = sections.reduce((sum, section) => sum + section.length, 0);
    field("page-summary").textContent = selected === total ? "All pages" :
      `${selected} ${selected === 1 ? "page" : "pages"} selected`;
    const features = featuresFor(sections);
    const warning = field("feature-warning");
    warning.hidden = !features.length;
    if (features.length) run.setAttribute("aria-describedby", warning.id);
    else run.removeAttribute("aria-describedby");
    warning.textContent = features.length ? `The exported PDF may lose or change ${features.join(", ")}.` : "";
  }

  function changePlan() {
    resultReset();
    refreshControls();
  }

  function stopPreview() {
    stopThumbnails?.();
    stopThumbnails = undefined;
  }

  function renderDocuments(refocus) {
    rows.abort();
    rows = new AbortController();
    const previous = source.value;
    source.replaceChildren(...entries.map(({ id, file }) => new Option(file.name, id)));
    if (entries.some(({ id }) => String(id) === previous)) source.value = previous;
    documents.replaceChildren(...entries.map((entry, index) => {
      const row = document.createElement("li");
      row.className = "pt-file-item pdf-doc";
      const details = document.createElement("div");
      details.className = "pt-file-item__details";
      const title = document.createElement("strong");
      title.textContent = `${index + 1}. ${entry.file.name}`;
      title.title = entry.file.name;
      const meta = document.createElement("p");
      meta.className = "pt-muted pt-small";
      meta.textContent = `${size(entry.file.size)} · ${entry.pageCount} ${entry.pageCount === 1 ? "page" : "pages"}`;
      const actions = document.createElement("div");
      actions.className = "pt-icon-actions";
      function reorder(offset) {
        move(entries, index, offset);
        changePlan();
        renderDocuments(entry.id);
        announce(`Moved ${entry.file.name} to position ${index + offset + 1}.`, "", true);
      }
      const up = actionButton("arrow-up", `Move up ${entry.file.name}`, () => reorder(-1), rows.signal, Boolean(job) || index === 0);
      const down = actionButton("arrow-down", `Move down ${entry.file.name}`, () => reorder(1), rows.signal,
        Boolean(job) || index === entries.length - 1);
      const remove = actionButton("close", `Remove ${entry.file.name}`, () => {
        entries.splice(index, 1);
        changePlan();
        const neighbor = entries[Math.min(index, entries.length - 1)];
        renderDocuments(neighbor?.id);
        if (!neighbor) add.focus();
        announce(`Removed ${entry.file.name}.`, "", true);
      }, rows.signal, Boolean(job));
      actions.append(up, down, remove);
      details.append(title, meta);
      row.append(details, actions);
      if (entry.id === refocus) queueMicrotask(() => (up.disabled ? down.disabled ? remove : down : up).focus());
      return row;
    }));
    renderPages();
  }

  function renderPages(refocus) {
    stopPreview();
    pageRows.abort();
    pageRows = new AbortController();
    pages.replaceChildren();
    const entry = entries.find(({ id }) => String(id) === source.value);
    const split = selectOperation.value === "split";
    field("split-help").hidden = !split || !entry;
    field("page-actions").hidden = !entry;
    source.disabled = !entry || Boolean(job);
    selectOperation.disabled = Boolean(job);
    for (const id of ["select-all", "select-none"]) field(id).disabled = Boolean(job);
    if (!entry || !options.open) return;
    const items = [];
    entry.pages.forEach((page, index) => {
      const row = document.createElement("li");
      row.className = "pt-file-item pdf-page";
      const preview = document.createElement("div");
      preview.className = "pdf-thumbnail";
      const canvas = document.createElement("canvas");
      canvas.width = 120;
      canvas.height = 150;
      canvas.setAttribute("aria-hidden", "true");
      const message = document.createElement("span");
      message.className = "pt-muted pt-small";
      message.textContent = "Page preview";
      preview.append(canvas, message);
      items.push({ canvas, status: message, index: page.index, rotation: page.rotation });
      const info = document.createElement("div");
      info.className = "pt-stack";
      const label = document.createElement("label");
      label.className = "pt-choice";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = page.selected;
      checkbox.disabled = Boolean(job);
      checkbox.addEventListener("change", () => { page.selected = checkbox.checked; changePlan(); }, { signal: pageRows.signal });
      label.append(checkbox, `Page ${page.index + 1}${page.rotation ? ` · rotated ${page.rotation}°` : ""}`);
      const actions = document.createElement("div");
      actions.className = "pt-icon-actions";
      function reorder(offset) {
        move(entry.pages, index, offset);
        changePlan();
        renderPages(page.index);
        announce(`Moved page ${page.index + 1} to position ${index + offset + 1}.`, "", true);
      }
      actions.append(
        actionButton("arrow-up", `Move page ${page.index + 1} up`, () => reorder(-1), pageRows.signal, Boolean(job) || index === 0),
        actionButton("arrow-down", `Move page ${page.index + 1} down`, () => reorder(1), pageRows.signal, Boolean(job) || index === entry.pages.length - 1),
        actionButton("rotate-clockwise", `Rotate page ${page.index + 1} clockwise`, () => {
          page.rotation = (page.rotation + 90) % 360;
          changePlan();
          renderPages(page.index);
          announce(`Page ${page.index + 1} rotated ${page.rotation}°.`, "", true);
        }, pageRows.signal, Boolean(job)),
        actionButton("close", `Remove page ${page.index + 1}`, () => {
          entry.pages.splice(index, 1);
          changePlan();
          renderPages(entry.pages[Math.min(index, entry.pages.length - 1)]?.index);
          if (!entry.pages.length) source.focus();
          announce(`Removed page ${page.index + 1}.`, "", true);
        }, pageRows.signal, Boolean(job)),
      );
      info.append(label, actions);
      if (split) {
        const breakLabel = document.createElement("label");
        breakLabel.className = "pt-choice";
        const splitAfter = document.createElement("input");
        splitAfter.type = "checkbox";
        splitAfter.checked = page.splitAfter;
        splitAfter.disabled = Boolean(job);
        splitAfter.addEventListener("change", () => { page.splitAfter = splitAfter.checked; changePlan(); }, { signal: pageRows.signal });
        breakLabel.append(splitAfter, "Start a new PDF after this page");
        info.append(breakLabel);
      }
      row.append(preview, info);
      pages.append(row);
      if (page.index === refocus) queueMicrotask(() => checkbox.focus());
    });
    if (!job) stopThumbnails = observeThumbnails(entry.file, items);
  }

  async function runAction(message, work) {
    if (job) return;
    const focused = document.activeElement;
    const controller = new AbortController();
    job = controller;
    refreshControls();
    // Keep the focused action mounted while the editor is busy.
    for (const control of [...documents.querySelectorAll("button"), ...options.querySelectorAll("button, input, select")]) {
      control.disabled = true;
    }
    stopPreview();
    announce(message);
    try {
      await work(controller.signal);
    } catch (error) {
      if (!signal.aborted) announce(error.name === "AbortError" ? "Canceled." : error.message,
        error.name === "AbortError" ? "" : "error");
    } finally {
      job = undefined;
      if (!signal.aborted) {
        refreshControls();
        renderDocuments();
        if (controller.signal.aborted) {
          if (run.disabled) add.focus();
          else run.focus();
        } else if (focused === add && document.activeElement === document.body) {
          (add.disabled ? run : add).focus({ preventScroll: true });
        }
      }
    }
  }

  const unbindDrop = bindFilePicker(add, field("drop-zone"), picker, (files) => {
    void runAction("Reading PDFs…", async (jobSignal) => {
      const errors = field("errors");
      errors.replaceChildren();
      errors.hidden = true;
      let added = 0;
      for (const file of files) {
        jobSignal.throwIfAborted();
        try {
          if (entries.length >= limits.files || entries.reduce((sum, entry) => sum + entry.file.size, file.size) > limits.inputBytes) {
            throw new Error("The document selection would exceed 8 files or 24 MiB.");
          }
          const info = await runWorker({ file }, jobSignal);
          if (entries.reduce((sum, entry) => sum + entry.pageCount, info.pageCount) > limits.pages) {
            throw new Error("The document selection would exceed 60 pages.");
          }
          const pages = Array.from({ length: info.pageCount }, (_, index) =>
            ({ index, rotation: 0, selected: true, splitAfter: false }));
          entries.push({ file, id: ++nextId, pages, ...info });
          added++;
          changePlan();
        } catch (error) {
          jobSignal.throwIfAborted();
          const item = document.createElement("li");
          item.textContent = `${file.name}: ${error.message}`;
          errors.append(item);
          errors.hidden = false;
        }
      }
      announce(added ? `Added ${added} ${added === 1 ? "document" : "documents"}.` : "No PDFs were added.",
        added ? "success" : "warning", added > 0 && errors.hidden);
    });
  });
  options.addEventListener("toggle", () => { if (!job) renderPages(); }, { signal });
  selectOperation.addEventListener("change", () => { changePlan(); renderPages(); }, { signal });
  source.addEventListener("change", () => renderPages(), { signal });
  for (const [id, selected] of [["select-all", true], ["select-none", false]]) {
    field(id).addEventListener("click", () => {
      const entry = entries.find(({ id: entryId }) => String(entryId) === source.value);
      for (const page of entry.pages) page.selected = selected;
      changePlan();
      renderPages();
      announce(selected ? "Selected all pages in this document." : "Cleared page selection for this document.", "", true);
    }, { signal });
  }

  const presetHelp = {
    none: "Keeps existing images as they are.",
    lossless: "Optimizes PDF structure while keeping image quality.",
    balanced: "Reduces eligible images to a maximum edge of 1,800 px at 82% JPEG quality.",
    small: "Reduces eligible images to a maximum edge of 1,200 px at 65% JPEG quality.",
    custom: "Choose the maximum edge and quality for eligible images.",
  };
  function updatePreset() {
    field("compression-summary").textContent = selectPreset.selectedOptions[0].textContent;
    field("preset-help").textContent = presetHelp[selectPreset.value];
    field("custom").hidden = selectPreset.value !== "custom";
  }
  selectPreset.addEventListener("change", () => { updatePreset(); changePlan(); }, { signal });
  field("custom").addEventListener("change", changePlan, { signal });
  field("cancel").addEventListener("click", () => {
    job?.abort(new DOMException("Canceled.", "AbortError"));
  }, { signal });

  run.addEventListener("click", () => {
    const sections = groups();
    const features = featuresFor(sections);
    const files = entries.map(({ file }) => file);
    const inputBytes = files.reduce((total, file) => total + file.size, 0);
    const operation = selectOperation.value;
    let settings = presets[selectPreset.value];
    if (!settings) {
      if (!["quality", "edge"].every((id) => field(id).reportValidity())) return;
      settings = { mode: "images", quality: field("quality").valueAsNumber / 100,
        edge: field("edge").valueAsNumber, gray: field("gray").checked };
    }
    resultReset();
    void runAction("Preparing PDF…", async (jobSignal) => {
      const outputs = await runWorker({ files, groups: sections, settings }, jobSignal, ({ completed, total }) => {
        if (total > 1) announce(`Preparing PDF ${completed} of ${total}…`);
      });
      jobSignal.throwIfAborted();
      const name = operation === "merge" ? files.length === 1 ? files[0].name : "merged.pdf"
        : operation === "split" ? "page.pdf" : "extracted.pdf";
      releaseResults = showResults(field("output"), outputs, { name, inputBytes, features, gray: settings.gray });
      field("result").hidden = false;
      field("result-title").focus();
      announce(`Created ${outputs.length === 1 ? "1 PDF" : `${outputs.length} PDFs`}.`, "success", true);
    });
  }, { signal });

  updatePreset();
  refreshControls();

  return () => {
    lifecycle.abort();
    job?.abort(new DOMException("Canceled.", "AbortError"));
    rows.abort();
    pageRows.abort();
    unbindDrop();
    stopPreview();
    resultReset();
    link.remove();
    root.remove();
  };
}
