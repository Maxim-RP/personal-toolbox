import { findMatches } from "./document.js";
import { childrenPerPage, maxTreeRows } from "./limits.js";

export function createTree(model) {
  const { nodes, source } = model;
  const opened = new Map();
  let matches = new Map();
  let results = [];
  let active = -1;
  let visibleRows = 1;

  function open(id, page = 0, size = childrenPerPage) {
    const count = nodes[id].children?.length;
    if (!count) return true;
    const length = Math.min(count - page * size, size);
    if (visibleRows + length > maxTreeRows) return false;
    opened.set(id, { page, size, length });
    visibleRows += length;
    return true;
  }

  function close(id) {
    const branch = opened.get(id);
    if (!branch) return;
    opened.delete(id);
    visibleRows -= branch.length;
    for (const child of children(id, branch)) close(child);
  }

  function children(id, { page, size, length }) {
    return nodes[id].children.slice(page * size, page * size + length);
  }

  function collapse() {
    opened.clear();
    visibleRows = 1;
  }

  function expand() {
    collapse();
    const queue = [0];
    let full = true;
    for (const id of queue) {
      if (!nodes[id].children?.length) continue;
      if (!open(id)) {
        full = false;
        continue;
      }
      const branch = opened.get(id);
      queue.push(...children(id, branch));
      if (nodes[id].children.length > branch.length) full = false;
    }
    return full;
  }

  function search(query) {
    matches = findMatches(model, query);
    results = Array.from(matches.keys());
    active = -1;
    return step(1);
  }

  function step(direction) {
    if (!results.length) return undefined;
    active = (active + direction + results.length) % results.length;
    const id = results[active];
    const chain = [];
    for (let node = nodes[id]; node.parent !== undefined; node = nodes[node.parent]) chain.push(node);
    // Keep normal pages for shallow results. Deep results get a single child per ancestor.
    const size = chain.length * childrenPerPage < maxTreeRows ? childrenPerPage : 1;
    collapse();
    for (const { parent, index } of chain.reverse()) open(parent, Math.floor(index / size), size);
    return id;
  }

  function preview(offset, length) {
    const end = offset + Math.min(length, 240);
    return source.slice(offset, end) + (length > 240 ? "…" : "");
  }

  function row(id) {
    const node = nodes[id];
    const branch = opened.get(id);
    return {
      id,
      name: node.property ? preview(node.property.offset, node.property.length) : node.index ?? "$",
      type: node.type,
      duplicate: node.property?.duplicate,
      value: node.children ? undefined : preview(node.offset, node.length),
      count: node.children?.length,
      matches: matches.get(id),
      current: results[active] === id,
      branch: branch && {
        page: branch.page,
        pages: Math.ceil(node.children.length / branch.size),
        start: branch.page * branch.size,
        end: branch.page * branch.size + branch.length,
        rows: children(id, branch).map(row),
      },
    };
  }

  open(0);
  return {
    snapshot: () => ({ root: row(0), matchPosition: active + 1, matchCount: results.length }),
    search,
    step,
    expand,
    collapse,
    toggle(id) {
      if (!opened.has(id)) return open(id);
      close(id);
      return true;
    },
    page(id, direction) {
      const branch = opened.get(id);
      close(id);
      // A last page can be smaller than the preceding page.
      if (open(id, branch.page + direction, branch.size)) return true;
      open(id, branch.page, branch.size);
      return false;
    },
  };
}
