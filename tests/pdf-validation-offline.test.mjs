import assert from "node:assert/strict";
import test from "node:test";
import { assetPaths } from "../scripts/offline-release.mjs";
import { checkRelease } from "../dev/pdf-validation/offline-release.mjs";

test("the checked-in PDF validation release reproduces independently of production", async () => {
  const { assets, generated } = await checkRelease();
  for (const [path, sha256] of assets) {
    assert.match(sha256, /^[a-f0-9]{64}$/);
    assert.equal(assetPaths.includes(`dev/pdf-validation/${path}`), path.startsWith("vendor/"), path);
    assert.ok(!path.startsWith("/") && !path.includes("../"), path);
  }
  assert.ok(!assets.some(([path]) => path === "sw.js"), "The browser installs the worker separately.");
  assert.deepEqual([...generated.keys()].sort(), ["app-icon.svg", "chevron.svg", "sw.js", "ui.css"]);
  assert.match(generated.get("sw.js").toString(), /self\.registration\.scope !== new URL\("\.\/", self\.location\.href\)\.href/);
});
