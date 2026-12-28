export const SPONSOR_TIERS = ["founding_sponsor", "pro_ci_waitlist", "org_waitlist"] as const;

export type SponsorTier = (typeof SPONSOR_TIERS)[number];

export interface ActiveSponsor {
  id: string;
  name: string;
  tagline: string;
  url: string;
  slot: string;
}

export interface SponsorInquiryInput {
  company: string;
  contactName: string;
  email: string;
  tier: SponsorTier;
  note: string;
}

export const SPONSOR_TIER_LABEL: Record<SponsorTier, string> = {
  founding_sponsor: "Founding Sponsor ($500/mo)",
  pro_ci_waitlist: "SkillScan Pro / CI ($29/mo)",
  org_waitlist: "SkillScan Org ($149/mo)",
};

export function isSponsorTier(value: unknown): value is SponsorTier {
  return typeof value === "string" && (SPONSOR_TIERS as readonly string[]).includes(value);
}

export function supportedByLine(name: string, tagline: string): string {
  const cleanName = name.trim();
  const cleanTagline = tagline.trim();
  if (!cleanTagline) return `Supported by ${cleanName}`;
  return `Supported by ${cleanName} - ${cleanTagline}`;
}
