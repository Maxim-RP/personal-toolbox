# PDF Tools v0.1

Open **PDF Tools** from the Personal Toolbox catalog. Choose **Add PDF documents**, arrange them with the up and down arrow buttons, then choose **Merge PDF**. **Page options** and **Compression** start collapsed with **All pages** and **None** selected. The default export copies page content and existing image streams. A single unchanged input is returned byte for byte.

## Pages and compression

**Page options** lets you select, reorder, rotate, or remove pages within each document. The document list sets the order between files. Thumbnails render as pages approach the viewport. Choose **Extract selected pages** for one PDF containing the selected pages, or **Split into separate PDFs**. Mark where each PDF ends, or leave every break clear to create one PDF per selected page.

**Lossless** rewrites PDF structure using object streams without changing raster pixels. **Balanced** caps eligible image edges at 1,800 px at 82% JPEG quality, and **Small file size** uses 1,200 px at 65%. **Custom** offers 128–2,400 px, 10–100% JPEG quality, and optional grayscale. Image compression replaces individual image streams at their original object references, including when several pages use the same image. Page geometry, text, drawing commands, and image placement are preserved. The output explains skipped images. If a candidate image does not get smaller, its original stream and color are kept. The result states when no images were converted to grayscale or when some may still be in color. If compression does not reduce the PDF size, the single unchanged original or the edited baseline is returned.

The first version compresses opaque 8-bit RGB or grayscale baseline JPEGs with matching headers, and simple Flate images with no custom decode parameters. Image masks, alternate color spaces, inline images, progressive JPEG, CCITT, JBIG2, JPEG 2000, and other specialized encodings remain as placed. Embedded image compression never rasterizes entire pages.

The preflight rejects encrypted PDFs, signature structures, and active PDF actions. Before a rewrite, the tool warns about detected forms, annotations, bookmarks, links, layers, attachments and accessibility tags. Copying pages can remove document-level data or leave links to omitted pages unresolved. Use the original when those features are essential.

## Save a result

Edit the filename if needed. On browsers that report support for file sharing, **Save / Share PDF** opens the native share sheet with the actual PDF file and its chosen name. Choose **Save to Files** when offered. **Download PDF** is also available for each result. A browser may show its PDF viewer as part of the download flow. Split outputs have independent save and download actions.

## Resource limits

The utility accepts up to 8 files, 60 pages, 24 MiB of input and 24 MiB of retained output. Parsing and export run in a cancellable dedicated worker with a 30-second job deadline. JPEG input is capped at 10 million pixels and 4,096 pixels per side. The browser receives a native bitmap resize request and may decode the full source internally. Only one image is decoded at a time. Flate decoding and PDF.js rendering retain a 4-million-pixel ceiling. A 300 DPI A4 JPEG (2,480 × 3,508) can qualify for compression and preview. If PDF.js hits its image ceiling, PDF Tools can retry that page with a temporary copy containing one eligible JPEG reduced to a 768 px edge. That copy uses the same bounded JPEG decoder as compression, keeps the original placement, and is discarded after rendering a thumbnail of at most 192 px. When the retry cannot render the whole page, including a large Flate scan, PDF Tools displays **Preview unavailable**. The original remains available for merge and export. Lowering the output edge does not raise an input limit.

In Chromium 156 on Linux, a synthetic 300 DPI A4 JPEG PDF compressed from 1,136,087 to 409,496 bytes with grayscale, an 1,800 px edge and 82% JPEG quality. The embedded image became 1,273 × 1,800. Aggregate renderer RSS rose by about 59 MiB during one run. That observation includes browser overhead and nearby test pages. A full-size RGBA bitmap for that source alone takes about 33 MiB. Other PDFs can use more memory, especially during parsing, when PDF object streams can inflate before the page and image limits are applied.

## iPhone acceptance

Use synthetic documents and record the iPhone model, iOS version, Safari tab results, and Home Screen results on the current release candidate.

- Add two documents, extend the selection, change their order, and merge with **None**. Confirm expected page order, orientation and selectable text in the saved result.
- Move and rotate a page with touch controls, extract selected pages, then split at a marked boundary. Save each result.
- Rename a result and use **Save / Share PDF → Save to Files**. Open the saved file from Files. Cancel another share sheet and confirm the result remains available. Check the download fallback.
- Try both a typical 300 DPI JPEG scan and a Flate scan. Check that the JPEG thumbnail shows the scan itself and that an over-limit Flate page displays **Preview unavailable**. Compare export sizes and note whether the job completes, is skipped, or triggers a browser reload. Try a batch near the advertised limits, cancel, and retry with fewer pages.
- Wait for **Ready for offline use** in Settings. Close the app, turn on Airplane Mode with Wi-Fi off, and open PDF Tools for the first time in that installation. Repeat preview, merge, and Save to Files. Repeat from the Home Screen installation after preparing it online.

## Dependencies and harness retirement

The app and experimental harness share the exact vendored PDF.js 6.5.438 and Cantoo pdf-lib 2.11.1 artifacts. The production inventory includes the 187 runtime files once (4,890,567 bytes). The [vendor directory](../../dev/pdf-validation/vendor/) retains archive integrities, individual SHA-256 digests, license notices, and corresponding Liberation font sources. The JavaScript modules only execute when processing files or opening page thumbnails. The existing offline setup also downloads their static assets.

Keep the experimental harness through production acceptance. To retire it, first move the shared vendor assets and notices to a production-owned directory and publish updated production references with a new release. Once the production worker can start offline on its own, serve a retirement worker at the old harness worker URL. It should unregister only its own scope and delete only cache names with that exact encoded validation scope. Leave the retirement route available for returning validation clients before removing the old harness. The production worker continues to manage its own versions.
