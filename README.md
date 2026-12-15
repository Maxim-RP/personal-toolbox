# Personal Toolbox

Personal Toolbox is a planned collection of on-demand utilities for everyday tasks such as image processing, PDF manipulation, personal finance, calculations, and software development. It is designed to run in the browser, keep personal data on the device, and work offline after initial setup. Existing utilities will be usable without accounts or subscriptions.

The long-term goal is for the owner to describe a utility in natural language and receive a tested addition to the toolbox without having to write or debug code.

## Project status

Shared Design System v0.1 provides design tokens, native control styles, file-selection behavior, and a standalone component showcase. The application shell, utility registry, utilities, and offline installation are future milestones.

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the component showcase](http://127.0.0.1:8000/ui/showcase.html).

## Documentation

- Start with the [repository instructions](AGENTS.md) before contributing.
- Find the technology constraints, application areas, utility registration, and offline design in [Architecture](ARCHITECTURE.md).
- Find the visual language, component rules, and accessibility guidance in [Design](DESIGN.md).
- Find shared UI imports, classes, tokens, and examples in the [Design System guide](ui/README.md).
- Find the on-device processing, storage, and security requirements in [Security](SECURITY.md).
