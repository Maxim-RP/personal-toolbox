# Architecture

Favor browser standards and a small set of moving parts to keep the toolbox portable and easy to maintain.

## Technology requirements

- Use semantic HTML, native CSS with custom properties, and vanilla JavaScript with standard ES modules. Use native Web Components where a reusable element benefits from a defined lifecycle or encapsulation. Use platform conventions without introducing a custom framework.
- Ship files that a suitable static web host can serve directly, including under a project subpath. The application requires no compilation, build step, backend, or server-side runtime. Existing utilities must remain usable without a subscription. React, Vue, Angular, TypeScript, Tailwind, and other frontend frameworks are outside the stack.
- Support modern iPhone Safari and modern desktop browsers. Check support for optional browser APIs and provide a clear fallback or explain the unavailable capability. Design for PWA installation on supported browsers and for offline use in ordinary browser tabs as well.

## Dependency policy

- Prefer native browser APIs when they provide a reliable and maintainable solution. Consider mature, well-maintained open-source libraries from reputable organizations when they improve correctness, security, performance, or maintainability. Prefer established solutions over unnecessarily complex custom implementations.
- Evaluate each proposed dependency on its own merits. Vendor reputation alone is insufficient. Document the capability gap and review licensing, maintenance status, upstream provenance, transitive dependencies, known security issues, browser compatibility, offline compatibility, and bundle size.
- Follow the [owner approval rule](AGENTS.md) before introducing or upgrading a runtime or development dependency. Pin exact approved versions, vendor required runtime assets locally, and preserve checksums and license notices.
- Keep approved dependencies within the technology requirements above. Include their required runtime assets in the offline inventory and follow the [deployment safeguards](SECURITY.md#deployment-safeguards) and [on-device processing rules](SECURITY.md#on-device-processing).

## Application areas

| Area | Responsibility |
| --- | --- |
| App Shell | Global navigation, the utility catalog, global settings, and loading the selected utility. |
| Shared UI | Design tokens, styles, icons, themes, and reusable controls and feedback patterns. |
| Core | Shared browser infrastructure for file handling, local storage, and offline operation. |
| Utilities | Independent modules that own their interface and business logic and use Shared UI and Core where appropriate. |

Utilities may depend on Shared UI and Core. Shared code stays independent of individual utilities and the App Shell. Keep utility logic within its module and extract shared code when a concrete reuse case appears. Avoid direct imports between utilities so that each utility can change independently.

## Shared UI v0.1

Utilities load one shared stylesheet and use semantic markup and opt-in classes. The root color scheme and semantic design tokens let theme and visual updates reach every utility that imports the stylesheet. Native form and dialog controls provide the corresponding browser keyboard behavior. An optional module adds file-drop behavior to the native picker and leaves validation and file processing to the caller. Horizontal tabs add independent keyboard focus management for local panels. Picklists use native disclosures and checkboxes, with an in-flow option panel and validation based on the form controls. A separate checkbox binding supports optional select-all behavior. The showcase is a separate static consumer of these public interfaces. See the [Design System guide](ui/README.md) for the contracts and supported browsers.

## Application Shell v0.1

`index.html` holds the application landmarks and loads `app/main.js`. The shell renders the catalog and settings, gives each route its own heading and document title, and focuses the heading after hash navigation. Utility imports are checked against the current navigation before their modules can mount.

Cleanup runs before a utility view is replaced and when the browser delivers `pagehide` with `persisted` set to `false`. A `pagehide` with `persisted` set to `true` preserves the mounted utility and its transient state in the browser's back-forward cache. On restoration, the shell reconciles the URL hash and keeps the existing view if the route still matches. An in-flight import can finish when the page resumes if its navigation is still current.

| Hash | View |
| --- | --- |
| No hash or `#/` | One collection from the production registry, or an empty catalog |
| `#/utilities/<id>` | A registered utility, with loading and recovery states |
| `#/settings` | Theme preference, app version, offline status, privacy details, and Design System showcase link |

Unknown paths and IDs offer a link back to the catalog. Plain fragment links support direct access and browser history without server-side route rewrites. The shell follows System by default, applies explicit theme choices through the Shared UI `data-theme` contract, and saves only `personal-toolbox.theme` in local storage. With blocked storage, theme changes apply for the life of the page.

All app and manifest paths are relative so the application can be served at a static root or project subpath. The manifest provides a scope-relative identity and start URL, standalone display, and local app icons.

## Register a utility

Put the independent module in `utilities/<id>.js` and add it to [utilities/registry.js](utilities/registry.js). Use a unique lower-case kebab-case ID, an English name and description, a category, an icon symbol from [ui/icons.svg](ui/icons.svg), and a loader that returns an ES module namespace or a promise for it. The catalog renders entries in registration order and retains category metadata for future use.

```js
{
  id: "example",
  name: "Example utility",
  description: "Demonstrates a utility module.",
  category: "Examples",
  icon: "toolbox",
  load: () => import("./example.js"),
}
```

Set `layout: "workspace"` on a registry entry to opt into a nearly full-width shell with a compact route heading and a viewport-height utility area on tall desktop windows. The header, Back to catalog link, footer and route focus come from the same shell. The standard layout is the default. The shared workspace divider only controls the panel widths. Each utility manages the content and scrolling inside its panels.

A utility exports a synchronous `mount(container)` function. The shell passes a connected, initially empty `HTMLElement` after the module has loaded. The utility builds its DOM inside that container and returns a synchronous cleanup function. Release event handlers, timers, temporary URLs, and any in-flight work in cleanup. A utility can start async work inside `mount`; cancel it or guard its results when cleanup runs. The shell removes the utility DOM after cleanup. Keep module-level code free of side effects, since a lazy import can finish after the user leaves the route.

```js
export function mount(container) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pt-button";
  button.textContent = "Run example";
  const run = () => { button.textContent = "Example complete"; };
  button.addEventListener("click", run);
  container.append(button);

  return () => button.removeEventListener("click", run);
}
```

The independent [development harness](dev/index.html) uses a separate synthetic registry with the real shell. It exercises mounting, lazy loading, cleanup, and a rejected load. The production entry imports only the production registry.

Add the utility module and its local resources to the offline inventory as part of the same change. The registry and inventory are sufficient to add a utility. See [Maintain an offline release](#maintain-an-offline-release).

## Offline and installation design

`app/offline.js` registers `sw.js` as a module with `updateViaCache: "none"`. Its scope is the directory containing the worker, resolved relative to the application module. Registration requires HTTPS or a trusted loopback origin. The existing CSP allows same-origin worker registration through the standard `worker-src` → `child-src` → `script-src` fallback. The worker's own fetches run in its global context.

The generated `sw.js` contains both the worker code and the asset inventory. A browser obtains the worker logic and its cache identity from the same response. The release fingerprint hashes the entire generated script with the fingerprint field empty.

Each release is precached under a name containing the app namespace, full registration scope, version, and release fingerprint. Installation fetches missing inventory entries with the HTTP cache bypassed and credentials omitted. It verifies the final URL, status, MIME type, and SHA-256 digest of those responses before writing them. Mixed or stale assets fail validation. Only activation of a complete release removes older caches. Installation fills missing entries and leaves existing entries intact, so an interrupted or failed write can be retried while the active release keeps serving its cache.

The worker serves exact inventory URLs from its own cache and maps the scope root to the cached `index.html`. For an application entry navigation, query parameters do not affect the cache key. Other requests go through normal browser handling. On a missing cache entry the worker can serve a network response only if it matches the same release digest. This keeps cached HTML and lazy utility modules compatible. User files, downloads, development fixtures, and documentation stay outside the application cache. The browser manages its own copy of the worker script.

Settings reports readiness when the matching active worker controls the page and confirms every asset is present. A first online visit can finish downloading before the page is controlled. Reopen or reload once to complete initial setup. Browser storage can be evicted. If a saved entry page is missing and cannot be retrieved, the worker displays a brief recovery message. Return online and use **Retry offline setup** in Settings to restore the active release's files.

Downloaded updates wait for existing clients to close, including tabs, installed app windows, and the showcase. The active utility stays mounted, with its selected files and generated results. If the waiting release loses files, activation attempts to restore them. When that fails, the browser can still activate the worker, which keeps the older caches and serves only its own release. If you see the recovery message, reconnect, reopen the app, and use **Retry offline setup** in Settings. A later successful activation can remove the older caches. Cleanup applies only to lower versions with app cache names for the same scope. Follow the storage and cache boundaries in [Security](SECURITY.md).

## Maintain an offline release

1. Add or remove production assets in `assetPaths` in [scripts/offline-release.mjs](scripts/offline-release.mjs). Include every utility's entry, transitive modules, styles, and local resources. Keep registry loaders as literal `import()` calls.
2. Advance the numeric version in [app/version.js](app/version.js) once for each release that changes production files. For a rollback, ship the restored files under a higher version. Within an unreleased change, keep refreshing the same version while editing.
3. Keep production text files on LF line endings so local and published bytes match. Edit worker code in [offline/worker-source.js](offline/worker-source.js) and keep it self-contained. Run `node scripts/offline-release.mjs --write` to regenerate the checked-in worker. Its fingerprint changes with the production file hashes or worker code, including when a version bump was missed. Serve the committed files directly. The script runs only during maintenance.
4. Run `node --test` and the relevant [browser checks](tests/README.md). The suite compares the worker to freshly computed metadata and checks references and registered utilities.

Dependency discovery covers the repository's literal ES imports, `new URL(..., import.meta.url)` references, quoted HTML and SVG resource attributes, CSS URLs and imports, and manifest icons. It uses simple source patterns. Computed paths, URLs embedded in arbitrary templates, and new asset-loading conventions require review. Prefer expressing new local resources through an existing literal pattern and extend the check when introducing another pattern.

## Image Converter

Image Converter v0.1 is the first registered utility. It checks image headers before native decode and processes a single decoded image at a time to bound memory use. Result thumbnails use small canvases, which work under the current image CSP. Download links use transient object URLs. See [Image Converter](utilities/image-converter/README.md) for format support and limits.

## PDF Tools

PDF Tools is registered as an independent utility. Its editing worker loads Cantoo pdf-lib 2.11.1 on demand and operates on local file bytes. A separate, lazy PDF.js 6.5.438 display worker renders small canvas previews for visible pages. The default merge leaves image streams intact. Optional image processing is bounded and replaces eligible streams without changing the page drawing operations. Both exact browser distributions are approved runtime dependencies for this utility.

The pinned assets are shared with the experimental harness under `dev/pdf-validation/vendor/`. The production release generator admits only the runtime paths named in the vendor checksum manifest and verifies their upstream hashes. Maintained code references the library entries and specific resource directories. The release scanner expands those directories from the manifest because PDF.js computes CMap, font, and decoder filenames at runtime. Both offline workers use the same MIME and SHA-256 response checks, with distinct scope-specific caches. The production inventory excludes harness pages, fixture code, licenses, and source archives. See the [utility guide](utilities/pdf-tools/README.md) for limits, iPhone acceptance, and the harness retirement plan.

## JSON Viewer

JSON Viewer uses the approved Microsoft jsonc-parser 3.3.1 browser ES module distribution. Its visitor supplies strict validation, positions and traversal in source order. The worker keeps a source-backed model so duplicate keys and numeric lexemes survive parsing. The library formatter and scanner provide whitespace-only formatting and minification. The release generator verifies the pinned browser files against the vendor checksum manifest, follows their local imports, and precaches them with the worker.

A dedicated module worker owns each document. Input edits clear the current output immediately, terminate the previous worker, and debounce the next validation. Only visible tree rows and requested text pages cross back to the UI during browsing. Navigation terminates the worker and releases transient download URLs. JSON content remains in memory until the user copies or downloads it. See [JSON Viewer](utilities/json-viewer/README.md) for user-facing limits and browser measurements.
