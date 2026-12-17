import { createIcon } from "../../ui/icon-button.js";

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function control(text, className, action, id, label) {
  const button = element("button", text, className);
  button.type = "button";
  button.dataset.action = action;
  button.dataset.branchId = id;
  button.dataset.treeFocus = `${action}-${id}`;
  if (label) button.setAttribute("aria-label", label);
  return button;
}

function branchPages(id, name, branch, count) {
  const item = element("li", undefined, "json-branch-pages");
  const previous = control("‹", "pt-button", "page", id, `Previous children of ${name}`);
  const next = control("›", "pt-button", "page", id, `Next children of ${name}`);
  previous.dataset.direction = "-1";
  next.dataset.direction = "1";
  previous.dataset.branchVersion = branch.version;
  next.dataset.branchVersion = branch.version;
  previous.dataset.treeFocus += "-previous";
  next.dataset.treeFocus += "-next";
  previous.disabled = branch.page === 0;
  next.disabled = branch.page + 1 >= branch.pages;
  const range = element("span", `${branch.start + 1}–${branch.end} of ${count}`, "pt-small pt-muted");
  item.append(previous, range, next);
  return item;
}

function treeItem(row, selected) {
  const { id, name, type, value, count, branch, matches } = row;
  const item = element("li", undefined, "json-tree-item");
  item.setAttribute("role", "listitem");
  const line = element("div", undefined, "json-tree-line");
  if (row.current) line.dataset.current = "";
  if (count) {
    const toggle = control(undefined, "json-disclosure", "toggle", id, `${branch ? "Collapse" : "Expand"} ${name}`);
    toggle.setAttribute("aria-expanded", String(Boolean(branch)));
    toggle.setAttribute("aria-controls", `json-children-${id}`);
    toggle.append(createIcon(branch ? "chevron-down" : "chevron-right"));
    line.append(toggle);
  }

  const select = control(undefined, "json-node", "select", id);
  select.dataset.select = id;
  select.dataset.name = name;
  if (count === undefined) select.dataset.scalar = "";
  if (row.keyTruncated || row.hiddenKeyMatch) select.dataset.inspectKey = "";
  select.setAttribute("aria-pressed", String(selected === id));
  if (row.hiddenKeyMatch) select.append(element("span", "Match in full key", "json-hidden-match"));
  if (row.hiddenValueMatch) select.append(element("span", "Match in full value", "json-hidden-match"));
  const key = element(matches?.key ? "mark" : "span", name, "json-key");
  select.append(key, document.createTextNode(": "));
  if (count === undefined) {
    select.append(element(matches?.value ? "mark" : "span", value, `json-token--${type}`));
  } else {
    select.append(element("span", type === "array" ? "[]" : "{}", "json-container-type"));
    const unit = type === "array" ? "item" : "property";
    select.append(element("span", ` ${count} ${count === 1 ? unit : type === "array" ? "items" : "properties"}`, "pt-muted"));
  }
  if (row.duplicate) select.append(element("span", "Duplicate key", "json-duplicate"));
  line.append(select);
  item.append(line);

  if (count) {
    const list = element("ul", undefined, "json-tree-list json-children");
    list.id = `json-children-${id}`;
    list.setAttribute("role", "list");
    list.hidden = !branch;
    if (branch) {
      if (branch.pages > 1) list.append(branchPages(id, name, branch, count));
      for (const child of branch.rows) list.append(treeItem(child, selected));
    }
    item.append(list);
  }
  return item;
}

export function renderTree(container, root, selected) {
  const list = element("ul", undefined, "json-tree-list");
  list.setAttribute("role", "list");
  list.append(treeItem(root, selected));
  container.replaceChildren(list);
}
