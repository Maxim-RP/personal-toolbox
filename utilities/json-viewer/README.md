# JSON Viewer

Open **JSON Viewer** from the Toolbox catalog. Type or paste JSON into Input, use **Open file** for a UTF-8 JSON file, or drop it onto Input. **Paste** uses the browser clipboard when permission is available. Validation updates after a short pause and shows the first error with a line and column when available.

**Format** indents the input with tabs. **Minify** removes inter-token whitespace. Both preserve strings, numeric spellings, duplicate properties, and property order. **Copy JSON** and **Download** export the complete current input. The **Text** view shows its formatted representation with syntax highlighting. Use its page controls when the formatted document spans multiple pages.

Use **Tree** to open branches and inspect object and array counts. Search matches keys and scalar values without regard to case. Use the result arrows or Enter and Shift+Enter in the search field to reveal matches. Select a row to copy its JSON value or path. Paths use bracket notation for property names that require escaping, such as `$.records[0]["tier.name"]`. Repeated keys share a path and each row copies its own value.

Select a scalar row and choose **Inspect value** to view the complete JSON source in parts of up to 24,000 UTF-16 code units. The tree marks matches that fall outside its compact preview or appear only after decoding escapes. The inspector jumps to the first match in that row. When a match is visible only in decoded text, **Show JSON source** switches to the original token. Use **Inspect key** for truncated property names and key matches hidden by escapes.

On desktop, drag the separator or focus it and use Left, Right, Home, and End. The Tree and Text tabs also support arrow-key navigation. Narrow windows stack Input above Output.

## Resource limits

| Resource | Limit |
| --- | --- |
| Input | Up to 10 MiB of UTF-8 JSON, 500,000 values, and 128 nested containers. |
| Live editor | Imports over 1,048,576 UTF-16 code units open in a preview of the first 32,000 characters. **Edit full input** opens the complete native textarea and may take a moment. **Preview input** returns to the lightweight view. Validation, formatting, search, copy, and download use the complete source in either mode. |
| Tree | Up to 40 children per branch page and 400 visible value rows. **Expand all** opens as many visible branches as the row budget allows. Search can reveal a deep match by paging ancestors one child at a time. |
| Formatted Text | Up to 32 MiB of formatted UTF-8 JSON, paged in chunks of roughly 24,000 code units or 700 render segments. **Format** leaves the input intact if the indented result would exceed the 10 MiB input limit. |

Input and output stay in memory while the viewer is open. The service worker caches application files for offline startup. JSON content is never stored in the application cache, local storage, or IndexedDB. URLs and markup in values appear as text. Leaving the viewer discards its working document.

## Vendored parser

Microsoft jsonc-parser 3.3.1 was selected from the npm `latest` release metadata. The downloaded tarball matched npm's published SHA-512 integrity digest. The vendored ES modules differ from the tarball only by `.js` extensions on relative imports for native browser resolution. The checksum manifest records each upstream and local SHA-256 digest and includes the original MIT license notice. [Package metadata](https://registry.npmjs.org/jsonc-parser/3.3.1) · [Checksums](vendor/jsonc-parser-3.3.1/checksums.json) · [MIT license](vendor/jsonc-parser-3.3.1/LICENSE.md)

## Performance verification

Measured offline in headless Chromium 156.0.8078.79 on Debian 13, with an AMD EPYC 9V74 Cloud runtime and a 1440 × 900 viewport. The synthetic Salesforce-style fixtures contain 3,057, 15,204, and 30,313 records. Each measured file has exactly the stated byte size, with one record per line. The compact case uses a single line and 30,401 records. Times are milliseconds. Three runs per size are shown as ranges.

| Input | File drop to validated tree | Search to revealed result | First formatted Text page | Minify and revalidate | Largest frame gap during file load |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 MiB | 391–441 | 144–147 | 69–139 | 346–528 | 133–183 |
| 5 MiB | 353–382 | 144–151 | 130–262 | 396–442 | 17–33 |
| 10 MiB | 506–515 | 180–184 | 296–346 | 595–626 | 17–33 |
| 10 MiB compact, one run | 510 | 163 | 289 | 600 | 33 |

Load and minify timings include the 180 ms validation debounce. Search includes its 120 ms debounce. Frame gaps were sampled with `requestAnimationFrame` and include scheduling overhead. The 1 MiB file renders directly in the native editor. Initial 10 MiB runs with the entire file mounted in that editor produced load frame gaps of 750–1,283 ms. The input preview reduced that range to 17–33 ms while retaining all 424,385 values. The 500,000-value ceiling leaves room above the measured fixture and bounds the model for dense documents. The complete native editor can still take time to open on large files.

Repeat the benchmark with `JSON_BENCHMARK=1 node tests/pwa-browser.mjs`. Physical devices and other browser engines were outside this verification run. [Desktop Tree capture](../../tests/screenshots/json-viewer/desktop-tree-light.png) · [Desktop Text capture](../../tests/screenshots/json-viewer/desktop-text-dark.png)
