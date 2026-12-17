// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/types.ts — the wire contract every /viz surface imports.
//
// FOUNDATION-OWNED. Five surface agents build against these shapes in
// parallel; a change here is a change to five files at once, so treat this as
// frozen unless something is provably wrong.
//
// Ground truth these types were derived from (probed live 2026-09-06 against
// the production Supabase, not copied from a doc):
//   agent_messages      780 rows  · 91 distinct agents · 137 edges (all-time)
//                       created_at span 2026-07-12 -> now (~57 days)
//                       status histogram: done 652 / dead 125 / pending 3
//                       reply latency 0.05s .. 205,822s
//   agent_runs        2,938 rows  · parent_run_id NULL on ALL of them
//   agent_run_ledger 22,509 rows  · 18,281 trace_ids · last row 2026-08-07
//   agent_run_events  ~2.1M rows / 1.7GB · 10,671 in the last 24h
//   workflows           451 rows  (196 cron / 225 launchagent / 30 watcher)
//   workflow_runs     1,634 fires in 7d across only 17 distinct workflows
//   agent_heartbeats      1 row, a JSON blob keyed by agent id
//   system_health        22 component rows
// ═══════════════════════════════════════════════════════════════════════════

// ── Envelope ────────────────────────────────────────────────────────────────

/** The UTC window a payload covers. ISO-8601 strings. */
export interface VizWindow {
  since: string;
  until: string;
}

/**
 * The honesty contract every /api/viz/* route returns.
 *
 * `populated: false` means "the window genuinely had no rows" (or the query
 * failed, in which case `error` is set). It NEVER means "here is a plausible
 * empty graph" — surfaces must render an explicit empty state, not a blank
 * canvas that reads as an idle estate.
 */
export type VizEnvelope<T> =
  | ({ populated: true; generated_at: string; window: VizWindow } & T)
  | { populated: false; generated_at: string; error?: string };

// ── Agent identity ──────────────────────────────────────────────────────────

/**
 * Where an agent sits in the estate's shape. Derived, never stored — see
 * `agentTier()` in ./agentKey.
 *   hub     — ceo, donna (the two gravity wells; 311 + 234 inbound)
 *   domain  — an id in src/config/domains.ts
 *   service — shared-service seats every domain can reach
 *   worker  — everything else (the long tail of 60+ single-message senders)
 */
export type AgentTier = 'hub' | 'domain' | 'service' | 'worker';

// ── Bus (agent_messages) ────────────────────────────────────────────────────

/** One agent as a node in the message graph. */
export interface BusNode {
  id: string;
  tier: AgentTier;
  domain: string | null;
  /** Messages received. */
  in: number;
  /** Messages sent. */
  out: number;
  total: number;
  /** Mean reply latency in seconds over answered inbound messages; null when none. */
  avgReplyS: number | null;
  /** Median reply latency in seconds; null when none. */
  p50ReplyS: number | null;
  lastSeenAt: string | null;
  /** Inbound messages that dead-lettered. */
  dead: number;
}

/** One directed from->to relationship, aggregated over the window. */
export interface BusEdge {
  from: string;
  to: string;
  count: number;
  avgReplyS: number | null;
  p50ReplyS: number | null;
  dead: number;
  lastAt: string;
  /** kind -> count, e.g. { report: 12, escalation: 3 }. */
  kinds: Record<string, number>;
}

/** One message, kept for particle replay. Bodies are NEVER included. */
export interface BusEvent {
  /** agent_messages.id, stringified (the column is a bigint). */
  id: string;
  from: string;
  to: string;
  kind: string;
  /** 'pending' | 'processing' | 'done' | 'dead' — open union, the DB is text. */
  status: string;
  createdAt: string;
  respondedAt: string | null;
  /** responded_at - created_at, seconds. null when unanswered. */
  replyS: number | null;
}

export interface BusStats {
  messages: number;
  senders: number;
  receivers: number;
  edges: number;
  kinds: number;
  deadLetters: number;
  pending: number;
}

export interface BusGraph {
  nodes: BusNode[];
  edges: BusEdge[];
  /** Newest-last slice of individual messages, for particle emission. */
  recent: BusEvent[];
  stats: BusStats;
}

// ── Runs / spawn lineage ────────────────────────────────────────────────────

export type RunState = 'running' | 'done' | 'failed' | 'cancelled' | 'unknown';

/**
 * One node in a spawn tree.
 *
 * WARNING for the spawn-tree surface: `agent_runs.parent_run_id` is NULL on all
 * 2,938 rows (verified 2026-09-06). The real lineage lives in
 * `agent_run_ledger` — `trace_id` groups a session's whole tree, `is_sidechain`
 * / `trigger='subagent'` mark children, `extra.parent_session_id` names the
 * parent. That ledger's newest row is 2026-08-07 (a Python-side recorder gap),
 * so the tree is historical-but-real; the live strip comes from `agent_runs`.
 */
export interface SpawnNode {
  id: string;
  parentId: string | null;
  agent: string;
  agentKey: string;
  label: string;
  intent: string;
  model: string | null;
  trigger: string;
  kind: 'session' | 'workflow' | 'subagent' | 'live-run';
  state: RunState;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  toolCalls: number | null;
  exitClass: string | null;
  costUsd: number | null;
  prUrl: string | null;
  depth: number;
  childCount: number;
  /** True when the row names a parent that is not in this tree. */
  orphan: boolean;
}

export interface SpawnTree {
  traceId: string;
  rootId: string;
  agentKey: string;
  startedAt: string;
  endedAt: string | null;
  nodes: SpawnNode[];
  stats: {
    runs: number;
    maxDepth: number;
    sidechains: number;
    durationMs: number;
    models: Record<string, number>;
  };
}

/** A row from `agent_runs` — the live half of the spawn surface. */
export interface LiveRun {
  runId: string;
  agent: string;
  agentKey: string;
  /** Truncated to 160 chars at the route boundary. */
  objective: string;
  state: RunState;
  startedAt: string;
  completedAt: string | null;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  subtasks: number;
  prUrl: string | null;
  worktree: string | null;
}

// ── Replay ──────────────────────────────────────────────────────────────────

/** One minute of a day, pre-aggregated server-side from agent_run_events. */
export interface ReplayBucket {
  /** Minute of day, 0..1439 (UTC). */
  m: number;
  total: number;
  toolUse: number;
  toolResult: number;
  assistant: number;
  system: number;
  taskStarted: number;
  errors: number;
  results: number;
  costUsd: number;
  runs: number;
  topTool: string | null;
}

export interface ReplayMark {
  t: string;
  kind: 'run_start' | 'run_end' | 'bus' | 'result' | 'error' | 'spawn';
  runId?: string;
  agent?: string;
  from?: string;
  to?: string;
  costUsd?: number;
  /** Truncated to 160 chars at the route boundary. */
  label?: string;
}

export interface ReplayDay {
  /** YYYY-MM-DD, UTC. */
  day: string;
  buckets: ReplayBucket[];
  marks: ReplayMark[];
  runs: LiveRun[];
  bus: BusEvent[];
  stats: {
    events: number;
    runs: number;
    messages: number;
    costUsd: number;
    /** Minute-of-day with the most events. */
    peakMinute: number;
    firstEventAt: string | null;
    lastEventAt: string | null;
  };
}

// ── Heartbeat ───────────────────────────────────────────────────────────────

/**
 * live        — fired within its expected interval
 * late        — fired, but overdue (1x..2x interval)
 * stale       — overdue by more than 2x interval
 * failed      — last observed fire failed
 * unobserved  — REGISTERED but never observed firing. This is the honest
 *               majority: 451 workflows are registered, only 17 have fires in
 *               workflow_runs. Never render these as 'stale' — they are not
 *               broken, they are unmeasured.
 */
export type LoopHealth = 'live' | 'late' | 'stale' | 'failed' | 'unobserved';

export interface LoopCell {
  id: string;
  name: string;
  domain: string;
  /** 'cron' | 'launchagent' | 'watcher' — open union, the DB is text. */
  kind: string;
  schedule: string | null;
  cron: string | null;
  expectedIntervalS: number | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  health: LoopHealth;
  fires: { t: string; status: string; durationMs: number | null }[];
}

export interface AgentPulse {
  id: string;
  name: string;
  tier: string;
  status: string;
  lastActiveAt: string | null;
  actionsToday: number;
}

export interface HeartbeatWall {
  loops: LoopCell[];
  agents: AgentPulse[];
  components: {
    id: string;
    status: string;
    lastCheck: string | null;
    responseMs: number | null;
  }[];
  coverage: {
    registered: number;
    observed: number;
    byKind: Record<string, { registered: number; observed: number }>;
  };
}

// ── Cost ────────────────────────────────────────────────────────────────────

export interface CostLeaf {
  key: string;
  label: string;
  /** Grouping band — agent host, or model family. */
  group: string;
  costUsd: number;
  runs: number;
  tokensIn: number;
  tokensOut: number;
  byDay: { d: string; usd: number; runs: number }[];
}

export interface CostAnomaly {
  day: string;
  leaf: string;
  usd: number;
  baselineUsd: number;
  ratio: number;
}

export interface CostMap {
  /** YYYY-MM-DD, ascending. */
  days: string[];
  agents: CostLeaf[];
  models: CostLeaf[];
  totalUsd: number;
  anomalies: CostAnomaly[];
  source: { runs: number; withModel: number };
}
