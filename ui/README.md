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
| `.pt-muted`, `.pt-small`, `.pt-measure`, `.pt-visually-hidden` | Secondary text color, smaller text, a readable maximum line length, and visually hidden text that stays available to assistive technology. Use semantic `h1` through `h6` for the shared type scale. |
| `.pt-container`, `.pt-stack`, `.pt-cluster`, `.pt-grid` | Centered container, vertical flow, wrapping row, and responsive columns that stack when space is limited. |
| `.pt-button` | Secondary action by default. Use a native `button` for an action or an `a` with `href` for navigation. |
| `.pt-button--primary`, `.pt-button--text`, `.pt-button--destructive`, `.pt-button--icon` | Add to `.pt-button`. Give icon-only buttons accessible names. Use native `disabled` for unavailable actions. Use `aria-disabled="true"` for a temporarily unavailable action that should retain focus and block activation in its handler. |
| `.pt-field`, `.pt-control`, `.pt-field-error` | Group a visible label, native text or number input or select, and optional hint or error. Connect the message with `aria-describedby` and set `aria-invalid="true"` when invalid. |
| `.pt-options`, `.pt-choice`, `.pt-choice__description`, `.pt-range` | Style a `fieldset` and `legend`, labels wrapping native checkboxes or radios, supporting descriptions, and a labeled native range input. See [Choice controls](#choice-controls) for the group and validation contracts. |
| `.pt-options--inline`, `.pt-choices` | Add `.pt-options--inline` to a fieldset and wrap its labels in `.pt-choices` to make a row that wraps. `.pt-choices` also works as a vertical grouping without the modifier. |
| `.pt-button-group` | Wrap related `.pt-button` actions in a labeled `role="group"` when naming the relationship helps. Each button keeps its own action and tab stop. |
| `.pt-segments`, `.pt-segment` | Inside a labeled fieldset, use `.pt-segments` around `label.pt-button.pt-segment` elements that each contain a native radio and its label. An optional decorative `.pt-icon` can precede the text. |
| `.pt-tabs`, `.pt-tab`, `.pt-tab-panel` | Style an ARIA tab list, native buttons, and their associated panels. Enhance with [bindTabs](#tabs). |
| `.pt-table-scroll`, `.pt-table`, `.pt-table--hover`, `.pt-table__number`, `.pt-table__empty` | Use a focusable, named scroll region around a native table. Add the hover modifier to the table and numeric alignment to the affected headers and cells. Put the empty-state class on a cell spanning all columns. See [Tables](#tables). |
| `.pt-picklist`, `.pt-picklist__trigger`, `.pt-picklist__panel`, `.pt-picklist__options` | Style a native checkbox disclosure and its scrollable option area. Enhance with [bindPicklist](#multi-select-picklists). |
| `.pt-card`, `.pt-utility-card` | Use `.pt-card` on a semantic section or article. Add `.pt-utility-card` on a card that is itself a navigation link. |
| `.pt-back-link` | Add to a `.pt-button.pt-button--text` navigation link with a left chevron and a destination label. |
| `.pt-drop-zone` | Dashed, responsive file selection area with a visible upload button and drag-over feedback. |
| `.pt-file-input` | Style a directly visible native file input when its browser-provided filename display is useful. |
| `.pt-icon-actions` | Keep adjacent icon buttons spaced consistently and allow them to wrap. |
| `.pt-file-list`, `.pt-file-item`, `.pt-file-item__details` | Use a `ul` with `role="list"` so Safari retains list semantics with list markers hidden. Put file names and metadata in the details element. Give remove buttons a file-specific name and move focus to a neighboring action or the picker when removing the focused row. |
| `.pt-status`, `.pt-status--success`, `.pt-status--warning`, `.pt-status--error` | Use visible text to communicate meaning. Add `role="status"` to a persistent element for polite updates, or use `role="alert"` for a genuinely urgent error. Static messages need no live-region role. |
| `.pt-progress` | Label native `progress` and provide visible progress or loading text. Set `value` for determinate progress and omit it when the duration is unknown. Announce milestones and completion. |
| `.pt-empty` | Explain why content is absent and provide a recovery action when applicable. |
| `.pt-dialog` | Use native `dialog` with a visible heading referenced by `aria-labelledby`. Open it with `showModal()`. Give initial focus to a safe control, provide an explicit close action, and allow Escape. A `form method="dialog"` can return the chosen button’s value. When a dialog is reused, reset its `returnValue` before opening. |
| `.pt-privacy` | Use for a factual, utility-specific explanation of how user data is handled. |
| `.pt-icon` | Size a local SVG icon. Use `<svg class="pt-icon" aria-hidden="true"><use href="../ui/icons.svg#file"/></svg>` inside a labeled parent. The sprite includes `toolbox`, `upload`, `file`, `close`, `inbox`, `lock`, `plus`, `arrow-up`, `arrow-down`, `rotate-clockwise`, `chevron-down`, `chevron-left`, `chevron-right`, and `gear`. |

## Choosing a control

| Choose | When to use it |
| --- | --- |
| Checkbox or radio | Use a checkbox for an independent yes/no value. Use radios with a shared name when several visible choices represent one value. A radio group may start unanswered. |
| Checkbox group or multi-select picklist | Use a fieldset of checkboxes when seeing all the options is useful. Use a picklist when the list is longer or should take less vertical space while closed. |
| Radio group or segmented control | Use a radio group for choices with descriptions or longer labels. Use segments for a small set of short, equally prominent choices. Both submit a native radio value. |
| Single-select or multi-select picklist | Use a native select to choose one option from a list. Use a picklist to make several choices in one session. |
| Tabs or segmented control | Use tabs to switch between associated panels in the current view. Use segments to set one value, such as a view preference. |
| Button group or segmented control | Use grouped buttons for related commands such as Previous and Next. Use segments when one selection remains active until another option is chosen. |

## Choice controls

Use `label.pt-choice` around each native checkbox or radio and its visible text. The whole row is clickable. When adding a description inside a label, give the title and description separate IDs and reference them with `aria-labelledby` and `aria-describedby` so the name stays concise. Mark invalid inputs with `aria-invalid="true"` and associate the visible message using `aria-describedby`. A related set uses `fieldset.pt-options` and a visible `legend`. Apply `disabled` to an individual control or the fieldset. Use a shared name and native `required` for a required radio group. For independent checkboxes, native `required` applies to one checkbox.

Set `input.indeterminate` in JavaScript for a mixed checkbox. The property does not change the form value. Use a master checkbox without a name to implement a group-wide action.

```js
import { bindSelectAll } from "../ui/checkbox-group.js";

const selection = bindSelectAll(masterCheckbox, optionCheckboxes);
// After setting option.checked in code or changing disabled options:
selection.refresh();
// When unmounting:
selection.destroy();
```

The binding initializes and refreshes the master from enabled options, including after a native form reset. Master activation updates the enabled options and preserves disabled option values. Listen for bubbling native `change` events on the group to observe either a single option or a master activation. Bulk changes do not emit separate events for each checkbox. Remount to bind a different set of options.

## Tables

Give the table a visible `caption` with a unique ID, use `thead`, `tbody`, and an optional `tfoot`, and give header cells `scope="col"` or `scope="row"`. For a complex header structure use standard `id` and `headers` associations. Wrap the table in `.pt-table-scroll` with `tabindex="0"`, `role="region"`, and `aria-labelledby` pointing to the caption so the scroll region is reachable and identifiable by keyboard. Set `--pt-table-min-width` on a specific table when its data needs a different minimum width.

## Tabs

Use a labeled `role="tablist"` with direct child `button.pt-button.pt-tab` elements. Give each tab a unique `id`, `role="tab"`, and `aria-controls` pointing to its panel. A panel uses `role="tabpanel"`, `id`, and `aria-labelledby` pointing back to its tab. Make a panel with no useful starting focus target reachable with `tabindex="0"`. Mark the initial tab `aria-selected="true"`, use `tabindex="-1"` on the other tabs, and hide inactive panels with `hidden`. Use native `disabled` on disabled tabs.

```js
import { bindTabs } from "../ui/tabs.js";

const unbindTabs = bindTabs(tabList);
// When unmounting:
unbindTabs();
```

Left and Right wrap across enabled tabs. Home and End go to the first and last enabled tabs. Moving focus with these keys activates the local panel immediately. Tab and Shift+Tab follow the normal page order. Binding initializes each list independently and selects the first enabled tab when the declared initial tab is unavailable.

## Multi-select picklists

Use a `fieldset.pt-options` with a visible legend and a `details.pt-picklist`. Name its native `summary.pt-control.pt-picklist__trigger` with `aria-labelledby` pointing to the legend ID and the summary text ID. Put the placeholder string in `data-picklist-summary` on the summary text span. Place the native checkboxes in `.pt-picklist__options` inside `.pt-picklist__panel`. Give options unique values and a common name within the picklist. If a label includes a description, use `data-picklist-label` on its title so the summary can use only the title. Give action buttons `type="button"` and mark them `data-picklist-done`, `data-picklist-clear`, or `data-picklist-all`. Done is required. Clear all and Select all are optional in markup. A picklist with no options can show a short explanation in the options area.

Use a disabled fieldset for a disabled picklist and native `disabled` on unavailable options. Use `data-required` on `details` to require at least one enabled option when any are available. In a required field, mark the legend text as required and add an initially empty `.pt-field-error` in the fieldset outside the disclosure. Give it an ID referenced by `aria-describedby` on the summary and fieldset, and put the error copy in `data-picklist-error`. Live feedback can use `role="status"`. Native constraint validation opens the disclosure when it reports the error. For other validation rules, the utility can associate its own feedback with an optional picklist and set `aria-invalid` on the summary. Mount the picklist after the markup is in its form.

```js
import { bindPicklist } from "../ui/picklist.js";

const picklist = bindPicklist(details);
const currentValues = picklist.getSelectedValues();
picklist.setSelectedValues(["photos", "notes"]);
// When unmounting:
picklist.destroy();
```

Initialize selections with native `checked` attributes. `getSelectedValues()` returns checked values in DOM order. `setSelectedValues(iterable)` replaces the selection, including disabled options when explicitly requested, and leaves the form's reset defaults intact. Listen for the bubbling `pt-picklist-change` event on the disclosure or its ancestor. `event.detail.values` is a snapshot of checked values. The event fires after a changed selection from user input, bulk actions, a programmatic update, or a form reset. Initialization and identical updates emit no event. Native form submission and `FormData` include only checked, enabled, named options. User bulk actions also respect disabled options. Remount after replacing the option markup or changing the fieldset's disabled state.

The panel opens in the page flow and stays open while users select. Done and Escape close it and return focus to the trigger. The trigger can also toggle it closed. Native Tab navigation is available throughout, and long lists scroll inside the option area.

## Icon Button

`createIconButton(icon, label)` from [icon-button.js](icon-button.js) creates a native `button.pt-button.pt-button--icon`. Pass a specific action name such as `Move page 2 up` and bind a click handler. The SVG is decorative and the button's name comes from `aria-label`. Use `.pt-icon-actions` for a row of adjacent icon buttons. `createIcon(icon)` creates a decorative SVG for controls that already have a text label.

Icon buttons use a square touch target of at least 44 CSS pixels, a shared icon size, and a visible border in each theme. Hover emphasizes the border and the pressed state accents the surface. Keep the shared keyboard focus outline visible. Use native `disabled` to block activation and skip the button in the Tab order. The disabled icon, border, and surface use muted theme tokens.

For icon-only navigation, use a real `a.pt-button.pt-button--icon` with an `href` and `aria-label`. The Toolbox gear link uses this pattern to reach Settings.

## Utility cards and back navigation

Use `a.pt-card.pt-utility-card` for the whole utility card. Put a decorative utility icon, the heading with `.pt-utility-card__title`, and a decorative right chevron in `.pt-utility-card__header`. Put a brief `.pt-utility-card__description` below it. Point the link's `aria-labelledby` to the heading and `aria-describedby` to the description. Keep the card as a single Tab stop with its own destination. Use `.pt-grid` to stack cards on narrow screens and lay them out in columns when space permits.

Use `a.pt-button.pt-button--text.pt-back-link` above the utility or detail page heading. Add a decorative `chevron-left` icon before a label that names the return destination, such as **Back to catalog**. Link to that destination directly so the control also works on a deep-linked page. The [File preview example](showcase.html#foundations) demonstrates both patterns.

## File Drop Zone

```html
<div class="pt-drop-zone" id="file-drop">
  <button class="pt-button" id="file-add" type="button" aria-describedby="file-help">
    <svg class="pt-icon" aria-hidden="true"><use href="../ui/icons.svg#upload"/></svg>
    Add documents
  </button>
  <input id="file-input" type="file" accept=".pdf,application/pdf" multiple hidden>
  <p class="pt-small pt-muted" id="file-help">Drop PDF documents here.</p>
</div>
```

```js
import { bindFilePicker } from "../ui/file-drop.js";

const unbind = bindFilePicker(addButton, dropZone, fileInput, (files) => {
  // Validate the files and update the utility's local state.
});
```

The visible button opens the native chooser synchronously in its click handler, including when activated by keyboard. Keep the input hidden and render selected filenames in the utility's list. The binding clears the input value after taking a `File[]` snapshot, so users can add files or choose the same file again. The same callback receives drops, and `data-dragging` provides feedback while files hover over an enabled zone.

Configure the visible label, help, `accept`, and `multiple` for each utility. Validate type, count, size, and content from either source. Disable the native input when selection is unavailable. Disable the button too, or set `aria-disabled="true"` on it to retain focus during busy work. The binding blocks activation in either case. Call `unbind()` when the utility tears down the control.

`bindFileDrop(zone, input, onFiles)` remains available for visible native file inputs. It leaves the picker value and repeated-selection behavior under the caller's control.

Treat file names as untrusted text and render them with `textContent`. Keep files and results on the device. The shared module does not read, upload, or persist the files. There are no custom elements to register.

## Tokens and themes

All public tokens are CSS custom properties with the `--pt-` prefix in [ui.css](ui.css). Components consume semantic values so a change to the shared stylesheet can propagate across utilities.

| Category | Token names after `--pt-` |
| --- | --- |
| Surfaces and text | `background`, `surface`, `surface-subtle`, `text`, `text-muted`, `border`, `control-border`, `control-border-disabled`, `scrim` |
| Accent and feedback | `accent`, `accent-hover`, `accent-subtle`, `on-accent`, `success`, `success-subtle`, `warning`, `warning-subtle`, `error`, `error-hover`, `error-subtle`, `on-error` |
| Typography | `font`, `font-small`, `font-body`, `font-heading`, `font-section`, `font-title`, `weight-medium`, `weight-bold`, `leading`, `leading-heading`, `heading-tracking` |
| Spacing | `space-1` through `space-7`, `gutter` |
| Borders, radii, and elevation | `border-width`, `radius-control`, `radius-surface`, `shadow-dialog` |
| Controls and focus | `control-size`, `choice-size`, `icon-size`, `select-icon`, `select-padding`, `focus-color`, `focus-width`, `focus-offset` |
| Layout and scrolling | `width-content`, `width-reading`, `width-panel`, `width-column`, `table-min-width`, `picklist-max-height` |

Color tokens use CSS `light-dark()` and follow the system scheme by default. For an explicit override set `data-theme="light"` or `data-theme="dark"` on `<html>`. Remove the attribute to follow the system again. The same setting controls the browser’s native inputs through `color-scheme`. The showcase's theme selector applies to the current page and uses no persistent storage. The library targets modern browsers with CSS `light-dark()` support, including Safari and iOS Safari 17.5 or later.

## Accessibility and extension

- The single-select chevron uses a local asset and reserves inline space for the label. Forced-colors mode restores the browser marker and native appearance.
- Keep labels visible, preserve native keyboard behavior, and let the shared focus outline remain visible. Use `role="status"` or a targeted live region for dynamic updates and pair color with clear feedback text.
- Keep the 44 CSS pixel minimum control size where practical, allow labels to wrap, and leave room for the focus outline. Check both themes, forced colors, reduced motion, narrow widths, and enlarged text when adding a pattern. Under reduced motion the indeterminate progress bar has a static track and keeps its loading label.
- Add reusable decisions to the shared tokens and opt-in `pt-` classes. Keep utility-specific styles scoped to the utility. Preserve documented class names, token meanings, and module signatures. Follow [AGENTS.md](../AGENTS.md) for approval before changing shared contracts.
- Add new shared patterns when a concrete reuse case exists. Update this guide and the showcase, then verify the affected states and existing patterns.

## Open the showcase

Run `python3 -m http.server 8000 --bind 127.0.0.1` from the repository root and open [http://127.0.0.1:8000/ui/showcase.html](http://127.0.0.1:8000/ui/showcase.html). A static server provides the origin required by ES module and SVG imports. Use **Add sample file** for a synthetic local file, or use a synthetic fixture to try the native picker and drop area.

## Workspace panels

Load `workspace.css` beside `ui.css`. Place a focusable separator between the two panels inside `.pt-workspace` and give it the `.pt-workspace__divider` class. Supply `role="separator"`, a label, `aria-orientation="vertical"`, `aria-controls` referencing the first panel, `aria-valuemin="30"`, and `aria-valuemax="70"`. Use `bindWorkspace(workspace)` from `workspace.js` and call the returned cleanup function when unmounting.

The divider starts at 50%. Drag it or use Left and Right for two percentage-point steps, Home for 30%, and End for 70%. Below 56rem the panels stack and the divider is hidden. Consumers define panel content, height, and scrolling. See [Workspace in the showcase](showcase.html#workspace).
