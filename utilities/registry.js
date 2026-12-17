// Register production utilities here. See ARCHITECTURE.md for the entry format.
export const utilities = [
  {
    id: "image-converter",
    name: "Image Converter",
    description: "Convert, resize and compress images.",
    category: "Images",
    icon: "image",
    load: () => import("./image-converter.js"),
  },
  {
    id: "pdf-tools",
    name: "PDF Tools",
    description: "Merge, arrange and compress PDFs.",
    category: "Documents",
    icon: "file",
    load: () => import("./pdf-tools.js"),
  },
  {
    id: "json-viewer",
    name: "JSON Viewer",
    description: "Validate, format and explore JSON payloads.",
    category: "Developer tools",
    icon: "file",
    layout: "workspace",
    load: () => import("./json-viewer.js"),
  },
];
