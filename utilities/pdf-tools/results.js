const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export function size(bytes) {
  if (bytes < 1024) return `${number.format(bytes)} B`;
  if (bytes < 1024 ** 2) return `${number.format(bytes / 1024)} KiB`;
  return `${number.format(bytes / 1024 ** 2)} MiB`;
}

function difference(before, after) {
  if (before === after) return "Same size (0%)";
  const delta = Math.abs(before - after);
  const percent = delta / before * 100;
  const direction = after < before ? "smaller" : "larger";
  return `${size(delta)} ${direction} (${percent < 0.1 ? "<0.1" : number.format(percent)}%)`;
}

export function pdfName(value) {
  const stem = [...value.normalize("NFC").replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, "_")
    .trim().replace(/\.pdf$/i, "").replace(/^[ .]+|[ .]+$/g, "")].slice(0, 100).join("");
  return `${stem || "document"}.pdf`;
}

function canShare(file) {
  try {
    return typeof navigator.share === "function" && navigator.canShare?.({ files: [file] }) === true;
  } catch {
    return false;
  }
}

export function showResults(list, outputs, { name, inputBytes, features, gray }) {
  const urls = [];
  const listeners = new AbortController();
  const { signal } = listeners;
  const total = outputs.reduce((sum, output) => sum + output.bytes.length, 0);
  const summary = document.createElement("p");
  summary.className = "pt-muted";
  summary.textContent = `Original documents ${size(inputBytes)} · Output ${size(total)} · ${difference(inputBytes, total)}`;
  list.append(summary);
  if (features.length) {
    const warning = document.createElement("p");
    warning.className = "pt-status pt-status--warning";
    warning.textContent = `Check the saved PDF for changes to ${features.join(", ")}.`;
    list.append(warning);
  }

  for (const [index, output] of outputs.entries()) {
    const row = document.createElement("article");
    row.className = "pt-card pt-stack pdf-result";
    row.innerHTML = `
      <label class="pt-field">Filename <input type="text" class="pt-control" maxlength="104" spellcheck="false"></label>
      <p class="pt-muted pdf-result-size"></p>
      <p class="pt-small pdf-result-notice" hidden></p>
      <div class="pt-cluster">
        <button type="button" class="pt-button pt-button--primary pdf-share" hidden>Save / Share PDF</button>
        <a class="pt-button pdf-download">Download PDF</a>
      </div>
      <p class="pt-muted pt-small pdf-save-help" hidden>Choose Save to Files in the share sheet to keep a copy.</p>
      <p class="pt-status pdf-share-status" role="status" hidden></p>`;
    const field = row.querySelector("input");
    const save = row.querySelector(".pdf-share");
    const download = row.querySelector("a");
    const msg = row.querySelector(".pdf-share-status");
    const baseline = output.unchanged ? "Original" : "Before compression";
    row.querySelector(".pdf-result-size").textContent =
      `${output.pages} ${output.pages === 1 ? "page" : "pages"} · ${baseline} ${size(output.baseline)} · Output ${size(output.bytes.length)} · ${difference(output.baseline, output.bytes.length)}`;
    const { "no image size benefit": noSavings, ...skipped } = output.skipped;
    const notes = Object.entries(skipped).map(([reason, count]) => `${count} ${reason}`);
    const notice = row.querySelector(".pdf-result-notice");
    const warnings = [];
    if (output.retained) warnings.push(`Kept the ${output.unchanged ? "original PDF" : "edited PDF before compression"} because compression didn’t reduce its size.`);
    if (noSavings) {
      warnings.push(noSavings === 1 ? "One image was kept because recompression didn’t make it smaller."
        : `${noSavings} images were kept because recompression didn’t make them smaller.`);
    }
    if (notes.length) warnings.push(`Some images were kept. ${notes.join(", ")}.`);
    if (gray && !output.changedImages) warnings.push("No images were converted to grayscale.");
    else if (gray && (noSavings || notes.length)) warnings.push("Images kept unchanged may still be in color.");
    notice.textContent = warnings.join(" ");
    notice.hidden = !warnings.length;
    field.value = outputs.length === 1 ? pdfName(name) : pdfName(`${pdfName(name).slice(0, -4)}-${index + 1}`);
    if (outputs.length > 1) field.setAttribute("aria-label", `Filename for PDF ${index + 1}`);
    const blob = new Blob([output.bytes], { type: "application/pdf" });
    let file;
    function updateName() {
      const filename = pdfName(field.value);
      download.download = filename;
      file = new File([blob], filename, { type: "application/pdf" });
      save.hidden = !canShare(file);
      row.querySelector(".pdf-save-help").hidden = save.hidden;
      download.classList.toggle("pt-button--primary", save.hidden);
    }
    updateName();
    field.addEventListener("input", updateName, { signal });
    field.addEventListener("change", () => { field.value = download.download; }, { signal });
    const handle = { url: URL.createObjectURL(blob), used: 0 };
    urls.push(handle);
    download.href = handle.url;
    download.addEventListener("click", () => { handle.used = Date.now(); }, { signal });
    save.addEventListener("click", async () => {
      msg.hidden = true;
      if (!canShare(file)) {
        updateName();
        return;
      }
      try {
        // The native share call must run inside the click's transient activation.
        await navigator.share({ files: [file] });
      } catch (error) {
        if (error.name === "AbortError" || signal.aborted) return;
        msg.textContent = "Couldn’t open sharing. Try Download PDF.";
        msg.hidden = false;
      }
    }, { signal });
    list.append(row);
  }

  return () => {
    listeners.abort();
    for (const { url, used } of urls) {
      const remaining = used + 60_000 - Date.now();
      if (remaining > 0) setTimeout(() => URL.revokeObjectURL(url), remaining);
      else URL.revokeObjectURL(url);
    }
    list.replaceChildren();
  };
}
