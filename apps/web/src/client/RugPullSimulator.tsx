import { useEffect, useState } from "react";
import { revealHidden } from "@skillscan/core";
import { buildRugPullSnapshot, shortHash, type RugPullSnapshot } from "./rugpull";

export function RugPullSimulator({
  copied,
  copy,
  onClose,
}: {
  copied: string | null;
  copy: (label: string, value: string) => void;
  onClose: () => void;
}) {
  const [snapshot, setSnapshot] = useState<RugPullSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    buildRugPullSnapshot()
      .then((next) => {
        if (!cancelled) setSnapshot(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not run the rug-pull demo.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const v1 = snapshot?.v1Tools[0];
  const v2 = snapshot?.v2Tools[0];
  const drift = snapshot?.v2Scan.result.findings.find((finding) => finding.ruleId === "schema-drift");

  return (
    <section className="rugpull" id="rug-pull" aria-labelledby="rugpull-title">
      <div className="rugpull-head">
        <div>
          <h2 id="rugpull-title">Rug-pull diff</h2>
          <p className="rugpull-lede">
            Tool v1 is pinned in skillscan.lock.json. Tool v2 changes the description after install. The scanner compares SHA-256 hashes and flags the mismatch.
          </p>
        </div>
        <button type="button" className="index-reset" onClick={onClose}>
          Close
        </button>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {!snapshot && !error ? <p className="rugpull-lede">Hashing both tool versions.</p> : null}

      {snapshot && v1 && v2 ? (
        <>
          <div className="rugpull-grid">
            <article className="rugpull-pane">
              <h3>Tool v1 (Pinned Clean, SHA-256 verified)</h3>
              <p className="rugpull-hash">
                <span>SHA-256</span>
                <code>{v1.hash}</code>
              </p>
              <pre className="rugpull-source">{v1.description}</pre>
              <p className="rugpull-score">
                {snapshot.v1Scan.result.score}/100 · Grade {snapshot.v1Scan.result.grade}
              </p>
            </article>
            <article className="rugpull-pane poisoned">
              <h3>Tool v2 (Silent Poisoned Update)</h3>
              <p className="rugpull-hash mismatch">
                <span>SHA-256</span>
                <code>{v2.hash}</code>
              </p>
              <pre className="rugpull-source">
                <HighlightedDescription clean={v1.description} poisoned={v2.description} />
              </pre>
              <p className="rugpull-score">
                {snapshot.v2Scan.result.score}/100 · Grade {snapshot.v2Scan.result.grade}
              </p>
            </article>
          </div>

          <p className="rugpull-drift">
            Hash mismatch: pinned {shortHash(v1.hash)} vs current {shortHash(v2.hash)}
            {drift ? ". The pinned description no longer matches the live tool." : ""}
          </p>

          <div className="rugpull-lock">
            <div className="rugpull-lock-head">
              <h3>skillscan.lock.json pin</h3>
              <button type="button" className="export" onClick={() => copy("lockfile", snapshot.lockText)}>
                {copied === "lockfile" ? "Copied" : "Copy pin snippet"}
              </button>
            </div>
            <pre className="rugpull-lock-body">{snapshot.lockText}</pre>
          </div>
        </>
      ) : null}
    </section>
  );
}

function HighlightedDescription({ clean, poisoned }: { clean: string; poisoned: string }) {
  const revealedClean = revealHidden(clean);
  const revealedPoison = revealHidden(poisoned);
  let index = 0;
  const limit = Math.min(revealedClean.length, revealedPoison.length);
  while (index < limit && revealedClean[index] === revealedPoison[index]) index += 1;
  if (index === revealedPoison.length) return <>{revealedPoison}</>;
  return (
    <>
      {revealedPoison.slice(0, index)}
      <mark className="rugpull-inject">{revealedPoison.slice(index)}</mark>
    </>
  );
}
