import { useState } from "react";
import type { ScanResponse } from "./api";
import { badgeMarkdown, badgeSvgUrl, shareIntentUrl, shareText } from "./share";

export function ShareBar({
  scan,
  reportUrl,
  owner,
  repo,
  copied,
  copy,
}: {
  scan: ScanResponse;
  reportUrl: string | null;
  owner?: string;
  repo?: string;
  copied: string | null;
  copy: (label: string, value: string) => void;
}) {
  const [badgeOpen, setBadgeOpen] = useState(false);
  const canBadge = Boolean(owner && repo);
  const tweet = shareText(scan.result, reportUrl ?? "https://skillscan.knocklane.dev", scan.result.target);

  return (
    <div className="share-bar">
      <button
        type="button"
        className="export"
        disabled={!reportUrl}
        onClick={() => reportUrl && copy("report-link", reportUrl)}
      >
        {copied === "report-link" ? "Copied" : "Copy Report Link"}
      </button>
      {canBadge ? (
        <div className="badge-wrap">
          <button type="button" className="export" aria-expanded={badgeOpen} onClick={() => setBadgeOpen((open) => !open)}>
            Copy README Badge
          </button>
          {badgeOpen ? (
            <div className="badge-pop" role="dialog" aria-label="README badge">
              <img className="badge-preview" src={badgeSvgUrl(owner!, repo!)} alt={`SkillScan badge for ${owner}/${repo}`} />
              <code className="badge-md">{badgeMarkdown(owner!, repo!)}</code>
              <button type="button" className="export" onClick={() => copy("badge", badgeMarkdown(owner!, repo!))}>
                {copied === "badge" ? "Copied" : "Copy Markdown"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <a className="export share-x" href={shareIntentUrl(tweet)} target="_blank" rel="noreferrer">
        Share on X
      </a>
    </div>
  );
}
