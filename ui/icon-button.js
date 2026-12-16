const sprite = new URL("./icons.svg", import.meta.url);
const svgNamespace = "http://www.w3.org/2000/svg";

export function createIcon(name) {
  const icon = document.createElementNS(svgNamespace, "svg");
  icon.setAttribute("class", "pt-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  const use = document.createElementNS(svgNamespace, "use");
  const reference = new URL(sprite);
  reference.hash = name;
  use.setAttribute("href", reference.href);
  icon.append(use);
  return icon;
}

export function createIconButton(icon, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pt-button pt-button--icon";
  button.setAttribute("aria-label", label);
  button.append(createIcon(icon));
  return button;
}
