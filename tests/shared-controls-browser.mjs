import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function captureControls(page, name, selector) {
  const directory = process.env.SHARED_UI_SCREENSHOTS;
  if (!directory) return;
  const clip = await page.eval(`(() => {
    const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: 0, y: Math.max(0, Math.floor(rect.top + scrollY - 12)), width: innerWidth,
      height: Math.ceil(rect.height + 24), scale: 1 };
  })()`);
  const { data } = await page.cdp("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: true });
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.png`), Buffer.from(data, "base64"));
}

export async function testShowcaseControls(page) {
  await page.cdp("Page.bringToFront");
  async function key(key, code, windowsVirtualKeyCode) {
    const text = code === "Space" ? " " : "";
    await page.cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode, text });
    await page.cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
  }
  const buttonStyle = (id) => page.eval(`(() => {
    const button = document.getElementById(${JSON.stringify(id)});
    const style = getComputedStyle(button);
    const icon = getComputedStyle(button.querySelector("svg"));
    return { size: [style.width, style.height], border: [style.borderWidth, style.borderStyle, style.borderRadius],
      iconSize: [icon.width, icon.height], foreground: style.color, background: style.backgroundColor, stroke: style.borderColor };
  })()`);
  for (const width of [320, 375, 1200]) {
    for (const theme of ["light", "dark"]) {
      await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
      await page.eval(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      const { size, border, iconSize, foreground, background, stroke } = await buttonStyle("dismiss-action");
      const disabled = await buttonStyle("disabled-icon");
      assert.deepEqual(size, ["44px", "44px"]);
      assert.deepEqual(border, ["1px", "solid", "10px"]);
      assert.deepEqual(iconSize, ["20px", "20px"]);
      assert.deepEqual([disabled.size, disabled.border, disabled.iconSize], [size, border, iconSize]);
      assert.notEqual(disabled.foreground, foreground);
      assert.notEqual(disabled.background, background);
      assert.notEqual(disabled.stroke, stroke);
      assert.equal(await page.eval(`(() => {
        const zone = getComputedStyle(document.getElementById("file-drop"));
        const trigger = document.getElementById("file-add");
        return zone.borderStyle === "dashed" && trigger.getBoundingClientRect().height >= 44 &&
          trigger.querySelector("use").href.baseVal.endsWith("#upload") &&
          document.getElementById("file-picker").hidden && document.documentElement.scrollWidth <= innerWidth;
      })()`), true);
      if (width !== 1200) continue;
      const point = await page.eval(`(() => {
        const button = document.getElementById("dismiss-action");
        button.scrollIntoView({ block: "center" });
        const rect = button.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      })()`);
      await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      assert.equal(await page.eval('document.getElementById("dismiss-action").matches(":hover")'), true);
      const hovered = await buttonStyle("dismiss-action");
      assert.notEqual(hovered.stroke, stroke);
      await page.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
      assert.notEqual((await buttonStyle("dismiss-action")).background, hovered.background);
      await page.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
      await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
      assert.equal(await page.eval('document.getElementById("action-status").textContent'), "");
    }
  }

  await page.eval(`document.getElementById("dismiss-action").focus()`);
  await key("Tab", "Tab", 9);
  assert.equal(await page.eval('document.activeElement.parentElement.id'), "sample-navigation");
  await page.eval(`document.getElementById("dismiss-action").focus()`);
  assert.equal(await page.eval(`document.activeElement.matches(":focus-visible") &&
    getComputedStyle(document.activeElement).outlineStyle === "solid"`), true);
  await captureControls(page, "showcase-icon-buttons-dark", "#icon-buttons");

  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await page.eval(`(() => {
    const input = document.getElementById("file-picker");
    window.chooserCalls = [];
    input.addEventListener("click", (event) => {
      event.preventDefault();
      window.chooserCalls.push(navigator.userActivation.isActive);
    });
    document.getElementById("file-add").focus();
  })()`);
  await key(" ", "Space", 32);
  assert.deepEqual(await page.eval("window.chooserCalls"), [true]);
  const selection = (operation) => `(() => {
    const zone = document.getElementById("file-drop");
    const input = document.getElementById("file-picker");
    const transfer = new DataTransfer();
    transfer.items.add(new File(["Sample"], "sample.txt", { type: "text/plain" }));
    ${operation}
  })()`;
  const choose = selection(`input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true })); return input.value;`);
  const drag = (type) => selection(`return !zone.dispatchEvent(new DragEvent(${JSON.stringify(type)},
    { bubbles: true, cancelable: true, dataTransfer: transfer }));`);
  assert.equal(await page.eval(choose), "");
  await key(" ", "Space", 32);
  assert.deepEqual(await page.eval("window.chooserCalls"), [true, true]);
  assert.equal(await page.eval(choose), "");
  assert.equal(await page.eval(drag("dragenter")), true);
  assert.equal(await page.eval(drag("dragover")), true);
  assert.equal(await page.eval('document.getElementById("file-drop").hasAttribute("data-dragging")'), true);
  await captureControls(page, "showcase-drop-over-dark", "#file-drop");
  assert.equal(await page.eval(drag("drop")), true);
  await page.eval('document.getElementById("disable-file-picker").click(); document.getElementById("file-add").click()');
  assert.deepEqual(await page.eval("window.chooserCalls"), [true, true]);
  assert.equal(await page.eval(drag("dragenter")), true);
  assert.equal(await page.eval(drag("drop")), true);
  assert.equal(await page.eval(`document.getElementById("file-add").disabled &&
    !document.getElementById("file-drop").hasAttribute("data-dragging") &&
    document.getElementById("file-list").childElementCount === 3`), true);
  console.log("PASS offline shared controls, icon states in both themes, mobile and desktop sizing, keyboard focus, repeated selection and disabled drops");
}
