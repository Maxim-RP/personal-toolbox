import assert from "node:assert/strict";
import { test } from "node:test";
import { readRoute, utilityHref } from "../app/router.js";

test("the empty and root hashes open the catalog", () => {
  for (const hash of ["", "#/"]) {
    assert.deepEqual(readRoute(hash), { view: "catalog" });
  }
});

test("the settings hash opens settings", () => {
  assert.deepEqual(readRoute("#/settings"), { view: "settings" });
});

test("utility links round-trip lowercase identifiers and digits", () => {
  for (const id of ["image-converter", "example", "pdf-2", "3d"]) {
    const hash = utilityHref(id);
    assert.equal(hash, `#/utilities/${id}`);
    assert.deepEqual(readRoute(hash), { view: "utility", id });
  }
});

test("the utility link encodes reserved and non-ASCII characters", () => {
  assert.equal(utilityHref("draft/é #?%"), "#/utilities/draft%2F%C3%A9%20%23%3F%25");
});

test("malformed hashes go to the not-found view", () => {
  const invalid = [
    "#", "/settings", "#/settings/", "#/catalog", "#/utilities/", "#/utilities/example/",
    "#/utilities/Image", "#/utilities/-example", "#/utilities/example-", "#/utilities/a--b",
    "#/utilities/a_b", "#/utilities/a%2Fb", "#/utilities/example?mode=test",
  ];
  for (const hash of invalid) {
    assert.deepEqual(readRoute(hash), { view: "not-found" }, hash);
  }
});
