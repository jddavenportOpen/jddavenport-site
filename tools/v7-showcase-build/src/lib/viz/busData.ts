// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/busData.ts — read + aggregate the agent-to-agent bus.
//
// Two halves, deliberately split the way src/lib/flow.ts splits:
//   fetchBusWindow  — the I/O (a supabase client goes in, rows come out)
//   aggregateBus    — PURE, unit-tested, no client, no clock beyond `nowMs`
//
// PRIVACY (this is why the column list is explicit and short):
// agent_messages carries `message`, `response` and `error` — real inter-agent
// prose, sometimes carrying JD's private context. None of the three is ever
// selected, so no route can leak them even by accident. `kind` and `status`
// are enum-ish labels and safe.
//
// SIZE: 780 rows all-time (2026-07-12 -> now). This is a paged full-table read
// by design; it does NOT need the exec_sql aggregate door. Should the table
// grow past ~5k, move the aggregation into SQL rather than raising `max`.
// ═══════════════════════════════════════════════════════════════════════════

import { agentDomain, agentTier, normalizeAgent } from './agentKey';
import { mean, median } from './math';
import { pageAll, type RangeableBuilder } from './aggregate';
import type { BusEdge, BusEvent, BusGraph, BusNode } from './types';

/** Exactly the columns a viz may see. Bodies are absent on purpose. */
export const BUS_COLUMNS =
  'id, correlation_id, from_agent, to_agent, kind, status, priority, created_at, acked_at, responded_at, attempt_count';

/** One row of agent_messages, restricted to BUS_COLUMNS. */
export interface BusMessageRow {
  id: number | string;
  correlation_id: string | null;
  from_agent: string | null;
  to_agent: string | null;
  kind: string | null;
  status: string | null;
  priority: number | null;
  created_at: string;
  acked_at: string | null;
  responded_at: string | null;
  attempt_count: number | null;
}

/** How many individual messages ride along for particle emission. */
export const RECENT_EVENT_CAP = 240;

/**
 * Minimal structural type for the part of supabase-js we use. Structural so
 * this module can be unit tested with a hand-rolled fake and so it does not
 * drag supabase-js generics through every consumer.
 */
export interface BusQueryClient {
  from(table: string): {
    select(columns: string): {
      gte(column: string, value: string): {
        lt(column: string, value: string): {
          order(column: string, opts: { ascending: boolean }): RangeableBuilder<BusMessageRow>;
        };
      };
    };
  };
}

/**
 * Read one UTC window of the bus, oldest first.
 *
 * `untilIso` is EXCLUSIVE (`lt`), so a day window is [00:00, next 00:00) and
 * consecutive days never double-count a message on the boundary.
 */
export async function fetchBusWindow(
  sb: BusQueryClient,
  { sinceIso, untilIso, max = 5000 }: { sinceIso: string; untilIso: string; max?: number },
): Promise<BusMessageRow[]> {
  return pageAll<BusMessageRow>(
    () =>
      sb
        .from('agent_messages')
        .select(BUS_COLUMNS)
        .gte('created_at', sinceIso)
        .lt('created_at', untilIso)
        .order('created_at', { ascending: true }),
    max,
  );
}

// ── Pure aggregation ────────────────────────────────────────────────────────

function replySeconds(row: BusMessageRow): number | null {
  if (!row.responded_at) return null;
  const a = Date.parse(row.created_at);
  const b = Date.parse(row.responded_at);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const s = (b - a) / 1000;
  // A negative delta means clock skew between the writer and the responder.
  // Treat it as "answered instantly" rather than dropping the edge entirely.
  return s < 0 ? 0 : s;
}

interface NodeAcc {
  id: string;
  in: number;
  out: number;
  dead: number;
  lastSeenAt: string | null;
  replies: number[];
}

interface EdgeAcc {
  from: string;
  to: string;
  count: number;
  dead: number;
  lastAt: string;
  kinds: Record<string, number>;
  replies: number[];
}

function touchLast(prev: string | null, next: string): string {
  if (!prev) return next;
  return Date.parse(next) > Date.parse(prev) ? next : prev;
}

/**
 * Fold raw rows into the graph every surface draws.
 *
 * `nowMs` is passed in rather than read from the clock so the function is
 * deterministic under test and so replay can aggregate "as of" a past instant.
 * It is currently used only to bound `recent` — kept in the signature because
 * every caller already has it and adding it later would be a breaking change
 * across five surfaces.
 */
export function aggregateBus(rows: BusMessageRow[], nowMs: number): BusGraph {
  // Rows stamped in the future are clock skew, not the future. Dropping them
  // keeps a skewed writer from parking a permanent particle at the head of the
  // replay timeline. (Same defensive posture as timeAgo() in src/lib/utils.)
  const horizon = nowMs + 60_000;
  const nodes = new Map<string, NodeAcc>();
  const edges = new Map<string, EdgeAcc>();
  const kinds = new Set<string>();
  const events: BusEvent[] = [];
  let deadLetters = 0;
  let pending = 0;

  const node = (id: string): NodeAcc => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, in: 0, out: 0, dead: 0, lastSeenAt: null, replies: [] };
      nodes.set(id, n);
    }
    return n;
  };

  const senders = new Set<string>();
  const receivers = new Set<string>();

  for (const row of rows) {
    const created = Date.parse(row.created_at);
    if (Number.isFinite(created) && created > horizon) continue;
    const from = normalizeAgent(row.from_agent);
    const to = normalizeAgent(row.to_agent);
    const kind = (row.kind ?? 'unknown').trim() || 'unknown';
    const status = (row.status ?? 'unknown').trim() || 'unknown';
    const isDead = status === 'dead';
    const isPending = status === 'pending' || status === 'processing';
    const reply = replySeconds(row);

    kinds.add(kind);
    senders.add(from);
    receivers.add(to);
    if (isDead) deadLetters += 1;
    if (isPending) pending += 1;

    const f = node(from);
    f.out += 1;
    f.lastSeenAt = touchLast(f.lastSeenAt, row.created_at);

    const t = node(to);
    t.in += 1;
    t.lastSeenAt = touchLast(t.lastSeenAt, row.created_at);
    if (isDead) t.dead += 1;
    if (reply !== null) t.replies.push(reply);

    const key = `${from}->${to}`;
    let e = edges.get(key);
    if (!e) {
      e = { from, to, count: 0, dead: 0, lastAt: row.created_at, kinds: {}, replies: [] };
      edges.set(key, e);
    }
    e.count += 1;
    if (isDead) e.dead += 1;
    e.lastAt = touchLast(e.lastAt, row.created_at);
    e.kinds[kind] = (e.kinds[kind] ?? 0) + 1;
    if (reply !== null) e.replies.push(reply);

    events.push({
      id: String(row.id),
      from,
      to,
      kind,
      status,
      createdAt: row.created_at,
      respondedAt: row.responded_at,
      replyS: reply,
    });
  }

  const busNodes: BusNode[] = [...nodes.values()]
    .map((n) => ({
      id: n.id,
      tier: agentTier(n.id),
      domain: agentDomain(n.id),
      in: n.in,
      out: n.out,
      total: n.in + n.out,
      avgReplyS: mean(n.replies),
      p50ReplyS: median(n.replies),
      lastSeenAt: n.lastSeenAt,
      dead: n.dead,
    }))
    .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));

  const busEdges: BusEdge[] = [...edges.values()]
    .map((e) => ({
      from: e.from,
      to: e.to,
      count: e.count,
      avgReplyS: mean(e.replies),
      p50ReplyS: median(e.replies),
      dead: e.dead,
      lastAt: e.lastAt,
      kinds: e.kinds,
    }))
    .sort((a, b) => b.count - a.count || `${a.from}->${a.to}`.localeCompare(`${b.from}->${b.to}`));

  // `recent` is the NEWEST slice, ordered oldest-first so a replay can walk it
  // forward. The sort is this function's guarantee, not the caller's: the API
  // route orders by created_at, but a surface feeding this from a websocket
  // buffer or a merged window would otherwise emit particles out of order and
  // the replay would jump backwards.
  const recent = events
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(-RECENT_EVENT_CAP);

  return {
    nodes: busNodes,
    edges: busEdges,
    recent,
    stats: {
      messages: events.length,
      senders: senders.size,
      receivers: receivers.size,
      edges: busEdges.length,
      kinds: kinds.size,
      deadLetters,
      pending,
    },
  };
}

/** Void-safe accessor used by the shell's live counters. */
export function busIsEmpty(g: BusGraph | null | undefined): boolean {
  return !g || g.nodes.length === 0;
}
