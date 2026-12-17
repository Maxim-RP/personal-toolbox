import assert from "node:assert/strict";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const sample = String.raw`{
  "totalSize": 3,
  "done": true,
  "records": [
    {
      "attributes": {"type": "Account", "url": "https://example.invalid/services/data/v61.0/sobjects/Account/DEMO-001"},
      "Id": "DEMO-001",
      "Name": "Northwind Research",
      "AnnualRevenue": 90071992547409931234,
      "precision": 0.123456789012345678900,
      "tier.name": "Enterprise",
      "active": true,
      "tags": ["integration", "sandbox"],
      "parent": null
    },
    {"Id": "DEMO-002", "Name": "Juniper Systems", "active": true},
    {"Id": "DEMO-003", "Name": "Cedar Analytics", "active": false}
  ],
  "integration": {"source": "Salesforce", "environment": "Sandbox", "errors": []}
}`;

const assign = (source) => `(() => {
  const input = document.querySelector("#json-input");
  input.value = ${JSON.stringify(source)};
  input.dispatchEvent(new Event("input", { bubbles: true }));
})()`;
const click = (action) => `document.querySelector('[data-action="${action}"]').click()`;
const status = (text) => `document.querySelector("#json-validation").textContent.includes(${JSON.stringify(text)})`;
async function key(page, value, code, windowsVirtualKeyCode) {
  for (const type of ["keyDown", "keyUp"]) {
    const text = type === "keyDown" && value === "Enter" ? "\r" : undefined;
    await page.cdp("Input.dispatchKeyEvent", { type, key: value, code, windowsVirtualKeyCode, text });
  }
}

export async function testJsonViewer(page, base, until, downloads, origin, allowClipboard) {
  await page.open(`${base}#/utilities/json-viewer`);
  await page.cdp("Page.bringToFront");
  await until(() => page.eval('Boolean(document.querySelector("#json-input"))'), "cold offline JSON Viewer");
  assert.equal(await page.eval('Boolean(navigator.serviceWorker.controller)'), true);
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await until(() => page.eval('getComputedStyle(document.querySelector(".json-viewer")).display === "grid"'), "offline JSON stylesheet");

  const measure = () => page.eval(`(() => {
    const input = document.querySelector(".json-input-panel").getBoundingClientRect();
    const out = document.querySelector(".json-output-panel").getBoundingClientRect();
    return { input: input.width, output: out.width, stacked: input.top !== out.top, fit: document.documentElement.scrollWidth <= innerWidth,
      height: input.height, background: getComputedStyle(document.querySelector("#json-input")).backgroundColor };
  })()`);
  const initial = await measure();
  assert.ok(Math.abs(initial.input - initial.output) <= 1 && initial.input + initial.output > 1350 && initial.height > 590);
  await page.eval('document.querySelector(".pt-workspace__divider").focus()');
  await key(page, "ArrowRight", "ArrowRight", 39);
  assert.equal(await page.eval('document.activeElement.getAttribute("aria-valuenow")'), "52");
  await key(page, "End", "End", 35);
  assert.equal(await page.eval('document.activeElement.getAttribute("aria-valuenow")'), "70");
  await key(page, "Home", "Home", 36);
  assert.equal(await page.eval('document.activeElement.getAttribute("aria-valuenow")'), "30");
  const divider = await page.eval(`(() => {
    const { left, top, width, height } = document.querySelector(".pt-workspace__divider").getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  })()`);
  await page.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...divider, button: "left", buttons: 1, clickCount: 1 });
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 720, y: divider.y, button: "left", buttons: 1 });
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: 720, y: divider.y, button: "left", buttons: 0, clickCount: 1 });
  assert.equal(await page.eval('document.querySelector(".pt-workspace__divider").getAttribute("aria-valuenow")'), "50");

  await page.eval(assign(sample));
  await until(() => page.eval(status("Valid JSON")), "offline validation");
  assert.equal(await page.eval('document.querySelector("#json-tree-tab").getAttribute("aria-selected")'), "true");
  await page.eval('document.querySelector(\'[aria-label=\' + JSON.stringify(\'Expand "records"\') + \']\').focus()');
  await key(page, " ", "Space", 32);
  await until(() => page.eval('document.activeElement.getAttribute("aria-expanded") === "true"'), "keyboard disclosure and retained focus")
    .catch(async (error) => {
      console.error(await page.eval('({ focused: document.activeElement.outerHTML.slice(0, 300), status: document.querySelector("#json-feedback").textContent })'));
      throw error;
    });
  await page.eval(click("expand"));
  await until(() => page.eval('document.querySelector("#json-tree-content").textContent.includes("Northwind Research")'), "expanded records");

  const search = (query) => page.eval(`(() => {
    const input = document.querySelector("#json-search");
    input.value = ${JSON.stringify(query)};
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await search("DEMO-00");
  await until(() => page.eval('document.querySelector("#json-match-count").textContent === "1 of 4"'), "search counts");
  await page.eval(click("next"));
  await until(() => page.eval('document.querySelector("#json-match-count").textContent === "2 of 4"'), "next match");
  await page.eval(click("previous"));
  await until(() => page.eval('document.querySelector("#json-match-count").textContent === "1 of 4"'), "previous match");
  await search("tier.name");
  await until(() => page.eval('document.querySelector(".json-tree-line[data-current] mark")?.textContent === \'"tier.name"\''), "search reveal and property highlighting");

  if (allowClipboard) {
    await allowClipboard();
    await page.eval(click("path"));
    await until(() => page.eval('document.querySelector("#json-feedback").textContent === "Path copied."'), "copy path");
    assert.equal(await page.eval("navigator.clipboard.readText()"), '$.records[0]["tier.name"]');
    await page.eval('Array.from(document.querySelectorAll("[data-select]")).find(button => button.dataset.name === \'"records"\').click()');
    await page.eval(click("value"));
    await until(() => page.eval('document.querySelector("#json-feedback").textContent === "Value copied."'), "copy array");
    assert.match(await page.eval("navigator.clipboard.readText()"), /90071992547409931234/);
    await page.eval(click("copy"));
    await until(() => page.eval('document.querySelector("#json-feedback").textContent === "JSON copied."'), "copy complete JSON");
    assert.equal(await page.eval("navigator.clipboard.readText()"), sample);
    await page.eval('navigator.clipboard.writeText("[true, false, null]")');
    await page.eval(click("paste"));
    await until(() => page.eval(`document.querySelector("#json-input").value === "[true, false, null]" && ${status("Valid JSON")}`), "clipboard paste");
    await page.eval(assign(sample));
    await until(() => page.eval(status("Valid JSON")), "restore screenshot sample");
  }

  await page.eval(click("expand"));
  await search("Name");
  await until(() => page.eval('document.querySelector("#json-match-count").textContent === "1 of 4"'), "review sample matches");
  const screenshotDir = process.env.JSON_UI_SCREENSHOTS;
  async function capture(name) {
    if (!screenshotDir) return;
    await mkdir(screenshotDir, { recursive: true });
    const { data } = await page.cdp("Page.captureScreenshot", { format: "png" });
    await writeFile(join(screenshotDir, name + ".png"), Buffer.from(data, "base64"));
  }

  await page.eval('document.activeElement.blur()');
  for (const width of [1440, 900, 768, 375, 320]) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    for (const theme of ["light", "dark"]) {
      await page.eval(`document.documentElement.dataset.theme = "${theme}"`);
      const layout = await measure();
      assert.equal(layout.fit, true, `${width} ${theme} output fits viewport`);
      assert.equal(layout.stacked, width < 896);
      assert.equal(layout.background === initial.background, theme === "light");
      if (width === 1440 && theme === "light") await capture("desktop-tree-light");
    }
  }

  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.eval('document.querySelector("#json-tree-tab").focus()');
  await key(page, "ArrowRight", "ArrowRight", 39);
  await until(() => page.eval('Boolean(document.querySelector("#json-text-content .json-token--number"))'), "keyboard text view and highlighting");
  assert.equal(await page.eval('document.activeElement.id'), "json-text-tab");
  assert.match(await page.eval('document.querySelector("#json-text-content").textContent'), /0\.123456789012345678900/);
  await capture("desktop-text-dark");

  await page.eval(click("download"));
  const file = join(downloads, "output.json");
  assert.equal(await until(async () => readFile(file, "utf8").catch(() => undefined), "offline JSON download"), sample);
  const localFile = join(downloads, "synthetic-import.json");
  await writeFile(localFile, '{"dup":1,"dup":2,"note":"<img src=https://example.invalid/no.png>"}');
  const { root } = await page.cdp("DOM.getDocument");
  const { nodeId } = await page.cdp("DOM.querySelector", { nodeId: root.nodeId, selector: "#json-file" });
  await page.cdp("DOM.setFileInputFiles", { nodeId, files: [localFile] });
  await until(() => page.eval(status("1 duplicate key")), "native file picker and duplicate warning");
  assert.equal(await page.eval('document.querySelector("#json-text-content img")'), null);
  await page.eval(click("minify"));
  await until(() => page.eval(status("1 duplicate key")), "minify preserves duplicates");
  await page.eval(click("format"));
  await until(() => page.eval(`document.querySelector("#json-input").value.includes("\\n") && ${status("1 duplicate key")}`), "format preserves duplicates");
  await page.eval(assign('{"x":\n  [1,]}'));
  assert.equal(await page.eval('document.querySelector("[data-action=download]").disabled'), true);
  await until(() => page.eval(status("Line 2, column 6")), "invalid input status and source position");
  assert.match(await page.eval('document.querySelector("#json-text-content").textContent'), /Resolve the input error/);
  await page.eval(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['["dropped", 1.00]'], "drop.json", { type: "application/json" }));
    document.querySelector("#json-input").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  })()`);
  await until(() => page.eval(`document.querySelector("#json-input").value.includes("dropped") && ${status("Valid JSON")}`), "file drop");
  await page.eval(`(() => {
    const input = document.querySelector("#json-input");
    input.select();
    const clipboard = new DataTransfer();
    const content = "[\\"" + "a".repeat(1024 * 1024) + "\\",42]";
    clipboard.setData("text/plain", content);
    input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: clipboard }));
  })()`);
  await until(() => page.eval(status("Valid JSON")), "large paste validates the full source");
  assert.deepEqual(await page.eval(`[document.querySelector("#json-input").readOnly, document.querySelector("#json-input").value.length]`), [true, 32_000]);
  await page.eval(click("edit"));
  assert.equal(await page.eval(`!document.querySelector("#json-input").readOnly && document.querySelector("#json-input").value.endsWith(",42]")`), true);
  await page.eval(click("edit"));
  await unlink(file);
  await page.eval(click("download"));
  assert.equal(await until(async () => readFile(file, "utf8").catch(() => undefined), "full large file downloads from preview"),
    '["' + "a".repeat(1024 * 1024) + '",42]');
  await page.eval(click("clear"));
  await page.eval(assign("[".repeat(129) + "]".repeat(129)));
  await until(() => page.eval(status("128 nested containers")), "depth limit");
  await page.eval(`(() => {
    const input = document.querySelector("#json-input");
    input.value = " ".repeat(10 * 1024 * 1024 + 1);
    input.dispatchEvent(new Event("input"));
  })()`);
  await until(() => page.eval(status("10 MiB JSON limit")), "size limit");
  await page.eval(click("clear"));
  assert.equal(await page.eval(status("No JSON entered")), true);

  await page.eval('document.querySelector("#json-tree-tab").click()');
  await page.eval(assign(JSON.stringify(Array.from({ length: 41 }, (_, index) => index))));
  const rootRange = () => page.eval('document.querySelector(".json-branch-pages span")?.textContent');
  await until(async () => await rootRange() === "1–40 of 41", "first tree page");
  const repeatBranchPage = (direction) => page.eval(`(() => {
    const button = document.querySelector('.json-branch-pages [data-direction="${direction}"]');
    for (let i = 0; i < 10; i += 1) button.click();
  })()`);
  await repeatBranchPage(1);
  await until(async () => await rootRange() === "41–41 of 41", "repeated Next clicks stop on the last page");
  await repeatBranchPage(1);
  assert.equal(await rootRange(), "41–41 of 41");
  assert.equal(await page.eval('document.querySelectorAll(".json-tree-line").length'), 2);
  await repeatBranchPage(-1);
  await until(async () => await rootRange() === "1–40 of 41", "repeated Previous clicks stop on the first page");
  await repeatBranchPage(-1);
  assert.equal(await rootRange(), "1–40 of 41");
  assert.equal(await page.eval('document.querySelectorAll(".json-tree-line").length'), 41);

  const longToken = String.raw`"${"🚀".repeat(18_000)} \u004Eeedle <img src=https://example.invalid/no.png> ${"z".repeat(26_000)}END"`;
  await page.eval(assign(longToken));
  await until(() => page.eval(status("Valid JSON")), "long scalar validates");
  await search("Needle");
  await until(() => page.eval('document.querySelector(".json-tree-line[data-current]")?.textContent.includes("Match in full value")'), "a match outside the tree preview is discoverable");
  assert.equal(await page.eval('document.querySelector("#json-tree-content").textContent.includes("Needle")'), false);
  await page.eval('document.querySelector("[data-action=inspect-value]").focus()');
  await key(page, " ", "Space", 32);
  await until(() => page.eval('document.querySelector("#json-inspector[open] mark")?.textContent === "Needle"'), "keyboard inspection reveals a decoded match");
  assert.equal(await page.eval('Boolean(document.querySelector("#json-inspector-content img"))'), false);
  assert.ok(await page.eval('document.querySelector("#json-inspector-content").textContent.length <= 24000'));
  await page.eval(click("inspect-mode"));
  await until(() => page.eval('document.querySelector("#json-inspector-status").textContent.startsWith("JSON source")'), "switch to original source");
  assert.ok(await page.eval(`document.querySelector("#json-inspector-content").textContent.startsWith('"🚀')`));
  await page.eval(click("inspect-next"));
  await until(() => page.eval('document.querySelector("#json-inspector-content").textContent.includes("u004Eeedle")'), "page the exact escaped source");
  await page.eval(click("inspect-next"));
  await until(() => page.eval(`document.querySelector("#json-inspector-content").textContent.endsWith('END"')`), "inspect the end of the scalar");
  assert.equal(await page.eval('document.querySelector("[data-action=inspect-next]").disabled'), true);
  await key(page, "Escape", "Escape", 27);
  await until(() => page.eval('!document.querySelector("#json-inspector").open && !document.querySelector("#json-inspector-content").textContent'), "close inspection and release its rendered text");

  const storage = await page.eval(`(async () => ({
    keys: Object.keys(localStorage),
    databases: (await indexedDB.databases()).map(({ name }) => name),
    cacheURLs: (await Promise.all((await caches.keys()).map(async (name) =>
      (await (await caches.open(name)).keys()).map(({ url }) => url)))).flat(),
  }))()`);
  assert.ok(storage.keys.every((key) => key === "personal-toolbox.theme"));
  assert.deepEqual(storage.databases, []);
  assert.ok(storage.cacheURLs.every((url) => url.startsWith(origin) && !url.includes("synthetic-import") && !url.includes("output.json")));
  await page.eval(assign('{"beforeNavigation":[1,2,3]}'));
  await page.eval('location.hash = "#/"');
  await until(() => page.eval('!document.querySelector(".shell-main--workspace")'), "workspace cleanup on navigation");
  await page.open(`${base}#/utilities/json-viewer`);
  await until(() => page.eval('document.querySelector("#json-input")?.value === ""'), "transient input cleared after new mount");
  console.log("PASS cold offline JSON startup, native file selection, drop, validation, exact download, copy and paste, search, keyboard, themes, layout, resource limits, bounded paging, long-value inspection and cleanup");
}
