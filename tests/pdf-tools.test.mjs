import assert from "node:assert/strict";
import { test } from "node:test";
import { makeToolboxPDF, describeToolboxPDF } from "./pdf-fixtures.mjs";
import { makeFixture } from "../dev/pdf-validation/fixtures.js";
import { exportPDF, inspect } from "../utilities/pdf-tools/edit.js";
import { pdfName } from "../utilities/pdf-tools/results.js";

const file = (bytes) => new Blob([bytes]);
const page = (source, index, rotation = 0) => ({ source, index, rotation });

test("PDF merge keeps streams, geometry and original rotation in the requested order", async () => {
  const alpha = await makeToolboxPDF(["Alpha", "Beta"], true);
  const other = await makeToolboxPDF(["Gamma"], true);
  const expectedA = await describeToolboxPDF(alpha);
  const expectedB = await describeToolboxPDF(other);
  const [output] = await exportPDF([file(alpha), file(other)], [[page(1, 0), page(0, 1), page(0, 0)]], { mode: "none" });
  const actual = await describeToolboxPDF(output.bytes);
  assert.deepEqual(actual.pages, [expectedB.pages[0], expectedA.pages[1], expectedA.pages[0]]);
  assert.deepEqual(actual.imageHashes, [...expectedA.imageHashes, ...expectedB.imageHashes].sort());
  assert.equal(output.changedImages, 0);
});

test("PDF extract, rotate and split preserve page content and use an edited compression baseline", async () => {
  const bytes = await makeToolboxPDF(["First", "Second"], true);
  const [second, first] = await exportPDF([file(bytes)], [[page(0, 1, 90)], [page(0, 0)]], { mode: "lossless" });
  const expected = await describeToolboxPDF(bytes);
  assert.deepEqual((await describeToolboxPDF(second.bytes)).pages[0], { ...expected.pages[1], rotation: 180 });
  assert.deepEqual((await describeToolboxPDF(first.bytes)).pages, expected.pages.slice(0, 1));
  assert.equal(second.unchanged, false);
  assert.ok(second.baseline < bytes.length);
});

test("PDF export preserves a single unchanged file and retains an already compact original", async () => {
  const bytes = await makeFixture("compact");
  const [untouched] = await exportPDF([file(bytes)], [[page(0, 0)]], { mode: "none" });
  assert.deepEqual(untouched.bytes, bytes);
  const [lossless] = await exportPDF([file(bytes)], [[page(0, 0)]], { mode: "lossless" });
  assert.equal(lossless.retained, true);
  assert.deepEqual(lossless.bytes, bytes);
});

test("PDF preflight rejects malformed, encrypted, signed and active documents", async () => {
  for (const [kind, message] of [
    ["malformed", /incomplete/], ["encrypted", /Encrypted/], ["signed", /signature/], ["active", /actions/],
  ]) {
    await assert.rejects(inspect(await makeFixture(kind)), message);
  }
  assert.equal(pdfName("../A:report.PDF"), "_A_report.pdf");
  assert.equal(pdfName(".pdf"), "document.pdf");
});
