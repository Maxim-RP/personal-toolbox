/** Keep an optional select-all checkbox in sync with a fixed set of native checkboxes. */
export function bindSelectAll(master, checkboxes) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const options = Array.from(checkboxes);
  const enabledOptions = () => options.filter((option) => !option.matches(":disabled"));

  function refresh() {
    const enabled = enabledOptions();
    const checked = enabled.filter((option) => option.checked).length;
    master.checked = checked > 0 && checked === enabled.length;
    master.indeterminate = checked > 0 && checked < enabled.length;
  }

  master.addEventListener("change", () => {
    for (const option of enabledOptions()) option.checked = master.checked;
    refresh();
  }, { signal });

  for (const option of options) option.addEventListener("change", refresh, { signal });
  master.form?.addEventListener("reset", () => {
    requestAnimationFrame(() => { if (!signal.aborted) refresh(); });
  }, { signal });

  refresh();
  return { refresh, destroy: () => listeners.abort() };
}
