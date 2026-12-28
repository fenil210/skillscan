import { describe, expect, it } from "vitest";
import {
  THEME_STORAGE_KEY,
  applyTheme,
  persistTheme,
  readStoredTheme,
  resolveTheme,
  themeToggleLabel,
  toggleTheme,
} from "../src/client/theme.js";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key]! : null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
    data,
  };
}

describe("theme state", () => {
  it("defaults to light when nothing is saved", () => {
    expect(resolveTheme(null)).toBe("light");
    expect(resolveTheme(undefined)).toBe("light");
    expect(resolveTheme("sepia")).toBe("light");
    expect(readStoredTheme(memoryStorage())).toBe("light");
    expect(readStoredTheme(null)).toBe("light");
  });

  it("respects a saved light or dark preference", () => {
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("light")).toBe("light");
    expect(readStoredTheme(memoryStorage({ [THEME_STORAGE_KEY]: "dark" }))).toBe("dark");
    expect(readStoredTheme(memoryStorage({ [THEME_STORAGE_KEY]: "light" }))).toBe("light");
  });

  it("toggles, persists, and labels the control", () => {
    expect(toggleTheme("light")).toBe("dark");
    expect(toggleTheme("dark")).toBe("light");
    expect(themeToggleLabel("light")).toBe("Switch to dark theme");
    expect(themeToggleLabel("dark")).toBe("Switch to light theme");

    const storage = memoryStorage();
    persistTheme(storage, "dark");
    expect(storage.data[THEME_STORAGE_KEY]).toBe("dark");
    expect(readStoredTheme(storage)).toBe("dark");
  });

  it("applies the theme onto the document root", () => {
    const root = {
      attrs: {} as Record<string, string>,
      style: { colorScheme: "" },
      setAttribute(name: string, value: string) {
        this.attrs[name] = value;
      },
    };
    applyTheme(root, "dark");
    expect(root.attrs["data-theme"]).toBe("dark");
    expect(root.style.colorScheme).toBe("dark");
    applyTheme(root, "light");
    expect(root.attrs["data-theme"]).toBe("light");
    expect(root.style.colorScheme).toBe("light");
  });
});
