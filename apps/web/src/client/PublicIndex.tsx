import { useEffect, useMemo, useState } from "react";
import { INDEX_ENTRIES, INDEX_SCANNED_ON, type IndexEntry, type IndexKind } from "./benchmarkData";
import {
  findingSummary,
  formatAverage,
  queryIndex,
  summarizeEntries,
  type KindFilter,
  type SortKey,
  type StatusFilter,
} from "./indexQuery";

const PAGE_SIZE = 25;

const KIND_FILTERS: Array<{ id: KindFilter; label: string }> = [
  { id: "all", label: "All (200)" },
  { id: "skill", label: "Agent Skills (100)" },
  { id: "mcp", label: "MCP Servers (100)" },
];

const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "flagged", label: "Flagged" },
  { id: "clean", label: "Clean (100)" },
  { id: "A", label: "A" },
  { id: "BC", label: "B–C" },
  { id: "DF", label: "D–F" },
];

const SORT_OPTIONS: Array<{ id: SortKey; label: string }> = [
  { id: "score-asc", label: "Lowest score first" },
  { id: "score-desc", label: "Highest score first" },
  { id: "name", label: "Name A–Z" },
];

export function PublicIndex({ onScanLive, busy }: { onScanLive: (url: string) => void; busy: boolean }) {
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("score-asc");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const skills = useMemo(() => INDEX_ENTRIES.filter((entry) => entry.kind === "skill"), []);
  const servers = useMemo(() => INDEX_ENTRIES.filter((entry) => entry.kind === "mcp"), []);
  const skillSummary = useMemo(() => summarizeEntries(skills), [skills]);
  const mcpSummary = useMemo(() => summarizeEntries(servers), [servers]);
  const overall = useMemo(() => summarizeEntries(INDEX_ENTRIES), []);

  const matches = useMemo(
    () => queryIndex(INDEX_ENTRIES, { kind, status, search, sort }),
    [kind, status, search, sort],
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [kind, status, search, sort]);

  const visible = matches.slice(0, visibleCount);
  const remaining = Math.max(0, matches.length - visible.length);

  return (
    <section className="index" id="public-index" aria-labelledby="public-index-title">
      <h2 id="public-index-title">Public index</h2>
      <p className="index-lede">
        {INDEX_SCANNED_ON}
        <span className="dot"> · </span>
        100 Agent Skills · 100 MCP Servers
        <span className="dot"> · </span>
        {overall.clean} clean · {overall.flagged} flagged
      </p>
      <p className="index-summary">
        <span>
          Skills {skillSummary.clean} clean · {skillSummary.flagged} flagged · avg {formatAverage(skillSummary.averageScore)}
        </span>
        <span className="dot">·</span>
        <span>
          MCP {mcpSummary.clean} clean · {mcpSummary.flagged} flagged · avg {formatAverage(mcpSummary.averageScore)}
        </span>
      </p>

      <div className="index-controls">
        <div className="modes" role="tablist" aria-label="Target type">
          {KIND_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={kind === item.id}
              className={kind === item.id ? "mode active" : "mode"}
              onClick={() => setKind(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="index-status" role="group" aria-label="Status and grade">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={status === item.id ? "index-chip active" : "index-chip"}
              aria-pressed={status === item.id}
              onClick={() => setStatus(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className="index-search">
          <span className="sr">Filter by name, repo, or rule</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter by name, repo, or rule..."
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </label>

        <label className="index-sort">
          <span className="sr">Sort</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
            {SORT_OPTIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="index-count" aria-live="polite">
        {matches.length === INDEX_ENTRIES.length
          ? `${matches.length} targets`
          : `${matches.length} of ${INDEX_ENTRIES.length} targets`}
      </p>

      {matches.length === 0 ? (
        <p className="index-empty">No targets match this filter.</p>
      ) : (
        <div className="index-list">
          {visible.map((entry) => (
            <IndexRow
              key={entry.id}
              entry={entry}
              expanded={expandedId === entry.id}
              busy={busy}
              onToggle={() => setExpandedId((current) => (current === entry.id ? null : entry.id))}
              onScanLive={onScanLive}
            />
          ))}
        </div>
      )}

      {remaining > 0 ? (
        <div className="index-more">
          <button type="button" className="index-more-btn" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
            Show more
          </button>
          <button type="button" className="index-more-btn" onClick={() => setVisibleCount(matches.length)}>
            Show all
          </button>
        </div>
      ) : null}
    </section>
  );
}

function IndexRow({
  entry,
  expanded,
  busy,
  onToggle,
  onScanLive,
}: {
  entry: IndexEntry;
  expanded: boolean;
  busy: boolean;
  onToggle: () => void;
  onScanLive: (url: string) => void;
}) {
  const panelId = `index-detail-${entry.id}`;
  return (
    <article className={expanded ? "index-item open" : "index-item"}>
      <div className="index-row">
        <div className="index-ident">
          <button type="button" className="index-main" aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>
            <span className="index-name">{entry.name}</span>
          </button>
          <p className="index-meta">
            <span className="index-kind">{kindLabel(entry.kind)}</span>
            <span className="dot">·</span>
            <a className="index-repo" href={entry.githubUrl} target="_blank" rel="noreferrer">
              {entry.repo}
            </a>
          </p>
        </div>
        <p className="index-score">
          <span className="index-score-num">{entry.score}</span>
          <span className="index-score-den">/100</span>
          <span className={`index-grade grade-${entry.grade}`}>{entry.grade}</span>
        </p>
        <p className={entry.findings.length === 0 ? "index-findings clean" : "index-findings"}>{findingSummary(entry)}</p>
        <button type="button" className="index-details" aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>
          {expanded ? "Hide" : "Details"}
        </button>
      </div>
      {expanded ? (
        <div className="index-detail" id={panelId}>
          {entry.description ? <p className="index-desc">{entry.description}</p> : null}
          {entry.findings.length === 0 ? (
            <p className="index-clean">No findings in the scanned files.</p>
          ) : (
            <ol className="index-finding-list">
              {entry.findings.map((finding, index) => (
                <li key={`${finding.ruleId}-${finding.file}-${finding.line}-${index}`}>
                  <p className="index-finding-title">
                    <span className={`pip ${finding.severity}`} aria-hidden="true" />
                    {finding.title}
                    <span className={`index-sev ${finding.severity}`}>{finding.severity}</span>
                  </p>
                  <p className="index-finding-loc">
                    {finding.file}:{finding.line}:{finding.column}
                    <span className="dot"> · </span>
                    {finding.ruleId}
                  </p>
                  <p className="index-finding-why">{finding.why}</p>
                  {finding.excerpt ? <p className="index-snippet">{finding.excerpt}</p> : null}
                  <p className="index-finding-fix">{finding.fix}</p>
                </li>
              ))}
            </ol>
          )}
          <div className="index-detail-actions">
            <button type="button" className="scan" disabled={busy} onClick={() => onScanLive(entry.githubUrl)}>
              Scan live
            </button>
            <a className="index-github" href={entry.githubUrl} target="_blank" rel="noreferrer">
              Open on GitHub
            </a>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function kindLabel(kind: IndexKind): string {
  return kind === "skill" ? "Skill" : "MCP";
}
