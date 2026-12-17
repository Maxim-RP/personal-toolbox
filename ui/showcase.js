import { bindSelectAll } from "./checkbox-group.js";
import { bindFilePicker } from "./file-drop.js";
import { bindPicklist } from "./picklist.js";
import { bindTabs } from "./tabs.js";

import { bindWorkspace } from "./workspace.js";

bindWorkspace(document.querySelector("#sample-workspace"));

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
const add = document.querySelector("#file-add");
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
}

bindFilePicker(add, document.querySelector("#file-drop"), picker, addFiles);
document.querySelector("#disable-file-picker").addEventListener("change", (event) => {
  add.disabled = picker.disabled = addSample.disabled = event.target.checked;
});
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

const sampleNavigation = document.querySelector("#sample-navigation");
const samplePosition = document.querySelector("#sample-position");
let sampleIndex = 0;
sampleNavigation.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  sampleIndex = (sampleIndex + Number(button.value) + 3) % 3;
  samplePosition.textContent = `Sample ${sampleIndex + 1} of 3`;
});

const sampleLayoutStatus = document.querySelector("#sample-layout-status");
document.querySelector("#sample-layout").addEventListener("change", (event) => {
  sampleLayoutStatus.textContent = `${event.target.value} view selected.`;
});

const exportFields = document.querySelector("#export-fields");
bindSelectAll(exportFields.querySelector("[data-select-all]"), exportFields.querySelectorAll('input[name="export-field"]'));

for (const [selector, errorSelector] of [["#sample-destination", "#destination-error"], ["#confirm-sample", "#confirm-error"]]) {
  const control = document.querySelector(selector);
  const message = document.querySelector(errorSelector);
  control.addEventListener("change", () => {
    if (control.validity.valid) control.removeAttribute("aria-invalid");
    else control.setAttribute("aria-invalid", "true");
    message.hidden = control.validity.valid;
  });
}

const delivery = document.querySelector("#delivery-method");
delivery.addEventListener("change", () => {
  delivery.removeAttribute("aria-invalid");
  for (const option of delivery.querySelectorAll("input[aria-invalid]")) option.removeAttribute("aria-invalid");
  document.querySelector("#delivery-error").hidden = true;
});

for (const tabList of document.querySelectorAll(".pt-tabs")) bindTabs(tabList);

const picklists = new Map();
const picklistForm = document.querySelector("#picklist-form");
const picklistStatus = document.querySelector("#picklist-status");
for (const details of picklistForm.querySelectorAll(".pt-picklist")) {
  picklists.set(details, bindPicklist(details));
}

picklistForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const formData = new FormData(picklistForm);
  picklistStatus.textContent = `Topics: ${formData.getAll("topic").join(", ")}. Labels: ${formData.getAll("label").join(", ") || "none"}.`;
});
picklistForm.addEventListener("pt-picklist-change", () => { picklistStatus.textContent = ""; });
document.querySelector("#load-picklist-sample").addEventListener("click", () => {
  picklists.get(document.querySelector("#topic-picklist")).setSelectedValues(["photos", "checklists", "travel"]);
  picklists.get(document.querySelector("#label-picklist")).setSelectedValues(["review"]);
  picklistStatus.textContent = "Sample topics and labels loaded.";
});
