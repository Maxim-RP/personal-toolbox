import { byteLength, DocumentError, formatSource, inspectScalar, minifySource, pathFor, positionAt, readDocument, sourceValue } from "./document.js";
import { maxBytes } from "./limits.js";
import { textPages } from "./text-pages.js";
import { createTree } from "./tree.js";

let model;
let tree;
let formatted;
let pages;
let inspection;

function parse(source) {
  model = readDocument(source);
  const { nodes, duplicates } = model;
  if (!nodes.length) return { empty: true };
  tree = createTree(model);
  return { count: nodes.length, duplicates, tree: tree.snapshot() };
}

function formattedSource() {
  formatted ??= formatSource(model.source);
  return formatted;
}

function run(action, data) {
  switch (action) {
    case "parse": return parse(data);
    case "text":
      pages ??= textPages(formattedSource());
      return pages(data);
    case "format": {
      const text = formattedSource();
      if (byteLength(text) > maxBytes) throw new DocumentError("Formatting would increase the input beyond 10 MiB. Open Text to view it formatted.");
      return text;
    }
    case "minify": return minifySource(model.source);
    case "value": return sourceValue(model, data);
    case "path": return pathFor(model.nodes, data);
    case "inspect":
      inspection = inspectScalar(model, data.id, data.field, tree.query());
      return inspection();
    case "inspect-page": return inspection(data);
    case "search": return { reveal: tree.search(data), ...tree.snapshot() };
    case "match": return { reveal: tree.step(data), ...tree.snapshot() };
    case "collapse":
      tree.collapse();
      return tree.snapshot();
    case "expand":
      return { limited: !tree.expand(), ...tree.snapshot() };
    case "toggle":
      return { limited: !tree.toggle(data), ...tree.snapshot() };
    case "page":
      return { limited: !tree.page(data), ...tree.snapshot() };
    default: throw new Error("Unknown JSON Viewer operation.");
  }
}

self.onmessage = ({ data: { id, action, data } }) => {
  try {
    self.postMessage({ id, result: run(action, data) });
  } catch (error) {
    const position = error instanceof DocumentError && error.offset !== undefined ? positionAt(data, error.offset) : undefined;
    self.postMessage({ id, error: {
      message: error instanceof DocumentError ? error.message : "The JSON operation could not finish. Try a smaller document.",
      position,
    } });
  }
};
