import assert from "node:assert/strict";

// Evaluated inside the offline browser tab. Keep fixture generation outside measured intervals.
async function measure(size, compact) {
  const wait = (selector, predicate) => new Promise((resolve) => {
    const target = document.querySelector(selector);
    const observer = new MutationObserver(() => {
      if (!predicate(target)) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(target, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  const click = (action) => document.querySelector(`[data-action="${action}"]`).click();
  const records = [];
  let length = 50;
  let index = 0;
  let lastName;
  while (length < size - 512) {
    lastName = `Synthetic Account ${++index}`;
    const record = `{"Id":"DEMO-${index}","Name":"${lastName}","attributes":{"type":"Account","url":"/services/data/v61.0/sobjects/Account/DEMO-${index}"},"segment":"Enterprise","balance":90071992547409931234,"precision":0.123456789012345678900,"active":true,"tags":["integration","sandbox"],"note":"Synthetic account for JSON Viewer performance measurement"}`;
    records.push(record);
    length += record.length + (compact ? 1 : 2);
  }
  const separator = compact ? "," : ",\n";
  const core = '{"records":[' + records.join(separator) + '],"padding":"';
  const source = core + ".".repeat(size - core.length - 2) + '"}';
  const data = new DataTransfer();
  data.items.add(new File([source], "benchmark.json"));
  const input = document.querySelector("#json-input");
  click("clear");
  document.querySelector("#json-tree-tab").click();

  const round = Math.round;
  let frame;
  let lastFrame;
  let worst = 0;
  function tick(now) {
    if (lastFrame !== undefined) worst = Math.max(worst, now - lastFrame);
    lastFrame = now;
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  await new Promise(requestAnimationFrame);
  const started = performance.now();

  let ready = wait("#json-validation", (node) => node.textContent.startsWith("Valid JSON"));
  input.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
  await ready;
  await new Promise(requestAnimationFrame);
  const validation = round(performance.now() - started);
  const frames = round(worst);
  const values = document.querySelector("#json-validation").textContent;
  const search = document.querySelector("#json-search");
  ready = wait("#json-match-count", (node) => node.textContent === "1 of 1");
  const searchStart = performance.now();
  search.value = `"${lastName}"`;
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await ready;
  const find = round(performance.now() - searchStart);

  ready = wait("#json-text-content", (node) => node.querySelector(".json-token--string"));
  const formatStart = performance.now();
  document.querySelector("#json-text-tab").click();
  await ready;
  const formatted = round(performance.now() - formatStart);
  ready = wait("#json-validation", (node) => node.textContent.startsWith("Valid JSON"));
  const minifyStart = performance.now();
  click("minify");
  await ready;
  await new Promise(requestAnimationFrame);
  const minified = round(performance.now() - minifyStart);

  cancelAnimationFrame(frame);
  click("clear");
  return { bytes: source.length, compact, records: index, values, validation, find, formatted, minified, loadFrameGap: frames, maxFrameGap: round(worst) };
}

export async function benchmarkJsonViewer(page) {
  await page.cdp("Page.bringToFront");
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const [size, compact, runs] of [[1, false, 3], [5, false, 3], [10, false, 3], [10, true, 1]]) {
    for (let run = 1; run <= runs; run += 1) {
      const result = await page.eval(`(${measure})(${size * 1024 * 1024}, ${compact})`);
      assert.equal(result.bytes, size * 1024 * 1024);
      console.log("JSON benchmark", JSON.stringify({ size, run, ...result }));
    }
  }
}
