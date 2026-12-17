import { findMatches } from "./document.js";
import { childrenPerPage, maxTreeRows } from "./limits.js";

export function createTree(model) {
  const { nodes, source } = model;
  const opened = new Map();
  let matches = new Map();
  let results = [];
  let active = -1;
  let visibleRows = 1;
  let branchVersion = 0;
  let query = "";

  function open(id, page = 0, size = childrenPerPage) {
    const count = nodes[id]?.children?.length;
    if (!count || !Number.isInteger(page) || page < 0 || page >= Math.ceil(count / size)) return false;
    const length = Math.min(count - page * size, size);
    if (visibleRows + length > maxTreeRows) return false;
    opened.set(id, { page, size, length, version: ++branchVersion });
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

  function descendants(id) {
    const branch = opened.get(id);
    if (!branch) return 0;
    return branch.length + children(id, branch).reduce((total, child) => total + descendants(child), 0);
  }

  function isVisible(id) {
    const node = nodes[id];
    if (!node) return false;
    if (id === 0) return true;
    const parent = opened.get(node.parent);
    return Boolean(parent && Math.floor(node.index / parent.size) === parent.page);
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

  function search(value) {
    query = value.toLowerCase();
    matches = findMatches(model, value);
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
    let end = offset + Math.min(length, 240);
    if (/[\uDC00-\uDFFF]/.test(source.charAt(end))) end -= 1;
    return source.slice(offset, end);
  }

  function row(id) {
    const node = nodes[id];
    const branch = opened.get(id);
    const key = node.property && preview(node.property.offset, node.property.length);
    const value = node.children ? undefined : preview(node.offset, node.length);
    const match = matches.get(id);
    const keyMatch = match?.key && key.toLowerCase().includes(query);
    const valueMatch = match?.value && value.toLowerCase().includes(query);
    const keyTruncated = key !== undefined && key.length < node.property.length;
    return {
      id,
      name: node.property ? key + (keyTruncated ? "…" : "") : node.index ?? "$",
      keyTruncated,
      type: node.type,
      duplicate: node.property?.duplicate,
      value: value !== undefined && value.length < node.length ? value + "…" : value,
      count: node.children?.length,
      matches: { key: keyMatch, value: valueMatch },
      hiddenKeyMatch: match?.key && !keyMatch,
      hiddenValueMatch: match?.value && !valueMatch,
      current: results[active] === id,
      branch: branch && {
        page: branch.page,
        version: branch.version,
        pages: Math.ceil(node.children.length / branch.size),
        start: branch.page * branch.size,
        end: branch.page * branch.size + branch.length,
        rows: children(id, branch).map(row),
      },
    };
  }

  if (nodes[0].children?.length) open(0);
  return {
    query: () => query,
    snapshot: () => ({ root: row(0), matchPosition: active + 1, matchCount: results.length }),
    search,
    step,
    expand,
    collapse,
    toggle(id) {
      if (!isVisible(id) || !nodes[id].children?.length) return true;
      if (!opened.has(id)) return open(id);
      close(id);
      return true;
    },
    page(request) {
      const { id, direction, version } = request ?? {};
      const branch = opened.get(id);
      // A click belongs to the branch view that produced it, even after a close and reopen.
      if (!branch || branch.version !== version || (direction !== -1 && direction !== 1)) return true;
      const page = branch.page + direction;
      const count = nodes[id].children.length;
      const { size } = branch;
      if (page < 0 || page >= Math.ceil(count / size)) return true;
      const length = Math.min(size, count - page * size);
      if (visibleRows - descendants(id) + length > maxTreeRows) return false;
      close(id);
      return open(id, page, size);
    },
  };
}
