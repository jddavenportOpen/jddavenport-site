// ═══════════════════════════════════════════════════════════════════════════
// recruiter-doors.ts — the recruiter structure views, and the client-side wall
// that reduces each one to exactly what the page may draw.
//
// The bridge (agent-system bridge/routes/v7_showcase.py) serves recruiter mode
// through the operator-only proxy as one counts door plus one door per view:
//
//   /api/v7/m/showcase/recruiter             counts (stats), galaxy shape, decks
//   /api/v7/m/showcase/recruiter/tree        the agent tree (OrgApiResponse shape)
//   /api/v7/m/showcase/recruiter/replay      one day, anonymised (ReplayDayPlus shape)
//   /api/v7/m/showcase/recruiter/flow        tool-follows-tool (FlowGraph shape)
//   /api/v7/m/showcase/recruiter/bus         the agent message graph (BusGraph shape)
//   /api/v7/m/showcase/recruiter/tokens      model tokens per day, never a dollar
//   /api/v7/m/showcase/recruiter/timeline    public build history by year
//
// Each door is built on the bridge from an allowlist and scanned with the
// audit's strip list. THE WALL HERE IS BUILT FROM NOTHING TOO. Each function
// starts empty and copies one checked field at a time; nothing is passed
// through.
//   * a node, lane or agent label renders only if it is in GENERIC_LABELS (a
//     fixed list of plain role words in this file, mirrored from the bridge's
//     ROLE_LABELS / KIND_LABELS); anything else becomes the tier's own word.
//     A private name cannot reach the DOM because the page has no way to print
//     a word that is not already in this file.
//   * a tool name renders only if it is in TOOL_NAMES; others fold into
//     "Other tools".
//   * ids are re-minted (r1, a1, n1), never the door's; numbers must be finite
//     and in range; arrays are capped.
//   * no dollar field is copied: costs are zero by construction, so
//     ReplayCanvas never draws a price.
// A view that fails a structural check is dropped whole (null), never shown
// half-cleaned. Public item names and milestone titles (already public on
// GitHub and jddavenport.com) are the only free text: they get the deck-title
// treatment (charset, length, the shape scan) behind the bridge's strict scan.
//
// No private term appears anywhere in this file, on purpose: every string here
// ships in a public JS chunk (scripts/scan-client-bundle.mjs).
// ═══════════════════════════════════════════════════════════════════════════

import type { OrgApiResponse, OrgEdge, OrgNode, NodeStatus, NodeTier } from '@/types/org';
import type { FlowGraph } from '@/lib/flow';
import type { AgentTier, BusEvent, BusGraph, LiveRun, ReplayBucket, ReplayMark, RunState } from '@/lib/viz/types';
import {
  MS_PER_MINUTE,
  dayStartMs,
  emptyBucket,
  fillBuckets,
  laneModel,
  type Lane,
  type LaneCell,
  type ReplayDayPlus,
} from '@/lib/viz/replay';

// ── vocabularies ────────────────────────────────────────────────────────────

/** Plain role words a recruiter may see on a node, lane or agent. Mirrors the
 *  bridge's agents/shared/v7_showcase_safe.py ROLE_LABELS and KIND_LABELS
 *  values (update both together), plus a few generic job words. */
export const GENERIC_LABELS: readonly string[] = [
  // bridge ROLE_LABELS / KIND_LABELS. Seats named for a part of JD's own life
  // (the course expert, recruiting) are plain 'Specialist' on the bridge, and
  // their own names are deliberately NOT here, so even a stale door cannot
  // print them. Each area lead has its own plain work word (2026-10-05: nine
  // tiles all read 'Domain agent'); the school area is the generic 'Learning'.
  'AI operating system', 'Account provisioner', 'Agent', 'Architect', 'Bug loop', 'Business factory',
  'Chief of staff', 'Chief orchestrator', 'Coaching', 'Commerce', 'Community', 'Consulting', 'Domain agent',
  'Email', 'Executive assistant', 'Logistics', 'Outreach',
  // 2026-10-07 (M5): five more area leads that read 'Domain agent'.
  'Teaching', 'Training', 'Revenue', 'Content', 'Hiring software',
  'Expert', 'External worker', 'Growth', 'Harness engineer', 'Intelligence', 'Messaging operator',
  'Notifications', 'Orchestrator', 'PM translator', 'Persona', 'Principal', 'QA agent',
  'Researcher', 'Self-improvement loop', 'Shared fleet library', 'Shared service', 'Specialist',
  'Test fleet', 'Tool server', 'Warden', 'Web scrapers',
  // generic job words
  'Owner', 'Planner', 'Research', 'Engineering', 'Code review', 'Testing', 'Quality', 'Design', 'Writing',
  'Operations', 'Scheduling', 'Calendar', 'Messaging', 'Notes', 'News', 'Memory', 'Knowledge', 'Search',
  'Browser', 'Data', 'Analytics', 'Reporting', 'Security', 'Infrastructure', 'Deploys', 'Monitoring',
  'Reliability', 'Automation', 'Workflows', 'Documents', 'Slides', 'Learning', 'Projects', 'Product',
  'Support', 'Triage', 'Inbox', 'Builder', 'Reviewer', 'Verifier', 'Agent run', 'Area lead', 'Worker',
];
const GENERIC = new Set(GENERIC_LABELS);

/** The word for a node whose own label is not a generic one. */
export const TIER_WORD: Record<NodeTier, string> = {
  human: 'Principal',
  orch: 'Orchestrator',
  domain: 'Area lead',
  specialist: 'Specialist',
  worker: 'Worker',
  mcp: 'Tool server',
  project: 'Project',
};

/** Tool servers a recruiter may see by name (bridge MCP_ALLOW). */
const MCP_SERVERS = ['brave-search', 'codebase-memory-mcp', 'github', 'google-drive', 'memory', 'obsidian-vault',
  'playwright', 'slack', 'supabase'];

/** Tool names a recruiter may see (bridge TOOL_ALLOW, plus its MCP buckets). */
export const TOOL_NAMES: readonly string[] = [
  'Agent', 'AskUserQuestion', 'Bash', 'BashOutput', 'CronCreate', 'CronDelete', 'CronList', 'Edit',
  'EnterPlanMode', 'EnterWorktree', 'ExitPlanMode', 'ExitWorktree', 'Glob', 'Grep', 'KillBash', 'KillShell',
  'LS', 'LSP', 'ListAgents', 'Monitor', 'MultiEdit', 'NotebookEdit', 'NotebookRead', 'Read', 'ScheduleWakeup',
  'SendMessage', 'Skill', 'SlashCommand', 'StructuredOutput', 'SubagentHandback', 'Task', 'TaskCreate',
  'TaskGet', 'TaskList', 'TaskOutput', 'TaskStop', 'TaskUpdate', 'TodoWrite', 'ToolSearch', 'WebFetch',
  'WebSearch', 'Workflow', 'Write',
  ...MCP_SERVERS.map((m) => `${m} tools`), 'MCP tool',
];
const TOOLS = new Set(TOOL_NAMES);
export const OTHER_TOOLS = 'Other tools';

/** Bus message kinds a recruiter may see (bridge BUS_KINDS). */
const BUS_KINDS = new Set(['ack', 'bug_report', 'completion', 'correction', 'decision', 'escalation', 'handoff',
  'info', 'informational', 'receipt', 'report', 'rpc', 'ship', 'task', 'worker_report', 'message']);

export function genericLabel(label: unknown, fallback: string): string {
  return typeof label === 'string' && GENERIC.has(label) ? label : fallback;
}

// ── small checks ────────────────────────────────────────────────────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}(?:[T ][0-9:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const TEXT_RE = /^[A-Za-z0-9][A-Za-z0-9 .,:;'()&+/—-]{0,79}$/;
const isInt = (v: unknown, lo = 0, hi = 1e13): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const arr = (v: unknown, cap: number): unknown[] | null => (Array.isArray(v) && v.length <= cap ? v : null);
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const isoOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= 40 && ISO_RE.test(v) && Number.isFinite(Date.parse(v)) ? v : null;
const intOr = (v: unknown, d = 0): number => (isInt(v) ? v : d);

/** Free text a recruiter may read (public item names, milestone titles). */
export function cleanText(v: unknown, max = 80): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().slice(0, max);
  if (!TEXT_RE.test(t)) return null;
  if (/\$\s?\d|@|\d{3}[ .-]\d{3}[ .-]\d{4}/.test(t)) return null;
  return t;
}

/** A label as a lowercase id word ("Executive assistant" -> "executive-assistant"). */
const slugOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';

/** Stable re-minted ids: the same door id gets the same new id. */
function minter(prefix: string) {
  const ids = new Map<string, string>();
  return {
    ids,
    get: (key: unknown) => {
      const k = String(key);
      let id = ids.get(k);
      if (!id) { id = `${prefix}${ids.size + 1}`; ids.set(k, id); }
      return id;
    },
  };
}

// ── counts (the hero numbers) ───────────────────────────────────────────────

export interface HeroCounts {
  agents: number | null;
  domains: number | null;
  tool_servers: number | null;
  runs_24h: number | null;
  memory_nodes: number | null;
  memory_links: number | null;
  things_built: number | null;
}

export const COUNT_KEYS: (keyof HeroCounts)[] = [
  'agents', 'domains', 'tool_servers', 'runs_24h', 'memory_nodes', 'memory_links', 'things_built',
];

/** Recruiter stat key -> hero count. The producer writes every one of these
 *  from the same run the operator hero reads (fleet / galaxy / history), so
 *  the two modes show the same numbers. */
export const HERO_STAT_KEYS: Record<string, keyof HeroCounts> = {
  'stats.agents': 'agents',
  'stats.domains': 'domains',
  'metrics.tools.mcp_servers': 'tool_servers',
  'fleet.runs_24h': 'runs_24h',
  'memory.nodes': 'memory_nodes',
  'memory.edges': 'memory_links',
  'history.items': 'things_built',
};

/** The hero counts from the door's stat list (or a `counts`-shaped object). */
export function cleanCounts(v: unknown): HeroCounts | null {
  const out = Object.fromEntries(COUNT_KEYS.map((k) => [k, null])) as unknown as HeroCounts;
  let any = false;
  if (Array.isArray(v)) {
    for (const s of v) {
      const x = obj(s);
      const k = x && typeof x.key === 'string' ? HERO_STAT_KEYS[x.key] : undefined;
      if (k && isInt(x!.value)) { out[k] = x!.value; any = true; }
    }
    return any ? out : null;
  }
  const o = obj(v);
  if (!o) return null;
  for (const k of COUNT_KEYS) {
    if (isInt(o[k])) { out[k] = o[k] as number; any = true; }
  }
  return any ? out : null;
}

// ── tree ────────────────────────────────────────────────────────────────────

const TREE_TIERS: NodeTier[] = ['human', 'orch', 'domain', 'specialist', 'worker', 'mcp'];
const STATUSES: NodeStatus[] = ['active', 'idle', 'stale', 'error', 'unknown'];
/** The box's one tone (ORG-7): one of seven words or nothing, so the Showcase
 *  and /v7/org say the same word for the same seat. Never a tool server's. */
const TONES = ['off', 'error', 'active', 'stale', 'ran', 'idle', 'quiet'] as const;
type Tone = (typeof TONES)[number];
const MAX_TREE = 400;

export interface RecruiterTree {
  org: OrgApiResponse;
  /** The live agent count (the same number as the hero's). */
  total: number | null;
  /** Agents left out of the drawing (personal areas). */
  hidden: number;
}

/** Door tree (OrgApiResponse shape) -> the drawing's input. Ids are re-minted
 *  (n<k>); labels are generic or the tier word; status is the only datum. */
export function cleanTree(v: unknown, asOf: string | null = null): RecruiterTree | null {
  const o = obj(v);
  const rows = o ? arr(o.nodes, MAX_TREE) : null;
  const edgeRows = o ? arr(o.edges ?? [], MAX_TREE * 4) : null;
  if (!o || !rows || !edgeRows || rows.length === 0) return null;
  const id = minter('n');
  const nodes: OrgNode[] = [];
  for (const r of rows) {
    const n = obj(r);
    if (!n || typeof n.id !== 'string' || id.ids.has(n.id)) return null;
    const tier = TREE_TIERS.includes(n.type as NodeTier) ? (n.type as NodeTier) : null;
    if (!tier) return null;
    const d = obj(n.data) ?? {};
    const status = STATUSES.includes(d.status as NodeStatus) ? (d.status as NodeStatus) : 'unknown';
    nodes.push({
      id: id.get(n.id),
      type: tier,
      // A tool server may keep its public product name (bridge MCP_ALLOW); every
      // other label is a generic role word or the tier's own word.
      label: tier === 'mcp' && typeof n.label === 'string' && MCP_SERVERS.includes(n.label)
        ? n.label : genericLabel(n.label, TIER_WORD[tier]),
      group_id: tier,
      data: { status, last_heartbeat: null, source_file: '', tier,
        ...(isInt(d.sessions_24h, 0, 1e7) ? { sessions_24h: d.sessions_24h } : {}),
        ...(tier !== 'mcp' && TONES.includes(d.tone as Tone) ? { tone: d.tone as Tone } : {}) },
    });
  }
  const edges: OrgEdge[] = [];
  for (const r of edgeRows) {
    const e = obj(r);
    if (!e) return null;
    const s = typeof e.source === 'string' ? id.ids.get(e.source) : undefined;
    const t = typeof e.target === 'string' ? id.ids.get(e.target) : undefined;
    if (!s || !t) continue;
    edges.push({ id: `e${edges.length + 1}`, source: s, target: t,
      type: e.type === 'mcp-use' ? 'mcp-use' : 'hierarchy', animated: false });
  }
  const count = (t: NodeTier) => nodes.filter((n) => n.type === t).length;
  const st = obj(o.stats) ?? {};
  const org: OrgApiResponse = {
    generated_at: asOf ?? '',
    stats: {
      agents: nodes.filter((n) => n.type !== 'mcp' && n.type !== 'human').length,
      mcps: count('mcp'),
      domains: count('domain'),
      projects: 0,
    },
    groups: TREE_TIERS.filter((t) => count(t) > 0).map((t) => ({ id: t, label: TIER_WORD[t], tier: t, collapsed_default: false })),
    nodes,
    edges,
    _errors: [],
  };
  return { org, total: isInt(st.agents) ? st.agents : null, hidden: intOr(st.agents_not_shown) };
}

// ── replay ──────────────────────────────────────────────────────────────────

/** Exactly what the hero's ReplayCanvas and counters take. */
export interface ReplayView {
  day: string;
  dayStart: number;
  lanes: Lane[];
  laneCells: Map<string, LaneCell[]>;
  marks: ReplayMark[];
  bus: BusEvent[];
  /** Dense, 1440 minutes. */
  buckets: ReplayBucket[];
  /** Per minute: how much was happening (events, else sessions started +
   *  sessions open). Drives the quiet-skip, the loop and the still frame. */
  activity: number[];
  /** Per minute: agent sessions that started / were open. */
  started: number[];
  active: number[];
  /** ms of the first activity, for parking the playhead; null on an empty day. */
  firstMs: number | null;
  /** Tool calls per run id (the session ledger's count), for the hero's counter. */
  runTools: Map<string, number>;
  stats: { events: number; runs: number; messages: number; sessions: number; toolCalls: number; overnight: number };
}

/** A run as the replay feeds carry it: LiveRun plus the session ledger's
 *  tool-call count. */
type DayRun = LiveRun & { toolCalls?: number | null };
type DayBucket = ReplayBucket & { sessions?: number; active?: number };
export type ReplayDayLike = Omit<ReplayDayPlus, 'runs' | 'buckets' | 'stats'> & {
  runs: DayRun[];
  buckets: DayBucket[];
  stats: Partial<ReplayDayPlus['stats']> & { sessions?: number | null; toolCalls?: number | null;
    overnightSessions?: number | null };
};

const RUN_STATES: RunState[] = ['running', 'done', 'failed', 'cancelled', 'unknown'];
const MARK_KINDS: ReplayMark['kind'][] = ['run_start', 'run_end', 'result', 'error', 'spawn'];
const AGENT_TIERS: AgentTier[] = ['hub', 'domain', 'service', 'worker'];
const MINUTES = 1440;
/** Cells drawn per run when they are derived from a session's span. */
const SYNTH_CELLS_PER_RUN = 60;

function laneCellMap(cells: LaneCell[]): Map<string, LaneCell[]> {
  const m = new Map<string, LaneCell[]>();
  for (const c of cells) {
    const list = m.get(c.runId);
    if (list) list.push(c);
    else m.set(c.runId, [c]);
  }
  for (const list of m.values()) list.sort((a, b) => a.m - b.m);
  return m;
}

/** A session-ledger day has no per-minute events, so its runs have no density
 *  cells: derive them from each run's span and tool-call count, so a lane
 *  still shows where its work was (evenly, which is all the ledger knows). */
export function synthCells(runs: readonly DayRun[], dayStart: number): LaneCell[] {
  const out: LaneCell[] = [];
  const dayEnd = dayStart + MINUTES * MS_PER_MINUTE;
  for (const r of runs) {
    const s = Date.parse(r.startedAt);
    if (!Number.isFinite(s)) continue;
    const e0 = r.completedAt ? Date.parse(r.completedAt) : dayEnd;
    const e = Number.isFinite(e0) ? e0 : s + MS_PER_MINUTE;
    const m0 = Math.max(0, Math.floor((s - dayStart) / MS_PER_MINUTE));
    const m1 = Math.min(MINUTES - 1, Math.floor((Math.max(e, s) - dayStart) / MS_PER_MINUTE));
    if (m1 < 0 || m0 > MINUTES - 1 || m1 < m0) continue;
    const span = m1 - m0 + 1;
    const step = Math.max(1, Math.ceil(span / SYNTH_CELLS_PER_RUN));
    const tools = isInt(r.toolCalls) ? r.toolCalls : 0;
    const per = tools / Math.ceil(span / step);
    for (let m = m0; m <= m1; m += step) {
      out.push({ runId: r.runId, m, n: Math.max(1, Math.round(per)), toolUse: Math.round(per) });
    }
  }
  return out;
}

/** A day (the operator feed, the v6 route, or the recruiter door once cleaned)
 *  -> the hero's view. Labels are the caller's: the operator sees his own
 *  fleet; recruiter labels were replaced before this point. */
export function replayFromDay(day: ReplayDayLike | ReplayDayPlus): ReplayView {
  const d = day as ReplayDayLike;
  const dayStart = dayStartMs(d.day);
  const rawBuckets = d.buckets ?? [];
  const buckets = fillBuckets(rawBuckets);
  const started = new Array<number>(MINUTES).fill(0);
  const active = new Array<number>(MINUTES).fill(0);
  for (const b of rawBuckets) {
    if (!isInt(b.m, 0, MINUTES - 1)) continue;
    started[b.m] = intOr(b.sessions);
    active[b.m] = intOr(b.active);
  }
  const runs = d.runs ?? [];
  // No per-minute session counts either (an older feed): count open runs.
  if (runs.length && started.every((x) => x === 0) && active.every((x) => x === 0)) {
    for (const r of runs) {
      const s = Date.parse(r.startedAt);
      if (!Number.isFinite(s)) continue;
      const e = r.completedAt ? Date.parse(r.completedAt) : s;
      const m0 = Math.floor((s - dayStart) / MS_PER_MINUTE);
      const m1 = Math.floor(((Number.isFinite(e) ? e : s) - dayStart) / MS_PER_MINUTE);
      if (m0 >= 0 && m0 < MINUTES) started[m0] += 1;
      for (let m = Math.max(0, m0); m <= Math.min(MINUTES - 1, m1); m++) active[m] += 1;
    }
  }
  const grid = d.laneGrid ?? [];
  const covered = new Set(grid.map((c) => c.runId));
  const cells = grid.concat(synthCells(runs.filter((r) => !covered.has(r.runId)), dayStart));
  const activity = buckets.map((b, i) => (b.total > 0 ? b.total : started[i] + active[i]));
  const firstM = activity.findIndex((x) => x > 0);
  const st = d.stats ?? {};
  return {
    day: d.day,
    dayStart,
    lanes: laneModel(runs, d.bus ?? []),
    laneCells: laneCellMap(cells),
    marks: d.marks ?? [],
    bus: d.bus ?? [],
    buckets,
    activity,
    started,
    active,
    firstMs: firstM >= 0 ? dayStart + firstM * MS_PER_MINUTE : null,
    runTools: new Map(runs.filter((r) => isInt(r.toolCalls)).map((r) => [r.runId, r.toolCalls as number])),
    stats: {
      events: intOr(st.events),
      runs: isInt(st.runs) ? st.runs : runs.length,
      messages: isInt(st.messages) ? st.messages : (d.bus ?? []).length,
      sessions: intOr(st.sessions),
      toolCalls: intOr(st.toolCalls, buckets.reduce((n, b) => n + b.toolUse, 0)),
      overnight: intOr(st.overnightSessions),
    },
  };
}

/** Door replay -> the hero's view, rebuilt from nothing (see the header). */
export function cleanReplay(v: unknown): ReplayView | null {
  const o = obj(v);
  if (!o || typeof o.day !== 'string' || !DAY_RE.test(o.day)) return null;
  const dayStart = dayStartMs(o.day);
  if (!Number.isFinite(dayStart)) return null;
  const runsIn = arr(o.runs ?? [], 3000);
  const busIn = arr(o.bus ?? [], 5000);
  const marksIn = arr(o.marks ?? [], 3000);
  const gridIn = arr(o.laneGrid ?? [], 8000);
  const bucketsIn = arr(o.buckets ?? [], MINUTES);
  const legendIn = arr(o.legend ?? [], 1000);
  if (!runsIn || !busIn || !marksIn || !gridIn || !bucketsIn || !legendIn) return null;

  // Agent ids: the door's anonymous ids, re-minted here, with a generic label.
  const agent = minter('a');
  const agentLabel = new Map<string, string>();
  for (const a of legendIn) {
    const x = obj(a);
    if (!x || typeof x.id !== 'string') return null;
    agentLabel.set(agent.get(x.id), genericLabel(x.label, 'Agent'));
  }
  const agentOf = (key: unknown) => {
    const id = agent.get(key);
    if (!agentLabel.has(id)) agentLabel.set(id, 'Agent');
    return id;
  };

  const run = minter('r');
  const runs: DayRun[] = [];
  for (const r of runsIn) {
    const x = obj(r);
    if (!x || typeof x.runId !== 'string' || run.ids.has(x.runId)) return null;
    const startedAt = isoOrNull(x.startedAt);
    if (!startedAt) return null;
    const completedAt = x.completedAt == null ? null : isoOrNull(x.completedAt);
    if (x.completedAt != null && !completedAt) return null;
    const id = run.get(x.runId);
    const key = agentOf(x.agentKey);
    runs.push({
      runId: id,
      agent: genericLabel(x.agent, agentLabel.get(key) ?? 'Agent'),
      agentKey: key,
      objective: '',
      state: RUN_STATES.includes(x.state as RunState) ? (x.state as RunState) : 'unknown',
      startedAt,
      completedAt,
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      subtasks: 0,
      prUrl: null,
      worktree: null,
      toolCalls: isInt(x.toolCalls, 0, 1e7) ? x.toolCalls : 0,
    });
  }
  const bus: BusEvent[] = [];
  for (const b of busIn) {
    const x = obj(b);
    const createdAt = x ? isoOrNull(x.createdAt) : null;
    if (!x || !createdAt || typeof x.from !== 'string' || typeof x.to !== 'string') return null;
    const replyS = isNum(x.replyS, 0, 60 * 86400) ? x.replyS : null;
    bus.push({
      id: `b${bus.length + 1}`, from: agentOf(x.from), to: agentOf(x.to),
      kind: typeof x.kind === 'string' && BUS_KINDS.has(x.kind) ? x.kind : 'message',
      status: x.status === 'done' || x.status === 'dead' || x.status === 'processing' ? x.status : 'pending',
      createdAt, respondedAt: isoOrNull(x.respondedAt), replyS,
    });
  }
  bus.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const grid: LaneCell[] = [];
  for (const c of gridIn) {
    const x = obj(c);
    const id = x && typeof x.runId === 'string' ? run.ids.get(x.runId) : undefined;
    if (!x || !id || !isInt(x.m, 0, MINUTES - 1)) return null;
    grid.push({ runId: id, m: x.m, n: intOr(x.n), toolUse: intOr(x.toolUse) });
  }
  const sparse: DayBucket[] = [];
  for (const b of bucketsIn) {
    const x = obj(b);
    if (!x || !isInt(x.m, 0, MINUTES - 1)) return null;
    sparse.push({ ...emptyBucket(x.m), total: intOr(x.total), toolUse: intOr(x.toolUse), errors: intOr(x.errors),
      runs: intOr(x.runs), sessions: intOr(x.sessions), active: intOr(x.active) });
  }
  const marks: ReplayMark[] = [];
  for (const mk of marksIn) {
    const x = obj(mk);
    const t = x ? isoOrNull(x.t) : null;
    if (!x || !t) return null;
    if (!MARK_KINDS.includes(x.kind as ReplayMark['kind'])) continue; // bus marks: the arcs already show them
    const rid = typeof x.runId === 'string' ? run.ids.get(x.runId) : undefined;
    marks.push(rid ? { t, kind: x.kind as ReplayMark['kind'], runId: rid } : { t, kind: x.kind as ReplayMark['kind'] });
  }
  marks.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));

  const s = obj(o.stats) ?? {};
  const view = replayFromDay({
    day: o.day, buckets: sparse, marks, runs, bus, laneGrid: grid,
    stats: { events: intOr(s.events), runs: isInt(s.runs) ? s.runs : runs.length,
      messages: isInt(s.messages) ? s.messages : bus.length, costUsd: 0, peakMinute: intOr(s.peakMinute),
      firstEventAt: isoOrNull(s.firstEventAt), lastEventAt: isoOrNull(s.lastEventAt),
      sessions: intOr(s.sessions), toolCalls: intOr(s.toolCalls), overnightSessions: intOr(s.overnightSessions) },
  });
  view.lanes = view.lanes.map((l) => (l.kind === 'bus' ? { ...l, label: agentLabel.get(l.agent) ?? 'Agent' } : l));
  return view;
}

/** Cumulative events / tool calls / sessions started up to minute `m`, for the
 *  hero's running counters (index m+1 holds minutes 0..m). */
export function prefixTotals(buckets: readonly ReplayBucket[], started: readonly number[] = []): {
  events: number[]; tools: number[]; sessions: number[];
} {
  const n = buckets.length;
  const events = new Array<number>(n + 1).fill(0);
  const tools = new Array<number>(n + 1).fill(0);
  const sessions = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    events[i + 1] = events[i] + buckets[i].total;
    tools[i + 1] = tools[i] + buckets[i].toolUse;
    sessions[i + 1] = sessions[i] + (started[i] ?? 0);
  }
  return { events, tools, sessions };
}

// ── timeline ────────────────────────────────────────────────────────────────

export interface RecruiterTimeline {
  years: { year: number; count: number }[];
  /** Public milestones: the date and a short title (both already public on
   *  jddavenport.com). The longer blurb never renders in recruiter mode. */
  milestones: { year: number; label: string; date: string }[];
  /** Public repositories / products by name (public on GitHub already). */
  items: { year: number; name: string; kind: string }[];
  /** Everything built, public or not (counted, never named). */
  total: number;
}

const ITEM_KINDS = ['oss', 'repo', 'product', 'platform'];
const TIER_RANK: Record<string, number> = { headline: 0, strong: 1, supporting: 2, archive: 3 };
const MAX_ITEMS = 60;

export function cleanTimeline(v: unknown, nowYear: number): RecruiterTimeline | null {
  const o = obj(v);
  const years = o ? arr(o.years, 80) : null;
  if (!o || !years) return null;
  const okYear = (y: unknown): y is number => isInt(y, 1990, nowYear + 1);
  const outYears: { year: number; count: number }[] = [];
  const items: { year: number; name: string; kind: string; rank: number }[] = [];
  for (const y of years) {
    const x = obj(y);
    if (!x) return null;
    if (x.year === null) continue; // undated items: counted in the total only
    if (!okYear(x.year) || !isInt(x.total, 0, 1e6)) return null;
    outYears.push({ year: x.year, count: x.total });
    for (const it of arr(x.items ?? [], 200) ?? []) {
      const i = obj(it);
      const name = i ? cleanText(i.name, 60) : null;
      if (i && name && ITEM_KINDS.includes(i.kind as string)) {
        items.push({ year: x.year, name, kind: i.kind as string, rank: TIER_RANK[i.tier as string] ?? 3 });
      }
    }
  }
  const milestones: { year: number; label: string; date: string }[] = [];
  for (const m of arr(o.milestones ?? [], 40) ?? []) {
    const x = obj(m);
    const date = x && typeof x.date === 'string' && DAY_RE.test(x.date) ? x.date : null;
    const year = date ? Number(date.slice(0, 4)) : NaN;
    const label = x ? cleanText(x.title, 60) : null;
    if (date && okYear(year) && label) milestones.push({ year, label, date });
  }
  const tot = obj(o.totals) ?? {};
  const picked = items
    .sort((a, b) => a.rank - b.rank || b.year - a.year)
    .slice(0, MAX_ITEMS)
    .map(({ year, name, kind }) => ({ year, name, kind }))
    .sort((a, b) => b.year - a.year);
  return {
    years: outYears.sort((a, b) => a.year - b.year),
    milestones,
    items: picked,
    total: isInt(tot.items) ? tot.items : outYears.reduce((n, y) => n + y.count, 0),
  };
}

// ── flow ────────────────────────────────────────────────────────────────────

/** Door flow (or any FlowGraph) -> a graph with only allowlisted tool names;
 *  every other tool folds into one "Other tools" node. */
export function cleanFlow(v: unknown): FlowGraph | null {
  const o = obj(v);
  const tools = o ? arr(o.tools, 500) : null;
  const trans = o ? arr(o.transitions, 5000) : null;
  if (!o || !tools || !trans) return null;
  const name = (n: unknown) => (typeof n === 'string' && TOOLS.has(n) ? n : OTHER_TOOLS);
  const byTool = new Map<string, { name: string; count: number; errors: number; agents: string[] }>();
  for (const t of tools) {
    const x = obj(t);
    if (!x || !isInt(x.count) || !isInt(x.errors ?? 0)) return null;
    const k = name(x.name);
    const cur = byTool.get(k) ?? { name: k, count: 0, errors: 0, agents: [] };
    cur.count += x.count;
    cur.errors += (x.errors as number | undefined) ?? 0;
    byTool.set(k, cur);
  }
  const byPair = new Map<string, { from: string; to: string; count: number }>();
  for (const t of trans) {
    const x = obj(t);
    if (!x || !isInt(x.count)) return null;
    const from = name(x.from);
    const to = name(x.to);
    const key = `${from}>${to}`;
    const cur = byPair.get(key) ?? { from, to, count: 0 };
    cur.count += x.count;
    byPair.set(key, cur);
  }
  const s = obj(o.stats) ?? {};
  const outTools = [...byTool.values()].sort((a, b) => b.count - a.count);
  return {
    tools: outTools,
    transitions: [...byPair.values()].filter((t) => byTool.has(t.from) && byTool.has(t.to)).sort((a, b) => b.count - a.count),
    stats: {
      runs: isInt(s.runs) ? s.runs : 0,
      tool_calls: isInt(s.tool_calls) ? s.tool_calls : outTools.reduce((n, t) => n + t.count, 0),
      distinct_tools: outTools.length,
    },
  };
}

// ── agent message graph ─────────────────────────────────────────────────────

const BUS_STAT_KEYS = ['messages', 'senders', 'receivers', 'edges', 'kinds', 'deadLetters', 'pending'] as const;

export interface RecruiterBus {
  graph: BusGraph;
  windowDays: number | null;
  /** The last 7 days' message count, for the card's meta line. */
  messages7d: number | null;
}

/** Door bus (BusGraph shape) -> a graph whose node ids ARE their labels (the
 *  canvas prints a node's id), so an id is a generic role word plus a number. */
export function cleanBus(v: unknown): RecruiterBus | null {
  const o = obj(v);
  const nodesIn = o ? arr(o.nodes, 500) : null;
  const edgesIn = o ? arr(o.edges ?? [], 5000) : null;
  const recentIn = o ? arr(o.recent ?? [], 5000) : null;
  if (!o || !nodesIn || !edgesIn || !recentIn || nodesIn.length === 0) return null;
  const ids = new Map<string, string>();
  const used = new Map<string, number>();
  const nodes: BusGraph['nodes'] = [];
  for (const r of nodesIn) {
    const n = obj(r);
    if (!n || typeof n.id !== 'string' || ids.has(n.id)) return null;
    const base = slugOf(genericLabel(n.label, 'Agent'));
    const k = (used.get(base) ?? 0) + 1;
    used.set(base, k);
    const id = base === 'agent' || k > 1 ? `${base}-${k}` : base;
    ids.set(n.id, id);
    nodes.push({
      id, tier: AGENT_TIERS.includes(n.tier as AgentTier) ? (n.tier as AgentTier) : 'worker', domain: null,
      in: intOr(n.in), out: intOr(n.out), total: intOr(n.total), dead: intOr(n.dead),
      avgReplyS: isNum(n.avgReplyS, 0, 1e9) ? n.avgReplyS : null,
      p50ReplyS: isNum(n.p50ReplyS, 0, 1e9) ? n.p50ReplyS : null,
      lastSeenAt: isoOrNull(n.lastSeenAt),
    });
  }
  const edges: BusGraph['edges'] = [];
  for (const r of edgesIn) {
    const e = obj(r);
    const from = e && typeof e.from === 'string' ? ids.get(e.from) : undefined;
    const to = e && typeof e.to === 'string' ? ids.get(e.to) : undefined;
    if (!e || !from || !to) continue;
    const kinds: Record<string, number> = {};
    for (const [k, n] of Object.entries(obj(e.kinds) ?? {})) {
      const kk = BUS_KINDS.has(k) ? k : 'message';
      kinds[kk] = (kinds[kk] ?? 0) + intOr(n);
    }
    edges.push({ from, to, count: intOr(e.count), dead: intOr(e.dead), lastAt: isoOrNull(e.lastAt) ?? '',
      kinds, avgReplyS: isNum(e.avgReplyS, 0, 1e9) ? e.avgReplyS : null,
      p50ReplyS: isNum(e.p50ReplyS, 0, 1e9) ? e.p50ReplyS : null });
  }
  const recent: BusEvent[] = [];
  for (const r of recentIn) {
    const x = obj(r);
    const from = x && typeof x.from === 'string' ? ids.get(x.from) : undefined;
    const to = x && typeof x.to === 'string' ? ids.get(x.to) : undefined;
    const createdAt = x ? isoOrNull(x.createdAt) : null;
    if (!x || !from || !to || !createdAt) continue;
    recent.push({ id: `m${recent.length + 1}`, from, to,
      kind: typeof x.kind === 'string' && BUS_KINDS.has(x.kind) ? x.kind : 'message',
      status: x.status === 'done' || x.status === 'dead' || x.status === 'processing' ? x.status : 'pending',
      createdAt, respondedAt: isoOrNull(x.respondedAt), replyS: isNum(x.replyS, 0, 60 * 86400) ? x.replyS : null });
  }
  const s = obj(o.stats) ?? {};
  const stats = Object.fromEntries(BUS_STAT_KEYS.map((k) => [k, intOr(s[k])])) as unknown as BusGraph['stats'];
  return {
    graph: { nodes, edges, recent, stats },
    windowDays: isInt(o.window_days, 1, 400) ? o.window_days : null,
    messages7d: isInt(obj(o.stats_7d)?.messages) ? (obj(o.stats_7d)!.messages as number) : null,
  };
}

// ── tokens ──────────────────────────────────────────────────────────────────

export interface RecruiterTokens {
  values: number[];
  /** The day of each value (YYYY-MM-DD), so the card can show the same
   *  window as the ships card. */
  days: string[];
  from: string | null;
  to: string | null;
  total: number | null;
}

/** Door tokens -> a per-day series. Only `tokens`: no field of the door that
 *  could carry money is read. */
export function cleanTokens(v: unknown): RecruiterTokens | null {
  const o = obj(v);
  const series = o ? arr(o.series, 400) : null;
  if (!o || !series || series.length === 0) return null;
  const days: { d: string; tokens: number }[] = [];
  for (const r of series) {
    const x = obj(r);
    if (!x || typeof x.d !== 'string' || !DAY_RE.test(x.d) || !isInt(x.tokens)) return null;
    days.push({ d: x.d, tokens: x.tokens });
  }
  days.sort((a, b) => (a.d < b.d ? -1 : 1));
  const tot = obj(o.totals) ?? {};
  return {
    values: days.map((d) => d.tokens),
    days: days.map((d) => d.d),
    from: days[0]?.d ?? null,
    to: days[days.length - 1]?.d ?? null,
    total: isInt(tot.tokens) ? tot.tokens : days.reduce((n, d) => n + d.tokens, 0),
  };
}
