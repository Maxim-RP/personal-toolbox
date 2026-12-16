import { createHash } from "node:crypto";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, degrees } from
  "../dev/pdf-validation/vendor/cantoo-pdf-lib-2.11.1/dist/pdf-lib.esm.min.js";
import { inspect } from "../utilities/pdf-tools/edit.js";

export async function makeToolboxPDF(labels, withRaster = false) {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const [index, label] of labels.entries()) {
    const page = document.addPage([250 + index, 400]);
    page.drawText(label, { x: 16, y: 360, font });
    page.drawRectangle({ x: 20, y: 170, width: 140, height: 85, borderWidth: 3 });
    if (index === 1) {
      page.setRotation(degrees(90));
      page.setCropBox(2, 4, 230, 380);
    }
    if (withRaster) {
      const color = new Uint8Array(64 * 64 * 3);
      for (let i = 0; i < color.length; i++) color[i] = (i * 13 + (i >> 5)) % 239;
      const image = document.context.flateStream(color, {
        Type: "XObject", Subtype: "Image", Width: 64, Height: 64, ColorSpace: "DeviceRGB", BitsPerComponent: 8,
      });
      const ref = page.node.newXObject("Scan", document.context.register(image));
      page.node.addContentStream(document.context.register(document.context.flateStream(`q 50 0 0 50 12 20 cm ${ref} Do Q`)));
    }
  }
  return document.save({ useObjectStreams: false });
}

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function describeToolboxPDF(bytes) {
  const { document } = await inspect(bytes);
  const imageHashes = document.context.enumerateIndirectObjects()
    .filter(([, object]) => object instanceof PDFRawStream && String(object.dict.get(PDFName.of("Subtype"))) === "/Image")
    .map(([, object]) => digest(object.getContents())).sort();
  const pages = document.getPages().map((page) => {
    const contents = page.node.Contents();
    const commands = (contents instanceof PDFArray ? contents.asArray() : [contents]).map((stream) =>
      new TextDecoder().decode(decodePDFRawStream(document.context.lookup(stream)).decode())).join("\n");
    const text = Buffer.from(commands.match(/<([0-9A-Fa-f]+)> Tj/)?.[1] ?? "", "hex").toString();
    return { text, commands, rotation: page.getRotation().angle, crop: page.getCropBox(), media: page.getMediaBox() };
  });
  return { imageHashes, pages };
}
