import { createScanner, SyntaxKind } from "./vendor/jsonc-parser-3.3.1/lib/esm/main.js";

const tokenStyles = {
  [SyntaxKind.StringLiteral]: "string",
  [SyntaxKind.NumericLiteral]: "number",
  [SyntaxKind.TrueKeyword]: "boolean",
  [SyntaxKind.FalseKeyword]: "boolean",
  [SyntaxKind.NullKeyword]: "null",
};

export function textPages(source) {
  const starts = [{ offset: 0, end: 0, style: undefined }];
  return (page) => {
    const scanner = createScanner(source);
    let { offset, end, style } = starts[page];
    const start = offset;
    const parts = [];
    let plain = "";
    scanner.setPosition(end);
    while (offset < source.length && parts.length < 700 && offset - start < 24_000) {
      if (offset === end) {
        style = tokenStyles[scanner.scan()];
        end = scanner.getTokenOffset() + scanner.getTokenLength();
      }
      let next = Math.min(end, start + 24_000);
      // Keep UTF-16 surrogate pairs together even when splitting a long string.
      if (/[\uDC00-\uDFFF]/.test(source.charAt(next))) next += 1;
      const text = source.slice(offset, next);
      if (style) {
        if (plain) parts.push({ text: plain });
        plain = "";
        parts.push({ text, style });
      } else {
        plain += text;
      }
      offset = next;
    }
    if (plain) parts.push({ text: plain });
    const more = offset < source.length;
    if (more) starts[page + 1] = { offset, end, style };
    return { parts, more, page };
  };
}
