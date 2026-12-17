import { bindFilePicker } from "../ui/file-drop.js";
import { createIcon } from "../ui/icon-button.js";
import { bindTabs } from "../ui/tabs.js";
import { bindWorkspace } from "../ui/workspace.js";
import { inputLimitMessage, inputPreviewLength, maxBytes, maxEditorLength } from "./json-viewer/limits.js";
import { renderTree } from "./json-viewer/tree-view.js";

const stylesheet = new URL("./json-viewer/styles.css", import.meta.url);
const workerURL = new URL("./json-viewer/worker.js", import.meta.url);
const number = new Intl.NumberFormat("en");

const markup = `
  <div class="json-toolbar pt-cluster">
    <div class="json-actions pt-cluster" role="group" aria-label="JSON input actions">
      <button type="button" class="pt-button pt-button--primary" data-action="open">Open file</button>
      <input type="file" id="json-file" accept=".json,application/json" hidden>
      <button type="button" class="pt-button" data-action="format" disabled>Format</button>
      <button type="button" class="pt-button" data-action="minify" disabled>Minify</button>
      <button type="button" class="pt-button pt-button--text" data-action="clear" disabled>Clear</button>
    </div>
    <p class="pt-status json-validation" id="json-validation" role="status">No JSON entered</p>
  </div>
  <div class="pt-workspace json-workspace">
    <section class="json-panel json-input-panel" id="json-input-panel" aria-labelledby="json-input-label">
      <div class="json-panel-heading">
        <h2><label id="json-input-label" for="json-input">Input</label></h2>
        <button type="button" class="pt-button pt-button--text" data-action="paste">Paste</button>
      </div>
      <textarea class="json-code json-editor" id="json-input" aria-describedby="json-input-hint json-validation" spellcheck="false"
        autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" placeholder="Paste or type JSON here"></textarea>
      <div class="json-panel-footer json-actions pt-cluster">
        <p class="pt-small pt-muted" id="json-input-hint">Drop a JSON file here · Up to 10 MiB</p>
        <button type="button" class="pt-button pt-button--text" data-action="edit" hidden>Edit full input</button>
      </div>
    </section>
    <div class="pt-workspace__divider" role="separator" aria-label="Resize input panel" aria-orientation="vertical"
         aria-controls="json-input-panel" aria-valuemin="30" aria-valuemax="70" tabindex="0"></div>
    <section class="json-panel json-output-panel" aria-labelledby="json-output-label">
      <div class="json-panel-heading">
        <h2 id="json-output-label">Output</h2>
        <div class="json-actions pt-cluster">
          <button type="button" class="pt-button" data-action="copy" disabled>Copy JSON</button>
          <button type="button" class="pt-button" data-action="download" disabled>Download</button>
        </div>
      </div>
      <div class="pt-tabs json-tabs" role="tablist" aria-label="Output view">
        <button type="button" class="pt-button" id="json-tree-tab" role="tab" aria-selected="true" aria-controls="json-tree">Tree</button>
        <button type="button" class="pt-button" id="json-text-tab" role="tab" aria-selected="false" aria-controls="json-text">Text</button>
      </div>
      <div class="json-output-view" id="json-tree" role="tabpanel" aria-labelledby="json-tree-tab">
        <div class="json-tree-tools">
          <div class="json-actions pt-cluster">
            <label class="pt-visually-hidden" for="json-search">Search keys and values</label>
            <input id="json-search" class="pt-control" type="search" maxlength="256" placeholder="Search keys and values" disabled>
            <button type="button" class="pt-button" data-action="previous" aria-label="Previous match" disabled>↑</button>
            <button type="button" class="pt-button" data-action="next" aria-label="Next match" disabled>↓</button>
            <span class="pt-small pt-muted json-match-count" id="json-match-count" role="status"></span>
          </div>
          <div class="json-actions pt-cluster">
            <button type="button" class="pt-button pt-button--text" data-action="expand" disabled>Expand all</button>
            <button type="button" class="pt-button pt-button--text" data-action="collapse" disabled>Collapse all</button>
          </div>
        </div>
        <div class="json-scroll json-tree-scroll json-code" id="json-tree-content" tabindex="0" role="region" aria-label="JSON hierarchy"></div>
        <div class="json-panel-footer json-actions pt-cluster">
          <span class="pt-small pt-muted json-selection" id="json-selection">Select a row to inspect or copy</span>
          <button type="button" class="pt-button pt-button--text" data-action="inspect-key" hidden>Inspect key</button>
          <button type="button" class="pt-button pt-button--text" data-action="inspect-value" disabled>Inspect value</button>
          <button type="button" class="pt-button pt-button--text" data-action="value" disabled>Copy value</button>
          <button type="button" class="pt-button pt-button--text" data-action="path" disabled>Copy path</button>
        </div>
      </div>
      <div class="json-output-view json-output-view--text" id="json-text" role="tabpanel" aria-labelledby="json-text-tab" hidden>
        <div class="json-scroll json-text-scroll" tabindex="0" role="region" aria-label="Formatted JSON"><pre class="json-code" id="json-text-content"></pre></div>
        <div class="json-panel-footer json-actions pt-cluster">
          <span class="pt-small pt-muted json-selection" id="json-text-page" role="status">Formatted JSON</span>
          <button type="button" class="pt-button pt-button--text" data-action="text-previous" disabled>Previous page</button>
          <button type="button" class="pt-button pt-button--text" data-action="text-next" disabled>Next page</button>
        </div>
      </div>
    </section>
  </div>
  <p class="json-feedback pt-small pt-muted" role="status" id="json-feedback"></p>
  <dialog class="pt-dialog json-inspector" id="json-inspector" aria-labelledby="json-inspector-title">
    <div class="pt-stack">
      <div class="json-panel-heading">
        <h2 id="json-inspector-title">Inspect value</h2>
        <button type="button" class="pt-button" data-action="inspect-close" autofocus>Close</button>
      </div>
      <pre class="json-code json-inspector-content" id="json-inspector-content" tabindex="0" role="region" aria-label="Inspected JSON text"></pre>
      <p class="pt-small pt-muted" id="json-inspector-status" role="status"></p>
      <div class="json-actions pt-cluster">
        <button type="button" class="pt-button" data-action="inspect-previous" disabled>Previous part</button>
        <button type="button" class="pt-button" data-action="inspect-next" disabled>Next part</button>
        <button type="button" class="pt-button pt-button--text" data-action="inspect-mode" hidden>Show JSON source</button>
      </div>
    </div>
  </dialog>
`;

export function mount(container) {
  const view = document.createElement("section");
  view.className = "json-viewer";
  view.innerHTML = markup;
  const styles = document.createElement("link");
  styles.rel = "stylesheet";
  styles.href = stylesheet;
  container.append(styles, view);

  const get = (name) => view.querySelector(`#json-${name}`);
  const button = (action) => view.querySelector(`button[data-action="${action}"]`);
  const input = get("input");
  const search = get("search");
  const treeContent = get("tree-content");
  const textContent = get("text-content");
  const validation = get("validation");
  const feedback = get("feedback");
  const numberOfMatches = get("match-count");
  const selection = get("selection");
  const inspector = get("inspector");
  const inspectorText = get("inspector-content");
  const tabs = view.querySelector("[role=tablist]");
  const listeners = new AbortController();
  const { signal } = listeners;
  const unbindWorkspace = bindWorkspace(view.querySelector(".pt-workspace"));
  const unbindTabs = bindTabs(tabs);
  const openButton = button("open");
  const pasteButton = button("paste");
  openButton.prepend(createIcon("upload"));
  pasteButton.hidden = !navigator.clipboard?.readText;
  const unbindFile = bindFilePicker(openButton, get("input-panel"), get("file"), (files) => { void openFile(files); });

  const editButton = button("edit");
  let source = "";
  let previewing = false;
  let worker;
  let revision = 0;
  let sequence = 0;
  let timer;
  let searchTimer;
  let importRequest = 0;
  let treeRevision = 0;
  let textRevision = 0;
  let textPage = 0;
  let textLoaded = false;
  let selected;
  let inspection;
  let inspectionRevision = 0;
  let valid = false;
  const pending = new Map();
  const downloads = new Map();

  function announce(message) { feedback.textContent = message; }

  function setStatus(message, tone = "") {
    validation.className = "pt-status json-validation" + (tone ? ` pt-status--${tone}` : "");
    validation.textContent = message;
  }

  function emptyOutput(message) {
    const empty = document.createElement("p");
    empty.className = "json-empty pt-muted";
    empty.append(createIcon("file"), document.createTextNode(message));
    treeContent.replaceChildren(empty);
    textContent.textContent = message;
  }

  function setEnabled(enabled) {
    valid = enabled;
    for (const action of ["format", "minify", "copy", "download", "expand", "collapse"]) button(action).disabled = !enabled;
    search.disabled = !enabled;
  }

  function setSelection(control) {
    selected = control ? Number(control.dataset.select) : undefined;
    selection.textContent = control ? `Selected ${control.dataset.name}` : "Select a row to inspect or copy";
    selection.title = control ? selection.textContent : "";
    button("value").disabled = !control;
    button("path").disabled = !control;
    button("inspect-value").disabled = !control?.hasAttribute("data-scalar");
    button("inspect-key").hidden = !control?.hasAttribute("data-inspect-key");
    for (const row of treeContent.querySelectorAll("[data-select]")) {
      row.setAttribute("aria-pressed", String(row === control));
    }
  }

  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    for (const { reject } of pending.values()) reject(new DOMException("Canceled", "AbortError"));
    pending.clear();
  }

  function request(action, data) {
    if (!worker) return Promise.reject(new Error("JSON processing is unavailable."));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, action, data });
    });
  }

  function startWorker() {
    const instance = new Worker(workerURL, { type: "module", name: "toolbox-json-viewer" });
    worker = instance;
    instance.onmessage = ({ data: { id, result, error } }) => {
      if (worker !== instance) return;
      const task = pending.get(id);
      pending.delete(id);
      if (error) task?.reject(error);
      else task?.resolve(result);
    };
    instance.onerror = (event) => {
      event.preventDefault();
      if (worker !== instance) return;
      resetOutput("Processing stopped");
      setStatus("The JSON worker stopped. Edit the input to retry.", "error");
    };
  }

  function resetOutput(message) {
    revision += 1;
    inspector.close();
    clearTimeout(timer);
    clearTimeout(searchTimer);
    stopWorker();
    setEnabled(false);
    setSelection();
    search.value = "";
    numberOfMatches.textContent = "";
    button("previous").disabled = true;
    button("next").disabled = true;
    button("text-previous").disabled = true;
    button("text-next").disabled = true;
    get("text-page").textContent = "Formatted JSON";
    textLoaded = false;
    textPage = 0;
    input.removeAttribute("aria-invalid");
    treeContent.scrollTo(0, 0);
    textContent.parentElement.scrollTo(0, 0);
    emptyOutput(message);
  }

  function applyTree(result) {
    const priorControl = document.activeElement?.dataset.treeFocus;
    renderTree(treeContent, result.root, selected);
    const focus = priorControl && treeContent.querySelector(`[data-tree-focus="${priorControl}"]`);
    if (focus?.disabled) {
      treeContent.querySelector(`[data-tree-focus="toggle-${focus.dataset.branchId}"]`)?.focus();
    } else {
      focus?.focus({ preventScroll: true });
    }
    const match = result.reveal === undefined ? undefined : treeContent.querySelector(`[data-select="${result.reveal}"]`);
    if (match) {
      setSelection(match);
      match.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    numberOfMatches.textContent = search.value
      ? (result.matchCount ? `${number.format(result.matchPosition)} of ${number.format(result.matchCount)}` : "No matches")
      : "";
    button("previous").disabled = !result.matchCount;
    button("next").disabled = !result.matchCount;
    if (result.limited) announce("Tree view is limited to 400 rows at a time. Use branch pages, collapse branches or search to see more.");
  }

  async function parse(current) {
    try {
      startWorker();
      const result = await request("parse", source);
      if (current !== revision) return;
      if (result.empty) {
        setStatus("No JSON entered");
        emptyOutput("No JSON to display");
        stopWorker();
        return;
      }
      setEnabled(true);
      const duplicates = result.duplicates;
      const detail = `Valid JSON · ${number.format(result.count)} ${result.count === 1 ? "value" : "values"}`;
      setStatus(duplicates ? `${detail} · ${number.format(duplicates)} duplicate ${duplicates === 1 ? "key" : "keys"}` : detail,
        duplicates ? "warning" : "success");
      applyTree(result.tree);
      textContent.textContent = "";
      if (!get("text").hidden) void showText(0);
    } catch (error) {
      if (current !== revision) return;
      stopWorker();
      const prefix = error.position ? `Line ${error.position.line}, column ${error.position.column}. ` : "";
      input.setAttribute("aria-invalid", "true");
      setStatus(prefix + error.message, "error");
      emptyOutput("Resolve the input error to see output");
    }
  }

  function updateEditorHint() {
    editButton.hidden = source.length <= maxEditorLength && !previewing;
    editButton.disabled = source.length > maxBytes;
    editButton.textContent = previewing ? "Edit full input" : "Preview input";
    get("input-hint").textContent = previewing
      ? "Showing the first 32,000 characters · Output uses the full input"
      : "Drop a JSON file here · Up to 10 MiB";
  }

  function displayInput(usePreview) {
    previewing = usePreview;
    input.readOnly = previewing;
    const end = inputPreviewLength + (/[\uDC00-\uDFFF]/.test(source.charAt(inputPreviewLength)) ? 1 : 0);
    input.value = previewing ? source.slice(0, end) : source;
    input.scrollTo(0, 0);
    updateEditorHint();
  }

  function replaceInput(text) {
    source = text;
    displayInput(source.length > maxEditorLength);
    update();
  }

  function update() {
    importRequest += 1;
    announce("");
    button("clear").disabled = !source;
    resetOutput(source ? "Checking input…" : "No JSON to display");
    if (!source) {
      setStatus("No JSON entered");
      return;
    }
    if (source.length > maxBytes) {
      input.setAttribute("aria-invalid", "true");
      setStatus(inputLimitMessage, "error");
      emptyOutput("Input is too large to display");
      return;
    }
    setStatus("Checking JSON…");
    const current = revision;
    timer = setTimeout(() => { void parse(current); }, 180);
  }

  async function openFile(files) {
    if (files.length !== 1) {
      announce("Choose one JSON file at a time.");
      return;
    }
    const id = ++importRequest;
    const [file] = files;
    source = "";
    displayInput(false);
    button("clear").disabled = false;
    announce("");
    resetOutput("Reading input…");
    setStatus("Reading file…");
    try {
      if (file.size > maxBytes) throw new Error(inputLimitMessage);
      const bytes = await file.arrayBuffer();
      if (id !== importRequest) return;
      replaceInput(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
    } catch (error) {
      if (id !== importRequest) return;
      resetOutput("No JSON to display");
      button("clear").disabled = true;
      setStatus(file.size > maxBytes ? inputLimitMessage : "Could not read the file as UTF-8 JSON.", "error");
    }
  }

  async function treeAction(action, data) {
    if (!valid) return;
    const current = revision;
    const latest = ++treeRevision;
    try {
      const result = await request(action, data);
      if (current === revision && latest === treeRevision) {
        announce("");
        applyTree(result);
      }
    } catch (error) {
      if (current === revision && latest === treeRevision) announce(error.message);
    }
  }

  async function showInspection(action, data) {
    const current = revision;
    const latest = ++inspectionRevision;
    const status = get("inspector-status");
    const previous = button("inspect-previous");
    const next = button("inspect-next");
    const mode = button("inspect-mode");
    const focused = document.activeElement;
    if (action === "inspect") {
      get("inspector-title").textContent = data.field === "key" ? "Inspect key" : "Inspect value";
      inspectorText.textContent = "";
      status.textContent = "Loading text…";
      previous.disabled = true;
      next.disabled = true;
      mode.hidden = true;
      inspector.showModal();
    }
    try {
      const result = await request(action, data);
      if (current !== revision || latest !== inspectionRevision || !inspector.open) return;
      inspection = result;
      const { text, highlight, start, end, length } = result;
      if (highlight) {
        const [from, to] = highlight;
        const mark = document.createElement("mark");
        mark.textContent = text.slice(from, to);
        inspectorText.replaceChildren(text.slice(0, from), mark, text.slice(to));
      } else {
        inspectorText.textContent = text;
      }
      inspectorText.scrollTo(0, 0);
      inspectorText.querySelector("mark")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      const label = result.mode === "decoded" ? "Decoded text" : "JSON source";
      status.textContent = start || end < length
        ? `${label} · ${number.format(start + 1)}–${number.format(end)} of ${number.format(length)}`
        : label;
      previous.disabled = start === 0;
      next.disabled = end === length;
      mode.hidden = !result.alternate;
      mode.textContent = result.mode === "decoded" ? "Show JSON source" : "Show decoded match";
      if (focused === previous && previous.disabled) (next.disabled ? inspectorText : next).focus();
      if (focused === next && next.disabled) (previous.disabled ? inspectorText : previous).focus();
    } catch (error) {
      if (current === revision && latest === inspectionRevision && inspector.open) status.textContent = error.message;
    }
  }

  async function showText(page) {
    if (!valid) return;
    const current = revision;
    const latest = ++textRevision;
    if (!textLoaded) textContent.textContent = "Formatting JSON…";
    try {
      const result = await request("text", page);
      if (current !== revision || latest !== textRevision) return;
      const parts = document.createDocumentFragment();
      for (const { text, style } of result.parts) {
        if (!style) parts.append(text);
        else {
          const span = document.createElement("span");
          span.className = `json-token--${style}`;
          span.textContent = text;
          parts.append(span);
        }
      }
      textContent.replaceChildren(parts);
      textContent.parentElement.scrollTo(0, 0);
      textLoaded = true;
      textPage = result.page;
      get("text-page").textContent = textPage || result.more ? `Page ${number.format(textPage + 1)}` : "Formatted JSON";
      button("text-previous").disabled = textPage === 0;
      button("text-next").disabled = !result.more;
    } catch (error) {
      if (current === revision && latest === textRevision) textContent.textContent = error.message;
    }
  }

  async function copy(action) {
    const current = revision;
    try {
      if (action === "copy") await navigator.clipboard.writeText(source);
      else {
        const text = request(action, selected);
        // Keep the clipboard gesture active in Safari while the worker retrieves the selection.
        if (typeof ClipboardItem === "function" && navigator.clipboard?.write) {
          const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
          // A denied write may leave the deferred clipboard data unread.
          void blob.catch(() => {});
          await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
        } else {
          const value = await text;
          if (current !== revision) return;
          await navigator.clipboard.writeText(value);
        }
      }
      if (current === revision) announce(action === "path" ? "Path copied." : action === "value" ? "Value copied." : "JSON copied.");
    } catch {
      if (current === revision) announce("Clipboard access is unavailable. Check your browser permissions.");
    }
  }

  function releaseDownload(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    URL.revokeObjectURL(url);
  }

  function download() {
    const url = URL.createObjectURL(new Blob([source], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "output.json";
    view.append(link);
    downloads.set(url, setTimeout(() => releaseDownload(url), 1000));
    link.click();
    link.remove();
    announce("JSON download started.");
  }

  async function transform(action) {
    const current = revision;
    try {
      const text = await request(action);
      if (current !== revision) return;
      replaceInput(text);
    } catch (error) {
      if (current === revision) announce(error.message);
    }
  }

  async function paste() {
    const id = importRequest;
    try {
      const text = await navigator.clipboard.readText();
      if (id !== importRequest) return;
      replaceInput(text);
      input.focus();
    } catch {
      if (id === importRequest) {
        announce("Clipboard access is unavailable. Paste into the input with your usual keyboard shortcut.");
        input.focus();
      }
    }
  }

  view.addEventListener("click", (event) => {
    const control = event.target.closest("button");
    if (!control || control.disabled) return;
    const { action, select, branchId, branchVersion, direction } = control.dataset;
    if (select !== undefined) setSelection(control);
    switch (action) {
      case "paste": void paste(); break;
      case "clear": replaceInput(""); input.focus(); break;
      case "edit": displayInput(!previewing); input.focus(); break;
      case "format":
      case "minify": void transform(action); break;
      case "download": download(); break;
      case "copy":
      case "value":
      case "path": void copy(action); break;
      case "previous":
      case "next": void treeAction("match", action === "next" ? 1 : -1); break;
      case "toggle": void treeAction(action, Number(branchId)); break;
      case "page": void treeAction(action, { id: Number(branchId), direction: Number(direction), version: Number(branchVersion) }); break;
      case "inspect-key":
      case "inspect-value":
        void showInspection("inspect", { id: selected, field: action === "inspect-key" ? "key" : "value" });
        break;
      case "inspect-previous": void showInspection("inspect-page", { mode: inspection.mode, before: inspection.start }); break;
      case "inspect-next": void showInspection("inspect-page", { mode: inspection.mode, after: inspection.end }); break;
      case "inspect-mode": void showInspection("inspect-page", { mode: inspection.mode === "source" ? "decoded" : "source" }); break;
      case "inspect-close": inspector.close(); break;
      case "expand":
      case "collapse": void treeAction(action); break;
      case "text-previous": void showText(textPage - 1); break;
      case "text-next": void showText(textPage + 1); break;
    }
  }, { signal });
  inspector.addEventListener("close", () => {
    if (inspector.open) return;
    inspectionRevision += 1;
    inspection = undefined;
    inspectorText.textContent = "";
  }, { signal });
  input.addEventListener("input", () => {
    if (previewing) return;
    source = input.value;
    if (source.length > maxBytes) displayInput(true);
    else updateEditorHint();
    update();
  }, { signal });
  input.addEventListener("paste", (event) => {
    if (previewing) return;
    const text = event.clipboardData?.getData("text/plain");
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (!text || source.length - (end - start) + text.length <= maxEditorLength) return;
    event.preventDefault();
    replaceInput(input.value.slice(0, start) + text + input.value.slice(end));
  }, { signal });
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    treeRevision += 1;
    button("previous").disabled = true;
    button("next").disabled = true;
    numberOfMatches.textContent = "Searching…";
    searchTimer = setTimeout(() => { void treeAction("search", search.value); }, 120);
  }, { signal });
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (button("next").disabled) {
      clearTimeout(searchTimer);
      void treeAction("search", search.value);
    } else {
      void treeAction("match", event.shiftKey ? -1 : 1);
    }
  }, { signal });
  tabs.addEventListener("focusin", () => {
    if (!get("text").hidden && !textLoaded) void showText(0);
  }, { signal });
  // A click can activate a tab that already has focus.
  tabs.addEventListener("click", () => {
    if (!get("text").hidden && !textLoaded && !textContent.textContent) void showText(0);
  }, { signal });

  emptyOutput("No JSON to display");
  return () => {
    revision += 1;
    importRequest += 1;
    clearTimeout(timer);
    clearTimeout(searchTimer);
    stopWorker();
    inspector.close();
    listeners.abort();
    unbindWorkspace();
    unbindTabs();
    unbindFile();
    for (const url of downloads.keys()) releaseDownload(url);
  };
}
