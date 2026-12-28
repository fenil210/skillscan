export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "skillscan-theme";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

export function resolveTheme(saved: unknown): Theme {
  return isTheme(saved) ? saved : "light";
}

export function toggleTheme(theme: Theme): Theme {
  return theme === "dark" ? "light" : "dark";
}

export function readStoredTheme(storage: Pick<Storage, "getItem"> | null | undefined): Theme {
  if (!storage) return "light";
  try {
    return resolveTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "light";
  }
}

export function persistTheme(storage: Pick<Storage, "setItem"> | null | undefined, theme: Theme): void {
  if (!storage) return;
  try {
    storage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode and quota errors should not break the scanner.
  }
}

export function applyTheme(
  root: { setAttribute(name: string, value: string): void; style: { colorScheme: string } },
  theme: Theme,
): void {
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = theme;
}

export function themeToggleLabel(theme: Theme): string {
  return theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
}
