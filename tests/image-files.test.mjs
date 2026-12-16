import assert from "node:assert/strict";
import { Blob, Buffer, File } from "node:buffer";
import { test } from "node:test";
import { checkDimensions, inspectImage, limits } from "../utilities/image-converter/image-files.js";
import { box, heif, jpeg, png, webp } from "./fixtures.mjs";

const MiB = 1024 ** 2;
const corrupt = /incomplete or corrupt/;
const animated = /animated images and image sequences are unsupported/i;
const dimensions = /64 megapixels or 8,192 pixels per side/;
const badSize = /50 MiB per-image limit/;

function inspect(...parts) {
  // A conflicting extension and MIME make signature detection observable.
  const file = new File(parts, "placeholder.gif", { type: "image/gif" });
  return inspectImage(file, new AbortController().signal);
}

test("image inspection detects JPEG, PNG and both WebP encodings by bytes", async () => {
  const images = [
    [jpeg(), { name: "JPEG", type: "image/jpeg", end: jpeg().length }],
    [png(), { name: "PNG", type: "image/png" }],
    [webp(), { name: "WebP", type: "image/webp" }],
    [webp({ lossy: true }), { name: "WebP", type: "image/webp" }],
  ];
  for (const [image, expected] of images) {
    assert.deepEqual(await inspect(image), expected);
  }
});

test("unsupported inputs report format errors", async () => {
  await assert.rejects(inspect("GIF89a"), /GIF input is unsupported/);
  await assert.rejects(inspect("<svg/>"), /Unsupported image format/);
  await assert.rejects(inspect(...heif({ brand: "avif" })), /AVIF input is unsupported/);
  await assert.rejects(inspect(...heif({ brand: "isom", compatible: [] })), /This container is unsupported/);
});

test("animated PNG and animated WebP are rejected", async () => {
  await assert.rejects(inspect(png({ animated: true })), animated);
  await assert.rejects(inspect(webp({ animated: true })), animated);
});

test("JPEG inspection accepts MPF and identifies only the primary codestream", async () => {
  const primary = jpeg({ multiPicture: true });
  const auxiliary = jpeg({ width: 10, height: 5 });
  assert.equal((await inspect(primary)).end, primary.length);
  assert.equal((await inspect(primary, auxiliary)).end, primary.length);
  await assert.rejects(inspect(primary.subarray(0, -2), auxiliary), corrupt);
  await assert.rejects(inspect(primary.subarray(0, -2), auxiliary.subarray(0, 1), auxiliary), corrupt);
});

test("JPEG inspection follows progressive scans and skips EOI bytes in metadata", async () => {
  const image = jpeg();
  image[3] = 0xc2;
  const secondScan = image.subarray(15, -2);
  const metadata = Buffer.from([0xff, 0xe2, 0, 4, 0xff, 0xd9]);
  const scanData = Buffer.from([0xff, 0x00, 0xd9, 0xff, 0xd0, 1]);
  const progressive = Buffer.concat([image.subarray(0, -2), scanData, metadata, secondScan, image.subarray(-2)]);
  assert.equal((await inspect(progressive)).end, progressive.length);
  await assert.rejects(inspect(progressive.subarray(0, -2)), corrupt);
  image[3] = 0xc3;
  await assert.rejects(inspect(image), /specialized JPEG encoding is unsupported/);
});

test("empty, truncated or incomplete inputs report corruption", async () => {
  const missingPngEnd = png().subarray(0, -12);
  for (const image of [jpeg().subarray(0, -2), missingPngEnd, webp().subarray(0, -1)]) {
    await assert.rejects(inspect(image), corrupt);
  }
  await assert.rejects(inspect(), corrupt);
});

test("published selection, file, pixel, dimension and result limits", () => {
  assert.deepEqual(limits, {
    files: 12,
    fileBytes: 50 * MiB,
    batchBytes: 100 * MiB,
    resultBytes: 64 * MiB,
    side: 8192,
    pixels: 64_000_000,
  });
});

test("dimension validation enforces the pixel and side boundaries", () => {
  assert.doesNotThrow(() => checkDimensions(8000, 8000));
  assert.doesNotThrow(() => checkDimensions(8192, 1));
  assert.doesNotThrow(() => checkDimensions(1, 8192));
  assert.throws(() => checkDimensions(8000, 8001), dimensions);
  assert.throws(() => checkDimensions(8193, 1), dimensions);
  assert.throws(() => checkDimensions(1, 8193), dimensions);
  assert.throws(() => checkDimensions(0, 12), corrupt);
  assert.throws(() => checkDimensions(12, 0), corrupt);
});

test("each raster parser applies the limits to its encoded dimensions", async () => {
  for (const fixture of [jpeg, png, webp]) {
    assert.ok(await inspect(fixture({ width: 8000, height: 8000 })));
    await assert.rejects(inspect(fixture({ width: 8000, height: 8001 })), dimensions);
    await assert.rejects(inspect(fixture({ width: 8193, height: 1 })), dimensions);
  }
  await assert.rejects(inspect(jpeg({ width: 0, multiPicture: true }), jpeg()), corrupt);
  await assert.rejects(inspect(jpeg({ height: 0 })), corrupt);
  await assert.rejects(inspect(jpeg({ width: 8193, multiPicture: true }), jpeg()), dimensions);
});

function heifWithSize(size) {
  const [ftyp, meta] = heif();
  // A box with length zero extends to EOF. Reuse an immutable Blob part to
  // exercise exact file sizes without creating a matching JS byte buffer.
  const mediaHeader = Buffer.from([0, 0, 0, 0, 0x6d, 0x64, 0x61, 0x74]);
  const paddingSize = size - ftyp.length - meta.length - mediaHeader.length;
  const block = new Blob([new Uint8Array(MiB)]);
  const padding = Array(Math.floor(paddingSize / MiB)).fill(block);
  return new File([ftyp, meta, mediaHeader, ...padding, block.slice(0, paddingSize % MiB)], "padded.heic");
}

test("inspection accepts 50 MiB and rejects one byte more before reading", async (t) => {
  const signal = new AbortController().signal;
  const atLimit = heifWithSize(50 * MiB);
  assert.equal(atLimit.size, 50 * MiB);
  assert.equal((await inspectImage(atLimit, signal)).type, "image/heic");

  const overLimit = heifWithSize(50 * MiB + 1);
  assert.equal(overLimit.size, 50 * MiB + 1);
  const slice = t.mock.method(overLimit, "slice");
  const wholeFile = t.mock.method(overLimit, "arrayBuffer");
  await assert.rejects(inspectImage(overLimit, signal), badSize);
  assert.equal(slice.mock.callCount(), 0);
  assert.equal(wholeFile.mock.callCount(), 0);
});

test("HEIF metadata distinguishes generic and HEVC-family still images", async () => {
  const generic = { name: "HEIC/HEIF", type: "image/heif" };
  const hevc = { name: "HEIC/HEIF", type: "image/heic" };
  assert.deepEqual(await inspect(...heif({ brand: "mif1", compatible: [] })), generic);
  assert.deepEqual(await inspect(...heif({ brand: "mif1", compatible: ["heix"] })), hevc);
  assert.deepEqual(await inspect(...heif()), hevc);
});

test("HEIF validates the composed image, tile and auxiliary extents", async () => {
  const extents = [[8064, 6048], [512, 512], [256, 192]];
  assert.equal((await inspect(...heif({ extents }))).type, "image/heic");
  assert.equal((await inspect(...heif({ extents: [[8000, 8000], [512, 512]] }))).type, "image/heic");
  await assert.rejects(inspect(...heif({ extents: [[8000, 8001], [512, 512]] })), dimensions);
  await assert.rejects(inspect(...heif({ extents: [...extents, [8193, 64]] })), dimensions);
});

test("HEIF rejects sequence brands and movie tracks", async () => {
  await assert.rejects(inspect(...heif({ brand: "msf1" })), animated);
  await assert.rejects(inspect(...heif({ compatible: ["hevc"] })), animated);
  await assert.rejects(inspect(...heif(), box("moov")), animated);
});

test("HEIF rejects missing item tables, extents and truncated boxes", async () => {
  for (const omit of ["pitm", "iinf", "iloc"]) {
    await assert.rejects(inspect(...heif({ omit })), corrupt);
  }
  await assert.rejects(inspect(...heif({ extents: [] })), corrupt);
  const [ftyp, meta] = heif();
  await assert.rejects(inspect(ftyp.subarray(0, 8)), corrupt);
  await assert.rejects(inspect(ftyp, meta.subarray(0, -1)), corrupt);
});

test("HEIF inspection skips a media payload before the metadata", async (t) => {
  const [ftyp, meta] = heif();
  const media = box("mdat", Buffer.alloc(2 * MiB));
  const file = new File([ftyp, media, meta], "padded.heic");
  const wholeFile = t.mock.method(file, "arrayBuffer");
  const slices = t.mock.method(file, "slice");
  assert.equal((await inspectImage(file, new AbortController().signal)).type, "image/heic");
  assert.equal(wholeFile.mock.callCount(), 0);
  const ranges = slices.mock.calls.map(({ arguments: args }) => args);
  assert.ok(ranges.some(([start]) => start >= ftyp.length + media.length));
  assert.ok(ranges.every(([start, end]) => end - start <= 64 * 1024));
});
