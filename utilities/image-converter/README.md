# Image Converter v0.1

Open **Images → Image Converter** in the catalog or use `#/utilities/image-converter`. Choose or drop images, select an output format, then convert and download each result. Removing an input also releases its result. Retry failed files with the current settings or convert the whole selection again.

| Capability | Behavior |
| --- | --- |
| Input | Still JPEG, PNG, and WebP. The browser's native bitmap decoder must decode each file successfully. HEIC/HEIF support depends on that decoder and the image's encoding. |
| Unsupported input | GIF, SVG, AVIF, TIFF, camera RAW, animated PNG and WebP, HEIF sequences, and specialized encodings such as multi-picture JPEG. |
| Output | JPEG (`.jpg`), PNG (`.png`), and WebP (`.webp`) when the browser can produce a Blob with the requested MIME type. Quality applies to JPEG and WebP. |
| Resize | Optional maximum width and height in pixels. The image scales down to fit both bounds, keeping its aspect ratio within whole-pixel rounding. Bounds apply to the image's displayed orientation. |
| Transparency and metadata | JPEG composites transparency over white. PNG and WebP can retain transparency. Canvas re-encoding removes original metadata, including EXIF and location tags. Advanced color and HDR profiles can change during conversion. |
| Limits | 12 images, 25 MiB per file, 100 MiB of selected inputs, 8,192 pixels per side, 16 megapixels per image, and 64 MiB total for retained results. Browser memory limits can be lower. |

The utility checks format signatures and dimensions before decoding. It uses native orientation for JPEG, PNG, and HEIC/HEIF. For WebP with EXIF orientation, it removes the orientation metadata before native decoding and applies the transform once in Canvas. It checks files and converts them sequentially, keeping only one full-resolution decoded bitmap at a time. Cancel stops the batch at the next safe point. A native decode or encode already in progress may finish in the background. Completed results stay available until their inputs are removed, the results are replaced, or the utility is closed.

Small, in-memory canvases show the resized composition and how transparency was handled. Encoding artifacts may differ in the downloaded file. Download links use object URLs that are revoked when results are removed or replaced and when the utility closes. The utility makes no network requests for image data and stores no inputs or results in persistent storage. Once the utility is loaded, conversion and downloads can run without a network connection.
