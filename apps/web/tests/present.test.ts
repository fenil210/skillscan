import { describe, expect, it } from "vitest";
import { displayTarget, filesScannedLabel, summarizeChecks, viewFilesLabel } from "../src/client/present.js";

describe("scan presentation", () => {
  it("counts findings into the check they belong to", () => {
    const rows = summarizeChecks(
      [
        { ruleId: "hidden-unicode", category: "prompt-injection" },
        { ruleId: "tool-poisoning", category: "tool-poisoning" },
        { ruleId: "tool-poisoning", category: "tool-poisoning" },
        { ruleId: "hardcoded-secret", category: "permissions" },
        { ruleId: "bash-c", category: "dangerous-execution" },
      ],
      "absent",
    );
    expect(rows.find((row) => row.id === "hidden")).toMatchObject({ status: "flag", count: 1 });
    expect(rows.find((row) => row.id === "poison")).toMatchObject({ status: "flag", count: 2 });
    expect(rows.find((row) => row.id === "secrets")).toMatchObject({ status: "flag", count: 1 });
    expect(rows.find((row) => row.id === "exec")).toMatchObject({ status: "flag", count: 1 });
    expect(rows.find((row) => row.id === "perms")).toMatchObject({ status: "pass", count: 0 });
    expect(rows.find((row) => row.id === "supply")).toMatchObject({ status: "skip", note: "No pin file" });
  });

  it("marks supply-chain clear only after a pin file was checked", () => {
    expect(summarizeChecks([], "checked").find((row) => row.id === "supply")?.status).toBe("pass");
    expect(summarizeChecks([], "unreadable").find((row) => row.id === "supply")).toMatchObject({
      status: "skip",
      note: "Pin file unreadable",
    });
    expect(summarizeChecks([{ ruleId: "schema-drift", category: "schema-drift" }], "checked").find((row) => row.id === "supply")).toMatchObject({
      status: "flag",
      count: 1,
    });
  });

  it("does not dump a joined file list into the header", () => {
    const paths = Array.from({ length: 30 }, (_, index) => ({ path: `skills/skill-${index}/SKILL.md` }));
    expect(displayTarget("cursor/plugins", paths)).toBe("cursor/plugins");
    expect(displayTarget(paths.map((file) => file.path).join(", "), paths)).toBe("skills");
    expect(displayTarget("pstack/skills/automate-me/SKILL.md", [{ path: "pstack/skills/automate-me/SKILL.md" }])).toBe(
      "pstack/skills/automate-me/SKILL.md",
    );
    expect(filesScannedLabel(1)).toBe("1 file scanned");
    expect(filesScannedLabel(30)).toBe("30 files scanned");
    expect(viewFilesLabel(30)).toBe("View 30 scanned files");
  });
});