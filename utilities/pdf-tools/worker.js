import { exportPDF, inspect, preparePagePreview } from "./edit.js";

self.onmessage = async ({ data }) => {
  try {
    if (data.previewPage !== undefined) {
      const result = await preparePagePreview(data.file, data.previewPage);
      self.postMessage({ result }, [result.buffer]);
      return;
    }
    if (data.file) {
      const { pageCount, features } = await inspect(new Uint8Array(await data.file.arrayBuffer()));
      self.postMessage({ result: { pageCount, features } });
      return;
    }
    const result = await exportPDF(data.files, data.groups, data.settings,
      (completed, total) => self.postMessage({ progress: { completed, total } }));
    self.postMessage({ result }, result.map(({ bytes }) => bytes.buffer));
  } catch (error) {
    self.postMessage({ error: error.message || "This PDF could not be processed." });
  }
};
