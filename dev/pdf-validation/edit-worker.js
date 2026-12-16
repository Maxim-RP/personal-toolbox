import { inspect, runJob } from "./edit.js";

self.onmessage = async ({ data }) => {
  try {
    if (data.fixture) {
      const { makeFixture } = await import("./fixtures.js");
      const bytes = await makeFixture(data.fixture);
      self.postMessage({ bytes }, [bytes.buffer]);
    } else if (data.inspect) {
      const result = await inspect(data.buffers[0]);
      self.postMessage({ pageCount: result.getPageCount() });
    } else {
      const result = await runJob(data.buffers, data.settings);
      self.postMessage(result, result.outputs.map(({ bytes }) => bytes.buffer));
    }
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
