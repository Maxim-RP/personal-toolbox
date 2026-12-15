const storageKey = "personal-toolbox.theme";
const themes = ["system", "light", "dark"];

export function createSettings() {
  let theme = "system";
  try {
    const stored = localStorage.getItem(storageKey);
    if (themes.includes(stored)) theme = stored;
  } catch {
    // The preference still works for this page when browser storage is blocked.
  }

  function applyTheme() {
    if (theme === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
  }

  applyTheme();
  return {
    get theme() { return theme; },
    setTheme(value) {
      if (!themes.includes(value)) return false;
      theme = value;
      applyTheme();
      try {
        localStorage.setItem(storageKey, theme);
        return true;
      } catch {
        return false;
      }
    },
  };
}
