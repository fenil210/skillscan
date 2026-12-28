import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { revealHidden, type Finding, type Severity } from "@skillscan/core";
import { fetchSamples, runScan, SEVERITIES, stageForPayload, type SampleMeta, type ScanResponse } from "./api";
import { CRITERIA, CRITERIA_TABS, type CriteriaTab } from "./criteria";
import { codePaneIsScrollable, fullFileToggleLabel, hiddenLinesLabel, isFlaggedLine, lineWindow } from "./excerpt";
import { PublicIndex } from "./PublicIndex";
import { areaTitle, displayTarget, filesScannedLabel, spokenCheck, summarizeChecks, viewFilesLabel } from "./present";
import { applyTheme, persistTheme, readStoredTheme, themeToggleLabel, toggleTheme, type Theme } from "./theme";

type Mode = "github" | "paste";

const MODE_LABEL: Record<Mode, string> = {
  github: "GitHub / URL",
  paste: "Paste",
};

const MARKER = /\[(?:ZWSP|ZWNJ|ZWJ|WJ|BOM|SHY|CGJ|ALM|MVS|LRM|RLM|LRE|RLE|PDF|LRO|RLO|FA|IT|IS|IP|LRI|RLI|FSI|PDI)\]/g;

export function App() {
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
  const listRef = useRef<HTMLDivElement>(null);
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
    setFilesOpen(false);
    setStage(stageForPayload(payload));
    try {
      const next = await runScan(payload, setStage);
      setScan(next);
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

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === "paste") await scanPayload({ mode: "paste", filename, content });
    else await scanPayload({ mode: "github", url, saveToPublicIndex });
  }

  async function scanLive(nextUrl: string) {
    setMode("github");
    setUrl(nextUrl);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("scanner")?.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
    await scanPayload({ mode: "github", url: nextUrl, saveToPublicIndex });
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

  const visibleCounts = scan ? SEVERITIES.filter((severity) => scan.result.counts[severity] > 0) : [];
  const showWork = busy || scan;

  return (
    <div className="app">
      <header className="header">
        <a className="wordmark" href="/">
          skillscan
        </a>
        <div className="header-tools">
          <nav className="header-links" aria-label="Project">
            <a href="#public-index">Index</a>
            <a href="https://github.com/fenil210/skillscan#cli">CLI</a>
            <a href="https://github.com/fenil210/skillscan">GitHub</a>
          </nav>
          <button type="button" className="theme-toggle" aria-label={themeToggleLabel(theme)} onClick={onToggleTheme}>
            {theme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      <main className="main">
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

          <form className="form" onSubmit={onSubmit}>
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

        {showWork ? (
          <section className={scan ? "results" : "results pending"} id="results" aria-live="polite" aria-busy={busy}>
            {scan ? <ScanResults scan={scan} filesOpen={filesOpen} onToggleFiles={() => setFilesOpen((open) => !open)} visibleCounts={visibleCounts} filter={filter} setFilter={setFilter} findings={findings} selected={selected} selectedFile={selectedFile} listRef={listRef} setSelectedId={setSelectedId} copied={copied} copy={copy} /> : <ScanSkeleton />}
          </section>
        ) : null}

        <PublicIndex onScanLive={scanLive} busy={busy} refreshKey={indexRefresh} />
        <WhatWeCheck />
      </main>
    </div>
  );
}

function ScanSkeleton() {
  return (
    <div className="skeleton" aria-hidden="true">
      <div className="skeleton-score" />
      <div className="skeleton-lines">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function ScanResults({
  scan,
  filesOpen,
  onToggleFiles,
  visibleCounts,
  filter,
  setFilter,
  findings,
  selected,
  selectedFile,
  listRef,
  setSelectedId,
  copied,
  copy,
}: {
  scan: ScanResponse;
  filesOpen: boolean;
  onToggleFiles: () => void;
  visibleCounts: Severity[];
  filter: Severity | "all";
  setFilter: (value: Severity | "all") => void;
  findings: Finding[];
  selected: Finding | null;
  selectedFile: { path: string; content: string } | null;
  listRef: React.RefObject<HTMLDivElement>;
  setSelectedId: (id: string) => void;
  copied: string | null;
  copy: (label: string, value: string) => void;
}) {
  const label = displayTarget(scan.result.target, scan.files);
  const count = scan.result.filesScanned;
  const rows = summarizeChecks(scan.result.findings, scan.pin);
  const filePaths = scan.files.map((file) => file.path);

  return (
    <div className="results-body">
      <div className={filePaths.length > 1 ? "verdict has-files" : "verdict"}>
        <div className="verdict-main">
          <p className={`score grade-${scan.result.grade}`}>
            <span className="score-num">{scan.result.score}</span>
            <span className="score-den">/100</span>
          </p>
          <div className="verdict-copy">
            <p className="verdict-title">
              {scan.result.findings.length === 0 ? "No findings" : `${scan.result.findings.length} finding${scan.result.findings.length === 1 ? "" : "s"}`}
              <span className="dot">·</span>
              <span className="grade-label">Grade {scan.result.grade}</span>
            </p>
            <p className="verdict-meta">
              <span className="scan-name" title={label}>
                {label}
              </span>
              <span className="dot">·</span>
              <span>{filesScannedLabel(count)}</span>
            </p>
          </div>
        </div>

        {filePaths.length > 1 ? (
          <div className="files">
            <button type="button" className="files-toggle" aria-expanded={filesOpen} onClick={onToggleFiles}>
              {filesOpen ? "Hide files" : viewFilesLabel(filePaths.length)}
            </button>
            {filesOpen ? (
              <ul className="file-list">
                {filePaths.map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <section className="checks" aria-label="Checks run">
          <h2>Checks run</h2>
          <ul className="checks-list">
            {rows.map((row) => (
              <li key={row.id} className={`check ${row.status}`}>
                <span className="sr">{spokenCheck(row)}</span>
                <span className={`mark ${row.status}`} aria-hidden="true">
                  {row.status === "pass" ? <CheckIcon /> : row.status === "flag" ? row.count : "–"}
                </span>
                <span className="check-name">{row.title}</span>
                {row.note ? (
                  <span className="check-note" aria-hidden="true">
                    {row.note}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <div className="exports">
          <button type="button" className="export" onClick={() => copy("markdown", scan.markdown)}>
            {copied === "markdown" ? "Copied" : "Markdown"}
          </button>
          <button type="button" className="export" onClick={() => copy("json", JSON.stringify(scan.result, null, 2))}>
            {copied === "json" ? "Copied" : "JSON"}
          </button>
          <button type="button" className="export" onClick={() => copy("sarif", JSON.stringify(scan.sarif, null, 2))}>
            {copied === "sarif" ? "Copied" : "SARIF"}
          </button>
        </div>
      </div>

      {scan.result.findings.length > 0 ? (
        <>
          {visibleCounts.length > 0 ? (
            <p className="severity-line">
              {visibleCounts.map((severity, index) => (
                <span key={severity}>
                  {index > 0 ? <span className="dot">·</span> : null}
                  <button
                    type="button"
                    className={filter === severity ? `sev-filter ${severity} active` : `sev-filter ${severity}`}
                    onClick={() => setFilter(filter === severity ? "all" : severity)}
                  >
                    <span className={`pip ${severity}`} aria-hidden="true" />
                    {scan.result.counts[severity]} {severity}
                  </button>
                </span>
              ))}
            </p>
          ) : null}
          <div className="inspector">
            <div className="rail" ref={listRef} role="listbox" aria-label="Findings">
              {findings.length === 0 ? (
                <p className="rail-empty">No findings at this filter.</p>
              ) : (
                findings.map((finding) => (
                  <button
                    key={finding.id}
                    type="button"
                    role="option"
                    data-finding-id={finding.id}
                    aria-selected={selected?.id === finding.id}
                    className={selected?.id === finding.id ? "finding active" : "finding"}
                    onClick={() => setSelectedId(finding.id)}
                  >
                    <span className={`pip ${finding.severity}`} aria-hidden="true" />
                    <span className="finding-text">
                      <span className="finding-title">{finding.title}</span>
                      <span className="finding-loc">
                        {finding.file}:{finding.span.startLine}:{finding.span.startColumn}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
            <div className="detail">
              {selected && selectedFile ? (
                <FindingDetail key={selected.id} finding={selected} content={selectedFile.content} />
              ) : (
                <p className="rail-empty">Select a finding to inspect the source.</p>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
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

function CheckIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.2 6.3 4.7 8.8 9.8 3.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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

function FindingDetail({ finding, content }: { finding: Finding; content: string }) {
  const lines = content.split("\n");
  const [fullFile, setFullFile] = useState(false);
  const excerpt = lineWindow(lines.length, finding.span.startLine, finding.span.endLine, fullFile);
  const hitRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const location = `${finding.file}:${finding.span.startLine}:${finding.span.startColumn}`;
  const visible = lines.slice(excerpt.startLine - 1, excerpt.endLine);

  useLayoutEffect(() => {
    const pane = codeRef.current;
    const line = hitRef.current;
    if (!pane) return;
    if (!excerpt.fullFile || !line) {
      pane.scrollTop = 0;
      return;
    }
    if (codePaneIsScrollable(pane.scrollHeight, pane.clientHeight)) {
      const paneRect = pane.getBoundingClientRect();
      const lineRect = line.getBoundingClientRect();
      pane.scrollTop += lineRect.top - paneRect.top - pane.clientHeight / 2 + lineRect.height / 2;
      return;
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    line.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  }, [finding.id, excerpt.fullFile, excerpt.startLine, content]);

  function showFullFile() {
    setFullFile(true);
  }

  return (
    <article className="detail-body">
      <h1 className="detail-title">{finding.title}</h1>
      <p className="detail-meta">
        <span className="detail-area">{areaTitle(finding.ruleId, finding.category)}</span>
        <span className="dot">·</span>
        <span className="target" title={location}>
          {location}
        </span>
      </p>
      <section className="prose">
        <h2>Why it matters</h2>
        <p>{finding.exploit}</p>
      </section>
      <section className="prose">
        <h2>How to fix</h2>
        <p>{finding.fix}</p>
      </section>
      {finding.evidence ? (
        <p className="evidence-line">
          <SourceText text={finding.evidence} />
        </p>
      ) : null}
      <div className="code-viewer">
        {excerpt.canToggle ? (
          <div className="code-toolbar">
            <span className="code-file" title={finding.file}>
              {finding.file}
            </span>
            <button type="button" className="code-toggle" onClick={() => setFullFile((open) => !open)}>
              {fullFileToggleLabel(excerpt.fullFile, excerpt.totalLines)}
            </button>
          </div>
        ) : null}
        <div className={excerpt.fullFile ? "code is-full" : "code"} ref={codeRef} role="region" aria-label="Source evidence">
          {excerpt.hiddenAbove > 0 ? (
            <button type="button" className="code-gap" onClick={showFullFile}>
              {hiddenLinesLabel(excerpt.hiddenAbove, "above")}
            </button>
          ) : null}
          {visible.map((line, index) => {
            const n = excerpt.startLine + index;
            const hit = isFlaggedLine(n, finding.span.startLine, finding.span.endLine);
            return (
              <div key={n} ref={hit && n === finding.span.startLine ? hitRef : undefined} className={hit ? `code-line hit ${finding.severity}` : "code-line"}>
                <span className="ln">{n}</span>
                <span className="src">
                  <SourceText text={line} />
                </span>
              </div>
            );
          })}
          {excerpt.hiddenBelow > 0 ? (
            <button type="button" className="code-gap" onClick={showFullFile}>
              {hiddenLinesLabel(excerpt.hiddenBelow, "below")}
            </button>
          ) : null}
        </div>
        {excerpt.canToggle && excerpt.fullFile ? (
          <div className="code-toolbar footer">
            <button type="button" className="code-toggle" onClick={() => setFullFile(false)}>
              {fullFileToggleLabel(true, excerpt.totalLines)}
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function SourceText({ text }: { text: string }) {
  const revealed = revealHidden(text) || " ";
  const nodes: React.ReactNode[] = [];
  let last = 0;
  const re = new RegExp(MARKER.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(revealed))) {
    if (match.index > last) nodes.push(...commentParts(revealed.slice(last, match.index), last));
    nodes.push(
      <span key={`m-${match.index}`} className="marker">
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < revealed.length) nodes.push(...commentParts(revealed.slice(last), last));
  return <>{nodes}</>;
}

function commentParts(text: string, keyBase: number): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const re = /<!--[\s\S]*?-->/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    nodes.push(
      <span key={`c-${keyBase}-${match.index}`} className="comment">
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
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
