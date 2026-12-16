import { Buffer } from "node:buffer";

// These fixtures contain the container structures needed by the header parser.
// Their pixel payloads are placeholders for inspection tests.
const bytes = (...values) => Buffer.from(values);
const text = (value) => Buffer.from(value, "ascii");
const concat = (...parts) => Buffer.concat(parts);

function uint(value, length = 4) {
  const result = Buffer.alloc(length);
  result.writeUIntBE(value, 0, length);
  return result;
}

export function jpeg({ width = 80, height = 40, multiPicture = false } = {}) {
  const mpf = multiPicture ? concat(bytes(0xff, 0xe2, 0, 6), text("MPF\0")) : bytes();
  return concat(
    bytes(0xff, 0xd8), mpf,
    bytes(0xff, 0xc0, 0, 11, 8), uint(height, 2), uint(width, 2), bytes(1, 1, 0x11, 0),
    bytes(0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0), bytes(1, 0xff, 0xd9),
  );
}

function pngChunk(kind, data = bytes()) {
  return concat(uint(data.length), text(kind), data, uint(0));
}

export function png({ width = 80, height = 40, animated = false } = {}) {
  return concat(
    bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk("IHDR", concat(uint(width), uint(height), bytes(8, 6, 0, 0, 0))),
    animated ? pngChunk("acTL", concat(uint(2), uint(0))) : bytes(),
    pngChunk("IDAT", bytes(0)), pngChunk("IEND"),
  );
}

function littleEndian(value, length) {
  const result = Buffer.alloc(length);
  result.writeUIntLE(value, 0, length);
  return result;
}

function riffChunk(kind, data) {
  return concat(text(kind), littleEndian(data.length, 4), data, Buffer.alloc(data.length % 2));
}

export function webp({ width = 80, height = 40, lossy = false, animated = false } = {}) {
  const pixels = lossy
    ? riffChunk("VP8 ", concat(bytes(0, 0, 0, 0x9d, 0x01, 0x2a), littleEndian(width, 2), littleEndian(height, 2)))
    : riffChunk("VP8L", concat(bytes(0x2f), littleEndian((width - 1) + (height - 1) * 2 ** 14, 4)));
  const animation = animated
    ? riffChunk("VP8X", concat(bytes(2, 0, 0, 0), littleEndian(width - 1, 3), littleEndian(height - 1, 3)))
    : bytes();
  const data = concat(text("WEBP"), animation, pixels);
  return concat(text("RIFF"), littleEndian(data.length, 4), data);
}

export function box(kind, ...parts) {
  const data = concat(...parts);
  return concat(uint(data.length + 8), text(kind), data);
}

// Return the file-type and metadata boxes separately so tests can insert media.
export function heif({
  brand = "heic",
  compatible = ["mif1"],
  extents = [[80, 40]],
  omit,
} = {}) {
  const ftyp = box("ftyp", text(brand), uint(0), ...compatible.map(text));
  const tables = [
    ["pitm", bytes(0, 0, 0, 0, 0, 1)],
    ["iinf", concat(uint(0), uint(1, 2), box("infe", bytes(2, 0, 0, 0, 0, 1, 0, 0), text("hvc1\0")))],
    ["iloc", bytes(0, 0, 0, 0, 0x44, 0, 0, 0)],
  ].filter(([kind]) => kind !== omit).map(([kind, data]) => box(kind, data));
  const sizes = extents.map(([width, height]) => box("ispe", uint(0), uint(width), uint(height)));
  const meta = box("meta", uint(0), ...tables, box("iprp", box("ipco", ...sizes)));
  return [ftyp, meta];
}
