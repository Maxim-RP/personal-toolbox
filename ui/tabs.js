/** Enhance a horizontal ARIA tab list with automatic activation and roving focus. */
export function bindTabs(tabList) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const tabs = Array.from(tabList.querySelectorAll(':scope > [role="tab"]'));
  const root = tabList.getRootNode();
  const panels = tabs.map((tab) => root.getElementById(tab.getAttribute("aria-controls")));
  const enabledTabs = () => tabs.filter((tab) => !tab.matches(":disabled"));

  function activate(selected) {
    tabs.forEach((tab, index) => {
      const active = tab === selected;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[index].hidden = !active;
    });
  }

  const available = enabledTabs();
  activate(available.find((tab) => tab.getAttribute("aria-selected") === "true") ?? available[0]);

  tabList.addEventListener("click", (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (enabledTabs().includes(tab)) {
      activate(tab);
      tab.focus();
    }
  }, { signal });

  tabList.addEventListener("keydown", (event) => {
    const available = enabledTabs();
    const index = available.indexOf(event.target);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const forward = getComputedStyle(tabList).direction === "rtl" ? "ArrowLeft" : "ArrowRight";
    let next;
    switch (event.key) {
      case "Home": next = available[0]; break;
      case "End": next = available.at(-1); break;
      case "ArrowLeft":
      case "ArrowRight":
        next = available[(index + (event.key === forward ? 1 : -1) + available.length) % available.length];
        break;
      default: return;
    }
    event.preventDefault();
    activate(next);
    next.focus();
  }, { signal });

  return () => listeners.abort();
}
