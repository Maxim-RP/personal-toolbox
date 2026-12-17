import { createScanner, format, ParseErrorCode, SyntaxKind, visit } from "./vendor/jsonc-parser-3.3.1/lib/esm/main.js";
import { inputLimitMessage, maxBytes, maxDepth, maxFormattedBytes, maxNodes } from "./limits.js";

export class DocumentError extends Error {
  constructor(message, offset) {
    super(message);
    this.offset = offset;
  }
}

const errors = {
  [ParseErrorCode.InvalidSymbol]: "Unexpected character.",
  [ParseErrorCode.InvalidNumberFormat]: "Invalid number.",
  [ParseErrorCode.PropertyNameExpected]: "Expected a double-quoted property name. Check for a trailing comma.",
  [ParseErrorCode.ValueExpected]: "Expected a JSON value. Check for a trailing comma.",
  [ParseErrorCode.ColonExpected]: "Expected a colon after the property name.",
  [ParseErrorCode.CommaExpected]: "Expected a comma between entries.",
  [ParseErrorCode.CloseBraceExpected]: "Expected a closing brace.",
  [ParseErrorCode.CloseBracketExpected]: "Expected a closing bracket.",
  [ParseErrorCode.EndOfFileExpected]: "Unexpected content after the root value.",
  [ParseErrorCode.InvalidCommentToken]: "JSON does not allow comments.",
  [ParseErrorCode.UnexpectedEndOfString]: "Unterminated string.",
  [ParseErrorCode.UnexpectedEndOfNumber]: "Incomplete number.",
  [ParseErrorCode.InvalidUnicode]: "Invalid Unicode escape.",
  [ParseErrorCode.InvalidEscapeCharacter]: "Invalid string escape.",
  [ParseErrorCode.InvalidCharacter]: "Invalid control character in a string.",
};

export function positionAt(source, offset) {
  let line = 1;
  let start = 0;
  for (let index = 0; index < offset; index += 1) {
    const char = source[index];
    if (char === "\r" && source[index + 1] === "\n") continue;
    if (char === "\r" || char === "\n") {
      line += 1;
      start = index + 1;
    }
  }
  return { line, column: offset - start + 1 };
}

export function byteLength(source) {
  return new TextEncoder().encode(source).length;
}

export function readDocument(source) {
  if (source.length > maxBytes || byteLength(source) > maxBytes) throw new DocumentError(inputLimitMessage);
  const loneSurrogate = source.search(/[\uD800-\uDFFF]/u);
  if (loneSurrogate !== -1) throw new DocumentError("Unpaired Unicode character. Use a JSON Unicode escape to represent it.", loneSurrogate);
  if (/^[ \t\r\n]*$/.test(source)) return { source, nodes: [], duplicates: 0 };

  const nodes = [];
  const parents = [];
  let property;
  let duplicates = 0;
  function add(type, offset, length, decoded) {
    if (nodes.length === maxNodes) throw new DocumentError("This document exceeds the limit of 500,000 values.", offset);
    const parent = parents.at(-1)?.node;
    const id = nodes.length;
    const index = parent?.children.length;
    const node = { id, type, offset, length, decoded, parent: parent?.id, index, property };
    nodes.push(node);
    parent?.children.push(id);
    property = undefined;
    return node;
  }
  function begin(type, offset) {
    // Throw before jsonc-parser recurses into an excessively deep container.
    if (parents.length === maxDepth) throw new DocumentError("This document exceeds the limit of 128 nested containers.", offset);
    const node = add(type, offset, 0);
    node.children = [];
    parents.push({ node, keys: type === "object" ? new Set() : undefined });
  }
  function end(offset, length) {
    const { node } = parents.pop();
    node.length = offset + length - node.offset;
  }

  visit(source, {
    onObjectBegin: (offset) => begin("object", offset),
    onArrayBegin: (offset) => begin("array", offset),
    onObjectEnd: end,
    onArrayEnd: end,
    onObjectProperty(key, offset, length) {
      const { keys } = parents.at(-1);
      const duplicate = keys.has(key);
      if (duplicate) duplicates += 1;
      keys.add(key);
      property = { key, offset, length, duplicate };
    },
    onLiteralValue(value, offset, length) {
      // Only decoded strings are stored. Numeric values always come from the source range.
      const type = value === null ? "null" : typeof value;
      add(type, offset, length, type === "string" ? value : undefined);
    },
    onError(code, offset) {
      throw new DocumentError(errors[code] ?? "Invalid JSON syntax.", offset);
    },
  }, { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false });
  return { source, nodes, duplicates };
}

export function sourceValue({ source, nodes }, id) {
  const { offset, length } = nodes[id];
  return source.slice(offset, offset + length);
}

export function pathFor(nodes, id) {
  const segments = [];
  for (let node = nodes[id]; node.parent !== undefined; node = nodes[node.parent]) {
    const key = node.property?.key;
    if (key === undefined) segments.push(`[${node.index}]`);
    else if (/^[A-Za-z_$][\w$]*$/.test(key)) segments.push(`.${key}`);
    else segments.push(`[${JSON.stringify(key)}]`);
  }
  return "$" + segments.reverse().join("");
}

export function findMatches({ nodes, source }, query) {
  const needle = query.toLowerCase();
  const matches = new Map();
  if (!needle) return matches;
  const includes = (value) => value?.toLowerCase().includes(needle);
  for (const node of nodes) {
    const key = includes(node.property?.key);
    const value = !node.children && (includes(node.decoded) || includes(source.slice(node.offset, node.offset + node.length)));
    if (key || value) matches.set(node.id, { key: Boolean(key), value: Boolean(value) });
  }
  return matches;
}

export function formatSource(source) {
  const edits = format(source, undefined, { insertSpaces: false, tabSize: 2, eol: "\n" });
  // The formatter emits ordered, non-overlapping whitespace edits. Join once for large inputs.
  let start = 0;
  let size = source.length;
  for (const edit of edits) size += edit.content.length - edit.length;
  const limitMessage = "Formatted output exceeds 32 MiB. You can still use the tree, minify or download your JSON.";
  if (size > maxFormattedBytes) throw new DocumentError(limitMessage);
  const parts = [];
  for (const edit of edits) {
    parts.push(source.slice(start, edit.offset), edit.content);
    start = edit.offset + edit.length;
  }
  parts.push(source.slice(start));
  const formatted = parts.join("");
  if (byteLength(formatted) > maxFormattedBytes) {
    throw new DocumentError(limitMessage);
  }
  return formatted;
}

export function minifySource(source) {
  const scanner = createScanner(source, true);
  const parts = [];
  while (scanner.scan() !== SyntaxKind.EOF) {
    const offset = scanner.getTokenOffset();
    parts.push(source.slice(offset, offset + scanner.getTokenLength()));
  }
  return parts.join("");
}

function inspectedMatch(text, query) {
  if (!query) return undefined;
  const folded = text.toLowerCase();
  const start = folded.indexOf(query);
  if (start < 0) return undefined;
  const end = start + query.length;
  if (folded.length === text.length) return { start, end };

  // Case conversion can expand a code point, such as İ. Map the folded hit to the original text.
  let original = 0;
  let lower = 0;
  let first;
  for (const char of text) {
    lower += char.toLowerCase().length;
    if (first === undefined && lower > start) first = original;
    original += char.length;
    if (lower >= end) return { start: first, end: original };
  }
}

export function inspectScalar({ source, nodes }, id, field, query) {
  const node = nodes[id];
  const range = field === "key" ? node?.property : node?.children ? undefined : node;
  if (!range) throw new DocumentError("Select a JSON value or a property name to inspect.");
  const raw = source.slice(range.offset, range.offset + range.length);
  const decoded = field === "key" ? range.key : node.decoded;
  const rawMatch = inspectedMatch(raw, query);
  const decodedMatch = !rawMatch && decoded !== undefined ? inspectedMatch(decoded, query) : undefined;
  const useDecoded = Boolean(decodedMatch);
  const chunkSize = 24_000;
  const lowSurrogate = (text, offset) => /[\uDC00-\uDFFF]/.test(text.charAt(offset));

  return ({ mode = useDecoded ? "decoded" : "source", before, after } = {}) => {
    const text = mode === "decoded" ? decoded : raw;
    const match = mode === "decoded" ? decodedMatch : rawMatch;
    const length = text.length;
    let start;
    let end;
    if (before !== undefined) {
      end = before;
      start = Math.max(0, end - chunkSize);
      if (lowSurrogate(text, start)) start += 1;
    } else {
      start = after ?? Math.max(0, (match?.start ?? 0) - chunkSize / 2);
      if (lowSurrogate(text, start)) start -= 1;
      end = Math.min(length, start + chunkSize);
      if (lowSurrogate(text, end)) end -= 1;
    }
    const matchStart = Math.max(start, match?.start ?? end);
    const matchEnd = Math.min(end, match?.end ?? start);
    return {
      mode,
      alternate: useDecoded,
      text: text.slice(start, end),
      start,
      end,
      length,
      highlight: matchStart < matchEnd ? [matchStart - start, matchEnd - start] : undefined,
    };
  };
}
