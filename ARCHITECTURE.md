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

## Utility registry and navigation

Maintain a single, explicit JavaScript registry. Give each utility a stable ID, an English name, a short description, and a module loader. The App Shell derives the catalog and navigation from the registry and loads a utility when selected. Adding a utility requires its module and a registry entry. The shell should handle unknown IDs and failed loads with a clear message and a way back to the catalog.

Use the URL fragment for utility navigation so bookmarks and browser history work on static hosts without route rewrites. Keep asset and module URLs relative to the application so the same files can be served under a subpath.

## Offline and installation design

Use a web app manifest and a service worker scoped to the application. Serve the app over HTTPS for installation and service worker use, with localhost available for development. Cache versioned application assets, including the files needed to open registered utilities offline. Use the existing cached version while an update is incomplete and indicate offline readiness only once the required files are available.

After the first successful online setup, the catalog and supported utility workflows should open without a network connection. Application asset caches and user data have separate lifecycles. Replacing cached assets must preserve utility data. Follow the storage and cache boundaries in [Security](SECURITY.md).

## Decisions to make during implementation

Choose the first utility, the static host and its header configuration, and the timing of service worker update activation when those decisions are needed. Document significant decisions here with the rationale and any compatibility impact.
