// Account's Theme, as the iPad's: Light, Dark or System (the default), kept in this browser and set on the page before it
// draws, so app.css's colours follow it (`data-theme` on the root; none for System, where the system's own setting rules).

export const THEME_KEY = "tafs.theme";
export const THEMES = Object.freeze(["light", "dark", "system"]);

/** The theme chosen in this browser, else System. */
export function readTheme(store) {
  try {
    const t = store?.getItem(THEME_KEY);
    return THEMES.includes(t) ? t : "system";
  } catch {
    return "system";
  }
}

/** Sets it on the page: Light and Dark as chosen, System as the system says. */
export function applyTheme(root, theme) {
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  else delete root.dataset.theme;
}

/** Keeps it in this browser and sets it on the page. Nothing leaves the browser. */
export function chooseTheme(store, root, theme) {
  if (!THEMES.includes(theme)) return;
  try { store?.setItem(THEME_KEY, theme); } catch {}
  applyTheme(root, theme);
}
