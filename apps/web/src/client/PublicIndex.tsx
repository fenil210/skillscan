import { useEffect, useMemo, useState } from "react";
import { INDEX_ENTRIES, INDEX_SCANNED_ON, type IndexEntry, type IndexKind } from "../shared/benchmarkData";
import { fetchPublicIndex } from "./api";
import { EcosystemStrip } from "./EcosystemStrip";
import {
  DEFAULT_INDEX_FILTERS,
  facetCounts,
  filtersAreActive,
  findingSummary,
  formatAverage,
  optionIsDisabled,
  queryIndex,
  showingLabel,
  summarizeEntries,
  type GradeFilter,
  type KindFilter,
  type SortKey,
  type StatusFilter,
} from "./indexQuery";

const PAGE_SIZE = 25;

const SORT_OPTIONS: Array<{ id: SortKey; label: string }> = [
  { id: "score-asc", label: "Lowest score first" },
  { id: "score-desc", label: "Highest score first" },
  { id: "name", label: "Name A–Z" },
];

export function PublicIndex({
  onScanLive,
  busy,
  refreshKey,
}: {
  onScanLive: (url: string) => void;
  busy: boolean;
  refreshKey: number;
}) {
  const [entries, setEntries] = useState<IndexEntry[]>(INDEX_ENTRIES);
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [grade, setGrade] = useState<GradeFilter>("any");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("score-asc");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPublicIndex()
      .then((items) => {
        if (!cancelled && items.length > 0) setEntries(items);
      })
      .catch(() => {
        if (!cancelled) setEntries((current) => (current.length > 0 ? current : INDEX_ENTRIES));
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const skills = useMemo(() => entries.filter((entry) => entry.kind === "skill"), [entries]);
  const servers = useMemo(() => entries.filter((entry) => entry.kind === "mcp"), [entries]);
  const skillSummary = useMemo(() => summarizeEntries(skills), [skills]);
  const mcpSummary = useMemo(() => summarizeEntries(servers), [servers]);
  const overall = useMemo(() => summarizeEntries(entries), [entries]);

  const filters = useMemo(() => ({ kind, status, grade, search }), [kind, status, grade, search]);
  const counts = useMemo(() => facetCounts(entries, filters), [entries, filters]);
  const filtersActive = filtersAreActive(filters);

  const matches = useMemo(
    () => queryIndex(entries, { ...filters, sort }),
    [entries, filters, sort],
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [kind, status, grade, search, sort]);

  function resetFilters() {
    setKind(DEFAULT_INDEX_FILTERS.kind);
    setStatus(DEFAULT_INDEX_FILTERS.status);
    setGrade(DEFAULT_INDEX_FILTERS.grade);
    setSearch(DEFAULT_INDEX_FILTERS.search);
  }

  const visible = matches.slice(0, visibleCount);
  const remaining = Math.max(0, matches.length - visible.length);

  return (
    <>
    <EcosystemStrip entries={entries} grade={grade} onGrade={setGrade} />
    <section className="index" id="public-index" aria-labelledby="public-index-title">
      <h2 id="public-index-title">Public index</h2>
      <p className="index-lede">
        {INDEX_SCANNED_ON}
        <span className="dot"> · </span>
        {skills.length} Agent Skills · {servers.length} MCP Servers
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
        <div className="index-filters">
          <FilterGroup
            label="Type"
            value={kind}
            onChange={setKind}
            options={[
              { id: "all", label: "All", count: counts.kind.all },
              { id: "skill", label: "Skills", count: counts.kind.skill },
              { id: "mcp", label: "MCPs", count: counts.kind.mcp },
            ]}
          />
          <FilterGroup
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "all", label: "All", count: counts.status.all },
              { id: "flagged", label: "Flagged", count: counts.status.flagged },
              { id: "clean", label: "Clean", count: counts.status.clean },
            ]}
          />
          <FilterGroup
            label="Grade"
            value={grade}
            onChange={setGrade}
            options={[
              { id: "any", label: "Any", count: counts.grade.any },
              { id: "A", label: "A", count: counts.grade.A },
              { id: "BC", label: "B–C", count: counts.grade.BC },
              { id: "DF", label: "D–F", count: counts.grade.DF },
            ]}
          />
        </div>

        <div className="index-query">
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
      </div>

      <div className="index-toolbar">
        <p className="index-count" aria-live="polite">
          {showingLabel(matches.length, entries.length)}
        </p>
        {filtersActive ? (
          <button type="button" className="index-reset" onClick={resetFilters}>
            Reset
          </button>
        ) : null}
      </div>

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
    </>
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
  const panelId = `index-detail-${cssSafe(entry.id)}`;
  const github = isGithubHref(entry.githubUrl);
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
              {github ? "Open on GitHub" : "Open"}
            </a>
            {githubRepoPath(entry.repo) ? (
              <a className="index-github" href={githubRepoPath(entry.repo)!}>
                Report
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}

function FilterGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string; count: number }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="index-filter">
      <span className="index-filter-label">{label}</span>
      <div className="modes" role="group" aria-label={label}>
        {options.map((item) => {
          const selected = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              disabled={optionIsDisabled(item.count, selected)}
              className={selected ? "mode active" : "mode"}
              onClick={() => onChange(item.id)}
            >
              {item.label}
              <span className="index-filter-count">{item.count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function kindLabel(kind: IndexKind): string {
  return kind === "skill" ? "Skill" : "MCP";
}

function isGithubHref(href: string): boolean {
  try {
    const host = new URL(href).hostname.replace(/^www\./, "").toLowerCase();
    return host === "github.com" || host === "raw.githubusercontent.com";
  } catch {
    return false;
  }
}

function cssSafe(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]+/g, "-");
}

function githubRepoPath(repo: string): string | null {
  const match = repo.trim().match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) return null;
  return `/r/github/${match[1]!.toLowerCase()}/${match[2]!.toLowerCase()}`;
}
