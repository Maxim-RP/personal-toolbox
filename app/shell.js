import { createIcon } from "../ui/icon-button.js";
import { readRoute, utilityHref } from "./router.js";
import { createSettings } from "./settings.js";
import { appVersion } from "./version.js";

const appName = "Toolbox";
const showcase = new URL("../ui/showcase.html", import.meta.url);

function element(tag, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function actionLink(text, href, classes = "pt-button") {
  const link = element("a", text);
  link.href = href;
  link.className = classes;
  return link;
}

function catalogView(utilities) {
  if (!utilities.length) {
    const empty = element("section");
    empty.className = "pt-empty shell-empty";
    empty.append(createIcon("inbox"), element("h2", "No utilities yet"));
    return empty;
  }

  const grid = element("div");
  grid.className = "pt-grid shell-catalog";
  for (const utility of utilities) {
    const card = actionLink("", utilityHref(utility.id), "pt-card pt-utility-card");
    const header = element("div");
    header.className = "pt-utility-card__header";
    const title = element("h2", utility.name);
    title.className = "pt-utility-card__title";
    title.id = `catalog-title-${utility.id}`;
    const description = element("p", utility.description);
    description.className = "pt-muted pt-utility-card__description";
    description.id = `catalog-description-${utility.id}`;
    card.setAttribute("aria-labelledby", title.id);
    card.setAttribute("aria-describedby", description.id);
    header.append(createIcon(utility.icon), title, createIcon("chevron-right"));
    card.append(header, description);
    grid.append(card);
  }
  return grid;
}

function backToCatalog() {
  const link = actionLink("Back to catalog", "#/", "pt-button pt-button--text pt-back-link");
  link.prepend(createIcon("chevron-left"));
  return link;
}

const offlineMessages = {
  unavailable: "Offline support unavailable in this browser.",
  preparing: "Preparing offline files…",
  reopen: "Offline files downloaded. Reopen this page to finish setup.",
  ready: "Ready for offline use. Your browser may clear saved files.",
  failed: "Offline setup failed. Connect to the internet and try again.",
  update: "Update available. Finish your work, close all Toolbox tabs and windows, then reopen the app.",
};

function settingsView(settings, announce, offline) {
  const cards = element("div");
  cards.className = "pt-grid shell-settings";
  const appearance = element("section");
  appearance.className = "pt-card pt-stack";
  const field = element("div");
  field.className = "pt-field";
  const label = element("label", "Theme");
  label.htmlFor = "app-theme";
  const select = element("select");
  select.id = label.htmlFor;
  select.className = "pt-control";
  select.append(new Option("System", "system"), new Option("Light", "light"), new Option("Dark", "dark"));
  select.value = settings.theme;
  const feedback = element("p");
  feedback.className = "pt-status pt-status--warning";
  feedback.hidden = true;
  select.addEventListener("change", () => {
    const saved = settings.setTheme(select.value);
    feedback.hidden = saved;
    feedback.textContent = saved ? "" : "This theme is active for this page. Browser storage is unavailable.";
    announce(feedback.textContent);
  });
  field.append(label, select);
  appearance.append(element("h2", "Appearance"), field, feedback);

  const about = element("section");
  about.className = "pt-card pt-stack";
  const actions = element("div");
  actions.className = "pt-cluster";
  actions.append(actionLink("Design System showcase", showcase.href));
  about.append(element("h2", `About ${appName}`), element("p", `Version ${appVersion}`));
  let dispose;
  if (offline) {
    const status = element("p");
    status.className = "pt-status";
    status.setAttribute("role", "status");
    status.tabIndex = -1;
    const retry = element("button", "Retry offline setup");
    retry.type = "button";
    retry.className = "pt-button";
    retry.addEventListener("click", () => {
      status.focus();
      void offline.retry();
    });
    function renderStatus() {
      status.textContent = offlineMessages[offline.state];
      status.classList.toggle("pt-status--success", offline.state === "ready");
      status.classList.toggle("pt-status--warning", offline.state === "failed");
      retry.hidden = offline.state !== "failed";
    }
    renderStatus();
    dispose = offline.subscribe(renderStatus);
    void offline.refresh();
    about.append(status, retry);
  }
  about.append(actions);
  const privacy = element("section");
  privacy.className = "pt-card pt-stack";
  privacy.append(
    element("h2", "Privacy"),
    element("p", "Toolbox processes your files in your browser. Your files and results stay in the current session until you save them."),
    element("p", "Toolbox saves your theme preference and caches app assets for offline use. The offline cache contains no files you add or generate."),
  );
  cards.append(appearance, about, privacy);
  return { cards, dispose };
}

export function startShell(utilities, offline) {
  const byId = new Map(utilities.map((utility) => [utility.id, utility]));
  if (byId.size !== utilities.length) throw new Error("Utility IDs must be unique.");

  const main = document.querySelector("#app-main");
  const announcement = document.querySelector("#app-announcement");
  const nav = document.querySelectorAll("[data-shell-route]");
  const settings = createSettings();
  let activeHash;
  let revision = 0;
  let cleanup;

  function announce(message) { announcement.textContent = message; }

  function disposeView() {
    const dispose = cleanup;
    cleanup = undefined;
    try {
      dispose?.();
    } catch {
      console.error("View cleanup did not complete.");
    }
  }

  function show(title, content, focus, { catalog = false, workspace = false } = {}) {
    main.classList.toggle("shell-main--workspace", workspace);
    const heading = element("h1", title);
    heading.className = "shell-heading";
    heading.tabIndex = -1;
    document.title = `${title} · ${appName}`;
    if (catalog) {
      heading.classList.add("pt-visually-hidden");
      main.replaceChildren(heading, content);
    } else {
      const pageHeading = element("div");
      pageHeading.className = "shell-page-heading";
      pageHeading.append(backToCatalog(), heading);
      main.replaceChildren(pageHeading, content);
    }
    if (focus) heading.focus();
  }

  function showNotFound(utility, focus) {
    const feedback = element("p", utility ? "This utility is unavailable." : "This page is unavailable.");
    feedback.className = "pt-status pt-status--error";
    show(utility ? "Utility not found" : "Page not found", feedback, focus);
  }

  async function showUtility(utility, focus, isCurrent) {
    const outlet = element("div");
    const loading = element("p", "Loading utility…");
    loading.className = "pt-status";
    outlet.className = "shell-utility-outlet";
    outlet.append(loading);
    show(utility.name, outlet, focus, { workspace: utility.layout === "workspace" });
    announce(`Loading ${utility.name}.`);

    try {
      const module = await utility.load();
      if (!isCurrent()) return;
      const container = element("div");
      container.className = "shell-utility-mount";
      outlet.replaceChildren(container);
      const dispose = module.mount(container);
      if (typeof dispose !== "function") throw new TypeError("Utility mount must return a cleanup function.");
      cleanup = dispose;
      if (isCurrent()) announce(`${utility.name} loaded.`);
    } catch {
      if (!isCurrent()) return;
      const feedback = element("p", "This utility could not be loaded. Reload the page to try again.");
      feedback.className = "pt-status pt-status--error";
      const reload = element("button", "Reload page");
      reload.type = "button";
      reload.className = "pt-button";
      reload.addEventListener("click", () => location.reload());
      const error = element("div");
      error.className = "pt-stack";
      const actions = element("div");
      actions.className = "pt-cluster";
      actions.append(reload);
      error.append(feedback, actions);
      outlet.replaceChildren(error);
      announce(`${utility.name} could not be loaded.`);
    }
  }

  function navigate(focus) {
    const hash = location.hash;
    if (hash === activeHash) return;
    activeHash = hash;
    const current = ++revision;
    disposeView();
    announce("");
    const route = readRoute(hash);
    for (const link of nav) {
      if (link.dataset.shellRoute === route.view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }

    switch (route.view) {
      case "catalog":
        show("Utility catalog", catalogView(utilities), focus, { catalog: true });
        break;
      case "settings": {
        const { cards, dispose } = settingsView(settings, announce, offline);
        cleanup = dispose;
        show("Settings", cards, focus);
        break;
      }
      case "utility": {
        const utility = byId.get(route.id);
        if (utility) void showUtility(utility, focus, () => current === revision && hash === location.hash);
        else showNotFound(true, focus);
        break;
      }
      default:
        showNotFound(false, focus);
    }
  }

  document.addEventListener("pointerdown", () => { main.dataset.pointerNavigation = ""; }, { capture: true });
  document.addEventListener("keydown", () => { delete main.dataset.pointerNavigation; }, { capture: true });
  window.addEventListener("hashchange", () => navigate(true));
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    revision += 1;
    activeHash = undefined;
    disposeView();
  });
  window.addEventListener("pageshow", (event) => { if (event.persisted) navigate(false); });
  navigate(false);
}
