// Loaded from <head> so the correct theme paints before the first frame. MV3
// forbids inline scripts, hence a separate file. The person's explicit choice
// lives in localStorage; until they pick one, the OS preference decides.
const RemindInTheme = (() => {
  const STORAGE_KEY = "remindin-theme";
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");

  function saved() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  function systemTheme() {
    return media.matches ? "dark" : "light";
  }

  function current() {
    const value = saved();
    return value === "light" || value === "dark" ? value : systemTheme();
  }

  function syncButtons(theme) {
    document.querySelectorAll("[data-theme-value]").forEach((button) => {
      const active = button.dataset.themeValue === theme;
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function apply(theme) {
    root.dataset.theme = theme;
    syncButtons(theme);
  }

  function set(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // A blocked store still applies the choice for this view.
    }
    apply(theme);
  }

  apply(current());

  function wire() {
    document.querySelectorAll("[data-theme-value]").forEach((button) => {
      button.addEventListener("click", () => set(button.dataset.themeValue));
    });
    syncButtons(current());
    // Keep following the OS only while no explicit choice has been saved.
    media.addEventListener("change", () => {
      if (!saved()) apply(systemTheme());
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wire);
  } else {
    wire();
  }

  return { get: current, set };
})();
