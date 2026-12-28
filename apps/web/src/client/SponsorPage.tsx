import { useEffect, useState } from "react";
import { SPONSOR_TIER_LABEL, SPONSOR_TIERS, type SponsorTier } from "../shared/sponsors";
import { submitSponsorInquiry } from "./api";

const EMPTY = {
  company: "",
  contactName: "",
  email: "",
  tier: "founding_sponsor" as SponsorTier,
  note: "",
};

export function SponsorPage() {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Sponsor SkillScan";
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const id = await submitSponsorInquiry(form);
      setSavedId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send that inquiry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="sponsor-page">
      <h1 className="sponsor-title">Sponsor SkillScan</h1>
      <p className="lede">
        SkillScan is an independent scanner for MCP servers and agent skills. Sponsorship and paid plans pay for hosting
        and continued rule work. They do not buy a score, a grade, or a quieter finding.
      </p>

      <section className="sponsor-section" aria-labelledby="direct-sponsor-title">
        <h2 id="direct-sponsor-title">Direct sponsorship</h2>
        <p>
          One Founding Sponsor slot is open at $500/mo. The standard rate is $1,500/mo once traffic scales. The slot is a
          single hairline line, <span className="sponsor-sample">Supported by [Name] - [one-line tagline]</span>, on scan
          results and the weekly public index.
        </p>
        <p>
          Scoring stays independent. Sponsors never alter threat scores, grades, or benchmark findings. Invoicing and
          checkout go through Polar.sh.
        </p>
      </section>

      <section className="sponsor-section" aria-labelledby="plans-title">
        <h2 id="plans-title">SkillScan Pro / CI and Org</h2>
        <p>The public scanner stays free. Paid plans add private monitoring for teams that already run SkillScan in CI.</p>
        <dl className="plan-list">
          <div className="plan-row">
            <dt>Free forever</dt>
            <dd>CLI, web scanner, public GitHub repo index, README badges, and SARIF export.</dd>
          </div>
          <div className="plan-row">
            <dt>Pro / CI, $29/mo</dt>
            <dd>Private repo scheduled rescans, PR rug-pull diff alerts, and Slack or webhook notifications.</dd>
          </div>
          <div className="plan-row">
            <dt>Org, $149/mo</dt>
            <dd>Custom org rule packs, team policy gates, and a multi-repo dashboard.</dd>
          </div>
        </dl>
      </section>

      <section className="sponsor-section" aria-labelledby="inquiry-title">
        <h2 id="inquiry-title">Inquiry and early access</h2>
        {savedId ? (
          <p className="sponsor-confirm" role="status">
            Received. We will reply by email.
          </p>
        ) : (
          <form className="sponsor-form" onSubmit={(event) => void onSubmit(event)}>
            <label className="field">
              <span>Company or GitHub handle</span>
              <input
                value={form.company}
                onChange={(event) => setForm((current) => ({ ...current, company: event.target.value }))}
                autoComplete="organization"
                required
              />
            </label>
            <label className="field">
              <span>Contact name</span>
              <input
                value={form.contactName}
                onChange={(event) => setForm((current) => ({ ...current, contactName: event.target.value }))}
                autoComplete="name"
                required
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                value={form.email}
                onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                autoComplete="email"
                required
              />
            </label>
            <label className="field">
              <span>Interest</span>
              <select
                value={form.tier}
                onChange={(event) => setForm((current) => ({ ...current, tier: event.target.value as SponsorTier }))}
              >
                {SPONSOR_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {SPONSOR_TIER_LABEL[tier]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Short note</span>
              <textarea
                value={form.note}
                onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
                placeholder="What you want to sponsor, or which repos you need to watch."
              />
            </label>
            <div className="form-actions">
              <button className={busy ? "scan is-busy" : "scan"} type="submit" disabled={busy}>
                {busy ? "Sending" : "Send inquiry"}
              </button>
              <p className="error" role="status">
                {error ?? ""}
              </p>
            </div>
          </form>
        )}
      </section>
    </article>
  );
}
