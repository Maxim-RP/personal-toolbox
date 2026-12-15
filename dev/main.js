import { startShell } from "../app/shell.js";

startShell([
  {
    id: "lifecycle",
    name: "Lifecycle example",
    description: "Mount a counter and release its event listener when leaving the utility.",
    category: "Examples",
    icon: "toolbox",
    load: () => import("./example.js"),
  },
  {
    id: "delayed",
    name: "Delayed example",
    description: "Inspect the loading message or navigate away before the module resolves.",
    category: "Examples",
    icon: "file",
    async load() {
      await new Promise((resolve) => setTimeout(resolve, 750));
      return import("./example.js");
    },
  },
  {
    id: "unavailable",
    name: "Load failure example",
    description: "Inspect the recovery view for a failed module load.",
    category: "Error handling",
    icon: "inbox",
    async load() { throw new Error("Intentional development fixture failure."); },
  },
]);
