export type AppRoute =
  | { kind: "home" }
  | { kind: "sponsor" }
  | { kind: "report"; id: string }
  | { kind: "github-report"; owner: string; repo: string };

const OWNER = /^[A-Za-z0-9_.-]+$/;
const REPORT_ID = /^[A-Za-z0-9._:-]+$/;

export function parseAppPath(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/sponsor") return { kind: "sponsor" };
  const github = path.match(/^\/r\/github\/([^/]+)\/([^/]+)$/);
  if (github) {
    const owner = decodeURIComponent(github[1] ?? "");
    const repo = decodeURIComponent(github[2] ?? "").replace(/\.git$/i, "");
    if (OWNER.test(owner) && OWNER.test(repo)) {
      return { kind: "github-report", owner: owner.toLowerCase(), repo: repo.toLowerCase() };
    }
  }
  const report = path.match(/^\/r\/([^/]+)$/);
  if (report) {
    const id = decodeURIComponent(report[1] ?? "");
    if (id && id !== "github" && REPORT_ID.test(id)) return { kind: "report", id };
  }
  return { kind: "home" };
}

export function reportPath(route: Extract<AppRoute, { kind: "report" | "github-report" }>): string {
  if (route.kind === "github-report") return `/r/github/${route.owner}/${route.repo}`;
  return `/r/${encodeURIComponent(route.id)}`;
}

export function githubReportPath(owner: string, repo: string): string {
  return `/r/github/${owner.toLowerCase()}/${repo.replace(/\.git$/i, "").toLowerCase()}`;
}
