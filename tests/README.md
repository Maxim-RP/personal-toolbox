# Regression testing

## Automated unit tests

From the repository root, use a current Node.js LTS release with native ES module syntax detection, such as Node.js 24.

```sh
node --test
```

| File | Coverage |
| --- | --- |
| `router.test.mjs` | Catalog, settings, utility and invalid hashes, URL encoding, and round trips. |
| `image-files.test.mjs` | Format signatures, unsupported and animated files, corruption, per-file size and dimension boundaries, and HEIC/HEIF boxes, brands, tiles, and metadata reads. |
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

For a reusable browser-native smoke check, open a fresh converter view at `/#/utilities/image-converter` and run this in DevTools. The module generates disposable files, exercises the shared drop handler and a resized PNG batch, and clears the batch when it finishes. Its download-link check is separate from verifying a saved file.

```js
await (await import(new URL("./tests/browser-smoke.mjs", location.href))).runConverterSmoke()
```

## Manual physical iPhone acceptance

On a physical iPhone in Safari, use a development URL reachable from the device. Use HEIC/HEIF photos of a synthetic test pattern and cover the 12, 24, and 48 MP sizes the device can produce. Include a portrait-oriented image and check the file type and dimensions received by the converter, since the picker can supply a converted copy.

1. Select the fixtures through Photos and Files. Check reported dimensions and orientation. Convert to JPEG and PNG, and try WebP when offered.
2. Save an output to Files and inspect the saved file. Test original resolution and an explicit resize. If the browser reaches a resource limit, check the feedback and retry with resizing.
3. Exercise touch selection, cancellation, and navigation in portrait and landscape. Record the device, iOS version, delivered file formats, input and output dimensions, and any resource or codec failures. Report physical-device coverage separately from emulated layouts and desktop checks.
