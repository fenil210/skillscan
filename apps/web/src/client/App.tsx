import { useEffect, useMemo, useRef, useState } from "react";
import { revealHidden, type Finding, type Severity } from "@skillscan/core";
import { fetchSamples, runScan, SEVERITIES, type SampleMeta, type ScanResponse } from "./api";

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
  const [samples, setSamples] = useState<SampleMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [filter, setFilter] = useState<Severity | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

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
    setBusy(true);
    setError(null);
    try {
      const next = await runScan(payload);
      setScan(next);
      setSelectedId(next.result.findings[0]?.id ?? null);
      setFilter("all");
      window.requestAnimationFrame(() => {
        document.getElementById("results")?.scrollIntoView({ block: "start" });
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === "paste") await scanPayload({ mode: "paste", filename, content });
    else await scanPayload({ mode: "github", url });
  }

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied((current) => (current === label ? null : current)), 1500);
  }

  const visibleCounts = scan
    ? SEVERITIES.filter((severity) => scan.result.counts[severity] > 0)
    : [];

  return (
    <div className="app">
      <header className="header">
        <a className="wordmark" href="/">
          skillscan
        </a>
        <nav className="header-links" aria-label="Project">
          <a href="https://github.com/fenil210/skillscan#cli">CLI</a>
          <a href="https://github.com/fenil210/skillscan">GitHub</a>
        </nav>
      </header>

      <main className="main">
        <p className="lede">Scan MCP servers and agent skills for prompt injection, tool poisoning, and secret exfiltration.</p>

        <section className="composer" aria-label="Scan input">
          <div className="modes" role="tablist" aria-label="Input mode">
            {(["github", "paste"] as Mode[]).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={mode === item}
                className={mode === item ? "mode active" : "mode"}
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
              )}
            </div>
            <div className="form-actions">
              <button className="scan" type="submit" disabled={busy}>
                {busy ? "Scanning" : "Scan"}
              </button>
              <p className="error" role="status">
                {error ?? ""}
              </p>
            </div>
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

        {scan ? (
          <section className="results" id="results" aria-live="polite">
            <div className="verdict">
              <div className="verdict-main">
                <p className={`score grade-${scan.result.grade}`}>
                  <span className="score-num">{scan.result.score}</span>
                  <span className="score-den">/100</span>
                </p>
                <div className="verdict-copy">
                  <p className="verdict-title">
                    {scan.result.findings.length === 0 ? "No findings" : `${scan.result.findings.length} finding${scan.result.findings.length === 1 ? "" : "s"}`}
                    <span className="grade-label">Grade {scan.result.grade}</span>
                  </p>
                  <p className="verdict-meta">
                    {scan.result.filesScanned} file{scan.result.filesScanned === 1 ? "" : "s"}
                    <span className="dot">·</span>
                    <span className="target" title={scan.files.map((file) => file.path).join(", ") || scan.result.target}>
                      {scan.files.map((file) => file.path).join(", ") || scan.result.target}
                    </span>
                  </p>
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
                  ) : (
                    <p className="severity-line clean">Clean pass</p>
                  )}
                </div>
              </div>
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

            {scan.result.findings.length === 0 ? (
              <div className="clean-state">
                <p>No issues matched the current rules.</p>
              </div>
            ) : (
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
                    <FindingDetail finding={selected} content={selectedFile.content} />
                  ) : (
                    <p className="rail-empty">Select a finding to inspect the source.</p>
                  )}
                </div>
              </div>
            )}
          </section>
        ) : null}
      </main>
    </div>
  );
}

function FindingDetail({ finding, content }: { finding: Finding; content: string }) {
  const lines = content.split("\n");
  const hitRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const line = hitRef.current;
    const pane = line?.parentElement;
    if (!line || !pane) return;
    pane.scrollTop = Math.max(0, line.offsetTop - 28);
  }, [finding.id]);

  return (
    <article className="detail-body">
      <h1 className="detail-title">{finding.title}</h1>
      <p className="detail-meta">
        <span>{finding.ruleId}</span>
        {finding.category !== finding.ruleId ? (
          <>
            <span className="dot">·</span>
            <span>{finding.category}</span>
          </>
        ) : null}
        <span className="dot">·</span>
        <span className="target" title={`${finding.file}:${finding.span.startLine}:${finding.span.startColumn}`}>
          {finding.file}:{finding.span.startLine}:{finding.span.startColumn}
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
      <div className="code" role="region" aria-label="Source evidence">
        {lines.map((line, index) => {
          const n = index + 1;
          const hit = n >= finding.span.startLine && n <= finding.span.endLine;
          return (
            <div key={n} ref={hit && n === finding.span.startLine ? hitRef : undefined} className={hit ? `code-line hit ${finding.severity}` : "code-line"}>
              <span className="ln">{n}</span>
              <span className="src">
                <SourceText text={line} />
              </span>
            </div>
          );
        })}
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

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && "escape" in CSS) return CSS.escape(value);
  return value.replace(/"/g, '\\"');
}
