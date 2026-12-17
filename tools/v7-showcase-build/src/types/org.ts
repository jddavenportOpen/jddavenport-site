// ═══════════════════════════════════════════════════════════════════════════
// Org Chart v2 — Shared types
// Data contract returned by /api/org and consumed by /org page + nodes.
// See PRD-17 §4.2.
// ═══════════════════════════════════════════════════════════════════════════

export type NodeTier =
  | 'human'
  | 'orch'
  | 'domain'
  | 'specialist'
  | 'worker'
  | 'mcp'
  | 'project';

export type NodeStatus = 'active' | 'idle' | 'error' | 'unknown' | 'stale';

export type EdgeKind = 'hierarchy' | 'mcp-use' | 'domain-owns';

export interface OrgGroup {
  id: string;
  label: string;
  tier: NodeTier;
  collapsed_default: boolean;
}

export interface OrgNodeData {
  status: NodeStatus;
  last_heartbeat: string | null;       // ISO
  expected_interval_seconds?: number;  // for stale detection
  model?: string;
  mcps_used?: string[];
  tools_count?: number;
  cost_24h_usd?: number;
  source_file: string;
  description?: string;
  domain_color?: string;
  emoji?: string;
  tier: NodeTier;
  // Domain-specific
  alert_count?: number;
  // Project-specific
  phase?: string | null;
  slug?: string;
  // MCP-specific
  connected_agents?: string[];
  // Liveness (the Showcase tree feed): agent sessions in the last 24 hours.
  sessions_24h?: number;
  /** Registry kind (orchestrator, domain, specialist, shared-service, ...). */
  kind?: string;
  // ── The /v7/org door (SPEC §12, lane org/data). All optional: the Showcase
  // tree feed does not carry them, and the page reads "Unknown" when absent.
  /** Registry row status as synced (active, dormant, ...). */
  registry_status?: string | null;
  /** Newest run in the ledger (ISO), ledger only. */
  last_run?: string | null;
  /** The box's one tone (agents/ai_os/v7_org_liveness.org_tone). When it is
   *  present the engine's showTone reads it instead of recomputing. */
  tone?: 'off' | 'active' | 'ran' | 'idle' | 'stale' | 'error' | 'quiet' | null;
  /** Newest of run, heartbeat and domain report (ISO); drives the tone. */
  last_signal?: string | null;
  /** Runs in the last 7 days. */
  runs_7d?: number | null;
  registry_state?: 'enabled' | 'on_demand' | 'scheduled' | 'dormant' | null;
  /** ISO date JD turned it off (DORMANT.md), or null. */
  dormant_since?: string | null;
  /** True when /chat?space=<slug> opens a pane for it. */
  has_space?: boolean | null;
  /** Tool servers only: the probe (state/mcp-health.json), or null when none. */
  probe?: { status: string; checked_at: string | null; response_ms?: number | null; detail?: string | null } | null;
  /** The parent's slug, as the registry says. */
  parent?: string | null;
}

export interface OrgNode {
  id: string;
  type: NodeTier;   // matches React Flow node type registry
  label: string;
  group_id: string;
  data: OrgNodeData;
}

export interface OrgEdge {
  id: string;
  source: string;
  target: string;
  type: EdgeKind;
  animated: boolean;
}

export interface OrgStats {
  agents: number;
  mcps: number;
  domains: number;
  projects: number;
}

export interface OrgApiResponse {
  generated_at: string;
  stats: OrgStats;
  groups: OrgGroup[];
  nodes: OrgNode[];
  edges: OrgEdge[];
  _errors: string[];                 // non-fatal source-of-truth failures
  _realtime_degraded?: boolean;
}
