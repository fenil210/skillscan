import { describe, expect, it } from "vitest";
import { canonicalizePublicUrl, githubRepoFromUrl } from "../src/shared/canonicalUrl.js";
import { isPublicIndexTarget } from "../src/worker/publicIndex.js";

describe("canonical public URLs", () => {
  it("normalizes host case, trailing slashes, hashes, and tracking params", () => {
    expect(canonicalizePublicUrl("https://GitHub.com/Anthropics/Skills/tree/main/skills/pdf/#readme")).toBe(
      "https://github.com/anthropics/skills/tree/main/skills/pdf",
    );
    expect(canonicalizePublicUrl("https://example.com/SKILL.md/?utm_source=x&fbclid=abc")).toBe("https://example.com/SKILL.md");
    expect(canonicalizePublicUrl("https://www.example.com/mcp.json/")).toBe("https://example.com/mcp.json");
    expect(canonicalizePublicUrl("https://example.com/file.md?keep=1&utm_campaign=launch")).toBe(
      "https://example.com/file.md?keep=1",
    );
  });

  it("expands GitHub shorthand and strips .git", () => {
    expect(canonicalizePublicUrl("Anthropics/Skills")).toBe("https://github.com/anthropics/skills");
    expect(canonicalizePublicUrl("https://github.com/anthropics/skills.git/")).toBe("https://github.com/anthropics/skills");
    expect(githubRepoFromUrl("https://github.com/anthropics/skills/tree/main/skills/pdf")).toBe("anthropics/skills");
  });

  it("treats equivalent repeat scans as the same key", () => {
    const a = canonicalizePublicUrl("https://github.com/cursor/plugins/tree/main/pstack/skills/automate-me/");
    const b = canonicalizePublicUrl("https://GITHUB.com/cursor/plugins/tree/main/pstack/skills/automate-me?utm_medium=social");
    expect(a).toBe(b);
  });

  it("rejects non-URL, localhost, and private targets for the public index", () => {
    expect(canonicalizePublicUrl("paste this skill text")).toBeNull();
    expect(isPublicIndexTarget("https://example.com/SKILL.md")).toBe(true);
    expect(isPublicIndexTarget("cursor/plugins")).toBe(true);
    expect(isPublicIndexTarget("https://localhost/SKILL.md")).toBe(false);
    expect(isPublicIndexTarget("https://127.0.0.1/SKILL.md")).toBe(false);
    expect(isPublicIndexTarget("https://192.168.0.8/mcp.json")).toBe(false);
    expect(isPublicIndexTarget("https://10.1.2.3/mcp.json")).toBe(false);
    expect(isPublicIndexTarget("https://169.254.169.254/latest")).toBe(false);
    expect(isPublicIndexTarget("http://example.com/SKILL.md")).toBe(false);
    expect(isPublicIndexTarget("not a url")).toBe(false);
  });
});
