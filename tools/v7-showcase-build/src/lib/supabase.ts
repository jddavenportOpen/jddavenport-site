// ═══════════════════════════════════════════════════════════════════════════
// Nerve Center v5 — Supabase Client
// Server-side + client-side Supabase access with typed tables
// ═══════════════════════════════════════════════════════════════════════════

import { createClient, SupabaseClient } from '@supabase/supabase-js';

// ── Types ─────────────────────────────────────────────────────────────────

export interface DbDomain {
  id: string;
  name: string;
  status: string;
  color: string | null;
  icon: string | null;
  last_heartbeat: string;
  alert_count: number;
  top_alert: string | null;
  summary: string | null;
  updated_at: string;
}

export interface DbDomainMetric {
  id: number;
  domain_id: string;
  key: string;
  value: string | null;
  numeric_value: number | null;
  updated_at: string;
}

export interface DbTask {
  id: number;
  domain_id: string;
  // project_slug is OPTIONAL. null/omitted = "domain todo" (no artifact,
  // no end-state, ongoing chore like "buy milk" or "register car").
  // Non-null = rolls up into that scaffolded project at ~/clawd/projects/<slug>/.
  project_slug: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  assignee: string;
  tags: string[] | null;
  source_id: string | null;
  external_id: string | null;
  _synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbCalendarEvent {
  id: number;
  domain_id: string;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string | null;
  event_type: string;
  location: string | null;
  all_day: boolean;
  created_at: string;
}

export interface DbGrade {
  id: number;
  course: string;
  course_code: string | null;
  percentage: number | null;
  letter: string | null;
  trend_direction: string;
  trend_points: number;
  assignments_remaining: number;
  updated_at: string;
}

export interface DbPipelineDeal {
  id: number;
  stage: string;
  contact: string | null;
  company: string | null;
  value: number;
  last_contact: string | null;
  heat: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbBudgetEnvelope {
  id: number;
  category: string;
  allocated: number;
  spent: number;
  period: string;
  locked: boolean;
  updated_at: string;
}

// Daily Claude Code token spend — VISIBILITY, not enforcement.
// One row per calendar day. Written by scripts/token_spend_sync.py (ccusage).
// Source-of-truth for "how many tokens am I spending" (the /budget page).
export interface DbTokenSpend {
  date: string;            // YYYY-MM-DD (PK)
  tokens_in: number;
  tokens_out: number;
  cache_read: number;
  cache_creation: number;
  est_cost_usd: number;
  session_count: number;
  source: string;
  _synced_at: string;
}

export interface DbHabit {
  id: number;
  name: string;
  person: string;
  streak: number;
  last_checked: string | null;
  today_done: boolean;
  updated_at: string;
}

export interface DbHealthMetric {
  id: number;
  date: string;           // YYYY-MM-DD (the metric date, not insert time)
  source: string;         // 'garmin' | 'weight_checkin' | 'manual' | etc.
  weight_kg: number | null;
  body_fat_pct: number | null;
  muscle_mass_kg: number | null;
  steps: number | null;
  calories_burned: number | null;
  calories_consumed: number | null;
  vo2_max: number | null;
  sleep_hours: number | null;
  deep_sleep_hours: number | null;
  rem_sleep_hours: number | null;
  light_sleep_hours: number | null;
  awake_hours: number | null;
  sleep_score: number | null;
  resting_hr_bpm: number | null;
  hrv_ms: number | null;
  // Body Battery (added 2026-06-06 — migration 20260606-health-metrics-body-battery.sql)
  body_battery_max: number | null;
  body_battery_min: number | null;
  body_battery_charged: number | null;
  body_battery_drained: number | null;
  notes: string | null;
  _synced_at: string;
}

export interface DbSystemHealth {
  id: number;
  component: string;
  status: string;
  last_check: string;
  response_ms: number | null;
  details: Record<string, unknown> | null;
  updated_at: string;
}

export interface DbAiFoundryMilestone {
  id: number;
  external_id: string;
  source_id: string;
  label: string;
  status: string;          // complete | current | future
  position: number;
  phase: string | null;
  updated_at: string;
  _synced_at: string;
}

export interface DbAiFoundryStakeholder {
  id: number;
  external_id: string;
  source_id: string;
  name: string;
  role: string | null;
  need: string | null;
  status: string | null;
  status_color: string | null;
  updated_at: string;
  _synced_at: string;
}

export interface DbAiFoundryCourse {
  id: number;
  external_id: string;
  source_id: string;
  title: string;
  credits: string | null;
  status: string | null;
  status_color: string | null;
  file: string | null;
  updated_at: string;
  _synced_at: string;
}

export interface DbXPost {
  id: number;
  tweet_id: string;
  content: string;
  posted_at: string;
  url: string | null;
  strategy_snapshot: string | null;  // pillar name
  tone_score: number | null;
  created_at: string;
  // Optional metrics columns (may be null until reflector backfills)
  impressions?: number | null;
  likes?: number | null;
  retweets?: number | null;
  replies?: number | null;
  quotes?: number | null;
  bookmarks?: number | null;
  metrics_updated_at?: string | null;
}

export interface DbXMetric {
  date: string;                      // YYYY-MM-DD PK
  followers: number | null;
  following: number | null;
  impressions_24h: number | null;
  engagements_24h: number | null;
  posts_count: number | null;
  top_post_id: string | null;
  top_post_impressions: number | null;
  created_at: string;
}

// ── Chat tables (Phase 1 — chat-interface-v2) ────────────────────────────

export type ChatThreadKind = 'agent' | 'project-session' | 'ad-hoc';
// 'system' = a machine-authored marker ABOUT the conversation rather than a
// participant utterance — today only "this turn was cancelled", written by the
// bridge's cancel endpoint. It is never model input and never counts as a turn,
// so nothing that reasons over the conversation (e.g. the turn route's
// `hasPriorAssistant`) should treat it as one. Added 2026-09-20 alongside
// agent-system's migrations/20260920-chat-messages-role-system.sql, which
// widened the chat_messages role CHECK; until then every cancel marker was
// rejected 23514 and a cancelled turn left no trace in the thread at all.
export type ChatMessageRole = 'user' | 'assistant' | 'tool' | 'thinking' | 'system';
export type ChatSessionStatus = 'starting' | 'live' | 'exited';

export interface DbChatThread {
  id: string;
  user_id: string;
  title: string;
  kind: ChatThreadKind;
  ref_id: string | null;
  created_at: string;
  last_message_at: string;
  archived_at: string | null;
  // Added in migration 008. Both NULL on legacy threads — backward-compatible.
  system_prompt: string | null;
  project_slug: string | null;
}

export interface DbChatMessage {
  id: string;
  thread_id: string;
  role: ChatMessageRole;
  content: string;
  tool_name: string | null;
  tool_input: Record<string, unknown> | null;
  tool_output: Record<string, unknown> | null;
  file_refs: string[] | null;
  // Cockpit-v1 Phase 2: idempotency key for shadow-write dedup between
  // bridge subprocess persistence and Next route handler. Format:
  // "turn-<thread_id>-<started_at_ms>". Null for legacy / system rows;
  // optional in TS so client-side optimistic messages don't have to set it.
  external_id?: string | null;
  // Client-minted UUID per user send (db/2026-08-08-chat-messages-client-msg-id.sql; UNIQUE on a nullable
  // column so legacy + assistant/tool rows keep coexisting as NULLs). It is
  // the STABLE identity of one send-intent across optimistic render, retry,
  // and persistence — which is what lets dedup be exact instead of a
  // (role, content) heuristic. Optional in TS: only the user-send path sets it.
  client_msg_id?: string | null;
  created_at: string;
}

export interface DbChatSession {
  id: string;
  thread_id: string;
  project_slug: string | null;
  cwd: string;
  pid: number | null;
  status: ChatSessionStatus;
  started_at: string;
  exited_at: string | null;
  exit_code: number | null;
  agent_name: string | null;
  /** Claude CLI model this session runs (cockpit model picker, 2026-07-02).
   *  Null = the settings.json default (spawn omitted `--model`). Written at
   *  spawn by the spawn routes and on a live switch by
   *  POST /api/sessions/[sid]/model. Optional so pre-migration fixtures and
   *  older code paths that never set it stay type-valid. */
  model?: string | null;
  /** W5-1 SID-CHAIN: the sid this session was resumed from (NULL for first-
   *  ever sessions). Written by the input/resume routes when they mint a new
   *  bridge sid from a dead predecessor. Exposed in /api/sessions/list so the
   *  cockpit can follow the chain and substitute live successors for dead deck
   *  entries (chainResolve in src/lib/sidChain.ts). Optional so pre-migration
   *  rows that predate the column remain type-valid. */
  resumed_from?: string | null;
  /** immortal-cockpit-sessions (2026-07-18): true iff JD explicitly created
   *  this chat through the cockpit — it survives client disconnect, going
   *  cold, and bridge restarts until JD presses X. Written at spawn by the
   *  spawn routes (default true for JD-facing launchers, false for the
   *  ephemeral CEO-worker door) and toggled by POST /api/sessions/[sid]/sticky
   *  (pin/unpin). Mirrors the bridge's own durable Session.sticky — this
   *  column is what lets the UI show a pin indicator / decide whether to
   *  auto-revive a dead pane WITHOUT a live bridge round-trip. Optional so
   *  pre-migration rows (db/2026-07-18-chat-sessions-sticky.sql not yet
   *  applied) remain type-valid and read as not-sticky. */
  sticky?: boolean | null;
  /** chat-list machine-pane filtering (2026-07-27): who/what spawned this
   *  session — 'user' (real cockpit launcher), 'qa' (QA/e2e automation),
   *  'fleet' (background fleet workers), 'machine' (other non-human spawns),
   *  or 'unknown' (provenance genuinely undetermined). Set explicitly at spawn
   *  time, never inferred. Consumers must not test this field by hand — use
   *  isVisibleToUser/isMachineOrigin from src/lib/sessionOrigin.ts, which hide
   *  only POSITIVELY machine-owned values.
   *
   *  The column's DB-side DEFAULT is 'unknown', NOT 'user' — an unknown spawn
   *  must not inherit JD's identity by omission. Widening this union to match
   *  is not cosmetic: on 2026-07-30 the DEFAULT and the CHECK disagreed (the
   *  default was not an allowed value), every INSERT omitting origin died with
   *  23514, and ~17 hours of resumed sessions were orphaned into unnamed
   *  cockpit panes. See db/2026-07-30-chat-sessions-origin-widen.sql.
   *
   *  null means the row has no origin recorded at all — UNKNOWN provenance, not
   *  machine-owned. Consumers must not hide it. */
  origin?: 'user' | 'qa' | 'fleet' | 'machine' | 'unknown' | null;
  /** WHICH caller spawned this session, where `origin` is the CLASS of caller
   *  — 'cockpit:spawn-domain', 'cockpit:revive', 'qa-harness', a bridge
   *  subject. Without it an origin='unknown' row is a dead end: you know a
   *  machine did it and nothing about which machine.
   *
   *  Free-form text by design (db/2026-08-01-chat-sessions-created-by-record.sql)
   *  — a CHECK constraint here would fail closed on the next new caller, which
   *  is precisely how the `origin` CHECK caused the 2026-07-30 outage.
   *  null/absent = the writer did not say. Never inferred. */
  created_by?: string | null;
  /** ISO timestamp of the last time JD HIMSELF typed into this session, or
   *  pressed launch on it (db/2026-08-01-chat-sessions-last-user-input.sql).
   *
   *  `origin` classifies the SPAWNER and carries no clock, so before this
   *  column existed nothing could order a list by human interaction — every
   *  cockpit list fell back to started_at (spawn mtime) and JD's Recents
   *  rendered the box's own spawn log. Written ONLY by the cockpit input seams
   *  and the cockpit spawn routes (see src/lib/lastUserInput.ts); never
   *  inferred from names, transcripts or agent output.
   *
   *  null/absent = no human has ever typed into this session (also covers rows
   *  predating the migration). Optional so pre-migration environments stay
   *  type-valid, exactly like `sticky` and `origin` before it. */
  last_user_input_at?: string | null;
  /** WHO ended this session — the discriminator that separates "JD pressed X"
   *  from "the PTY died" (db/2026-09-01-chat-sessions-terminated-by.sql).
   *
   *  Both used to write the identical {status:'exited', exited_at} shape, so
   *  POST /api/sessions/[sid]/input could not tell them apart: it forwarded to
   *  the bridge, got the 404/409 that means "no PTY", and took the CRASH-
   *  RECOVERY auto-resume branch. A session JD had explicitly deleted came
   *  back as a fresh PTY (observed live 2026-07-28, CS-05.json @ c02519db:
   *  `resumed:true, strategy:path3_fresh_with_context` on a just-DELETEd sid),
   *  contradicting the ratified "X is the only kill and it stays dead" rule.
   *
   *  'user_delete' is written ONLY by DELETE /api/sessions/[sid], on the rows
   *  it keeps (every origin but the qa fixtures it reaps outright). NULL means
   *  nobody claimed the termination — crash, natural exit, bridge restart, or
   *  a row predating the column — and those MUST still auto-resume: that is
   *  the 2026-05-24 P0 "type into a dead chat and it just works" contract.
   *  Never inferred, never backfilled. Optional so pre-migration environments
   *  stay type-valid, exactly like `sticky`, `origin` and `last_user_input_at`
   *  before it. */
  terminated_by?: string | null;
}

export interface DbChatUpload {
  id: string;
  thread_id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  disk_path: string;
  created_at: string;
}

// ── Work surface (traceable request history) ───────────────────────────────

export type WorkItemOrigin = 'telegram' | 'cockpit' | 'headless';
export type WorkItemStatus = 'open' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
export type WorkItemEdgeKind = 'chat_session' | 'headless_task' | 'file' | 'commit' | 'doc' | 'url' | 'open_loop';

export interface DbWorkItem {
  id: string;
  user_id: string;
  title: string;
  request_text: string | null;
  origin: WorkItemOrigin;
  status: WorkItemStatus;
  project_slug: string | null;
  open_loop_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbWorkItemEdge {
  id: string;
  work_item_id: string;
  kind: WorkItemEdgeKind;
  external_id: string | null;
  title: string;
  url: string | null;
  status: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export async function fetchChatThreads(userId: string): Promise<DbChatThread[]> {
  const { data, error } = await getServerClient()
    .from('chat_threads')
    .select('*')
    .eq('user_id', userId)
    .is('archived_at', null)
    .order('last_message_at', { ascending: false });
  if (error) throw error;
  return (data as DbChatThread[]) || [];
}

// ── Client creation ───────────────────────────────────────────────────────

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://vgdyrswcuxcjmpwebytv.supabase.co').trim();

// The server clients use the service key and NOTHING else. They used to fall
// back to the public anon key when SUPABASE_SERVICE_KEY was missing, which
// turned a misconfigured deploy into one that silently read JD's data with the
// key every visitor holds — and, once the anon role lost its grants (FIX-01
// phase 2), into blank panels with no error. A missing key now fails closed,
// loudly, at the first query.
function serviceKey(): string {
  const key = (process.env.SUPABASE_SERVICE_KEY || '').trim();
  if (!key) {
    throw new Error(
      'SUPABASE_SERVICE_KEY is not set: the cockpit server never falls back to the public anon key',
    );
  }
  return key;
}

// Server-side client (service role — full access)
let _serverClient: SupabaseClient | null = null;
export function getServerClient(): SupabaseClient {
  if (!_serverClient) {
    const key = serviceKey();
    _serverClient = createClient(supabaseUrl, key, {
      auth: { persistSession: false },
    });
  }
  return _serverClient;
}

// Server-side client scoped to the `next_auth` schema (service role).
//
// NextAuth's SupabaseAdapter owns the user table in the `next_auth` schema
// (next_auth.users), NOT public.users. chat_threads.user_id has a FK to
// next_auth.users — so seeding/repairing a missing user row (the CAT-06
// root cause) must target that schema, not the default `public` one the
// other helpers use. Separate client instance because the schema is fixed
// at client-construction time in supabase-js.
// The `db.schema: 'next_auth'` option is what actually routes .from('users')
// to next_auth.users at RUNTIME. We keep the default (untyped) SupabaseClient
// type — same as getServerClient — because supabase-js's custom-schema generic
// requires a full Database type we don't model here; typing it explicitly
// collapses the schema param to `never`. The runtime option is the load-bearing
// part; the type is cosmetic for an untyped client.
let _nextAuthClient: SupabaseClient | null = null;
export function getNextAuthClient(): SupabaseClient {
  if (!_nextAuthClient) {
    const key = serviceKey();
    _nextAuthClient = createClient(supabaseUrl, key, {
      auth: { persistSession: false },
      db: { schema: 'next_auth' },
    }) as unknown as SupabaseClient;
  }
  return _nextAuthClient;
}

// Server-side client for the CLOUD-RESIDENT tables (local-DB cutover, 2026-10-02).
//
// The hub-hosted cockpit (cockpit.jddavenport.com) will move its database to the
// hub, but a few tables stay on the cloud project because a public site that
// cannot reach the hub reads or writes them (registry: agent-system
// agents/shared/supabase_targets.py). The cockpit touches three families of them:
// newsletter_* (/api/growth/newsletter), foundry_applications
// (/api/ai-foundry/applications) and ai_foundry_* (fetchAiFoundry* below). After
// the move their hub copies are frozen read-only, so they must be reached here.
//
// CLOUD_SUPABASE_URL / CLOUD_SUPABASE_SERVICE_KEY are server-only and read at
// RUNTIME (not NEXT_PUBLIC_, so never inlined into a bundle). Both unset (Vercel
// today) = the estate client, which IS the cloud project: a no-op until the hub's
// DB moves. Half a pair, or a non-hosted URL, throws instead of guessing.
let _cloudClient: SupabaseClient | null = null;
export function getCloudServerClient(): SupabaseClient {
  if (_cloudClient) return _cloudClient;
  const url = (process.env.CLOUD_SUPABASE_URL || '').trim();
  const key = (process.env.CLOUD_SUPABASE_SERVICE_KEY || '').trim();
  if (!url && !key) return getServerClient();
  if (!url || !key) {
    throw new Error('CLOUD_SUPABASE_URL and CLOUD_SUPABASE_SERVICE_KEY must be set together');
  }
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url)) {
    throw new Error('CLOUD_SUPABASE_URL must be a hosted https://<ref>.supabase.co URL');
  }
  _cloudClient = createClient(url, key, { auth: { persistSession: false } });
  return _cloudClient;
}

// There is deliberately NO browser client. The cockpit's browser code reads
// JD's data only through operator-only API routes; a client built with the
// public anon key is what kept his tables anon-readable (FIX-01 phase 2b).
// src/__tests__/no-anon-supabase-reads.test.ts fails if one comes back.

// ── Query helpers ─────────────────────────────────────────────────────────

export async function fetchDomains(): Promise<DbDomain[]> {
  const { data, error } = await getServerClient()
    .from('domains')
    .select('*')
    .order('name');
  if (error) throw error;
  return data || [];
}

/**
 * Every metric row for the given domains, in ONE query (paged past
 * PostgREST's 1000-row cap), instead of one query per domain. /api/domains
 * used to await a per-domain fetchDomainMetrics(id) in series — 24+ round
 * trips, 1.5-2.2 s TTFB on a route every page's shell waits for (audit
 * FIX-19). That per-domain helper was removed in the review round, once it
 * had no callers, so the serial loop has nothing to come back through.
 * Ordered by id so paging is stable; the caller groups by domain_id.
 */
export const DOMAIN_METRICS_PAGE = 1000;
export async function fetchDomainMetricsFor(
  domainIds: string[]
): Promise<Pick<DbDomainMetric, 'domain_id' | 'key' | 'value'>[]> {
  if (domainIds.length === 0) return [];
  const rows: Pick<DbDomainMetric, 'domain_id' | 'key' | 'value'>[] = [];
  for (let from = 0; ; from += DOMAIN_METRICS_PAGE) {
    const { data, error } = await getServerClient()
      .from('domain_metrics')
      .select('domain_id,key,value')
      .in('domain_id', domainIds)
      .order('id', { ascending: true })
      .range(from, from + DOMAIN_METRICS_PAGE - 1);
    if (error) throw error;
    const page = (data || []) as Pick<DbDomainMetric, 'domain_id' | 'key' | 'value'>[];
    rows.push(...page);
    if (page.length < DOMAIN_METRICS_PAGE) return rows;
  }
}

export async function fetchTasks(opts?: {
  domainId?: string;
  status?: string;
  priority?: string;
}): Promise<DbTask[]> {
  let query = getServerClient()
    .from('tasks')
    .select('*')
    .order('priority', { ascending: true })
    .order('due_date', { ascending: true, nullsFirst: false });
  if (opts?.domainId) query = query.eq('domain_id', opts.domainId);
  if (opts?.status) query = query.eq('status', opts.status);
  if (opts?.priority) query = query.eq('priority', opts.priority);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function fetchCalendarEvents(domainId?: string): Promise<DbCalendarEvent[]> {
  let query = getServerClient()
    .from('calendar_events')
    .select('*')
    .order('start_time');
  if (domainId) query = query.eq('domain_id', domainId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function fetchGrades(): Promise<DbGrade[]> {
  const { data, error } = await getServerClient()
    .from('grades')
    .select('*')
    .order('course');
  if (error) throw error;
  return data || [];
}

export async function fetchPipelineDeals(): Promise<DbPipelineDeal[]> {
  const { data, error } = await getServerClient()
    .from('pipeline_deals')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function fetchBudgetEnvelopes(): Promise<DbBudgetEnvelope[]> {
  const { data, error } = await getServerClient()
    .from('budget_envelopes')
    .select('*')
    .order('category');
  if (error) throw error;
  return data || [];
}

export async function fetchHabits(person?: string): Promise<DbHabit[]> {
  let query = getServerClient()
    .from('habits')
    .select('*')
    .order('name');
  // Rows are stored lower-case ('jd', 'sam'). A case-sensitive filter with
  // 'JD' silently matched nothing for weeks (FIX-20), so normalise here and the
  // class of bug cannot come back from any caller.
  if (person) query = query.eq('person', person.trim().toLowerCase());
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function fetchSystemHealth(): Promise<DbSystemHealth[]> {
  const { data, error } = await getServerClient()
    .from('system_health')
    .select('*')
    .order('component');
  if (error) throw error;
  return data || [];
}

export async function fetchHealthMetrics(opts?: {
  source?: string;
  since?: string;   // YYYY-MM-DD inclusive lower bound
  limit?: number;
}): Promise<DbHealthMetric[]> {
  let query = getServerClient()
    .from('health_metrics')
    .select('*')
    .order('date', { ascending: false });
  if (opts?.source) query = query.eq('source', opts.source);
  if (opts?.since) query = query.gte('date', opts.since);
  if (opts?.limit) query = query.limit(opts.limit);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function fetchAiFoundryMilestones(): Promise<DbAiFoundryMilestone[]> {
  const { data, error } = await getCloudServerClient()
    .from('ai_foundry_milestones')
    .select('*')
    .order('position', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function fetchAiFoundryStakeholders(): Promise<DbAiFoundryStakeholder[]> {
  const { data, error } = await getCloudServerClient()
    .from('ai_foundry_stakeholders')
    .select('*')
    .order('name');
  if (error) throw error;
  return data || [];
}

export async function fetchAiFoundryCourses(): Promise<DbAiFoundryCourse[]> {
  const { data, error } = await getCloudServerClient()
    .from('ai_foundry_courses')
    .select('*')
    .order('title');
  if (error) throw error;
  return data || [];
}

// Token-spend rows for the last `days` calendar days, newest first.
// Returns [] when the table is empty (writer not yet running) — callers
// must treat [] as "wiring in progress", NOT as "$0 spent".
export async function fetchTokenSpend(days = 30): Promise<DbTokenSpend[]> {
  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  const sinceStr = since.toISOString().slice(0, 10);
  const { data, error } = await getServerClient()
    .from('token_spend')
    .select('*')
    .gte('date', sinceStr)
    .order('date', { ascending: false });
  if (error) throw error;
  return (data as DbTokenSpend[]) || [];
}

// ── Sync status helper ──────────────────────────────────────────────────

export async function getLastSyncTime(): Promise<string | null> {
  const { data } = await getServerClient()
    .from('domains')
    .select('updated_at')
    .order('updated_at', { ascending: false })
    .limit(1)
    .single();
  return data?.updated_at || null;
}
