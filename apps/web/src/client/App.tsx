import { useEffect, useMemo, useRef, useState } from "react";
import type { Severity } from "@skillscan/core";
import { fetchSamples, runScan, stageForPayload, type SampleMeta, type ScanResponse } from "./api";
import { CRITERIA, CRITERIA_TABS, type CriteriaTab } from "./criteria";
import { DEMO_CHIPS, demoFile, type DemoId } from "./demos";
import { Footer } from "./Footer";
import { githubOwnerRepo } from "./githubTarget";
import { LOCAL_FILE_ACCEPT, readLocalScanFiles } from "./localFiles";
import { scanLocalFiles } from "./localScan";
import { PublicIndex } from "./PublicIndex";
import { ReportView } from "./ReportView";
import { parseAppPath, type AppRoute } from "./route";
import { RugPullSimulator } from "./RugPullSimulator";
import { ScanResults, ScanSkeleton, visibleSeverities } from "./ScanResults";
import { SponsorPage } from "./SponsorPage";
import { SupportedBy } from "./SupportedBy";
import { reportUrlForGithub, reportUrlForId } from "./share";
import { applyTheme, persistTheme, readStoredTheme, themeToggleLabel, toggleTheme, type Theme } from "./theme";

type Mode = "github" | "paste";

const MODE_LABEL: Record<Mode, string> = {
  github: "GitHub / URL",
  paste: "Paste / Upload",
};

export function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window === "undefined" ? { kind: "home" } : parseAppPath(window.location.pathname),
  );
  const [mode, setMode] = useState<Mode>("github");
  const [filename, setFilename] = useState("SKILL.md");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");
  const [saveToPublicIndex, setSaveToPublicIndex] = useState(false);
  const [indexRefresh, setIndexRefresh] = useState(0);
  const [samples, setSamples] = useState<SampleMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [filter, setFilter] = useState<Severity | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [rugPullOpen, setRugPullOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const [theme, setTheme] = useState<Theme>(() =>
    typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
  );

  useEffect(() => {
    const stored = readStoredTheme(window.localStorage);
    setTheme(stored);
    applyTheme(document.documentElement, stored);
  }, []);

  useEffect(() => {
    function onPop() {
      setRoute(parseAppPath(window.location.pathname));
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    fetchSamples()
      .then(setSamples)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load samples"));
  }, []);

  const findings = useMemo(() => {
    if (!scan) return [];
    return scan.result.findings.filter((finding) => filter === "all" || finding.severity === filter);
  }, [scan, filter]);

  const selected = findings.find((finding) => finding.id === selectedId) ?? findings[0] ?? null;
  const selectedFile = scan?.files.find((file) => file.path === selected?.file) ?? scan?.files[0] ?? null;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!findings.length) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      event.preventDefault();
      const index = Math.max(0, findings.findIndex((finding) => finding.id === selected?.id));
      const next = event.key === "ArrowDown" ? Math.min(findings.length - 1, index + 1) : Math.max(0, index - 1);
      const finding = findings[next];
      if (!finding) return;
      setSelectedId(finding.id);
      listRef.current?.querySelector<HTMLElement>(`[data-finding-id="${cssEscape(finding.id)}"]`)?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [findings, selected?.id]);

  async function scanPayload(payload: Record<string, unknown>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setScan(null);
    setRugPullOpen(false);
    setFilesOpen(false);
    setStage(stageForPayload(payload));
    try {
      const next = await runScan(payload, setStage);
      const github = typeof payload.url === "string" ? githubOwnerRepo(payload.url) : null;
      setScan({
        ...next,
        githubOwner: github?.owner,
        githubRepo: github?.repo,
      });
      setSelectedId(next.result.findings[0]?.id ?? null);
      setFilter("all");
      if (payload.mode === "github" || payload.mode === "url") {
        setIndexRefresh((value) => value + 1);
      }
      window.requestAnimationFrame(() => {
        document.getElementById("results")?.scrollIntoView({ block: "start" });
      });
    } catch (err) {
      setError(humanError(err instanceof Error ? err.message : "Scan failed"));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setStage(null);
    }
  }

  async function scanLocal(files: Array<{ path: string; content: string }>, target: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setScan(null);
    setRugPullOpen(false);
    setFilesOpen(false);
    setStage("Running security checks in this browser.");
    try {
      const next = await scanLocalFiles(files, target);
      setScan(next);
      setSelectedId(next.result.findings[0]?.id ?? null);
      setFilter("all");
      window.requestAnimationFrame(() => {
        document.getElementById("results")?.scrollIntoView({ block: "start" });
      });
    } catch (err) {
      setError(humanError(err instanceof Error ? err.message : "Scan failed"));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setStage(null);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === "paste") {
      if (!content.trim()) {
        setError("Paste a file to scan.");
        return;
      }
      await scanLocal([{ path: filename || "SKILL.md", content }], filename || "SKILL.md");
    }
    else await scanPayload({ mode: "github", url, saveToPublicIndex });
  }

  async function scanLive(nextUrl: string) {
    setMode("github");
    setUrl(nextUrl);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("scanner")?.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
    await scanPayload({ mode: "github", url: nextUrl, saveToPublicIndex });
  }

  async function runDemo(id: DemoId) {
    if (id === "rug-pull") {
      setScan(null);
      setError(null);
      setRugPullOpen(true);
      window.requestAnimationFrame(() => {
        document.getElementById("rug-pull")?.scrollIntoView({ block: "start" });
      });
      return;
    }
    const file = demoFile(id);
    setMode("paste");
    setFilename(file.path);
    setContent(file.content);
    await scanLocal([file], file.path);
  }

  async function onLocalFiles(list: ArrayLike<File> | null) {
    if (!list || list.length === 0) return;
    setMode("paste");
    try {
      const loaded = await readLocalScanFiles(list);
      if (loaded.files.length === 1) {
        setFilename(loaded.files[0]!.path);
        setContent(loaded.files[0]!.content);
      } else {
        setFilename(loaded.label);
        setContent(loaded.files.map((file) => file.path).join("\n"));
      }
      await scanLocal(loaded.files, loaded.label);
    } catch (err) {
      setError(humanError(err instanceof Error ? err.message : "Could not read that file."));
    }
  }

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied((current) => (current === label ? null : current)), 1500);
  }

  function onToggleTheme() {
    const next = toggleTheme(theme);
    setTheme(next);
    persistTheme(window.localStorage, next);
    applyTheme(document.documentElement, next);
  }

  const showWork = busy || scan;
  const reportUrl = scanReportUrl(scan, url);
  const owner = scan?.githubOwner;
  const repo = scan?.githubRepo;

  return (
    <div className="app">
      <header className="header">
        <a className="wordmark" href="/">
          skillscan
        </a>
        <div className="header-tools">
          <nav className="header-links" aria-label="Project">
            <a href="/#public-index">Index</a>
            <a href="https://github.com/fenil210/skillscan#cli">CLI</a>
            <a href="https://github.com/fenil210/skillscan">GitHub</a>
          </nav>
          <button type="button" className="theme-toggle" aria-label={themeToggleLabel(theme)} onClick={onToggleTheme}>
            {theme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      <main className="main">
        {route.kind === "sponsor" ? (
          <SponsorPage />
        ) : route.kind !== "home" ? (
          <ReportView route={route} copied={copied} copy={copy} />
        ) : (
          <>
            <p className="lede">Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration.</p>

            <section className="composer" id="scanner" aria-label="Scan input" aria-busy={busy}>
              <div className="modes" role="tablist" aria-label="Input mode">
                {(["github", "paste"] as Mode[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={mode === item}
                    className={mode === item ? "mode active" : "mode"}
                    disabled={busy}
                    onClick={() => setMode(item)}
                  >
                    {MODE_LABEL[item]}
                  </button>
                ))}
              </div>

              <form
                className={dragOver ? "form drop-target" : "form"}
                onSubmit={onSubmit}
                onDragEnter={(event) => {
                  if (mode !== "paste") return;
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragOver={(event) => {
                  if (mode !== "paste") return;
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                  setDragOver(false);
                }}
                onDrop={(event) => {
                  if (mode !== "paste") return;
                  event.preventDefault();
                  setDragOver(false);
                  void onLocalFiles(event.dataTransfer.files);
                }}
              >
                <div className={mode === "paste" ? "form-body paste" : "form-body"}>
                  {mode === "paste" ? (
                    <>
                      <label className="field">
                        <span>Filename</span>
                        <input value={filename} onChange={(event) => setFilename(event.target.value)} spellCheck={false} />
                      </label>
                      <label className="field grow">
                        <span>Content</span>
                        <textarea
                          value={content}
                          onChange={(event) => setContent(event.target.value)}
                          placeholder="Paste SKILL.md, mcp.json, or MCP server source"
                          spellCheck={false}
                        />
                      </label>
                      <div className="dropzone">
                        <input
                          ref={fileRef}
                          className="sr"
                          type="file"
                          accept={LOCAL_FILE_ACCEPT}
                          multiple
                          onChange={(event) => {
                            void onLocalFiles(event.target.files);
                            event.target.value = "";
                          }}
                        />
                        <button type="button" className="dropzone-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
                          Choose files or a .zip archive
                        </button>
                        <p className="dropzone-hint">Drop .md, .json, .toml, .ts, .js, .py, .sh, .cursorrules, or .zip. Files stay in this browser.</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <label className="field grow">
                        <span>Repository, folder, or file URL</span>
                        <input
                          value={url}
                          onChange={(event) => setUrl(event.target.value)}
                          placeholder="https://github.com/owner/repo/tree/main/skills/my-skill or raw file URL"
                          spellCheck={false}
                          autoCapitalize="off"
                          autoCorrect="off"
                        />
                      </label>
                      <label className="opt-in">
                        <input
                          type="checkbox"
                          checked={saveToPublicIndex}
                          disabled={busy}
                          onChange={(event) => setSaveToPublicIndex(event.target.checked)}
                        />
                        <span>Add to public index</span>
                      </label>
                    </>
                  )}
                </div>
                <div className="form-actions">
                  <button className={busy ? "scan is-busy" : "scan"} type="submit" disabled={busy} aria-label={busy ? "Scanning" : "Scan"}>
                    <span className="scan-face idle" aria-hidden="true">
                      Scan
                    </span>
                    <span className="scan-face busy" aria-hidden="true">
                      <span className="spinner" />
                      Scanning…
                    </span>
                  </button>
                  <p className="error" role="status">
                    {error ?? ""}
                  </p>
                </div>
                {busy && stage ? (
                  <div className="progress" role="status">
                    <p>{stage}</p>
                    <div className="progress-track" aria-hidden="true">
                      <div className="progress-bar" />
                    </div>
                  </div>
                ) : null}
              </form>

              <div className="demo-strip" role="group" aria-label="One-click attack demos">
                {DEMO_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={chip.id === "rug-pull" && rugPullOpen ? "demo-chip active" : "demo-chip"}
                    disabled={busy}
                    title={chip.hint}
                    onClick={() => void runDemo(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {mode === "paste" ? (
                <p className="samples">
                  <span>Try a sample:</span>
                  {samples.map((sample, index) => (
                    <span key={sample.id}>
                      {index > 0 ? <span className="sep">·</span> : null}
                      <button type="button" className="sample" disabled={busy} onClick={() => scanPayload({ mode: "sample", id: sample.id })}>
                        {sample.name}
                      </button>
                    </span>
                  ))}
                </p>
              ) : null}
            </section>

            {rugPullOpen ? <RugPullSimulator copied={copied} copy={copy} onClose={() => setRugPullOpen(false)} /> : null}

            {showWork ? (
              <section className={scan ? "results" : "results pending"} id="results" aria-live="polite" aria-busy={busy}>
                {scan ? (
                  <ScanResults
                    scan={scan}
                    filesOpen={filesOpen}
                    onToggleFiles={() => setFilesOpen((open) => !open)}
                    visibleCounts={visibleSeverities(scan)}
                    filter={filter}
                    setFilter={setFilter}
                    findings={findings}
                    selected={selected}
                    selectedFile={selectedFile}
                    listRef={listRef}
                    setSelectedId={setSelectedId}
                    copied={copied}
                    copy={copy}
                    reportUrl={reportUrl}
                    owner={owner}
                    repo={repo}
                  />
                ) : (
                  <ScanSkeleton />
                )}
              </section>
            ) : null}

            <PublicIndex onScanLive={scanLive} busy={busy} refreshKey={indexRefresh} />
            <WhatWeCheck />
          </>
        )}
        <SupportedBy />
      </main>
      <Footer />
    </div>
  );
}

function scanReportUrl(scan: ScanResponse | null, url: string): string | null {
  if (!scan) return null;
  if (scan.reportId) return reportUrlForId(scan.reportId);
  const github = scan.githubOwner && scan.githubRepo ? { owner: scan.githubOwner, repo: scan.githubRepo } : githubOwnerRepo(url);
  if (github) return reportUrlForGithub(github.owner, github.repo);
  return null;
}

function WhatWeCheck() {
  const [tab, setTab] = useState<CriteriaTab>("skills");
  const items = CRITERIA[tab];
  return (
    <section className="criteria" id="what-we-check" aria-labelledby="criteria-title">
      <h2 id="criteria-title">What we check</h2>
      <p className="criteria-lede">What a scan looks for in a skill file, and what it looks for in an MCP server.</p>
      <div className="modes" role="tablist" aria-label="What we check">
        {CRITERIA_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`criteria-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="criteria-panel"
            className={tab === item.id ? "mode active" : "mode"}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="criteria-panel" aria-labelledby={`criteria-${tab}`}>
        <ul className="criteria-list">
          {items.map((item) => (
            <li key={item.title}>
              <p className="criteria-title">{item.title}</p>
              <p className="criteria-example">{item.example}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M13.2 9.4A5.4 5.4 0 0 1 6.6 2.8 5.5 5.5 0 1 0 13.2 9.4Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M12.7 3.3l-1.1 1.1M4.4 11.6l-1.1 1.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function humanError(message: string): string {
  if (message === "content is required") return "Paste a file to scan.";
  if (message === "url is required") return "Enter a repository, folder, or file URL.";
  if (message === "content exceeds size limit") return "That paste is too large to scan.";
  return message;
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && "escape" in CSS) return CSS.escape(value);
  return value.replace(/"/g, '\\"');
}
