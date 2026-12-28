import { useEffect, useMemo, useRef, useState } from "react";
import type { Severity } from "@skillscan/core";
import { fetchGithubReport, fetchReport } from "./api";
import { githubReportPath, reportPath, type AppRoute } from "./route";
import { normalizeReportPayload, type NormalizedReport } from "./reportPayload";
import { reportUrlForGithub, reportUrlForId } from "./share";
import { ScanResults, ScanSkeleton, visibleSeverities } from "./ScanResults";

export function ReportView({
  route,
  copied,
  copy,
}: {
  route: Extract<AppRoute, { kind: "report" | "github-report" }>;
  copied: string | null;
  copy: (label: string, value: string) => void;
}) {
  const [report, setReport] = useState<NormalizedReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [filter, setFilter] = useState<Severity | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setError(null);
    const load = route.kind === "github-report" ? fetchGithubReport(route.owner, route.repo) : fetchReport(route.id);
    load
      .then((body) => {
        if (cancelled) return;
        const next = normalizeReportPayload(body);
        setReport(next);
        setSelectedId(next.result.findings[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "This report is not available.");
      });
    return () => {
      cancelled = true;
    };
  }, [route]);

  const findings = useMemo(() => {
    if (!report) return [];
    return report.result.findings.filter((finding) => filter === "all" || finding.severity === filter);
  }, [report, filter]);
  const selected = findings.find((finding) => finding.id === selectedId) ?? findings[0] ?? null;
  const selectedFile = report?.files.find((file) => file.path === selected?.file) ?? report?.files[0] ?? null;

  const owner = route.kind === "github-report" ? route.owner : report?.githubOwner;
  const repo = route.kind === "github-report" ? route.repo : report?.githubRepo;
  const reportUrl =
    route.kind === "github-report"
      ? reportUrlForGithub(route.owner, route.repo)
      : report?.reportId
        ? reportUrlForId(report.reportId)
        : reportUrlForId(route.id);

  return (
    <section className="report-view" aria-labelledby="report-title">
      <p className="report-kicker">Permanent report</p>
      <h1 id="report-title" className="report-title">
        {route.kind === "github-report" ? `${route.owner}/${route.repo}` : `Report ${route.id}`}
      </h1>
      <p className="report-path">{route.kind === "github-report" ? githubReportPath(route.owner, route.repo) : reportPath(route)}</p>
      {error ? (
        <p className="error" role="status">
          {error.endsWith(".") ? error : `${error}.`} Scan the repository from the home page, then open this report again after it is published.
        </p>
      ) : null}
      {!report && !error ? <ScanSkeleton /> : null}
      {report ? (
        <ScanResults
          scan={report}
          filesOpen={filesOpen}
          onToggleFiles={() => setFilesOpen((open) => !open)}
          visibleCounts={visibleSeverities(report)}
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
      ) : null}
    </section>
  );
}
