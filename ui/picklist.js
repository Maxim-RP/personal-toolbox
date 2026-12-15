/** Enhance a native disclosure containing a fixed set of checkbox options. */
export function bindPicklist(details) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const fieldset = details.closest("fieldset");
  const trigger = details.querySelector(":scope > summary");
  const summary = trigger.querySelector("[data-picklist-summary]");
  const placeholder = summary.dataset.picklistSummary;
  const options = Array.from(details.querySelectorAll('.pt-picklist__options input[type="checkbox"]'));
  const error = fieldset.querySelector("[data-picklist-error]");
  const required = details.hasAttribute("data-required");
  let invalidOption;
  let showValidation = false;

  const selectedOptions = () => options.filter((option) => option.checked);
  const enabledOptions = () => options.filter((option) => !option.matches(":disabled"));
  const values = () => selectedOptions().map((option) => option.value);
  let lastValues = values();

  function render() {
    const selected = selectedOptions();
    const label = selected[0]?.labels[0];
    const name = (label?.querySelector("[data-picklist-label]") ?? label)?.textContent.trim();
    summary.textContent = selected.length ? `${selected.length} selected · ${name ?? selected[0].value}` : placeholder;

    if (!required) return;
    const enabled = enabledOptions();
    invalidOption?.setCustomValidity("");
    invalidOption = enabled.some((option) => option.checked) ? undefined : enabled[0];
    if (invalidOption) invalidOption.setCustomValidity(error.dataset.picklistError);

    const message = showValidation && invalidOption ? error.dataset.picklistError : "";
    if (error.textContent !== message) error.textContent = message;
    if (message) trigger.setAttribute("aria-invalid", "true");
    else trigger.removeAttribute("aria-invalid");
  }

  function selectionChanged() {
    render();
    const next = values();
    if (next.length === lastValues.length && next.every((value, index) => value === lastValues[index])) return;
    lastValues = next;
    details.dispatchEvent(new CustomEvent("pt-picklist-change", { bubbles: true, detail: { values: [...next] } }));
  }

  function close() {
    details.open = false;
    trigger.focus();
  }

  const disabled = fieldset.matches(":disabled");
  if (disabled) {
    details.open = false;
    trigger.tabIndex = -1;
    trigger.setAttribute("aria-disabled", "true");
  }
  trigger.addEventListener("click", (event) => {
    if (fieldset.matches(":disabled")) event.preventDefault();
    else if (details.open) trigger.focus();
  }, { signal });

  details.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !details.open || event.defaultPrevented) return;
    event.preventDefault();
    close();
  }, { signal });

  details.addEventListener("change", (event) => {
    if (options.includes(event.target)) selectionChanged();
  }, { signal });

  for (const [action, checked] of [["clear", false], ["all", true]]) {
    details.querySelector(`[data-picklist-${action}]`)?.addEventListener("click", () => {
      for (const option of enabledOptions()) option.checked = checked;
      selectionChanged();
    }, { signal });
  }
  details.querySelector("[data-picklist-done]").addEventListener("click", close, { signal });

  details.addEventListener("invalid", (event) => {
    if (event.target !== invalidOption) return;
    showValidation = true;
    details.open = true;
    render();
  }, { signal, capture: true });

  options[0]?.form?.addEventListener("reset", (event) => {
    requestAnimationFrame(() => {
      if (signal.aborted || event.defaultPrevented) return;
      showValidation = false;
      selectionChanged();
    });
  }, { signal });

  render();
  return {
    getSelectedValues: values,
    setSelectedValues(selectedValues) {
      const selected = new Set(selectedValues);
      for (const option of options) option.checked = selected.has(option.value);
      selectionChanged();
    },
    destroy() {
      listeners.abort();
      invalidOption?.setCustomValidity("");
      if (disabled) {
        trigger.removeAttribute("aria-disabled");
        trigger.removeAttribute("tabindex");
      }
      if (required) {
        trigger.removeAttribute("aria-invalid");
        error.textContent = "";
      }
    },
  };
}
