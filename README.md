# Personal Toolbox

Personal Toolbox is a planned collection of on-demand utilities for everyday tasks such as image processing, PDF manipulation, personal finance, calculations, and software development. It is designed to run in the browser, keep personal data on the device, and work offline after initial setup. Existing utilities will be usable without accounts or subscriptions.

The long-term goal is for the owner to describe a utility in natural language and receive a tested addition to the toolbox without having to write or debug code.

## Project status

Personal Toolbox v0.2.4 includes the utility catalog, theme settings, [Image Converter](utilities/image-converter/README.md), [PDF Tools](utilities/pdf-tools/README.md), and [JSON Viewer](utilities/json-viewer/README.md). All three utilities process files on the device and work offline after setup. The files are ready for direct GitHub Pages publishing.

## Install and use offline

Open the app online and check **Settings**. When the offline files have downloaded, reopen or reload the page to finish the first setup. **Ready for offline use** means the current page is using the downloaded release. A browser can clear saved files. Open the app online again and use **Retry offline setup** if needed.

- On an iPhone, open the app in Safari, tap **Share**, then **Add to Home Screen**. Enable **Open as Web App** when Safari offers the switch, then tap **Add**. Launch the Home Screen icon online and check offline readiness from that instance.
- In a supported desktop browser, use the install icon in the address bar or look for **Install Personal Toolbox** or **Install page as app** in the browser menu. Ordinary browser tabs also support offline use.
- When Settings shows **Update available**, finish any conversion and download the results you want to keep. Close all Personal Toolbox tabs and installed app windows, including the showcase, then reopen. The update waits while those pages are open.

## Local development

From the repository root, run `python3 -m http.server 3000 --bind 127.0.0.1` and open one of these pages.

| Page | URL |
| --- | --- |
| Application shell | [http://127.0.0.1:3000/](http://127.0.0.1:3000/) |
| Development harness | [http://127.0.0.1:3000/dev/](http://127.0.0.1:3000/dev/) |
| Design System showcase | [http://127.0.0.1:3000/ui/showcase.html](http://127.0.0.1:3000/ui/showcase.html) |

The development harness includes synthetic entries for successful, delayed, and failed utility loads. The shell lives under `app/`, the registry and utility modules under `utilities/`, and PWA icons under `assets/`. Shared UI remains under `ui/`. See [Register a utility](ARCHITECTURE.md#register-a-utility) for the module contract and registry format.

To test a Pages-style path, serve the repository's parent directory and open `/personal-toolbox/`. Use a separate port or fresh browser profile when you want to work against live files outside an installed release. The published app runs as static files. Node.js is used only for regression checks and [release maintenance](ARCHITECTURE.md#maintain-an-offline-release).

## Publish on GitHub Pages

After reviewing and merging the PWA change, the repository owner can open **Settings → Pages** and select these options.

| Setting | Value |
| --- | --- |
| Source | Deploy from a branch |
| Branch | `main` |
| Directory | `/(root)` |
| Enforce HTTPS | Enabled |

GitHub Pages uses its own publishing infrastructure and requires no custom GitHub Actions workflow. The root `.nojekyll` file keeps direct static publishing. After GitHub reports the site is live, open the project URL and verify Settings, offline startup, and direct Image Converter, PDF Tools, and JSON Viewer links. Read the [hosting security limits](SECURITY.md#deployment-safeguards) before publishing. [Production URL](https://maxim-rp.github.io/personal-toolbox/)

## Documentation

- Start with the [repository instructions](AGENTS.md) before contributing.
- Find the technology constraints, application areas, utility registration, and offline design in [Architecture](ARCHITECTURE.md).
- Find the visual language, component rules, and accessibility guidance in [Design](DESIGN.md).
- Find shared UI imports, classes, tokens, and examples in the [Design System guide](ui/README.md).
- Find the on-device processing, storage, and security requirements in [Security](SECURITY.md).
- Run the unit suite and find the browser and device regression checklists in the [testing guide](tests/README.md).
