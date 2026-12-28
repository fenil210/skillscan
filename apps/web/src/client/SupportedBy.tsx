import { useEffect, useState } from "react";
import type { ActiveSponsor } from "../shared/sponsors";
import { fetchActiveSponsors } from "./api";

export function SupportedBy() {
  const [sponsor, setSponsor] = useState<ActiveSponsor | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchActiveSponsors()
      .then((items) => {
        if (!cancelled) setSponsor(items[0] ?? null);
      })
      .catch(() => {
        if (!cancelled) setSponsor(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!sponsor) return null;

  const name = sponsor.url ? (
    <a href={sponsor.url} target="_blank" rel="noreferrer">
      {sponsor.name}
    </a>
  ) : (
    sponsor.name
  );

  return (
    <p className="supported-by">
      Supported by {name}
      {sponsor.tagline ? ` - ${sponsor.tagline}` : ""}
    </p>
  );
}
