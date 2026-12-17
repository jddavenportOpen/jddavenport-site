// ═══════════════════════════════════════════════════════════════════════════
// domains.ts — single source of truth for the life-OS domains.
//
// Root-cause fix (2026-05-25): the domain list was duplicated in
// `src/app/api/sessions/spawn-domain/route.ts` (KNOWN_DOMAINS) and hard-coded
// nowhere on the UI side — which is exactly why the "spawn a domain session"
// feature shipped a backend route with ZERO callers. Everything that needs the
// canonical domain list (the spawn-domain route's allowlist, the /chat domain
// picker, the per-dashboard spawn button, the "Launch all" control) now
// imports from here. Add a domain on disk under ~/clawd/domains/<id>/ → add one
// row here → every surface picks it up.
//
// new-domain.sh auto-appends new entries here — do NOT hand-edit the list
// unless adding a color/blurb tweak.
//
// `id` MUST match the directory name under ~/clawd/domains/ (the bridge scopes
// the spawned session's cwd to ~/clawd/domains/<id>/ and pre-injects that
// domain's CLAUDE.md + config.yaml + state/). `color` mirrors each dashboard's
// accent so the cockpit pane / button reads as "that domain."
// ═══════════════════════════════════════════════════════════════════════════

export interface DomainDef {
  /** Canonical id — must equal the dir name under ~/clawd/domains/. */
  id: string;
  /** Human label for buttons / pane titles. */
  label: string;
  /** Accent hex, matched to the domain dashboard. */
  color: string;
  /** One-line description of what the domain agent owns. */
  blurb: string;
}

export const DOMAINS: DomainDef[] = [
  { id: 'school', label: 'School', color: '#6366F1', blurb: 'MBA coursework, grades, deadlines' },
  { id: 'family', label: 'Family', color: '#F5A623', blurb: 'Household, kids, budget, calendar' },
  { id: 'growth', label: 'Growth', color: '#22C55E', blurb: 'Audience, content, acquisition pipeline' },
  { id: 'ai-foundry', label: 'AI Foundry', color: '#E040FB', blurb: 'BYU AI Foundry org, milestones, stakeholders' },
  { id: 'siemens', label: 'Siemens', color: '#8C939A', blurb: 'Internship deliverables, status, stakeholders' },
  { id: 'consulting', label: 'Consulting', color: '#38BDF8', blurb: 'AI consulting clients, deals, delivery' },
  { id: 'health', label: 'Health', color: '#10B981', blurb: 'Fitness, weight, lifts, habits' },
  { id: 'life-ops', label: 'Life Ops', color: '#A78BFA', blurb: 'Errands, systems, one-off todos' },
  { id: 'mba-office', label: 'MBA Office', color: '#F97316', blurb: 'BYU Marriott MBA Office consulting — alumni portal, admin tools, AI pitch' },
  { id: 'ea', label: 'Executive Assistant', color: '#14B8A6', blurb: 'Calendar hygiene, meeting alerts, email triage, approvals, follow-ups' },
  { id: 'slopes-mortgage', label: 'Slopes Mortgage', color: '#CA8A04', blurb: 'Spanish-first mortgage brokerage + Subefy credit-repair' },
  { id: 'recruiting', label: 'Recruiting', color: '#E11D48', blurb: 'Job search, target dossiers, auto-apply copilot' },
  { id: 'leland', label: 'Leland', color: '#2563EB', blurb: 'AI-Agents coaching on Leland — content, reviews, intro-call briefs' },
  // The id keys ~/clawd/domains/<id>, the bridge seat and each session's domain
  // field, so it stays (a dated KNOWN in scripts/scan-client-bundle.mjs); the
  // label and blurb ship in the root-layout chunk every route loads, /login
  // included, so they name no person, host or access (2026-10-06).
  { id: 'dads-projects', label: 'Joint builds', color: '#64748B', blurb: 'Side projects built together, on shared compute' },
  { id: 'clawdacademy', label: 'Clawdacademy', color: '#67E8F9', blurb: 'AI-fluency training company (clawdacademy.app) — GM + CMO/CPO/CTO, product + GTM' },
  { id: 'clawdascended', label: 'Clawdascended', color: '#7C3AED', blurb: 'Productized AI life-OS — hosted Clawdascended + OSS Clawdling + concierge' },
  { id: 'mothers-gym', label: 'Mother Lode', color: '#B4477F', blurb: 'Women + mothers-only gym, Utah County — founding-deposit validation' },
  { id: 'donna', label: 'Donna', color: '#64748B', blurb: 'The live EA seat — Donna as a full agent (also drives the /today rail)' },
  { id: 'million-mrr', label: 'Million MRR', color: '#64748B', blurb: 'Million MRR super-domain (Clawdascended + Clawdacademy + Mother Lode)' },
  { id: 'trueapply', label: 'TrueApply (Recruiting SaaS)', color: '#64748B', blurb: 'TrueApply (Recruiting SaaS) domain' },
  // V7 R3 (2026-10-03): this list ships in a chunk production's ANONYMOUS
  // /login page loads, so a label or blurb here is public. The venture's name,
  // its B2B brand and its regulatory clock were; they now live only in the
  // domain seat. The id stays: it keys ~/clawd/domains/<id> and every session's
  // domain field (scripts/scan-client-bundle.mjs allows it, with an expiry).
  { id: 'peptides', label: 'JR Venture', color: '#84CC16', blurb: 'Private D2C + B2B venture, 7-agent team' },
  { id: 'merch', label: 'Merch', color: '#EAB308', blurb: 'AgentTree print-on-demand store — fulfillment, drops, revenue' },
  { id: 'crypto', label: 'Crypto', color: '#F7931A', blurb: 'BTC/ETH/CRV entry timing, regime read, leverage geometry — 7-gate go/no-go' },
  { id: 'ai-class-ta', label: 'AI Class TA', color: '#0EA5E9', blurb: 'TA ops for an MBA AI-fluency course — roster, Slack, assignments' },
  { id: 'family-business', label: 'Family Business', color: '#64748B', blurb: 'Family Business domain' },
  { id: 'apex', label: 'Aim', color: '#64748B', blurb: 'Your aim, your journal, the coach' },
];

/** Set of canonical domain ids — defense-in-depth validation. */
export const DOMAIN_IDS = new Set(DOMAINS.map((d) => d.id));

export function getDomain(id: string): DomainDef | undefined {
  return DOMAINS.find((d) => d.id === id);
}

// ── Where a domain link goes (NC6-D07, 2026-10-01) ──────────────────────────
// A domain is a container of worker sessions (#1076): its home is its chat
// Space — /chat?space=<id> focuses the rail on that domain, "+ New in this
// Space" starts a worker that already knows the domain's past work, and the
// Brain button is the one door into the persistent brain. Opening the Space
// spawns nothing. Thirteen domains ALSO have a dashboard page JD built
// (src/app/<id>/page.tsx); those keep linking to it. The other eleven had no
// page, so the global sidebar (and the home page's domain strip) sent them to
// a 404 — every link built as `/${id}` assumed a dashboard that did not exist.
//
// This set is the ONE place that says which domains have a dashboard. A row
// new-domain.sh appends to DOMAINS above is not in it, so a new domain links
// to its Space until someone builds its page. The test
// src/config/__tests__/domain-routes.test.ts checks this set against the
// files in src/app in both directions, so a dashboard added or deleted
// without updating it fails CI.
export const DASHBOARD_DOMAIN_IDS: ReadonlySet<string> = new Set([
  'school',
  'family',
  'growth',
  'ai-foundry',
  'siemens',
  'consulting',
  'health',
  'life-ops',
  'mba-office',
  'ea',
  'slopes-mortgage',
  'recruiting',
  'donna',
]);

/** The URL a domain link opens: its dashboard when one exists, else its chat Space. */
export function domainHref(id: string): string {
  return DASHBOARD_DOMAIN_IDS.has(id) ? `/${id}` : `/chat?space=${encodeURIComponent(id)}`;
}
