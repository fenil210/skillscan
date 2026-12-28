import { useLayoutEffect, useRef, useState } from "react";
import { revealHidden, type Finding, type Severity } from "@skillscan/core";
import { SEVERITIES, type ScanResponse } from "./api";
import { codePaneIsScrollable, fullFileToggleLabel, hiddenLinesLabel, isFlaggedLine, lineWindow } from "./excerpt";
import { areaTitle, displayTarget, filesScannedLabel, spokenCheck, summarizeChecks, viewFilesLabel } from "./present";
import { revealUnicodeTags } from "./demos";
import { ShareBar } from "./ShareBar";

const MARKER = /\[(?:ZWSP|ZWNJ|ZWJ|WJ|BOM|SHY|CGJ|ALM|MVS|LRM|RLM|LRE|RLE|PDF|LRO|RLO|FA|IT|IS|IP|LRI|RLI|FSI|PDI|TAG LANGUAGE|TAG CANCEL|TAG [^\]]+)\]/g;

export function ScanSkeleton() {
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

export function ScanResults({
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
  reportUrl,
  owner,
  repo,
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
  reportUrl: string | null;
  owner?: string;
  repo?: string;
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
          <ShareBar scan={scan} reportUrl={reportUrl} owner={owner} repo={repo} copied={copied} copy={copy} />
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
                <FindingDetail key={selected.id} finding={selected} content={selectedFile.content} copied={copied} copy={copy} />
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

export function visibleSeverities(scan: ScanResponse | null): Severity[] {
  return scan ? SEVERITIES.filter((severity) => scan.result.counts[severity] > 0) : [];
}

function FindingDetail({
  finding,
  content,
  copied,
  copy,
}: {
  finding: Finding;
  content: string;
  copied: string | null;
  copy: (label: string, value: string) => void;
}) {
  const source = sourceForFinding(finding, content);
  const lines = source.content.split("\n");
  const [fullFile, setFullFile] = useState(false);
  const excerpt = lineWindow(lines.length, source.span.startLine, source.span.endLine, fullFile);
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
  }, [finding.id, excerpt.fullFile, excerpt.startLine, source.content]);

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
        <p>{finding.remediation || finding.fix}</p>
        <div className="fix-snippet">
          <button type="button" className="export" onClick={() => copy("fix", finding.remediation || finding.fix)}>
            {copied === "fix" ? "Copied" : "Copy fix"}
          </button>
        </div>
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
            const displayLine = n + source.lineOffset;
            const hit = isFlaggedLine(n, source.span.startLine, source.span.endLine);
            return (
              <div key={n} ref={hit && n === source.span.startLine ? hitRef : undefined} className={hit ? `code-line hit ${finding.severity}` : "code-line"}>
                <span className="ln">{displayLine}</span>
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
  const revealed = revealUnicodeTags(revealHidden(text) || " ");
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

function sourceForFinding(finding: Finding, content: string): {
  content: string;
  span: Finding["span"];
  lineOffset: number;
} {
  const lines = content.split("\n");
  if (finding.span.startLine <= lines.length && finding.span.endLine <= lines.length) {
    return { content, span: finding.span, lineOffset: 0 };
  }
  const snippet = finding.snippet || finding.evidence || finding.title || "";
  const snippetLines = Math.max(1, snippet.split("\n").length);
  return {
    content: snippet,
    span: {
      startLine: 1,
      startColumn: finding.span.startColumn,
      endLine: snippetLines,
      endColumn: finding.span.endColumn,
    },
    lineOffset: Math.max(0, finding.span.startLine - 1),
  };
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.2 6.3 4.7 8.8 9.8 3.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
