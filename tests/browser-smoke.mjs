// Run in DevTools on a fresh Image Converter page served from this checkout.
async function until(condition, message) {
  const deadline = performance.now() + 10_000;
  do {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (performance.now() < deadline);
  throw new Error(message);
}

export async function runConverterSmoke() {
  const input = document.querySelector("#converter-input");
  const clear = document.querySelector("#converter-clear");
  const noFiles = document.querySelector("#converter-no-files");
  const rejected = document.querySelector("#converter-rejected");
  if (!input || !clear || !noFiles || !rejected || noFiles.hidden || rejected.childElementCount) {
    throw new Error("Open a fresh Image Converter view before running the browser smoke check.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = 20;
  canvas.height = 12;
  const context = canvas.getContext("2d");
  context.fillStyle = "#2866b1";
  context.fillRect(4, 3, 12, 6);
  const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  canvas.width = canvas.height = 0;
  if (png?.type !== "image/png") throw new Error("The browser could not create the synthetic PNG.");

  const files = new DataTransfer();
  for (const name of ["smoke-1.png", "smoke-2.png"]) {
    files.items.add(new File([png], name, { type: "image/png" }));
  }
  files.items.add(new File(["synthetic invalid image"], "invalid.png", { type: "image/png" }));
  const dropZone = input.closest(".pt-drop-zone");
  const selection = document.querySelector("#converter-selection-status");
  const run = document.querySelector("#converter-start");
  const runStatus = document.querySelector("#converter-run-status");
  const results = document.querySelector("#converter-results");

  try {
    dropZone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: files }));
    await until(() => selection.textContent.includes("2 added") && rejected.textContent.includes("Unsupported image format"),
      "Expected two accepted PNGs and one rejected file.");
    await until(() => run.getAttribute("aria-disabled") === "false", "Conversion did not become available.");

    const format = document.querySelector('input[name="converter-format"][value="image/png"]');
    if (format.disabled) throw new Error("PNG output is unavailable.");
    format.click();
    const resize = document.querySelector("#converter-resize");
    if (!resize.checked) resize.click();
    document.querySelector("#converter-width").value = "10";
    document.querySelector("#converter-height").value = "10";
    run.click();

    await until(() => runStatus.textContent.includes("2 converted"), "Expected both synthetic images to convert.");
    const links = [...results.querySelectorAll("a[download]")];
    if (links.length !== 2 || !links.every((link, index) =>
      link.download === `smoke-${index + 1}.png` && link.href.startsWith("blob:")
      && link.closest("li").textContent.includes("10 × 6 px"))) {
      throw new Error("Expected two local PNG downloads at 10 × 6 pixels.");
    }
  } finally {
    if (!clear.disabled) clear.click();
  }

  if (results.childElementCount || noFiles.hidden) throw new Error("Clearing the batch left images behind.");
  return "Passed synthetic drop, file rejection, resized PNG batch, download links, and clearing.";
}
