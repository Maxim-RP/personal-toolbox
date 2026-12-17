// Run in DevTools on a fresh Image Converter page served from this checkout.
async function until(condition, message) {
  const deadline = performance.now() + 10_000;
  do {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (performance.now() < deadline);
  throw new Error(message);
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function syntheticImage(width, height, type, color) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = color;
  if (type === "image/png") context.fillRect(1, 1, width - 2, height - 2);
  else context.fillRect(0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type));
  canvas.width = canvas.height = 0;
  check(blob?.type === type, `Could not create synthetic ${type}.`);
  return blob;
}

function orientedJpeg(jpeg) {
  // APP1 with a big-endian EXIF orientation of 6 (90° clockwise).
  const exif = new Uint8Array([
    0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0,
    0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
  ]);
  return new Blob([jpeg.slice(0, 2), exif, jpeg.slice(2)], { type: "image/jpeg" });
}

function mpfJpeg(primary, auxiliary, truncated = false) {
  // Build an MP Index IFD. Offsets in the table are relative to the TIFF
  // header, except for the first image which always has an offset of zero.
  const imageCount = auxiliary ? 2 : 1;
  const tiff = new Uint8Array(50 + 16 * imageCount);
  tiff.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 3]);
  const view = new DataView(tiff.buffer);
  function entry(offset, tag, type, count, value) {
    view.setUint16(offset, tag);
    view.setUint16(offset + 2, type);
    view.setUint32(offset + 4, count);
    view.setUint32(offset + 8, value);
  }
  entry(10, 0xb000, 7, 4, 0x30313030); // MPF version "0100"
  entry(22, 0xb001, 4, 1, imageCount);
  entry(34, 0xb002, 7, 16 * imageCount, 50);
  const length = 6 + tiff.length;
  const app2 = new Uint8Array([0xff, 0xe2, length >> 8, length & 255, 0x4d, 0x50, 0x46, 0]);
  const primarySize = primary.size + app2.length + tiff.length - (truncated ? 2 : 0);
  view.setUint32(50, 0x20030000); // Representative baseline primary JPEG
  view.setUint32(54, primarySize);
  if (auxiliary) {
    view.setUint32(70, auxiliary.size);
    view.setUint32(74, primarySize - 2 - app2.length);
  }
  return new Blob([primary.slice(0, 2), app2, tiff, primary.slice(2, primary.size - (truncated ? 2 : 0)),
    ...(auxiliary ? [auxiliary] : [])], { type: "image/jpeg" });
}

export async function runConverterSmoke({ download = false } = {}) {
  const get = (name) => document.querySelector(`#converter-${name}`);
  const input = get("input");
  const chooser = get("add");
  const zone = input.closest(".pt-drop-zone");
  const clear = get("clear");
  const noFiles = get("no-files");
  const rejected = get("rejected");
  check(input && clear && noFiles && rejected && !noFiles.hidden && !rejected.childElementCount,
    "Open a fresh Image Converter view before running the browser smoke check.");

  const landscape = await syntheticImage(20, 12, "image/png", "#2866b1");
  const small = await syntheticImage(10, 6, "image/png", "#2866b1");
  const primary = await syntheticImage(20, 12, "image/jpeg", "#f02020");
  const auxiliary = await syntheticImage(8, 4, "image/jpeg", "#2020f0");
  const portrait = orientedJpeg(primary);
  const selection = get("selection-status");
  const run = get("start");
  const runStatus = get("run-status");
  const results = get("results");
  const resize = get("resize");
  const width = get("width");
  const height = get("height");

  async function add(entries, expected, drop = false) {
    const files = new DataTransfer();
    for (const [name, blob] of entries) files.items.add(new File([blob], name, { type: blob.type }));
    if (drop) {
      const drag = (type) => zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: files }));
      drag("dragenter");
      drag("dragover");
      check(zone.hasAttribute("data-dragging"), "Enabled drop zone should show drag feedback.");
      check(!drag("drop") && !zone.hasAttribute("data-dragging"), "Dropping should clear drag feedback.");
      check(input.disabled && chooser.getAttribute("aria-disabled") === "true", "File selection should be blocked while checking.");
      drag("dragenter");
      check(!zone.hasAttribute("data-dragging") && !drag("drop"), "Disabled file drops should be ignored.");
    } else {
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await until(() => selection.textContent.includes(expected), `Expected selection status: ${expected}`);
    check(input.hidden && !input.value && !input.disabled, "The chooser should reset and reopen after each selection.");
  }

  function edit(field, value, commit = true) {
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    if (commit) field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function dimensions(w, h) {
    check(width.value === String(w) && height.value === String(h),
      `Expected resize dimensions ${w} × ${h}, got ${width.value} × ${height.value}.`);
  }

  async function convert(expected) {
    run.click();
    await until(() => runStatus.textContent.includes(`${expected.length} converted`), "Expected all synthetic images to convert.");
    const links = [...results.querySelectorAll("a[download]")];
    check(links.length === expected.length && links.every((link, index) => {
      const [name, size] = expected[index];
      return link.download === name && link.href.startsWith("blob:") && link.closest("li").textContent.includes(size);
    }), `Unexpected conversion results: ${results.textContent}`);
    return links;
  }

  const revoked = new Set();
  const revoke = URL.revokeObjectURL;
  URL.revokeObjectURL = (url) => { revoked.add(url); revoke.call(URL, url); };
  try {
    await add([["smoke-large.png", landscape], ["smoke-small.png", small],
      ["invalid.png", new Blob(["synthetic invalid image"], { type: "image/png" })]], "2 added. 2 selected", true);
    check(rejected.textContent.includes("Unsupported image format"), "Expected invalid file rejection.");
    await until(() => run.getAttribute("aria-disabled") === "false", "Conversion did not become available.");

    const format = document.querySelector('input[name="converter-format"][value="image/png"]');
    check(!format.disabled, "PNG output is unavailable.");
    format.click();
    if (!resize.checked) resize.click();
    check(width.labels[0].textContent === "Width" && height.labels[0].textContent === "Height" &&
      !get("resize-lock").hidden && get("resize-help").textContent.includes("keep their original resolution"),
    "Expected linked dimensions and a no-upscaling explanation for same-ratio images.");
    dimensions(20, 12);
    edit(width, 15);
    dimensions(15, 9);
    const batch = await convert([["smoke-large.png", "15 × 9 px"], ["smoke-small.png", "10 × 6 px"]]);
    const originalUrls = batch.map(({ href }) => href);
    if (download) batch[0].click();
    for (let index = 0; index < 3; index++) {
      edit(height, 5);
      dimensions(8, 5);
      edit(width, 4);
      dimensions(4, 2);
    }
    await convert([["smoke-large.png", "4 × 2 px"], ["smoke-small.png", "4 × 2 px"]]);
    check(originalUrls.every((url) => revoked.has(url)), "Replacing results did not revoke the previous URLs.");

    for (const value of ["", "0", "-1", "1.5", "8193", "invalid"]) {
      edit(width, value, false);
      check(!width.validity.valid && height.value === "2", `Expected an editable invalid value: ${value}`);
    }
    edit(width, 8000, false);
    dimensions(8000, 12);
    width.dispatchEvent(new Event("change", { bubbles: true }));
    dimensions(20, 12);

    await add([["smoke-portrait.jpg", portrait]], "1 added. 3 selected");
    check(width.labels[0].textContent === "Maximum width" && height.labels[0].textContent === "Maximum height" &&
      get("resize-lock").hidden && get("resize-help").textContent.includes("keeps its own proportions"),
    "Expected independent bounds for mixed aspect ratios.");
    edit(width, 9);
    edit(height, 8);
    dimensions(9, 8);
    const mixed = await convert([["smoke-large.png", "9 × 5 px"], ["smoke-small.png", "9 × 5 px"],
      ["smoke-portrait.png", "5 × 8 px"]]);
    const portraitUrl = mixed[2].href;
    for (const name of ["smoke-large.png", "smoke-small.png"]) {
      document.querySelector(`[aria-label="Remove ${name}"]`).click();
    }
    check(!get("resize-lock").hidden && get("files").textContent.includes("12 × 20 px"), "Expected orientation-aware portrait dimensions.");
    edit(height, 10);
    dimensions(6, 10);
    edit(width, 3);
    dimensions(3, 5);
    resize.click();
    await convert([["smoke-portrait.png", "12 × 20 px"]]);
    check(revoked.has(portraitUrl), "Reconversion did not release the original result.");
    const lastUrl = results.querySelector("a").href;
    document.querySelector('[aria-label="Remove smoke-portrait.jpg"] svg')
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    check(revoked.has(lastUrl) && get("resize-lock").hidden && !noFiles.hidden, "Removing the last file did not reset the selection.");
    dimensions(9, 8);

    await add([
      ["smoke-ordinary.jpg", primary],
      ["smoke-mpf-only.jpg", mpfJpeg(primary)],
      ["smoke-mpf.jpg", mpfJpeg(primary, auxiliary)],
      ["smoke-truncated.jpg", mpfJpeg(primary, auxiliary, true)],
    ], "3 added. 3 selected");
    check(rejected.textContent.includes("smoke-truncated.jpg") && rejected.textContent.includes("incomplete or corrupt"),
      "An auxiliary JPEG made a truncated primary appear valid.");
    const jpegResults = await convert([["smoke-ordinary.png", "20 × 12 px"], ["smoke-mpf-only.png", "20 × 12 px"],
      ["smoke-mpf.png", "20 × 12 px"]]);
    const canvas = jpegResults[2].closest("li").querySelector("canvas");
    const [red, , blue] = canvas.getContext("2d").getImageData(0, 0, 1, 1).data;
    check(red > 180 && blue < 80, "Converted MPF image did not show the red primary.");
    if (download) jpegResults[2].click();

    clear.click();
    const many = Array.from({ length: 13 }, (_, index) => [`limit-${index}.jpg`, primary]);
    await add(many, "12 added. 12 selected. 1 skipped");
    await add([many[12]], "0 added. 12 selected");
    check(rejected.textContent.includes("limited to 12 images"), "Expected the selected-image count limit.");

    clear.click();
    const block = new Blob([new Uint8Array(1024 ** 2)]);
    const fiftyMiB = new Blob([primary, ...Array(49).fill(block), block.slice(primary.size)], { type: "image/jpeg" });
    await add([["over-limit.jpg", new Blob([fiftyMiB, "x"], { type: "image/jpeg" })]], "0 added. 0 selected");
    check(rejected.textContent.includes("50 MiB per-image limit"), "Expected the per-file byte limit.");
    await add([["limit-1.jpg", fiftyMiB], ["limit-2.jpg", fiftyMiB], ["limit-3.jpg", primary]], "2 added. 2 selected");
    check(rejected.textContent.includes("exceeds 100 MiB"), "Expected the combined input byte limit.");

    clear.click();
    await add([["output-limit-1.jpg", primary], ["output-limit-2.jpg", primary]], "2 added. 2 selected");
    const encode = HTMLCanvasElement.prototype.toBlob;
    // Pad valid encoded outputs to test the retention limit without creating
    // large decoded images or allocating another full pixel buffer.
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      encode.call(this, (blob) => callback(new Blob([blob, ...Array(32).fill(block)], { type })), type, quality);
    };
    try {
      run.click();
      await until(() => runStatus.textContent.includes("1 converted. 1 failed"), "Expected the retained-result byte limit.");
      check(get("files").textContent.includes("limited to 64 MiB total") && results.children.length === 1,
        "Expected to retain only the result that fits in 64 MiB.");
    } finally {
      HTMLCanvasElement.prototype.toBlob = encode;
    }
  } finally {
    if (!clear.disabled) clear.click();
    URL.revokeObjectURL = revoke;
  }

  check(!results.childElementCount && !noFiles.hidden && get("resize-lock").hidden, "Clearing the batch left images or a resize link behind.");
  dimensions(9, 8);
  return "Passed MPF primary conversion, truncated primary rejection, linked and mixed resize, selection transitions, input and retained-output limits, and result cleanup.";
}
