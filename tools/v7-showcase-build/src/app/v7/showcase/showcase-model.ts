// ═══════════════════════════════════════════════════════════════════════════
// showcase-model.ts — V7 Showcase types and pure helpers (PRD Window 9, Sh-1/2/3).
//
// The doors (agent-system bridge/routes/v7_showcase.py):
//   operator   GET /api/v7/m/showcase                  -> ShowcaseData
//              GET /api/v7/m/showcase/feeds/<name>     -> one visual's data
//   recruiter  GET /api/v7/m/showcase/recruiter        -> RecruiterData, built on the
//              bridge from an allowlist, never a filtered copy of the operator data
//              GET /api/v7/m/showcase/recruiter/<view> -> one structure view
//              (recruiter-doors.ts rebuilds each one)
//
// The recruiter screen is a LEAK CLASS (P0 data, family, a third party's
// server, dollar figures). The bridge is the wall (an allowlist plus a deny
// scan); this file is the second one: `recruiterView` re-applies the
// allowlist to what the page is about to render and drops anything else. In
// recruiter mode the operator envelope is never fetched at all.
// ═══════════════════════════════════════════════════════════════════════════

import {
  cleanBus, cleanCounts, cleanFlow, cleanReplay, cleanTimeline, cleanTokens, cleanTree,
  type HeroCounts, type RecruiterBus, type RecruiterTimeline, type RecruiterTokens, type RecruiterTree, type ReplayView,
} from './recruiter-doors';
import type { FlowGraph } from '@/lib/flow';

export interface GalaxyShape {
  /** [x, y, group, radius]; x and y in 0..1. No id, no label, no type name. */
  nodes: [number, number, number, number][];
  edges: [number, number][];
  groups: number;
}

export interface Stat {
  key: string;
  label: string;
  kind: 'count' | 'year' | 'date' | 'int_series' | 'spark';
  value: number | string | number[] | { d: string; total: number }[];
}

export interface RecruiterDeck {
  title: string;
  url: string;
  date: string | null;
  numbers_as_of: string | null;
  numbers_stale: boolean;
}

export const RECRUITER_VIEW_NAMES = ['tree', 'replay', 'flow', 'bus', 'tokens', 'timeline'] as const;
export type RecruiterViewName = (typeof RECRUITER_VIEW_NAMES)[number];

export interface RecruiterData {
  stats: Stat[];
  as_of: string | null;
  galaxy: { shape: GalaxyShape } | null;
  decks: RecruiterDeck[];
  /** Which structure views the bridge has (each served at /recruiter/<name>). */
  views?: Partial<Record<RecruiterViewName, { available?: boolean; state?: string | null; as_of?: string | null }>>;
}

/** The structure views as they came off the wire: UNTRUSTED; recruiterView
 *  rebuilds each one or drops it. */
export type RecruiterViews = Partial<Record<RecruiterViewName, unknown>>;

/** What recruiter mode actually renders: every block rebuilt by the wall. */
export interface RecruiterView extends Omit<RecruiterData, 'views'> {
  counts: HeroCounts | null;
  tree: RecruiterTree | null;
  replay: ReplayView | null;
  timeline: RecruiterTimeline | null;
  flow: FlowGraph | null;
  bus: RecruiterBus | null;
  tokens: RecruiterTokens | null;
}

export interface DeckRow {
  id: string;
  title: string;
  url: string | null;
  modified_at: string | null;
  numbers_as_of: string | null;
  numbers_basis: string | null;
  numbers_age_days: number | null;
  numbers_stale: boolean;
  /** review = the text is clean but the deck has images the scan cannot read;
   *  outdated = scanned by the text-only scanner, so its verdict is void. */
  scan: { state: 'passed' | 'review' | 'failed' | 'blind' | 'unscanned' | 'outdated'; at: string | null; hits: string[];
    images?: number | null; picture_slides?: number[]; cleared?: boolean };
  public_link: boolean | null;
  recruiter_ok: boolean;
  why_not: string | null;
  /** The share command, only for a deck the current scanner passed (or one with
   *  images JD cleared at this exact version). JD runs it. */
  share_hint?: string | null;
  /** For a deck held for review: the command that clears THIS version once JD
   *  has looked at every slide. Never a share command. */
  clear_hint?: string | null;
  /** Stated figures that no longer match the live numbers. */
  numbers_drift?: { what?: string; deck?: number | string; live?: number | string }[];
}

/** The live-numbers deck the producer built on this Mac (never uploaded). */
export interface GeneratedDeck {
  path: string | null;
  built_at: string | null;
  numbers_as_of: string | null;
  scan: string | null;
  upload_hint: string | null;
  error: string | null;
  note?: string | null;
}

export interface PlanRow {
  id: string;
  label: string;
  pct: number | null;
  state: string;
}

export interface ShowcaseData {
  fleet: { agents: number | null; domains: number | null; mcps: number | null; runs_24h: number | null;
    last_run_at: string | null; synced_at: string | null } | null;
  galaxy: { nodes: number | null; edges: number | null; generated_at: string | null; shape: GalaxyShape | null } | null;
  history: { total: number | null; by_kind: Record<string, number | null>; generated_at: string | null;
    /** capabilities.json milestones, when the producer carries them. */
    milestones?: { year: number; label: string }[] } | null;
  usage: { series: { d: string; usd: number; tokens: number }[]; yesterday: { d: string; usd: number; tokens: number } | null;
    label: string; total_usd_30d: number } | null;
  plans: { plans: PlanRow[]; as_of?: string | null } | null;
  visuals: { id: string; label: string; href: string; blurb: string }[];
  decks: { decks: DeckRow[]; refreshed_at: string | null; error: string | null; generated?: GeneratedDeck | null } | null;
  recruiter: { ok: boolean; stats: Stat[]; withheld: string[]; dropped: string[]; leaks: string[]; as_of: string | null } | null;
}

export const LIST_PRICE_LABEL = 'list-price equivalent, not a bill';

// The recruiter allowlist, mirrored from agents/shared/v7_showcase_safe.py ALLOW.
// The page renders a stat only when its key is here, with THIS label, never
// the label the answer carried: a renamed or injected label upstream cannot
// put a word on the recruiter screen.
//
// Deliberately NO private-term deny-list in client code: every string in this
// file ships in a public JS chunk, so a list of the terms would itself be the
// leak (scripts/scan-client-bundle.mjs fails the build on them). The private
// terms are scanned on the bridge and by scripts/showcase-leak-check.mjs
// against the deployed origin; this file adds the structural wall.
export const RECRUITER_LABELS: Record<string, { label: string; kind: Stat['kind'] }> = {
  'stats.agents': { label: 'AI agents', kind: 'count' },
  'stats.skills': { label: 'Agent skills', kind: 'count' },
  'stats.automations': { label: 'Scheduled automations', kind: 'count' },
  'stats.domains': { label: 'Life and work areas covered', kind: 'count' },
  'stats.ships_last_30d': { label: 'Changes shipped in 30 days', kind: 'count' },
  'metrics.tools.mcp_servers': { label: 'Tool servers', kind: 'count' },
  'metrics.tests_estate': { label: 'Automated tests', kind: 'count' },
  'metrics.turns_yesterday': { label: 'Agent turns yesterday', kind: 'count' },
  'metrics.repos.public': { label: 'Public repositories', kind: 'count' },
  'metrics.building_since': { label: 'Building since', kind: 'year' },
  'metrics.production_since': { label: 'Running in production since', kind: 'date' },
  'structure.ships_per_day': { label: 'Ships per day, last 30 days', kind: 'int_series' },
  'metrics.tokens_30d_sparkline': { label: 'Model tokens per day, last 30 days', kind: 'spark' },
  'fleet.runs_24h': { label: 'Agent runs, last 24 hours', kind: 'count' },
  'memory.nodes': { label: 'Things remembered', kind: 'count' },
  'memory.edges': { label: 'Memory links', kind: 'count' },
  'history.items': { label: 'Things built', kind: 'count' },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Stats the hero already shows; the page does not repeat them as tiles. */
export const HERO_STAT_TILES = new Set(['stats.agents', 'fleet.runs_24h', 'memory.nodes']);

/** The operator's hero numbers, from the operator envelope. The producer
 *  writes the recruiter door's stats (stats.agents, fleet.runs_24h,
 *  memory.nodes, ...) from these same fields in the same run, which is what
 *  makes the two modes agree. */
export function operatorCounts(d: ShowcaseData | null | undefined): HeroCounts {
  return {
    agents: d?.fleet?.agents ?? null,
    domains: d?.fleet?.domains ?? null,
    tool_servers: d?.fleet?.mcps ?? null,
    runs_24h: d?.fleet?.runs_24h ?? null,
    memory_nodes: d?.galaxy?.nodes ?? null,
    memory_links: d?.galaxy?.edges ?? null,
    things_built: d?.history?.total ?? null,
  };
}

function cleanValue(kind: Stat['kind'], v: unknown): Stat['value'] | null {
  const count = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1e13;
  if (kind === 'count') return count(v) ? v : null;
  if (kind === 'year') return count(v) && v >= 1990 && v <= 2100 ? v : null;
  if (kind === 'date') return typeof v === 'string' && DATE_RE.test(v) ? v : null;
  if (kind === 'int_series') return Array.isArray(v) && v.length <= 31 && v.every(count) ? (v as number[]) : null;
  if (kind === 'spark') {
    if (!Array.isArray(v) || v.length > 31) return null;
    const rows = v.map((r) => (r && typeof r.d === 'string' && DATE_RE.test(r.d) && count(r.total) ? { d: r.d, total: r.total } : null));
    return rows.every(Boolean) ? (rows as { d: string; total: number }[]) : null;
  }
  return null;
}

/** Shapes that are never shown to a recruiter, whatever the words: a dollar
 *  figure, an email address, a phone number, a credential. No private words. */
const SHAPES: [string, RegExp][] = [
  ['money', /\$\s?[1-9]|\$\s?0\.\d*[1-9]/],
  ['pii', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}|\b\d{3}[ .-]\d{3}[ .-]\d{4}\b/],
  ['secret', /sk-(?:ant-|proj-)[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{8,}\.eyJ/],
];

/** Shape rule ids that match anywhere in what the recruiter screen would render. */
export function shapeLeaks(obj: unknown): string[] {
  const blob = typeof obj === 'string' ? obj : JSON.stringify(obj ?? null);
  return SHAPES.filter(([, rx]) => rx.test(blob)).map(([id]) => id);
}

/** The recruiter payload reduced to exactly what the page renders. A stat
 *  shows only when its key is allowlisted, with the allowlist's label and a
 *  value of the allowlisted type; a deck only with a Google https link; the
 *  galaxy only as numbers. Anything else in the answer never reaches the DOM.
 *  Returns null (render "withheld") when a shape rule still fires. */
export function recruiterView(
  data: RecruiterData | null | undefined,
  views: RecruiterViews = {},
  nowYear = new Date().getUTCFullYear(),
): RecruiterView | null {
  if (!data) return null;
  const stats: Stat[] = [];
  for (const x of data.stats ?? []) {
    const spec = x && typeof x.key === 'string' ? RECRUITER_LABELS[x.key] : undefined;
    if (!spec) continue;
    const value = cleanValue(spec.kind, x.value);
    if (value == null) continue;
    stats.push({ key: x.key, label: spec.label, kind: spec.kind, value });
  }
  reconcileShips(stats);
  const decks = (data.decks ?? [])
    .filter((d) => d && typeof d.title === 'string' && /^https:\/\/(?:docs|drive)\.google\.com\//.test(d.url ?? ''))
    .map((d) => ({ title: d.title.slice(0, 120), url: d.url, date: d.date && DATE_RE.test(d.date) ? d.date : null,
      numbers_as_of: d.numbers_as_of && DATE_RE.test(d.numbers_as_of) ? d.numbers_as_of : null,
      numbers_stale: !!d.numbers_stale }));
  const shape = data.galaxy?.shape;
  const okShape = !!shape && Array.isArray(shape.nodes)
    && shape.nodes.every((n) => Array.isArray(n) && n.length === 4 && n.every((v) => typeof v === 'number' && Number.isFinite(v)))
    && Array.isArray(shape.edges)
    && shape.edges.every((e) => Array.isArray(e) && e.length === 2 && e.every((v) => Number.isInteger(v) && v >= 0 && v < shape.nodes.length));
  const asOf = typeof data.as_of === 'string' && DATE_RE.test(data.as_of) ? data.as_of : null;
  // The hero numbers come from the allowlisted stats themselves (the producer
  // wrote them from the operator's own fields), so there is one number per
  // thing on the recruiter screen, and it is the operator's.
  const counts = cleanCounts(stats);
  const view: RecruiterView = {
    stats,
    as_of: asOf,
    galaxy: okShape && shape ? { shape: { nodes: shape.nodes, edges: shape.edges, groups: Number(shape.groups) || 7 } } : null,
    decks,
    counts,
    tree: cleanTree(views.tree, asOf),
    replay: cleanReplay(views.replay),
    timeline: cleanTimeline(views.timeline, nowYear),
    flow: cleanFlow(views.flow),
    bus: cleanBus(views.bus),
    tokens: cleanTokens(views.tokens),
  };
  return shapeLeaks({ stats: view.stats, decks: view.decks, timeline: view.timeline }).length ? null : view;
}

/** One number per thing (round 3). The public metrics count "changes
 *  shipped in 30 days" over 31 days (cutoff today minus 30, inclusive) while
 *  the per-day series beside it is exactly the last 30 days, so the screen
 *  said 1,066 on a tile over a chart whose bars add up to 1,025. When the
 *  30-value series is there, the tile is its sum: the number the chart draws. */
export function reconcileShips(stats: Stat[]): void {
  const series = stats.find((s) => s.key === 'structure.ships_per_day');
  const tile = stats.find((s) => s.key === 'stats.ships_last_30d');
  if (!series || !tile || !Array.isArray(series.value) || series.value.length !== 30) return;
  tile.value = seriesValues(series).reduce((n, v) => n + v, 0);
}

/** The first and last day of an `n`-day series that ends on `end`
 *  ("YYYY-MM-DD"), as dates; null when `end` is not a date. */
export function daySpan(end: string | null | undefined, n: number): { from: string; to: string } | null {
  const m = end ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(end) : null;
  if (!m || n < 1) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(t)) return null;
  return { from: new Date(t - (n - 1) * 86_400_000).toISOString().slice(0, 10), to: end! };
}

/** A per-day series cut to one window, one value per day of the window (a
 *  day with no reading is 0). Round 4: the tokens card said "31 days ... Oct 6"
 *  beside the ships card's "30 days, Sep 6 to Oct 5"; both now use the ships
 *  series' window (the public counts' own date). */
export function windowSeries(days: readonly string[], values: readonly number[], win: { from: string; to: string }):
  { values: number[]; days: number; total: number } {
  const byDay = new Map(days.map((d, i) => [d, values[i] ?? 0]));
  const out: number[] = [];
  const m0 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(win.from);
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(win.to);
  if (!m0 || !m1) return { values: [], days: 0, total: 0 };
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  for (let t = Date.UTC(Number(m0[1]), Number(m0[2]) - 1, Number(m0[3])); t <= t1; t += 86_400_000) {
    out.push(byDay.get(new Date(t).toISOString().slice(0, 10)) ?? 0);
  }
  return { values: out, days: out.length, total: out.reduce((n, v) => n + v, 0) };
}

/** "2026-09-06" -> "Sep 6", read from the text (no time zone can move it). */
export function shortDate(v: string | null | undefined): string {
  const m = v ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
  const mo = m ? Number(m[2]) : 0;
  return m && mo >= 1 && mo <= 12 ? `${MONTHS[mo - 1]} ${Number(m[3])}` : (v ?? '');
}

const NF = new Intl.NumberFormat('en-US');

export function formatStat(stat: Pick<Stat, 'kind' | 'value'>): string {
  const v = stat.value;
  if (stat.kind === 'count' && typeof v === 'number') return NF.format(v);
  if (stat.kind === 'year' && typeof v === 'number') return String(v);
  if (stat.kind === 'date' && typeof v === 'string') return monthYear(v);
  return '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-04-10" -> "Apr 2026": a stat tile's date fits on one line on a
 *  phone, and the day of the month is not the point. Read from the text, not
 *  through Date, so no time zone can move it to another month. Anything else
 *  is shown as given. */
export function monthYear(v: string): string {
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(v);
  const mo = m ? Number(m[2]) : 0;
  return m && mo >= 1 && mo <= 12 ? `${MONTHS[mo - 1]} ${m[1]}` : v;
}

/** Big numbers in a compact form: 648081338 -> "648M". */
export function compact(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '?';
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (a >= 1e6) return `${Math.round(n / 1e6)}M`;
  if (a >= 1e4) return `${Math.round(n / 1e3)}K`;
  return NF.format(n);
}

/** Series values for a spark/bar chart, from either series kind. */
export function seriesValues(stat: Pick<Stat, 'kind' | 'value'>): number[] {
  if (stat.kind === 'int_series' && Array.isArray(stat.value)) {
    return (stat.value as unknown[]).filter((x): x is number => typeof x === 'number');
  }
  if (stat.kind === 'spark' && Array.isArray(stat.value)) {
    return (stat.value as { total?: unknown }[]).map((r) => (typeof r?.total === 'number' ? r.total : 0));
  }
  return [];
}

export function dollars(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '?';
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function deckScanLabel(d: Pick<DeckRow, 'scan' | 'public_link' | 'recruiter_ok'>): string {
  if (d.recruiter_ok) return 'Cleared for recruiters';
  if (d.scan.state === 'failed') return `Leak scan failed: ${d.scan.hits.join(', ') || 'a private term'}`;
  if (d.scan.state === 'blind') return 'Leak scan could not read it';
  if (d.scan.state === 'unscanned') return 'Not leak-scanned yet';
  if (d.scan.state === 'outdated') return 'Scanned by the old text-only scanner; rescan pending';
  if (d.scan.state === 'review' && !d.scan.cleared) {
    const n = d.scan.images ?? 0;
    return `Needs review: text clean, ${n} image${n === 1 ? '' : 's'} not scanned`;
  }
  const cleared = d.scan.state === 'review' ? 'You cleared its images' : 'Passed the scan';
  return d.public_link === false ? `${cleared}; only you can open it` : `${cleared}; sharing unknown`;
}

/** A deck's one-word status for its chip (the full sentence is deckScanLabel,
 *  behind the card's Details). Tones are state tokens: ready, attention,
 *  error, idle. */
export function deckChip(d: Pick<DeckRow, 'scan' | 'public_link' | 'recruiter_ok'>): { label: string; tone: 'ready' | 'attention' | 'error' | 'idle' } {
  if (d.recruiter_ok) return { label: 'Cleared', tone: 'ready' };
  if (d.scan.state === 'failed') return { label: 'Scan failed', tone: 'error' };
  if (d.scan.state === 'review' && !d.scan.cleared) return { label: 'Needs review', tone: 'attention' };
  if (d.scan.state === 'blind') return { label: 'Unreadable', tone: 'attention' };
  if (d.scan.state === 'unscanned') return { label: 'Not scanned', tone: 'idle' };
  if (d.scan.state === 'outdated') return { label: 'Rescan pending', tone: 'idle' };
  return { label: d.public_link === false ? 'Private link' : 'Sharing unknown', tone: 'idle' };
}

/** Hero numbers in recruiter mode (the operator's own numbers, same run). */
export function recruiterCounts(view: RecruiterView): HeroCounts {
  return view.counts ?? { agents: null, domains: null, tool_servers: null, runs_24h: null, memory_nodes: null,
    memory_links: null, things_built: null };
}

/** The recruiter tree card's subtitle: the whole fleet's count, and how the
 *  personal areas are shown (one summary tile), never "N of M drawn". */
export function treeMeta(tree: { total: number | null; hidden: number; org: { stats: { agents: number; mcps: number } } }): string {
  const agents = tree.total ?? tree.org.stats.agents + tree.hidden;
  const parts = [`${compact(agents)} agents`];
  if (tree.hidden > 0) parts.push('personal areas summarised');
  parts.push(`${tree.org.stats.mcps} tool servers`);
  return parts.join(' · ');
}

// ── round 6 (2026-10-06 design review 3) ─────────────────────────────────────

/** The share of the window's messages the bus delivered (neither
 *  dead-lettered nor still pending), as a whole percent; null when nothing
 *  settled. Pending rows count neither way: they have not failed yet. */
export function deliveryRate(stats: { messages: number; deadLetters: number; pending: number }): number | null {
  const settled = stats.messages - Math.max(0, stats.pending);
  if (!(settled > 0)) return null;
  const ok = Math.max(0, settled - Math.max(0, stats.deadLetters));
  return Math.round((100 * ok) / settled);
}

/** The recruiter bus card's subtitle: the volume, and reliability ONCE, as an
 *  honest number ("288 messages in 30 days, 54% delivered"). The graph itself
 *  draws volume, not red (BusRing encoding="volume"). */
export function busMeta(stats: { messages: number; deadLetters: number; pending: number }, windowDays: number | null): string {
  const rate = deliveryRate(stats);
  return `${compact(stats.messages)} messages in ${windowDays ?? 30} days${rate == null ? '' : `, ${rate}% delivered`}`;
}

/** Recruiter mode's freshness, said quietly. Data under a day old is normal
 *  for a page built from snapshots: its age goes in the footer line in neutral
 *  ink ("updated 1h ago"), never an amber bar above the headline that pushes
 *  the claim down the phone. Older than a day (or of unknown age) keeps the
 *  amber banner: then it IS news. The operator page keeps its banner always. */
export const RECRUITER_QUIET_STALE_MS = 24 * 3600 * 1000;

export function recruiterFreshness(
  state: string,
  at: string | null | undefined,
  now: Date = new Date(),
): { banner: boolean; age: string | null } {
  if (state !== 'stale') return { banner: false, age: null };
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return { banner: true, age: null };
  const ms = Math.max(0, now.getTime() - t);
  if (ms > RECRUITER_QUIET_STALE_MS) return { banner: true, age: null };
  const m = Math.round(ms / 60000);
  const age = m < 1 ? 'just now' : m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
  return { banner: false, age };
}

// ── operator freshness (JD tester 2026-10-24: Sh-1/2/3, ORG-7/8/11, AG-2) ────
//
// Every operator card and feed is cut from ONE producer snapshot. Each source
// row inside it carries the state it had when the snapshot was built, so a
// snapshot that has since aged out (the bridge's deadman says stale or dark,
// or it is a carried last-good copy) still listed every source as "live", and
// the page drew hours-old numbers under green chips with nothing saying so.
// The page now states the snapshot's own age first, and no chip outranks it.

type FreshEnv = {
  available: boolean;
  snapshot_state?: string;
  carried?: { error: string; failed_at: string } | null;
  generated_at?: string;
  sources?: { id: string; label: string; state: string }[];
};

/** The snapshot itself is older than its cadence allows (or a carried copy). */
export function snapshotAged(env: FreshEnv | null | undefined): boolean {
  if (!env || !env.available) return false;
  const st = env.snapshot_state;
  return st === 'stale' || st === 'dark' || st === 'blind' || !!env.carried;
}

/** The word a source's chip shows: never fresher than the snapshot it came in. */
export function chipState<S extends string>(env: FreshEnv | null | undefined, state: S): S | 'stale' {
  return snapshotAged(env) && state === 'live' ? 'stale' : state;
}

export type OperatorFreshness =
  | { kind: 'live' }
  | { kind: 'down' }
  | { kind: 'aged'; since: string | null }
  | { kind: 'partial'; names: string[] };

/** One honest answer for the whole operator page. */
export function operatorFreshness(env: FreshEnv | null | undefined): OperatorFreshness | null {
  if (!env) return null;
  if (!env.available) return { kind: 'down' };
  if (snapshotAged(env)) return { kind: 'aged', since: env.generated_at ?? null };
  const names = (env.sources ?? [])
    .filter((x) => x.state !== 'live' && x.state !== 'off')
    .map((x) => `${x.label} (${x.state === 'dark' ? 'down' : x.state})`);
  return names.length ? { kind: 'partial', names } : { kind: 'live' };
}
