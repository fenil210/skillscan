import { useEffect, useMemo, useState } from "react";
import { revealHidden, type Finding, type Severity } from "@skillscan/core";
import { fetchSamples, runScan, SEVERITIES, type SampleMeta, type ScanResponse } from "./api";

type Mode = "paste" | "url" | "github";

export function App() {
  const [mode, setMode] = useState<Mode>("paste");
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

  useEffect(() => {
    fetchSamples().then(setSamples).catch((err: unknown) => setError(err instanceof Error ? err.message : "Failed to load samples"));
  }, []);

  const findings = useMemo(() => {
    if (!scan) return [];
    return scan.result.findings.filter((f) => filter === "all" || f.severity === filter);
  }, [scan, filter]);

  const selected = findings.find((f) => f.id === selectedId) ?? findings[0] ?? null;
  const selectedFile = scan?.files.find((f) => f.path === selected?.file) ?? scan?.files[0] ?? null;

  async function scanPayload(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const next = await runScan(payload);
      setScan(next);
      setSelectedId(next.result.findings[0]?.id ?? null);
      setFilter("all");
      window.requestAnimationFrame(() => {
        document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
    else await scanPayload({ mode, url });
  }

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(null), 1200);
  }

  return (
    <div className="shell">
      <header className="top">
        <div>
          <div className="brand">skillscan</div>
          <div className="sub">MCP and agent skill audit</div>
        </div>
        <div className="top-meta">static analysis · no execution</div>
      </header>

      <section className="panel input-panel">
        <div className="tabs" role="tablist">
          {(["paste", "url", "github"] as Mode[]).map((item) => (
            <button key={item} className={mode === item ? "tab active" : "tab"} onClick={() => setMode(item)} type="button">
              {item === "paste" ? "Paste" : item === "url" ? "URL" : "GitHub"}
            </button>
          ))}
        </div>
        <form onSubmit={onSubmit}>
          {mode === "paste" ? (
            <>
              <label className="field">
                <span>Filename</span>
                <input value={filename} onChange={(e) => setFilename(e.target.value)} spellCheck={false} />
              </label>
              <label className="field">
                <span>Content</span>
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste SKILL.md, mcp.json, or MCP server source"
                  spellCheck={false}
                />
              </label>
            </>
          ) : (
            <label className="field">
              <span>{mode === "github" ? "GitHub repository or file URL" : "HTTPS URL to SKILL.md or mcp.json"}</span>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={mode === "github" ? "https://github.com/owner/repo" : "https://example.com/SKILL.md"}
                spellCheck={false}
              />
            </label>
          )}
          <div className="actions">
            <button className="primary" type="submit" disabled={busy}>
              {busy ? "Scanning…" : "Scan"}
            </button>
            {error ? <span className="error">{error}</span> : null}
          </div>
        </form>
        <div className="samples">
          {samples.map((sample) => (
            <button
              key={sample.id}
              type="button"
              className="sample"
              onClick={() => scanPayload({ mode: "sample", id: sample.id })}
              disabled={busy}
            >
              <strong>{sample.name}</strong>
              <span>{sample.summary}</span>
            </button>
          ))}
        </div>
      </section>

      {scan ? (
        <section className="results" id="results">
          <div className="scorebar panel">
            <div className={`grade grade-${scan.result.grade}`}>{scan.result.grade}</div>
            <div>
              <div className="score">{scan.result.score}<span>/100</span></div>
              <div className="sub">Trust score · {scan.result.filesScanned} file(s) · {scan.result.target}</div>
            </div>
            <div className="counts">
              {SEVERITIES.map((severity) => (
                <button
                  key={severity}
                  type="button"
                  className={filter === severity ? `count ${severity} active` : `count ${severity}`}
                  onClick={() => setFilter(filter === severity ? "all" : severity)}
                >
                  <b>{scan.result.counts[severity]}</b>
                  {severity}
                </button>
              ))}
            </div>
            <div className="exports">
              <button type="button" onClick={() => copy("markdown", scan.markdown)}>
                {copied === "markdown" ? "Copied" : "Copy Markdown"}
              </button>
              <button type="button" onClick={() => copy("json", JSON.stringify(scan.result, null, 2))}>
                {copied === "json" ? "Copied" : "Copy JSON"}
              </button>
              <button type="button" onClick={() => copy("sarif", JSON.stringify(scan.sarif, null, 2))}>
                {copied === "sarif" ? "Copied" : "Copy SARIF"}
              </button>
            </div>
          </div>

          <div className="split">
            <div className="panel findings">
              <div className="panel-h">Findings {filter !== "all" ? `· ${filter}` : ""}</div>
              {findings.length === 0 ? (
                <div className="empty">{filter === "all" ? "No findings." : "No findings at this filter."}</div>
              ) : (
                findings.map((finding) => (
                  <button
                    key={finding.id}
                    type="button"
                    className={selected?.id === finding.id ? "finding active" : "finding"}
                    onClick={() => setSelectedId(finding.id)}
                  >
                    <span className={`sev ${finding.severity}`}>{finding.severity}</span>
                    <span className="finding-title">{finding.title}</span>
                    <span className="finding-loc">
                      {finding.file}:{finding.span.startLine}:{finding.span.startColumn}
                    </span>
                  </button>
                ))
              )}
            </div>
            <div className="panel evidence">
              <div className="panel-h">Evidence</div>
              {selected && selectedFile ? (
                <Evidence finding={selected} content={selectedFile.content} />
              ) : (
                <div className="empty">Select a finding to inspect the source.</div>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="panel hint">
          Paste a skill or MCP file, fetch a public URL, or run one of the built-in samples. Findings include exact spans, hidden Unicode markers, and a concrete fix.
        </section>
      )}
    </div>
  );
}

function Evidence({ finding, content }: { finding: Finding; content: string }) {
  const lines = content.split("\n");
  return (
    <div className="evidence-body">
      <div className="meta-grid">
        <div><span>Rule</span>{finding.ruleId}</div>
        <div><span>Category</span>{finding.category}</div>
        <div><span>Location</span>{finding.file}:{finding.span.startLine}:{finding.span.startColumn}</div>
      </div>
      <p>{finding.message}</p>
      <p><strong>Exploit.</strong> {finding.exploit}</p>
      <p><strong>Fix.</strong> {finding.fix}</p>
      {finding.evidence ? <pre className="decoded">{revealHidden(finding.evidence)}</pre> : null}
      <pre className="code">
        {lines.map((line, index) => {
          const n = index + 1;
          const hit = n >= finding.span.startLine && n <= finding.span.endLine;
          return (
            <div key={n} className={hit ? "code-line hit" : "code-line"}>
              <span className="ln">{n}</span>
              <span className="src">{revealHidden(line) || " "}</span>
            </div>
          );
        })}
      </pre>
    </div>
  );
}
