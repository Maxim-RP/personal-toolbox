/** Enhance a native file input with an optional drop target. Returns a cleanup function. */
export function bindFileDrop(zone, input, onFiles) {
  const listeners = new AbortController();
  const { signal } = listeners;
  let dragDepth = 0;

  function clearDrag() {
    dragDepth = 0;
    zone.removeAttribute("data-dragging");
  }

  input.addEventListener("change", () => {
    if (!input.matches(":disabled") && input.files.length) {
      onFiles(Array.from(input.files));
    }
  }, { signal });

  zone.addEventListener("dragenter", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    dragDepth += 1;
    zone.toggleAttribute("data-dragging", !input.matches(":disabled"));
  }, { signal });

  zone.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    const enabled = !input.matches(":disabled");
    event.dataTransfer.dropEffect = enabled ? "copy" : "none";
    zone.toggleAttribute("data-dragging", enabled);
  }, { signal });

  zone.addEventListener("dragleave", () => {
    dragDepth -= 1;
    if (dragDepth <= 0) clearDrag();
  }, { signal });

  zone.addEventListener("drop", (event) => {
    clearDrag();
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (!files.length) return;
    event.preventDefault();
    if (!input.matches(":disabled")) onFiles(files);
  }, { signal });

  return () => {
    listeners.abort();
    clearDrag();
  };
}

/** Let a native button open a file input without exposing the browser's filename display. */
export function bindFilePicker(button, zone, input, onFiles) {
  const unbindDrop = bindFileDrop(zone, input, (files) => {
    input.value = "";
    onFiles(files);
  });
  function open() {
    if (!input.matches(":disabled") && !button.matches(':disabled, [aria-disabled="true"]')) input.click();
  }
  button.addEventListener("click", open);
  return () => {
    button.removeEventListener("click", open);
    unbindDrop();
  };
}
