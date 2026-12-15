import { readRoute, utilityHref } from "./router.js";
import { createSettings } from "./settings.js";

const appName = "Personal Toolbox";
const appVersion = "0.1.0";
const svgNamespace = "http://www.w3.org/2000/svg";
const sprite = new URL("../ui/icons.svg", import.meta.url);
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

function icon(name) {
  const svg = document.createElementNS(svgNamespace, "svg");
  const use = document.createElementNS(svgNamespace, "use");
  const source = new URL(sprite);
  source.hash = name;
  svg.classList.add("pt-icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", source.href);
  svg.append(use);
  return svg;
}

function catalogView(utilities) {
  if (!utilities.length) {
    const empty = element("section");
    empty.className = "pt-empty shell-empty";
    empty.append(icon("inbox"), element("h2", "No utilities yet"));
    return empty;
  }

  const categories = new Map();
  for (const utility of utilities) {
    if (!categories.has(utility.category)) categories.set(utility.category, []);
    categories.get(utility.category).push(utility);
  }

  const content = document.createDocumentFragment();
  for (const [category, entries] of categories) {
    const section = element("section");
    section.className = "pt-stack";
    const grid = element("div");
    grid.className = "pt-grid";
    for (const utility of entries) {
      const card = element("article");
      card.className = "pt-card pt-utility-card";
      const actions = element("div");
      actions.className = "pt-cluster";
      const open = actionLink("Open", utilityHref(utility.id));
      open.setAttribute("aria-label", `Open ${utility.name}`);
      actions.append(open);
      card.append(icon(utility.icon), element("h3", utility.name), element("p", utility.description), actions);
      grid.append(card);
    }
    section.append(element("h2", category), grid);
    content.append(section);
  }
  return content;
}

function settingsView(settings, announce) {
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
  about.append(element("h2", "About Personal Toolbox"), element("p", `Version ${appVersion}`), actions);
  cards.append(appearance, about);
  return cards;
}

export function startShell(utilities) {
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

  function disposeUtility() {
    const dispose = cleanup;
    cleanup = undefined;
    try {
      dispose?.();
    } catch {
      console.error("Utility cleanup did not complete.");
    }
  }

  function show(title, content, focus) {
    const heading = element("h1", title);
    heading.className = "shell-heading";
    heading.tabIndex = -1;
    document.title = `${title} · ${appName}`;
    main.replaceChildren(heading, content);
    if (focus) heading.focus();
  }

  function backToCatalog() {
    const actions = element("div");
    actions.className = "pt-cluster";
    actions.append(actionLink("Back to catalog", "#/", "pt-button pt-button--text"));
    return actions;
  }

  function showNotFound(utility, focus) {
    const content = element("div");
    content.className = "pt-stack";
    const feedback = element("p", utility ? "This utility is unavailable." : "This page is unavailable.");
    feedback.className = "pt-status pt-status--error";
    content.append(feedback, backToCatalog());
    show(utility ? "Utility not found" : "Page not found", content, focus);
  }

  async function showUtility(utility, focus, isCurrent) {
    const page = element("div");
    page.className = "pt-stack";
    const outlet = element("div");
    const loading = element("p", "Loading utility…");
    loading.className = "pt-status";
    outlet.append(loading);
    page.append(backToCatalog(), outlet);
    show(utility.name, page, focus);
    announce(`Loading ${utility.name}.`);

    try {
      const module = await utility.load();
      if (!isCurrent()) return;
      const container = element("div");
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
    disposeUtility();
    announce("");
    const route = readRoute(hash);
    for (const link of nav) {
      if (link.dataset.shellRoute === route.view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }

    switch (route.view) {
      case "catalog":
        show("Utility catalog", catalogView(utilities), focus);
        break;
      case "settings":
        show("Settings", settingsView(settings, announce), focus);
        break;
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

  window.addEventListener("hashchange", () => navigate(true));
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    revision += 1;
    activeHash = undefined;
    disposeUtility();
  });
  window.addEventListener("pageshow", (event) => { if (event.persisted) navigate(false); });
  navigate(false);
}
