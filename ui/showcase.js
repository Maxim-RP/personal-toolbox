import { bindFileDrop } from "./file-drop.js";

const theme = document.querySelector("#theme");
theme.addEventListener("change", () => {
  if (theme.value === "system") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme.value;
  }
});

const title = document.querySelector("#sample-title");
const actionStatus = document.querySelector("#action-status");
document.querySelector("#save-sample").addEventListener("click", () => {
  title.value = title.value.trim() || "Morning notes";
  actionStatus.textContent = `Sample saved for this tab: ${title.value}.`;
});
document.querySelector("#reset-sample").addEventListener("click", () => {
  title.value = "";
  actionStatus.textContent = "Sample title reset.";
});
document.querySelector("#focus-field").addEventListener("click", () => title.focus());
document.querySelector("#dismiss-action").addEventListener("click", () => {
  actionStatus.textContent = "";
});

const copies = document.querySelector("#sample-count");
const countError = document.querySelector("#count-error");
copies.addEventListener("input", () => {
  const invalid = !copies.validity.valid;
  if (invalid) {
    copies.setAttribute("aria-invalid", "true");
  } else {
    copies.removeAttribute("aria-invalid");
  }
  const message = invalid ? "Enter a whole number from 1 to 12." : "";
  if (countError.textContent !== message) countError.textContent = message;
});

const quality = document.querySelector("#sample-quality");
const qualityValue = document.querySelector("#quality-value");
quality.addEventListener("input", () => {
  qualityValue.value = `${quality.value}%`;
});

const picker = document.querySelector("#file-picker");
const fileList = document.querySelector("#file-list");
const fileEmpty = document.querySelector("#file-empty");
const fileStatus = document.querySelector("#file-status");
const fileTemplate = document.querySelector("#file-template");
const addSample = document.querySelector("#add-sample");
const byteFormat = new Intl.NumberFormat("en", { style: "unit", unit: "byte", unitDisplay: "long" });

function updateFileVisibility() {
  fileList.hidden = fileList.childElementCount === 0;
  fileEmpty.hidden = !fileList.hidden;
}

function addFiles(files) {
  const entries = document.createDocumentFragment();
  for (const { name, size } of files) {
    const item = fileTemplate.content.cloneNode(true);
    item.querySelector("[data-file-name]").textContent = name;
    item.querySelector("[data-file-size]").textContent = byteFormat.format(size);
    const remove = item.querySelector("button");
    const row = item.querySelector("li");
    remove.setAttribute("aria-label", `Remove ${name}`);
    remove.addEventListener("click", () => {
      const neighbor = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      updateFileVisibility();
      fileStatus.textContent = `Removed ${name}.`;
      (neighbor?.querySelector("button") ?? addSample).focus();
    });
    entries.append(item);
  }
  fileList.append(entries);
  updateFileVisibility();
  fileStatus.textContent = files.length === 1 ? `Added ${files[0].name}.` : `Added ${files.length} files.`;
  picker.value = "";
}

bindFileDrop(document.querySelector("#file-drop"), picker, addFiles);
addSample.addEventListener("click", () => {
  addFiles([new File(["A synthetic toolbox example.\n"], "sample-notes.txt", { type: "text/plain" })]);
});

const dialog = document.querySelector("#clear-dialog");
for (const opener of document.querySelectorAll("[data-open-dialog]")) {
  opener.addEventListener("click", () => {
    dialog.returnValue = "";
    dialog.showModal();
  });
}
dialog.addEventListener("close", () => {
  if (dialog.returnValue !== "clear") return;
  fileList.replaceChildren();
  picker.value = "";
  updateFileVisibility();
  fileStatus.textContent = "Selected files cleared.";
});

const progress = document.querySelector("#sample-progress");
const progressStatus = document.querySelector("#progress-status");
const runProgress = document.querySelector("#run-progress");
runProgress.addEventListener("click", () => {
  if (runProgress.hasAttribute("aria-disabled")) return;
  runProgress.setAttribute("aria-disabled", "true");
  runProgress.textContent = "Processing…";
  progress.value = 0;
  progressStatus.textContent = "Processing started.";

  const timer = setInterval(() => {
    progress.value += 20;
    progress.textContent = `${progress.value}%`;
    if (progress.value < progress.max) return;
    clearInterval(timer);
    progressStatus.textContent = "Processing complete.";
    runProgress.textContent = "Run progress demo";
    runProgress.removeAttribute("aria-disabled");
  }, 300);
});
