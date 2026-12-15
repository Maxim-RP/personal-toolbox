# Shared UI v0.1

Load `ui.css` on the utility page. Resolve the URL relative to that page so it works when Personal Toolbox is served under a project subpath. The stylesheet includes design tokens, base document typography, and opt-in component classes. The markup in [showcase.html](showcase.html) demonstrates these patterns.

```html
<!-- Example for a utility page one directory below the repository root -->
<link rel="stylesheet" href="../ui/ui.css">

<main class="pt-container pt-stack">
  <h1>Sample utility</h1>
  <div class="pt-field">
    <label for="title">Title</label>
    <input class="pt-control" id="title" type="text">
  </div>
  <div class="pt-cluster">
    <button class="pt-button pt-button--primary" type="button">Create preview</button>
  </div>
  <p class="pt-status" role="status"></p>
</main>
```

## Classes and patterns

| Classes | Markup and behavior |
| --- | --- |
| `.pt-muted`, `.pt-small`, `.pt-measure` | Secondary text color, smaller text, and a readable maximum line length. Use semantic `h1` through `h6` for the shared type scale. |
| `.pt-container`, `.pt-stack`, `.pt-cluster`, `.pt-grid` | Centered container, vertical flow, wrapping row, and responsive columns that stack when space is limited. |
| `.pt-button` | Secondary action by default. Use a native `button` for an action or an `a` with `href` for navigation. |
| `.pt-button--primary`, `.pt-button--text`, `.pt-button--destructive`, `.pt-button--icon` | Add to `.pt-button`. Give icon-only buttons accessible names. Use native `disabled` for unavailable actions. Use `aria-disabled="true"` for a temporarily unavailable action that should retain focus and block activation in its handler. |
| `.pt-field`, `.pt-control`, `.pt-field-error` | Group a visible label, native text or number input or select, and optional hint or error. Connect the message with `aria-describedby` and set `aria-invalid="true"` when invalid. |
| `.pt-options`, `.pt-choice`, `.pt-range` | Style a `fieldset` and `legend`, labels wrapping native checkboxes or radios, and a labeled native range input. Radios in a group share a `name`. |
| `.pt-card`, `.pt-utility-card` | Use on a semantic section or article with a heading. Add `.pt-card` and `.pt-utility-card` together for utility entries with a description and a final `.pt-cluster` for actions. |
| `.pt-drop-zone`, `.pt-file-input` | Place a visibly labeled native file input in a drop area. Load the optional module below to add drag and drop. |
| `.pt-file-list`, `.pt-file-item`, `.pt-file-item__details` | Use a `ul` with `role="list"` so Safari retains list semantics with list markers hidden. Put file names and metadata in the details element. Give remove buttons a file-specific name and move focus to a neighboring action or the picker when removing the focused row. |
| `.pt-status`, `.pt-status--success`, `.pt-status--warning`, `.pt-status--error` | Use visible text to communicate meaning. Add `role="status"` to a persistent element for polite updates, or use `role="alert"` for a genuinely urgent error. Static messages need no live-region role. |
| `.pt-progress` | Label native `progress` and provide visible progress or loading text. Set `value` for determinate progress and omit it when the duration is unknown. Announce milestones and completion. |
| `.pt-empty` | Explain why content is absent and provide a recovery action when applicable. |
| `.pt-dialog` | Use native `dialog` with a visible heading referenced by `aria-labelledby`. Open it with `showModal()`. Give initial focus to a safe control, provide an explicit close action, and allow Escape. A `form method="dialog"` can return the chosen button’s value. When a dialog is reused, reset its `returnValue` before opening. |
| `.pt-privacy` | Use for a factual, utility-specific explanation of how user data is handled. |
| `.pt-icon` | Size a local SVG icon. Use `<svg class="pt-icon" aria-hidden="true"><use href="../ui/icons.svg#file"/></svg>` inside a labeled parent. The sprite has `toolbox`, `upload`, `file`, `close`, `inbox`, and `lock` symbols. |

## File selection API

```js
import { bindFileDrop } from "../ui/file-drop.js";

const unbind = bindFileDrop(dropZone, fileInput, (files) => {
  // Validate the files and update the utility's local state.
});
```

`bindFileDrop(zone, input, onFiles)` accepts a drop target, a native `input[type="file"]`, and a callback that receives a nonempty `File[]` from either the picker or the drop target. It sets `data-dragging` on the zone while an enabled file target is active. The native picker stays visible and operable without the module. For a picker-only experience, listen for `change` on the input directly.

The input controls picker options such as `accept` and `multiple`. The utility must validate type, count, size, and content for both sources. Drops are passed through as received so the utility can explain unsupported files or counts. Dropping does not update `input.files`. Use the callback for processing and any file list. If the same file can be selected again, clear `input.value` after accepting or removing it. Call the returned `unbind()` if the utility tears down or remounts this UI.

Treat file names as untrusted text and render them with `textContent`. Keep files and results on the device. The shared module does not read, upload, or persist the files. There are no custom elements to register.

## Tokens and themes

All public tokens are CSS custom properties with the `--pt-` prefix in [ui.css](ui.css). Components consume semantic values so a change to the shared stylesheet can propagate across utilities.

| Category | Token names after `--pt-` |
| --- | --- |
| Surfaces and text | `background`, `surface`, `surface-subtle`, `text`, `text-muted`, `border`, `control-border`, `scrim` |
| Accent and feedback | `accent`, `accent-hover`, `accent-subtle`, `on-accent`, `success`, `success-subtle`, `warning`, `warning-subtle`, `error`, `error-hover`, `error-subtle`, `on-error` |
| Typography | `font`, `font-small`, `font-body`, `font-heading`, `font-section`, `font-title`, `weight-medium`, `weight-bold`, `leading`, `leading-heading`, `heading-tracking` |
| Spacing | `space-1` through `space-7`, `gutter` |
| Borders, radii, and elevation | `border-width`, `radius-control`, `radius-surface`, `shadow-dialog` |
| Controls and focus | `control-size`, `choice-size`, `icon-size`, `focus-color`, `focus-width`, `focus-offset` |
| Layout widths | `width-content`, `width-reading`, `width-panel`, `width-column` |

Color tokens use CSS `light-dark()` and follow the system scheme by default. For an explicit override set `data-theme="light"` or `data-theme="dark"` on `<html>`. Remove the attribute to follow the system again. The same setting controls the browser’s native inputs through `color-scheme`. The showcase's theme selector applies to the current page and uses no persistent storage. The library targets modern browsers with CSS `light-dark()` support, including Safari and iOS Safari 17.5 or later.

## Accessibility and extension

- Keep labels visible, preserve native keyboard behavior, and let the shared focus outline remain visible. Use `role="status"` or a targeted live region for dynamic updates and pair color with clear feedback text.
- Keep the 44 CSS pixel minimum control size where practical, allow labels to wrap, and leave room for the focus outline. Check both themes, forced colors, reduced motion, narrow widths, and enlarged text when adding a pattern. Under reduced motion the indeterminate progress bar has a static track and keeps its loading label.
- Add reusable decisions to the shared tokens and opt-in `pt-` classes. Keep utility-specific styles scoped to the utility. Preserve documented class names, token meanings, and module signatures. Follow [AGENTS.md](../AGENTS.md) for approval before changing shared contracts.
- Add new shared patterns when a concrete reuse case exists. Update this guide and the showcase, then verify the affected states and existing patterns.

## Open the showcase

Run `python3 -m http.server 8000 --bind 127.0.0.1` from the repository root and open [http://127.0.0.1:8000/ui/showcase.html](http://127.0.0.1:8000/ui/showcase.html). A static server provides the origin required by ES module and SVG imports. Use **Add sample file** for a synthetic local file, or use a synthetic fixture to try the native picker and drop area.
