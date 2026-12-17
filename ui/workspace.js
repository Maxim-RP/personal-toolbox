/** Bind a focusable vertical separator between two resizable panels. */
export function bindWorkspace(workspace) {
  const divider = workspace.querySelector(":scope > [role=separator]");
  const listeners = new AbortController();
  const { signal } = listeners;
  let split = 50;
  let pointer;

  function resize(value) {
    split = Math.max(30, Math.min(70, Math.round(value)));
    workspace.style.setProperty("--pt-workspace-split", split + "%");
    divider.setAttribute("aria-valuenow", split);
    divider.setAttribute("aria-valuetext", `${split}% for the first panel`);
  }

  resize(split);
  divider.addEventListener("keydown", (event) => {
    const values = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 30, End: 70 };
    if (!Object.hasOwn(values, event.key)) return;
    event.preventDefault();
    resize(values[event.key]);
  }, { signal });
  divider.addEventListener("pointerdown", (event) => {
    if (pointer !== undefined || event.button !== 0) return;
    pointer = event.pointerId;
    divider.setPointerCapture(pointer);
  }, { signal });
  divider.addEventListener("pointermove", (event) => {
    if (pointer !== event.pointerId) return;
    const { left, width } = workspace.getBoundingClientRect();
    resize(100 * (event.clientX - left) / width);
  }, { signal });
  divider.addEventListener("lostpointercapture", () => { pointer = undefined; }, { signal });
  return () => listeners.abort();
}
