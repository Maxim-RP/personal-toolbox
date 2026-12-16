# Personal Toolbox

Personal Toolbox is a planned collection of on-demand utilities for everyday tasks such as image processing, PDF manipulation, personal finance, calculations, and software development. It is designed to run in the browser, keep personal data on the device, and work offline after initial setup. Existing utilities will be usable without accounts or subscriptions.

The long-term goal is for the owner to describe a utility in natural language and receive a tested addition to the toolbox without having to write or debug code.

## Project status

Application Shell v0.1 runs on the Shared Design System v0.1 and includes the utility catalog, hash navigation, theme settings, and a web app manifest. [Image Converter v0.1](utilities/image-converter/README.md) is the first production utility. It converts, resizes, and compresses image batches on the device. Service worker caching and offline readiness are future milestones.

## Local development

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open one of these pages.

| Page | URL |
| --- | --- |
| Application shell | [http://127.0.0.1:8000/](http://127.0.0.1:8000/) |
| Development harness | [http://127.0.0.1:8000/dev/](http://127.0.0.1:8000/dev/) |
| Design System showcase | [http://127.0.0.1:8000/ui/showcase.html](http://127.0.0.1:8000/ui/showcase.html) |

The development harness includes synthetic entries for successful, delayed, and failed utility loads. The shell lives under `app/`, the registry and utility modules under `utilities/`, and PWA icons under `assets/`. Shared UI remains under `ui/`. See [Register a utility](ARCHITECTURE.md#register-a-utility) for the module contract and registry format.

## Documentation

- Start with the [repository instructions](AGENTS.md) before contributing.
- Find the technology constraints, application areas, utility registration, and offline design in [Architecture](ARCHITECTURE.md).
- Find the visual language, component rules, and accessibility guidance in [Design](DESIGN.md).
- Find shared UI imports, classes, tokens, and examples in the [Design System guide](ui/README.md).
- Find the on-device processing, storage, and security requirements in [Security](SECURITY.md).
- Run the unit suite and find the browser and device regression checklists in the [testing guide](tests/README.md).
