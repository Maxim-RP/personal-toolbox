// Register production utilities here. See ARCHITECTURE.md for the entry format.
export const utilities = [
  {
    id: "image-converter",
    name: "Image Converter",
    description: "Convert, resize and compress images on your device.",
    category: "Images",
    icon: "image",
    load: () => import("./image-converter.js"),
  },
];
