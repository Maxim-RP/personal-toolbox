# Regression testing

## Automated unit tests

From the repository root, use a current Node.js LTS release with native ES module syntax detection, such as Node.js 24.

```sh
node --test
```

| File | Coverage |
| --- | --- |
| `json-viewer.test.mjs` | Strict JSON syntax, positions, raw token integrity, duplicate keys, escaped paths, lazy tree paging and search, formatted text pages, limits, and vendor checksums. |
| `router.test.mjs` | Catalog, settings, utility and invalid hashes, URL encoding, and round trips. |
| `image-files.test.mjs` | Format signatures, primary JPEG scan boundaries and MPF metadata, unsupported and animated files, corruption, per-file size and dimension boundaries, and HEIC/HEIF boxes, brands, tiles, and metadata reads. |
| `offline.test.mjs` | Self-contained worker and release hashes, inventory coverage, install icon and manifest references, request boundaries, scope-specific cleanup, response validation, and cache preservation on an install write failure. |
| `fixtures.mjs` | Synthetic file headers and metadata generated with Node built-ins. |

The unit tests use Node's built-in runner and strict assertions. They exercise header inspection before native decoding and check the published file-count, total input, and retained-result limits. Browser checks cover enforcement of those batch limits and actual decoding, encoding, and download behavior.

## Browser regression checks

Serve the repository with the local static server from the [project README](../README.md#local-development), or reuse an existing local server. On Codex Cloud, use a free app port such as 3000. Run the relevant checks in the available browser. Use synthetic files throughout and record the browser version and viewport.

- **Application Shell** — Open the catalog, settings, and Image Converter through links and direct hashes. Check titles, heading focus, browser history, and recovery from unknown routes. In `/dev/`, leave the delayed example while it loads and check the failed-load recovery view.
- **Shared Design System** — In `/ui/showcase.html`, exercise keyboard focus, tab navigation, the dialog, picklists, and file selection or drag-and-drop. Check that disabled controls and status messages behave as expected.
- **Image Converter** — Convert a transparent PNG and a rotated JPEG. Check MIME, downloaded extension, dimensions, orientation, and alpha or white JPEG background. Test resizing, corrupt and unsupported files, the 12-image and 100 MiB input caps, and the 64 MiB retained-output cap. Cancel an active batch and verify a retained download is labeled as previous after a failed or canceled reconversion.
- **Mobile and themes** — Check narrow touch layouts at 320 and 375 CSS pixels and a desktop viewport. Look for overflow, readable feedback, and reachable controls. Check System, Light, and Dark in settings and confirm the explicit preference survives a reload.
- **Lifecycle and cleanup** — Navigate away during conversion and verify the next mount starts empty. Check that removal, replacement, and unmount revoke the relevant object URLs. When the browser restores the page from its back-forward cache, verify the mounted state survives.
- **Privacy and network** — Inspect requests during selection, conversion, and download. Expect requests for local assets only and no persistent image data. Go offline after the utility loads and repeat conversion and download.

For a reusable browser-native smoke check, open a fresh converter view at `/#/utilities/image-converter` and run this in DevTools. The module generates disposable JPEGs and PNGs and exercises MPF input, orientation, resize modes, selection limits, the shared drop handler, and cleanup. The Chromium suite also saves files to disk and checks their dimensions and primary JPEG pixels.

```js
await (await import(new URL("./tests/browser-smoke.mjs", location.href))).runConverterSmoke()
```

### Offline and update regression

With Node.js 24 and an existing Chromium installation, run `node tests/pwa-browser.mjs`. Set `CHROMIUM` to the browser binary if needed. The script starts a temporary local server and Chromium profile, serves root and project paths, and cuts off the server while testing offline behavior. It uses synthetic inputs and verifies that changes at former worker module URLs leave the installed worker alone, a failed update preserves the active cache, and a waiting release whose cache was evicted can recover after reconnection. Run `node --test` as well.

To repeat the v0.1.1 upgrade check, export the deployed v0.1.1 commit (`2bc79f4`) to a local directory using `git archive` and set `PWA_PREVIOUS_DIR` to that directory when running the Chromium suite. The check verifies the old assets against their worker's digests, then tests a failed install, offline startup on v0.1.1, and activation of the checked-out release after the old client closes.

When checking another browser, begin in a fresh profile. Verify the Settings state before and after the first page is controlled. Then close the app, disconnect the network, and open the Image Converter hash before ever visiting that utility. Convert, resize, and download a synthetic image. Exercise history, settings persistence, and the showcase while offline.

To check updates manually, serve a higher release at the same origin. Temporarily remove or change a required file and verify the prior release still opens offline. Restore the complete release and verify **Update available** while two app tabs are open, including a converter with a retained result. Confirm that closing one tab leaves the previous release active. Close the remaining app tabs and windows, then reopen. Check the new version and confirm unrelated caches and storage remain available.

## Manual physical iPhone acceptance

On a physical iPhone in Safari, use a development URL reachable from the device. Use HEIC/HEIF photos of a synthetic test pattern and cover the 12, 24, and 48 MP sizes the device can produce. Include a portrait-oriented image and check the file type and dimensions received by the converter, since the picker can supply a converted copy.

For PWA acceptance, use an HTTPS test or production URL. Follow the [Home Screen installation steps](../README.md#install-and-use-offline), open the icon online, and wait for offline setup. Close the app, enable Airplane Mode with Wi-Fi off, and reopen from the icon. Check standalone display, icon appearance, and control spacing around the safe areas in portrait and landscape. Open Image Converter and the showcase for the first time while offline and verify a saved download. Reconnect for an update, then finish the conversion and close every app instance before reopening. Record the device, iOS version, Safari and installed-window results, and any failures.

1. Select the fixtures through Photos and Files. Check reported dimensions and orientation. Convert to JPEG and PNG, and try WebP when offered.
2. Save an output to Files and inspect the saved file. Test original resolution and an explicit resize. If the browser reaches a resource limit, check the feedback and retry with resizing.
3. Exercise touch selection, cancellation, and navigation in portrait and landscape. Record the device, iOS version, delivered file formats, input and output dimensions, and any resource or codec failures. Report physical-device coverage separately from emulated layouts and desktop checks.


## PDF Tools regression

Run `node --test` for PDF page sequence, image-stream preservation, extraction, rotation, splitting, retained originals, and protected-document rejection. To validate the existing experimental harness, run `node dev/pdf-validation/browser-check.mjs`.

The PWA browser suite exercises the production catalog route, selected-document and page operations, the warning for forms, lazy previews, compression, generated file sharing through a test double, canceled shares, download fallback, and cleanup. It also recompresses a generated 300 DPI A4 JPEG and reports sampled Linux Chromium renderer RSS. The browser suite checks the current release's cold offline startup.

To exercise the production upgrade from v0.1.2, export commit `cb70158` to a separate directory and run the existing suite from the current checkout. Pass that directory as `PWA_PREVIOUS_DIR`.

```sh
git archive cb70158 | tar -xf - -C /path/to/previous-release
PWA_PREVIOUS_DIR=/path/to/previous-release node tests/pwa-browser.mjs
```

The check uses the previous worker's exact asset hashes, tests a failed install, verifies the waiting update and cache cleanup, then opens PDF Tools for the first time offline. The [iPhone acceptance checklist](../utilities/pdf-tools/README.md#iphone-acceptance) covers physical Safari, the installed PWA, native Save to Files, and device memory.


The PDF Tools browser check covers keyboard activation of the add button and reorder arrows, 44 px controls, long filenames, collapsed summaries, and layout at 320, 375, 390 and 430 CSS px in both color schemes. Set `PDF_UI_SCREENSHOTS` to capture four synthetic mobile review views. Set `SHARED_UI_SCREENSHOTS` to capture Image Converter and showcase views. The shared controls checks include hover, pressed, disabled, and keyboard focus states, repeated file selection, and drop feedback while offline.

The shell checks cover the accessible catalog heading and link names, responsive card layouts in both themes, keyboard and pointer navigation, history, and card and back links in the offline showcase. Set `SHELL_UI_SCREENSHOTS` to capture mobile catalog, Settings, and utility views. For the 0.2.2 to 0.2.3 upgrade, export `a5a2f15` into the directory used for `PWA_PREVIOUS_DIR`.

## JSON Viewer regression

Run `node tests/pwa-browser.mjs` for JSON Viewer cold startup before any online visit to the utility, input and export workflows, clipboard access, keyboard and pointer resizing, Tree and Text navigation, light and dark themes, narrow viewport checks, and storage and network assertions. Set `JSON_UI_SCREENSHOTS` to an output directory for desktop captures. Set `JSON_BENCHMARK=1` to include the 1, 5 and 10 MiB benchmark and the compact 10 MiB case. To test the previous-release upgrade, extract `git archive 6cb454e` to a separate directory and use it as `PWA_PREVIOUS_DIR`.

The browser checks use headless Chromium and synthetic files. Physical devices and other browser engines require separate verification.
