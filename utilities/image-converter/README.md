# Image Converter v0.1

Open **Images → Image Converter** in the catalog or use `#/utilities/image-converter`. Choose or drop images, select an output format, then convert and download each result. Removing an input also releases its result. Retry failed files with the current settings or convert the whole selection again. A failed or canceled reconversion leaves the earlier download labeled as a previous result until it is replaced.

| Capability | Behavior |
| --- | --- |
| Input | Still HEIC/HEIF, JPEG, PNG, and WebP through the browser's native bitmap decoder. The limits cover typical 12 MP, 24 MP, and 48 MP iPhone photos. HEIC/HEIF support depends on the browser and the specific encoding. |
| Unsupported input | GIF, SVG, AVIF, TIFF, camera RAW, animated PNG and WebP, HEIF sequences, and specialized encodings such as multi-picture JPEG. |
| Output | JPEG (`.jpg`), PNG (`.png`), and WebP (`.webp`) when the browser can produce a Blob with the requested MIME type. Quality applies to JPEG and WebP. |
| Resize | The converter keeps the original displayed resolution by default. With **Resize images** enabled, the image scales down to fit both bounds while keeping its aspect ratio within whole-pixel rounding. |
| Transparency and metadata | JPEG composites transparency over white. PNG and WebP can retain transparency. Canvas re-encoding removes original metadata, including EXIF and location tags. Advanced color and HDR profiles can change during conversion. |
| Limits | 12 images, 50 MiB per file, 100 MiB of selected inputs, 8,192 pixels per side, 64,000,000 pixels per image, and 64 MiB total for retained results. Browser memory and canvas limits can be lower. |

Safari on macOS and iOS can decode HEIC/HEIF on supported systems. The file's encoding and the device's memory still affect whether a conversion succeeds. When the browser cannot render or encode at full resolution, enable **Resize images** and choose smaller dimensions. [HEIF browser support](https://caniuse.com/heif) · [WebKit canvas limits](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/CanvasBase.cpp)

The utility checks format signatures and dimensions before decoding. HEIC/HEIF inspection reads metadata in small chunks and checks both the composed image and tile extents. A small synthetic HEIC distinguishes missing native support from failure to decode a particular file. The utility uses native orientation for JPEG, PNG, and HEIC/HEIF. For WebP with EXIF orientation, it removes the orientation metadata before native decoding and applies the transform once in Canvas.

The batch holds one decoded bitmap at a time. It draws a small preview directly from that bitmap, closes the bitmap before encoding, and releases the output canvas once the encoder has taken its snapshot. A 48 MP RGBA surface is about 183 MiB, and the 64 MP limit is about 244 MiB per surface. Full-resolution drawing can briefly need two surfaces. Native decoding, encoding, and retained downloads can add to that estimate. Separately, inspecting a JPEG, PNG, or WebP can read up to 50 MiB of compressed data. Cancel stops the batch at the next safe point. A native decode or encode already underway may finish in the background.

Encoding artifacts may differ from the preview. Download links use object URLs that are revoked when results are removed or replaced and when the utility closes. The utility makes no network requests for image data and stores no inputs or results in persistent storage. Once Settings shows **Ready for offline use**, you can open the utility from a cold start, convert, resize, and download without a network connection. Download results before closing the app to apply an update. [Offline setup](../../README.md#install-and-use-offline)
