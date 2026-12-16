# PDF Tools technical validation

This harness exercises the two owner-approved browser builds against synthetic PDF fixtures. It lives under `dev/pdf-validation/` on the validation branch. The toolbox catalog, production asset inventory, CSP, browser baseline, and deployment are unchanged.

## Run the harness

After the owner merges and the existing GitHub Pages publication completes, open the [experimental PDF Tools validation harness](https://maxim-rp.github.io/personal-toolbox/dev/pdf-validation/) directly in Safari. The harness is intended for synthetic PDFs only and is outside the production catalog.

For local testing with the Pages-style project path, serve the repository's parent directory with any static file server. For a checkout named `personal-toolbox`, run this from its root.

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory ..
```

Open `http://127.0.0.1:3000/personal-toolbox/dev/pdf-validation/` on the same computer. Loopback HTTP supports service worker testing. For a separate physical device, use the Pages HTTPS URL once published or a trusted LAN HTTPS static host. The committed HTML, shared assets and worker are sufficient for both paths.

The file picker accepts local synthetic PDFs. **Add sample** generates the selected sample in a worker. For a combined workflow, add two samples, select **Merge in input order**, and choose image compression. The **Output** section reports source or edited baseline bytes, resulting bytes, and skipped image objects. Every result has its own tap-to-download link.

## Verified results

- Chromium 156.0.8078.79 on Linux exercised the 320 and 375 CSS pixel mobile layouts, a real PDF.js module worker, multiple-file merging plus compression, extraction, rotation, splitting, cancellation, local download, and object URL cleanup. Chromium viewport emulation does not cover Safari or physical-device memory.
- PDF.js extracted the same selectable text before and after each image setting. Tests compared decoded content streams byte for byte, including text, vector paths, the inline image, and placement commands. MediaBox, CropBox, UserUnit, and rotation matched. An independent Poppler render at 60 DPI showed changed pixels only within the images. Page dimensions and the two extracted text lines matched in Poppler as well.
- Malformed, encrypted, and signed inputs were rejected. The signed sample contains a detached SHA-256 CMS signature over the full synthetic document. `pdfsig -nocert` verified the signature using its synthetic certificate. The harness detects signature structures and declines to rewrite them. Certificate trust and signature validation are outside the harness.
- One active-content fixture contains an inert test URL in a PDF JavaScript action. The normal workflow rejected it. The automated test also rendered this fixture with the display API alone and monitored the dedicated worker and page requests. The observed PDF workflow made zero external requests and logged zero CSP violations.

### Compression benchmarks

All sizes are bytes. Chromium used an 800 px maximum image edge and 72% JPEG quality. The fixtures intentionally include noisy, high-resolution images. Their savings vary from real-world PDFs.

| Synthetic input | Mode | Original | Result | Reduction |
| --- | --- | ---: | ---: | ---: |
| 16 pages of selectable text and vectors | Lossless object streams | 10,260 | 8,182 | 20.3% |
| Two pages with shared RGB Flate image, JPEG, masks and vectors | Image compression | 6,629,386 | 127,256 | 98.1% |
| Same mixed pages | Image compression with grayscale | 6,629,386 | 133,658 | 98.0% |
| JPEG-heavy synthetic scan with selectable text | Image compression | 1,353,170 | 45,648 | 96.6% |
| Already compact text/vector page | Lossless object streams | 956 | 956 | Original retained byte for byte |
| Mixed pages plus JPEG-heavy scan | Merge with image compression | 7,982,556 | 172,438 | 97.8% |

The edited pre-compression baseline for the merge was 7,981,892 bytes. The compact PDF's rewrite was 961 bytes, so the harness returned the original 956 bytes and verified the SHA-256 digest. The grayscale JPEG was larger than the color JPEG for this fixture. Grayscale is an appearance setting.

### Image support and DPI

The proof of concept replaces opaque 8-bit indirect Image XObjects with exact DeviceRGB or DeviceGray and a single baseline JPEG or simple Flate filter. The Flate path requires a known decoded length and no predictors or custom decode parameters. The JPEG path checks the codestream dimensions and component count against the PDF dictionary before decoding. It skips source ICC, EXIF, and Adobe transform markers. Fresh sRGB canvas output can carry a redundant ICC marker, which the harness removes before embedding the JPEG with a matching PDF color space.

Each shared image reference is replaced once. The existing page and form drawing operations keep their placement transforms. The fixture verifies byte-preserving passthrough for a transparency mask and its owner, calibrated RGB, custom decode parameters, and an inline image. The conservative allowlist also skips progressive JPEG, CMYK, ICCBased and indexed color spaces, color-key masks, predictors, JPX, JBIG2, CCITT, and chained filters. The renderer and image editor have separate capabilities. A thumbnail may display an image that the optimizer leaves intact.

For a simple image placement, the lengths of its two transformed unit-square axes give the axis lengths in points. Apply the page's UserUnit and divide by 72 to get inches. The shared fixture measures 4 × 3 inches on the first page and 2.5 × 1.875 inches on the rotated second page. The same 1,600 × 1,200 image therefore starts at 400 and 640 DPI respectively. An 800 px cap gives 200 and 320 DPI. A 150 DPI target requires 600 × 450 and 375 × 282 pixels respectively. A shared stream would need the larger 600 × 450 target to preserve the requested resolution at both placements.

A general DPI control would require tracing graphics state through every content stream, nested Form XObject and its resources, and repeated invocation of a shared image. Patterns, annotation appearances, clipping, sheared transforms, and usage outside a page complicate that analysis. The reliable v0.1 control is a **maximum image edge in pixels**, without upsampling. The proof of concept measures known fixture placements and leaves general DPI analysis outside the export path.

## Dependency and offline review

| Runtime assets | Files | Exact bytes |
| --- | ---: | ---: |
| PDF.js 6.5.438 legacy modules, CMaps, standard fonts, JavaScript decoder fallbacks | 186 | 4,276,263 |
| Cantoo pdf-lib 2.11.1 prebuilt ES module | 1 | 614,304 |
| Total runtime dependencies | 187 | **4,890,567** |

The harness uses the exact published artifacts. [Upstream checksums](vendor/upstream.json) record the registry archive SHA-512 integrities and all copied file SHA-256 digests and sizes. The offline maintenance check verifies the artifacts and the checked-in worker. The worker verifies every cached response against the release inventory. [Supplementary checksums](vendor/notices/checksums.json) cover the separately retained notices and the Liberation font source archive. The exact upstream files including license texts total 4,946,547 bytes, and the supplemental notice and font-source files total 2,943,978 bytes excluding their checksum manifest. The harness has no package installation or build step.

- PDF.js is Apache-2.0. Its legacy builds include MIT-licensed core-js 3.51.0. The distributed CMap, Foxit font, OpenJPEG and JBIG2 notices travel with the exact package assets. Liberation Sans 1.07.4 is GPLv2 with the Liberation font exception. Its corresponding source archive is included in `vendor/notices/` and stays outside the runtime cache.
- Cantoo pdf-lib and its embedded Standard Fonts and UPNG components include their MIT license texts. The prebuilt bundle contains culori 4.0.2, fflate 0.8.3, html-entities 2.4.0, node-html-better-parser 1.5.9, and tslib 2.8.1. The accompanying MIT and 0BSD notices were checked against the bundled sources and their published license texts. Source maps were used for this review and excluded from the runtime.
- PDF.js 6.5.438 is past upstream's fixed releases for GHSA-wgrm-67xf-hhpq and GHSA-hq66-cqwq-w95j. Review both pinned libraries and embedded components again before release or any repin. Vendoring and a worker limit supply-chain drift and main-thread hangs. They do not prove safety for arbitrary hostile input.
- The harness loads both libraries on demand. Only the canvas display API is wired. The viewer, scripting manager, annotation UI, XFA, WebGPU, native image-decoder delegation and WebAssembly are disabled or omitted. File bytes reach workers by message, and PDF.js requests fixed local assets and built-in CMap/font names. No CSP exception was needed on Chromium. The shell's meta CSP covers the document. GitHub Pages does not supply worker response CSP headers, so the absence of external requests also depends on the worker code and its fixed resource configuration.
- The checked-in `sw.js` reuses the repository worker source and includes 200 assets with exact relative URLs and SHA-256 digests. Both the registration and generated worker enforce the validation directory scope. The cache name incorporates the full scope URL. CSS, chevron and icon are reproducible copies of the shared assets inside that directory, so cold offline use does not depend on the production cache.
- GitHub documents MIME mappings derived from mime-db. The browser test serves the committed files at the Pages-style subpath with the mapped JavaScript, Type 1 and TrueType media types, and `application/octet-stream` for the unmapped CMaps. It also checks generic binary MIME responses for fonts as a fallback. Live response headers for the validation URL are pending publication. [GitHub Pages MIME types](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#mime-types-on-github-pages) · [mime-db](https://github.com/jshttp/mime-db/blob/master/db.json)
- Chromium verified online preview and download, PDF edits and compression, exact cache membership for both apps, a query-string cache miss, rejection of corrupt bytes and wrong MIME, and an update that waited for validation tabs while production remained open. With the server disconnected, both the harness and production started cold from their respective caches. The PDF preview, compression, and local download completed offline, and the Image Converter was available from the production scope.
- A production integration would need explicit transitive vendor inventory entries, extension-specific MIME checks on Pages, and binary-aware handling in the release script. The production scanner currently follows literal references and will not discover PDF.js's computed CMap, font, and decoder URLs by itself. Use a reviewed vendor manifest with exact approved paths. Leave tooling, licenses and font sources outside the precache.

Sources for the security and license review include [PDF.js advisories](https://github.com/mozilla/pdf.js/security/advisories), [PDF.js font provenance](https://github.com/mozilla/pdf.js/tree/v6.5.438/external/standard_fonts), [Cantoo npm distribution](https://www.npmjs.com/package/@cantoo/pdf-lib/v/2.11.1) and [Debian Liberation source archive](https://deb.debian.org/debian/pool/main/f/fonts-liberation/).

## Limits and iPhone acceptance

The harness caps jobs at 8 input files, 24 MiB of selected input, 60 pages per job, 4 megapixels per decoded image, and 24 MiB of retained output. A 4 MP RGBA surface alone can consume about 16 MB. Parser state and temporary copies add to the peak. Preview renders up to eight 192 px thumbnails sequentially. The 30-second deadline and Cancel terminate workers, and Clear releases the thumbnails, inputs, and download URLs. The parser can expand compressed PDF structures before application limits apply. Production memory limits are deferred until physical-device measurements.

The 4,000,000-pixel limit applies to the **source raster** before decoding. A full-page 300 DPI A4 scan is about 2,480 × 3,508 pixels (8.7 megapixels). The harness skips image compression and grayscale for that raster and preserves its embedded bytes. Lowering the maximum output edge has no effect on eligibility. PDF.js uses the same pixel ceiling for thumbnail rendering, so a thumbnail may omit the oversized scan while retaining other page content. The browser regression verifies that a synthetic 300 DPI A4 raster remains byte-for-byte intact after export.

The validation UI uses fixed page operations. Catalog integration and production handling of forms, bookmarks, tags, attachments, layers, and internal destinations remain for review. Structural rewriting does not promise to retain these features across merge, extraction, or split. The preflight also rejects some benign action destinations and empty signature fields as a conservative validation choice. Color fidelity for specialized profiles and validation of the legacy decoder fallback assets on Safari are unverified.

- Open the private HTTPS preview in physical iPhone Safari. Record the model and iOS version. Include a device on the 17.5 baseline if available and a current iPhone. Check narrow portrait and landscape layouts and control reachability.
- Add the mixed sample. Preview both thumbnails and check that the second page is rotated. Export in color and grayscale, and save both to Files. Open the saved PDFs, select the two text lines, and confirm the vector marks are blue in grayscale mode.
- Add the JPEG sample and merge with image compression. Try split, extraction and rotation. Verify the per-result downloads and compare sizes. For the compact sample, select Lossless and check that the original is retained.
- Try each rejection sample, cancel a job, clear its results, then immediately run another job. Try several synthetic documents near the batch limit and record responsiveness or a reload. Exercise the local Files picker with a saved synthetic PDF.
- Tap **Prepare this harness for offline use**. Close and reopen once it finishes, then check **Ready for offline use**. Switch on Airplane Mode with Wi-Fi off, reopen and run a preview and export. Record the URL, iOS version, offline status, and whether the downloaded PDF opens in Files.
- If the phone allows **Add to Home Screen**, repeat preview, export, and offline setup from the installed window. Report Home Screen results separately from Safari tab results.

## Maintain the validation release

Advance `validationVersion` in [offline-release.mjs](offline-release.mjs) when changing validation runtime files, then regenerate the checked-in worker and shared asset copies. Keep the validation version independent of the production app version.

```sh
node dev/pdf-validation/offline-release.mjs --write
node dev/pdf-validation/offline-release.mjs
node --test
node tests/pwa-browser.mjs
node dev/pdf-validation/browser-check.mjs
```

The browser checks use the existing Chromium binary or `CHROMIUM`. The validation check copies the checkout files into a temporary static project directory. A staged update deliberately substitutes a corrupt file and a wrong content type to verify rejection. Set `PDF_VALIDATION_OUTPUT` to a scratch directory to retain the synthetic comparison PDFs for Poppler review.
