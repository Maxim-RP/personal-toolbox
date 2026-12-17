import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { formatSource, minifySource, findMatches, inspectScalar, pathFor, positionAt, readDocument, sourceValue } from "../utilities/json-viewer/document.js";
import { maxBytes, maxDepth, maxNodes, maxTreeRows } from "../utilities/json-viewer/limits.js";
import { createTree } from "../utilities/json-viewer/tree.js";
import { textPages } from "../utilities/json-viewer/text-pages.js";

test("strict JSON accepts every root kind and rejects malformed syntax", () => {
  for (const [source, type] of [["null", "null"], ["true", "boolean"], ["false", "boolean"], ['"é🚀"', "string"], ["-0", "number"], ["{}", "object"], ["[]", "array"]]) {
    const model = readDocument(source);
    assert.equal(model.nodes[0].type, type);
    assert.equal(sourceValue(model, 0), source);
  }
  assert.equal(readDocument(" \n\t\r").nodes.length, 0);
  for (const source of ["// hi\n1", "/* hi */{}", "[1,]", '{"a":1,}', '{"x" 1}', '{"x":}', "[1 2]", "01", ".5", "1e+", "1.", "+1", "{}{}", "NaN", "[", "{", '"x', '"\\x01"', '"\\uZZZZ"', '"\u0001"', "\u00A0{}", "\uFEFF{}", '"\ud800"']) {
    assert.throws(() => readDocument(source), { name: "Error" }, JSON.stringify(source));
  }
  const broken = '{\r\n  "a": 1,\n  "b" 2\r}';
  assert.throws(() => readDocument(broken), (error) => {
    assert.deepEqual(positionAt(broken, error.offset), { line: 3, column: 7 });
    return true;
  });
});

test("duplicate keys, exact raw tokens, insertion order and escaped paths survive", () => {
  const source = String.raw` {"records":[{"Name":"A\u0062 🚀","a.b[\"x\"]":900719925474099312345,"n":0.1234567890123456789000e+4,"n":-0,"\u006e":1E999,"10":true,"2":false,"empty":{}},[]]} `;
  const model = readDocument(source);
  const fields = model.nodes.filter((node) => node.property?.key === "n");
  assert.deepEqual(fields.map((node) => sourceValue(model, node.id)), ["0.1234567890123456789000e+4", "-0", "1E999"]);
  assert.deepEqual(fields.map((node) => node.property.duplicate), [false, true, true]);
  assert.equal(model.duplicates, 2);
  assert.deepEqual(model.nodes[2].children.map((id) => model.nodes[id].property.key), ["Name", 'a.b["x"]', "n", "n", "n", "10", "2", "empty"]);
  assert.equal(pathFor(model.nodes, 3), "$.records[0].Name");
  assert.equal(pathFor(model.nodes, 4), String.raw`$.records[0]["a.b[\"x\"]"]`);
  assert.equal(pathFor(model.nodes, 0), "$");
  assert.equal(findMatches(model, "AB 🚀").get(3).value, true);
  assert.equal(findMatches(model, 'B["X"]').get(4).key, true);
});

test("format and minify change only inter-token whitespace", () => {
  const original = String.raw` { "ordered" : [ -0, 900719925474099391234, 1.234567890123456789E-099,
    " spaces  \\ \t \u00a0  ☃ ", {}, [], 1.000, 1.00, "\ud800" ], "dup":1,"dup":2 } `;
  const expected = String.raw`{"ordered":[-0,900719925474099391234,1.234567890123456789E-099," spaces  \\ \t \u00a0  ☃ ",{},[],1.000,1.00,"\ud800"],"dup":1,"dup":2}`;
  assert.equal(minifySource(original), expected);
  const formatted = formatSource(original);
  assert.match(formatted, /\n\t"ordered": \[/);
  assert.equal(minifySource(formatted), expected);
  assert.equal(formatSource(formatted), formatted);
});

test("byte, depth, node and formatted output limits are explicit", () => {
  assert.throws(() => readDocument('"' + "é".repeat(maxBytes / 2) + '"'), /10 MiB/);
  assert.doesNotThrow(() => readDocument("[".repeat(maxDepth) + "null" + "]".repeat(maxDepth)));
  assert.throws(() => readDocument("[".repeat(maxDepth + 1) + "]".repeat(maxDepth + 1)), /128 nested/);
  assert.throws(() => readDocument("[" + "0,".repeat(maxNodes - 1) + "0]"), /500,000 values/);
  assert.throws(() => formatSource("[".repeat(128) + "0,".repeat(275_000) + "0" + "]".repeat(128)), /32 MiB/);
});

test("branches page lazily, search reveals the matching page, and expand all is bounded", () => {
  const source = JSON.stringify({ records: Array.from({ length: 1_000 }, (_, i) => ({ Name: `Record ${i}`, url: "https://example.invalid/" })) });
  const doc = readDocument(source);
  const tree = createTree(doc);
  assert.equal(tree.snapshot().root.branch.rows[0].branch, undefined);
  assert.equal(tree.toggle(1), true);
  assert.equal(tree.snapshot().root.branch.rows[0].branch.rows.length, 40);
  assert.equal(tree.expand(), false);
  function visible(row) { return 1 + (row.branch?.rows.reduce((sum, child) => sum + visible(child), 0) ?? 0); }
  assert.ok(visible(tree.snapshot().root) <= maxTreeRows);
  const found = tree.search("Record 999");
  assert.equal(pathFor(doc.nodes, found), "$.records[999].Name");
  assert.equal(tree.snapshot().root.branch.rows[0].branch.page, 24);
  assert.equal(tree.step(1), found);
  assert.equal(tree.page({ id: 1, direction: -1, version: tree.snapshot().root.branch.rows[0].branch.version }), true);
  assert.equal(tree.snapshot().root.branch.rows[0].branch.page, 23);
  tree.collapse();
  assert.equal(visible(tree.snapshot().root), 1);
});

test("tree paging ignores repeated boundary clicks, stale branch views and invalid directions", () => {
  const tree = createTree(readDocument(JSON.stringify(Array.from({ length: 81 }, (_, index) => [index]))));
  const root = () => tree.snapshot().root;
  const page = (direction, version = root().branch.version) => tree.page({ id: 0, direction, version });
  function assertRange(first, end, index) {
    const branch = root().branch;
    assert.deepEqual([branch.start, branch.end, branch.page, branch.rows.length], [first, end, index, end - first]);
    assert.deepEqual(branch.rows.map((row) => row.name), Array.from({ length: end - first }, (_, i) => first + i));
  }
  for (let i = 0; i < 10; i += 1) page(-1);
  assertRange(0, 40, 0);
  const old = root().branch.version;
  for (let i = 0; i < 10; i += 1) page(1, old);
  assertRange(40, 80, 1);
  page(1);
  for (let i = 0; i < 10; i += 1) page(1);
  assertRange(80, 81, 2);
  for (const direction of [0, 2, NaN, -0.5, "-1"]) page(direction);
  for (const request of [null, undefined, {}, { id: 700, version: root().branch.version, direction: -1 }]) tree.page(request);
  assertRange(80, 81, 2);
  const prior = root().branch.version;
  tree.toggle(0);
  page(-1, prior);
  assert.equal(root().branch, undefined);
  tree.toggle(0);
  page(1, prior);
  tree.toggle(161); // Child on a hidden page.
  assertRange(0, 40, 0);
  const previous = root().branch.version;
  page(1);
  for (let i = 0; i < 10; i += 1) page(-1, previous);
  assertRange(40, 80, 1);
  page(-1);
  assertRange(0, 40, 0);
});

test("rejected tree pages leave visible descendants and the row budget intact", () => {
  const doc = readDocument(JSON.stringify({
    wide: [...Array(40).fill(0), [1, 2]],
    fillers: Array.from({ length: 9 }, () => Array(40).fill(0)),
  }));
  const tree = createTree(doc);
  const [wide, fillers] = tree.snapshot().root.branch.rows.map((row) => row.id);
  const branch = () => tree.snapshot().root.branch.rows[0].branch;
  tree.toggle(wide);
  tree.page({ id: wide, direction: 1, version: branch().version });
  tree.toggle(branch().rows[0].id);
  tree.toggle(fillers);
  for (const id of doc.nodes[fillers].children) tree.toggle(id);
  const before = tree.snapshot();
  for (let i = 0; i < 10; i += 1) {
    assert.equal(tree.page({ id: wide, direction: -1, version: branch().version }), false);
  }
  assert.deepEqual(tree.snapshot(), before);
  tree.toggle(fillers);
  assert.equal(tree.page({ id: wide, direction: -1, version: branch().version }), true);
  assert.equal(branch().rows.length, 40);
});

test("long raw scalar inspection opens at an off-preview match and pages without dropping text", () => {
  const source = '"' + "🚀".repeat(12_001) + "Find <me>" + "z".repeat(53_000) + '"';
  const doc = readDocument(source);
  const tree = createTree(doc);
  assert.equal(tree.search("find <me>"), 0);
  assert.equal(tree.snapshot().root.hiddenValueMatch, true);
  assert.ok(tree.snapshot().root.value.endsWith("…"));
  const view = inspectScalar(doc, 0, "value", tree.query());
  const first = view();
  assert.equal(first.text.slice(...first.highlight), "Find <me>");
  let current = first;
  let reconstructed = current.text;
  while (current.start) {
    current = view({ before: current.start });
    reconstructed = current.text + reconstructed;
  }
  current = first;
  while (current.end < current.length) {
    current = view({ after: current.end });
    assert.ok(current.text.length <= 24_000);
    reconstructed += current.text;
  }
  assert.equal(reconstructed, source);
});

test("inspection shows decoded-only matches and offers their exact source", () => {
  const source = String.raw`{"${"a".repeat(500)}\u004Bey":"${"a".repeat(24_000)}İ \u004Eeedle"}`;
  const doc = readDocument(source);
  const tree = createTree(doc);
  const found = tree.search("i̇ needle");
  assert.equal(tree.snapshot().root.branch.rows[0].hiddenValueMatch, true);
  const inspectValue = inspectScalar(doc, found, "value", tree.query());
  const decoded = inspectValue();
  assert.equal(decoded.mode, "decoded");
  assert.equal(decoded.text.slice(...decoded.highlight), "İ Needle");
  const raw = inspectValue({ mode: "source", after: 24_000 });
  assert.match(raw.text, /\\u004Eeedle/);

  tree.search("key");
  assert.equal(tree.snapshot().root.branch.rows[0].hiddenKeyMatch, true);
  const key = inspectScalar(doc, found, "key", tree.query())();
  assert.equal(key.text.slice(...key.highlight), "Key");
});

test("search can reveal maximum-depth values within the visible row budget", () => {
  const source = "[0,".repeat(maxDepth) + '"deep"' + "]".repeat(maxDepth);
  const doc = readDocument(source);
  const tree = createTree(doc);
  const found = tree.search("deep");
  let row = tree.snapshot().root;
  while (row.branch) row = row.branch.rows[0];
  assert.equal(row.id, found);
  assert.equal(row.current, true);
});

test("formatted text pages reconstruct every token and restart at earlier pages", () => {
  const source = formatSource('["' + "🚀".repeat(24_000) + '",' + "123.4,".repeat(2_000) + "true,null]");
  const load = textPages(source);
  let page = 0;
  let reconstructed = "";
  let result;
  do {
    result = load(page++);
    reconstructed += result.parts.map(({ text }) => text).join("");
  } while (result.more);
  assert.equal(reconstructed, source);
  assert.equal(load(0).parts[1].style, "string");
});

test("vendored browser assets and notice match the pinned checksum manifest", async () => {
  const root = new URL("../utilities/json-viewer/vendor/jsonc-parser-3.3.1/", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("checksums.json", root), "utf8"));
  assert.equal(manifest.version, "3.3.1");
  for (const [path, { bytes, sha256, upstreamSha256 }] of Object.entries(manifest.files)) {
    const data = await readFile(new URL(path, root));
    const hash = (value) => createHash("sha256").update(value).digest("hex");
    assert.equal(data.length, bytes, path);
    assert.equal(hash(data), sha256, path);
    assert.equal(hash(data.toString().replace(/(from '\.\/[^']+)\.js(')/g, "$1$2")), upstreamSha256, path);
  }
});
