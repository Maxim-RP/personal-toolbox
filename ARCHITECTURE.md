# Architecture

Favor browser standards and a small set of moving parts to keep the toolbox portable and easy to maintain.

## Technology requirements

- Use semantic HTML, native CSS with custom properties, and vanilla JavaScript with standard ES modules. Prefer browser APIs. Use native Web Components where a reusable element benefits from a defined lifecycle or encapsulation. Use platform conventions without introducing a custom framework.
- Ship files that a suitable static web host can serve directly, including under a project subpath. The application requires no compilation, build step, backend, or server-side runtime. Existing utilities must remain usable without a subscription. React, Vue, Angular, TypeScript, Tailwind, and other frontend frameworks are outside the stack.
- Support modern iPhone Safari and modern desktop browsers. Check support for optional browser APIs and provide a clear fallback or explain the unavailable capability. Design for PWA installation on supported browsers and for offline use in ordinary browser tabs as well.
- Runtime libraries are exceptions. Document the capability gap and get explicit owner approval before adding one. Pin the approved version, host it with the application, and include its license. Keep development-only testing dependencies separate from shipped files and document why they are needed.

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
| No hash or `#/` | Category groups from the production registry, or an empty catalog |
| `#/utilities/<id>` | A registered utility, with loading and recovery states |
| `#/settings` | Theme preference, app version, and Design System showcase link |

Unknown paths and IDs offer a link back to the catalog. Plain fragment links support direct access and browser history without server-side route rewrites. The shell follows System by default, applies explicit theme choices through the Shared UI `data-theme` contract, and saves only `personal-toolbox.theme` in local storage. With blocked storage, theme changes apply for the life of the page.

All app and manifest paths are relative so the application can be served under a static project subpath. The page CSP permits local scripts, styles, icons, and the manifest. Set frame restrictions in the eventual host's response headers. The manifest provides standalone display and app icons. Service worker registration, offline caching, and installability verification are future milestones.

## Register a utility

Put the independent module in `utilities/<id>.js` and add it to [utilities/registry.js](utilities/registry.js). Use a unique lower-case kebab-case ID, an English name and description, a category, an icon symbol from [ui/icons.svg](ui/icons.svg), and a loader that returns an ES module namespace or a promise for it. Categories and entries appear in registration order. A category appears once it has an entry.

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

## Offline and installation design

Use a web app manifest and a service worker scoped to the application. Serve the app over HTTPS for installation and service worker use, with localhost available for development. Cache versioned application assets, including the files needed to open registered utilities offline. Use the existing cached version while an update is incomplete and indicate offline readiness only once the required files are available.

After the first successful online setup, the catalog and supported utility workflows should open without a network connection. Application asset caches and user data have separate lifecycles. Replacing cached assets must preserve utility data. Follow the storage and cache boundaries in [Security](SECURITY.md).

## Decisions to make during implementation

Image Converter v0.1 is the first registered utility. It checks image headers before native decode and processes a single decoded image at a time to bound memory use. Result thumbnails use small canvases, which work under the current image CSP. Download links use transient object URLs. See [Image Converter](utilities/image-converter/README.md) for format support and limits.

Choose the static host and its header configuration, and the timing of service worker update activation when those decisions are needed. Document significant decisions here with the rationale and any compatibility impact.
