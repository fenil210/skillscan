import { formatAverage, type GradeFilter } from "./indexQuery";
import { bucketLabel, bucketShare, gradeDistribution, type GradeBucket } from "./ecosystem";
import type { IndexEntry } from "../shared/benchmarkData";

const BUCKETS: GradeBucket[] = ["A", "BC", "DF"];

export function EcosystemStrip({
  entries,
  grade,
  onGrade,
}: {
  entries: IndexEntry[];
  grade: GradeFilter;
  onGrade: (grade: GradeFilter) => void;
}) {
  const dist = gradeDistribution(entries);
  const selected = grade === "any" ? null : grade;

  return (
    <section className="ecosystem" aria-labelledby="ecosystem-title">
      <div className="ecosystem-head">
        <h2 id="ecosystem-title">State of the ecosystem</h2>
        <p className="ecosystem-stats">
          <span>{dist.total} targets</span>
          <span className="dot"> · </span>
          <span>{dist.clean} clean</span>
          <span className="dot"> · </span>
          <span>{dist.flagged} flagged</span>
          <span className="dot"> · </span>
          <span>avg {formatAverage(dist.averageScore)}</span>
        </p>
      </div>
      <div className="grade-bar" role="group" aria-label="Grade distribution">
        <svg className="grade-bar-svg" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
          {stackedRects(dist).map((rect) => (
            <rect key={rect.bucket} x={rect.x} y="0" width={rect.width} height="8" className={`grade-bar-seg ${rect.bucket}`} />
          ))}
        </svg>
        <div className="grade-bar-hits">
          {BUCKETS.map((bucket) => {
            const count = dist[bucket];
            const active = selected === bucket;
            return (
              <button
                key={bucket}
                type="button"
                className={active ? `grade-hit ${bucket} active` : `grade-hit ${bucket}`}
                style={{ flexGrow: Math.max(count, dist.total === 0 ? 1 : 0), flexBasis: 0 }}
                aria-pressed={active}
                disabled={count === 0 && !active}
                onClick={() => onGrade(active ? "any" : bucket)}
              >
                <span className="sr">
                  Filter index to grade {bucketLabel(bucket)}, {count} of {dist.total}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="grade-legend">
        {BUCKETS.map((bucket, index) => (
          <span key={bucket}>
            {index > 0 ? <span className="dot"> · </span> : null}
            <button
              type="button"
              className={selected === bucket ? `grade-legend-btn ${bucket} active` : `grade-legend-btn ${bucket}`}
              aria-pressed={selected === bucket}
              onClick={() => onGrade(selected === bucket ? "any" : bucket)}
            >
              {bucketLabel(bucket)} {dist[bucket]}
              <span className="grade-share"> {Math.round(bucketShare(dist[bucket], dist.total) * 100)}%</span>
            </button>
          </span>
        ))}
      </p>
    </section>
  );
}

function stackedRects(dist: { total: number; A: number; BC: number; DF: number }) {
  if (dist.total === 0) return [];
  let x = 0;
  return BUCKETS.flatMap((bucket) => {
    const width = (dist[bucket] / dist.total) * 100;
    const rect = { bucket, x, width };
    x += width;
    return width > 0 ? [rect] : [];
  });
}
