import { appVersion } from "./version.js";

const workerURL = new URL("../sw.js", import.meta.url).href;
const scope = new URL("./", workerURL).href;

function askWorker(worker, message, timeout = 5_000) {
  return new Promise((resolve) => {
    if (!worker || worker.scriptURL !== workerURL) {
      resolve(undefined);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => finish(), timeout);
    function finish(answer) {
      clearTimeout(timer);
      port1.close();
      resolve(answer);
    }
    port1.onmessage = ({ data }) => finish(data);
    try {
      worker.postMessage(message, [port2]);
    } catch {
      port2.close();
      finish();
    }
  });
}

export function startOffline() {
  const status = new EventTarget();
  let workers;
  let registration;
  let state = "preparing";
  let busy = false;
  let revision = 0;
  const observed = new WeakSet();

  function setState(next) {
    if (next === state) return;
    state = next;
    status.dispatchEvent(new Event("change"));
  }

  async function refresh() {
    if (busy || !registration) return;
    const current = ++revision;
    const controller = workers.controller;
    const active = registration.active;
    const waiting = registration.waiting;
    const [activeStatus, waitingStatus] = await Promise.all([
      askWorker(active, "offline-status"),
      askWorker(waiting, "offline-status"),
    ]);
    if (current !== revision) return;
    if (waitingStatus?.complete) {
      setState("update");
    } else if (activeStatus?.complete && activeStatus.version === appVersion) {
      setState(controller === active ? "ready" : "reopen");
    } else if (activeStatus?.complete && controller !== active) {
      setState("reopen");
    } else {
      setState(registration.installing || active?.state === "activating" ? "preparing" : "failed");
    }
  }

  function observeWorkers() {
    for (const worker of [registration.installing, registration.waiting, registration.active]) {
      if (!worker || observed.has(worker)) continue;
      observed.add(worker);
      worker.addEventListener("statechange", observeWorkers);
    }
    void refresh();
  }

  async function setup(retry = false) {
    ++revision;
    busy = true;
    setState("preparing");
    try {
      const existing = await workers.getRegistration(scope);
      const registeredWorker = existing?.installing ?? existing?.waiting ?? existing?.active;
      if (existing?.scope === scope && registeredWorker?.scriptURL === workerURL) {
        if (retry && existing.active) {
          await askWorker(existing.active, "repair-offline", 45_000);
          await existing.update().catch(() => {});
        }
      } else {
        await workers.register(workerURL, { scope, type: "module", updateViaCache: "none" });
      }
      const current = await workers.getRegistration(scope);
      if (current?.scope !== scope) throw new Error("Offline registration was unavailable.");
      if (registration !== current) {
        registration?.removeEventListener("updatefound", observeWorkers);
        registration = current;
        registration.addEventListener("updatefound", observeWorkers);
      }
    } catch {
      setState("failed");
    } finally {
      busy = false;
      if (registration) observeWorkers();
    }
  }

  try {
    workers = navigator.serviceWorker;
    if (!workers || !window.caches) throw new Error("Unavailable browser APIs.");
    workers.addEventListener("controllerchange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void refresh();
    });
    void setup();
  } catch {
    setState("unavailable");
  }

  return {
    get state() { return state; },
    refresh,
    retry: () => setup(true),
    subscribe(listener) {
      status.addEventListener("change", listener);
      return () => status.removeEventListener("change", listener);
    },
  };
}
