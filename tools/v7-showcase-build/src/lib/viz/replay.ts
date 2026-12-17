// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/replay.ts — the pure kernel behind /viz/replay.
//
// Imported by BOTH the server route and the client canvases, so it must stay
// free of `server-only` and of the DOM. Everything here is deterministic and
// unit-tested (src/lib/viz/__tests__/replay.test.ts).
//
// GROUND TRUTH (probed live 2026-09-06 against production Supabase, printed
// numbers, not adjectives — every deviation below is justified by one of these):
//
//   agent_run_events kinds present, 30d:
//     system 87,902 · tool_use 3,633 · tool_result 3,621 · assistant 2,875 ·
//     tool_progress 866 · rate_limit 547 · result 58 · fleet_spawn 44 · user 9
//   >>> THERE IS NO `kind='error'`. Zero rows in 30 days. The spec's
//       `count(*) FILTER (WHERE kind='error')` is a permanently-zero column.
//       The real error signal is `tool_result->>'is_error' = 'true'` (307 in
//       30d), and the route counts BOTH so the column stops lying. See
//       the route header for the exact predicate.
//   `meta->>'subtype'='task_started'` 370 on 2026-09-06 — this IS the spawn
//       fan-out the wall exists to show, and it is dense enough to carry the
//       ticker on its own.
//   Per-day volume (events / distinct run_ids):
//     08-30 2,276/19 · 08-31 3,404/22 · 09-04 3,010/3 · 09-05 7,379/7 ·
//     09-06 8,603/4 · worst day in 30d: 08-09 114,376 events over 948 minutes
//   agent_messages busiest day: 132 (09-05). agent_runs: 1..25 rows/day.
//
// DELIBERATE DEVIATION FROM THE SPEC — one lane per RUN, not per run AGENT.
// On 2026-09-06 all four runs are `chief_of_staff`. Folding them into one
// "chief_of_staff" lane would overlay four concurrent spans on one row and
// hide exactly the concurrency a swimlane wall exists to show. Lanes are keyed
// `run:<runId>` and LABELLED by agent; bus lanes stay keyed by agent because a
// bus endpoint genuinely is an agent. Run lanes come first, then bus lanes,
// each ordered by first activity (the spec's ordering rule, unchanged).
// ═══════════════════════════════════════════════════════════════════════════

import { normalizeAgent } from './agentName';
import { clamp } from './math';
import type { BusMessageRow } from './busData';
import type {
  BusEvent,
  LiveRun,
  ReplayBucket,
  ReplayDay,
  ReplayMark,
  RunState,
} from './types';

export const MINUTES_PER_DAY = 1440;
export const MS_PER_MINUTE = 60_000;

/** Default "this minute is part of a burst" threshold, in events. */
export const BURST_THRESHOLD = 20;

/**
 * Minutes of quiet that may sit INSIDE one burst before it is called two
 * bursts. Without this, 2026-09-06's 04:42-04:49 cluster fragments into five
 * "bursts" one minute apart and `next burst` becomes a stutter button.
 */
export const BURST_GAP = 3;

// ── Extra wire shapes (additive; src/lib/viz/types.ts is foundation-owned) ──

/**
 * One (run, minute) cell of activity. This is what lets a run's span carry an
 * HONEST tool-density strip: the day-level `buckets` are estate-wide, so
 * painting them inside a span would attribute every other run's tool calls to
 * whichever run happened to be open. Cheap to produce — worst measured day
 * (2026-08-09) is 954 cells / 63KB / 344ms.
 */
export interface LaneCell {
  runId: string;
  m: number;
  n: number;
  toolUse: number;
}

/** ReplayDay plus the per-run density grid. Returned by /api/viz/replay. */
export interface ReplayDayPlus extends ReplayDay {
  laneGrid: LaneCell[];
}

/** One row of the 14-day picker rail (`/api/viz/replay?index=14`). */
export interface ReplayIndexDay {
  day: string;
  events: number;
  runs: number;
}

export interface ReplayIndex {
  days: ReplayIndexDay[];
}

export interface Burst {
  fromMin: number;
  toMin: number;
  /** Highest single-minute event count inside the burst. */
  peak: number;
  /** Events across the whole burst. */
  total: number;
}

export type LaneKind = 'run' | 'bus';

/** One horizontal row of the swimlane wall. */
export interface Lane {
  /** `run:<runId>` or `bus:<agent>`. Stable across frames and re-fetches. */
  id: string;
  kind: LaneKind;
  agent: string;
  label: string;
  runId: string | null;
  startMs: number | null;
  endMs: number | null;
  state: RunState;
  costUsd: number;
  /** Ordering key: ms epoch of this lane's first activity in the day. */
  firstMs: number;
  /** Bus messages touching this lane (0 for run lanes). */
  messages: number;
}

// ── Day / minute helpers ────────────────────────────────────────────────────

/** ms epoch of `YYYY-MM-DD` 00:00 UTC. NaN for an unparseable day. */
export function dayStartMs(day: string): number {
  return Date.parse(`${day}T00:00:00.000Z`);
}

/** `YYYY-MM-DD` for today in UTC — the data's own clock, never local time. */
export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** The N most recent UTC days, newest LAST (so a rail reads left-to-right). */
export function recentDays(count: number, now = Date.now()): string[] {
  const out: string[] = [];
  const n = Math.max(0, Math.trunc(count));
  for (let i = n - 1; i >= 0; i--) {
    out.push(todayUtc(now - i * 24 * 60 * MS_PER_MINUTE));
  }
  return out;
}

/** Minute-of-day 0..1439 for an instant, relative to a day's 00:00 UTC. */
export function minuteOfDay(tMs: number, startMs: number): number {
  if (!Number.isFinite(tMs) || !Number.isFinite(startMs)) return 0;
  return clamp(Math.floor((tMs - startMs) / MS_PER_MINUTE), 0, MINUTES_PER_DAY - 1);
}

/** `HH:MM` UTC. */
export function utcHhMm(tMs: number): string {
  if (!Number.isFinite(tMs) || tMs <= 0) return '--:--';
  return new Date(tMs).toISOString().slice(11, 16);
}

/** `HH:MM:SS` UTC. */
export function utcHhMmSs(tMs: number): string {
  if (!Number.isFinite(tMs) || tMs <= 0) return '--:--:--';
  return new Date(tMs).toISOString().slice(11, 19);
}

/**
 * How much wall-clock the swimlane window spans, per playback rate.
 *
 * The window has to grow with the rate or the wall turns into a strobe: at
 * 1440x a fixed 20-minute window scrolls a full screen every 0.8 seconds and
 * nothing is legible. These five values keep the apparent scroll speed inside
 * roughly 2x across the whole rate ladder.
 */
export function windowMsForRate(rate: number): number {
  switch (rate) {
    case 1:
      return 5 * 60_000;
    case 10:
      return 10 * 60_000;
    case 60:
      return 20 * 60_000;
    case 300:
      return 60 * 60_000;
    case 1440:
      return 4 * 60 * 60_000;
    default:
      return 20 * 60_000;
  }
}

// ── Buckets ─────────────────────────────────────────────────────────────────

export function emptyBucket(m: number): ReplayBucket {
  return {
    m,
    total: 0,
    toolUse: 0,
    toolResult: 0,
    assistant: 0,
    system: 0,
    taskStarted: 0,
    errors: 0,
    results: 0,
    costUsd: 0,
    runs: 0,
    topTool: null,
  };
}

/**
 * Sparse minute buckets -> a dense array of `size` entries, zeros where absent.
 *
 * The route sends the SPARSE array on purpose: a typical day has 24 non-empty
 * minutes (3.8KB) and the worst measured day has 948 (~150KB), where a dense
 * 1440 would be ~230KB every time. Densification is the browser's job, and it
 * is what lets the scrubber index by minute in O(1).
 *
 * Out-of-range or duplicate `m` values are folded defensively rather than
 * throwing — one dirty row must never blank the surface.
 */
export function fillBuckets(sparse: readonly ReplayBucket[], size = MINUTES_PER_DAY): ReplayBucket[] {
  const n = Math.max(0, Math.trunc(size));
  const dense: ReplayBucket[] = new Array(n);
  for (let i = 0; i < n; i++) dense[i] = emptyBucket(i);
  for (const b of sparse ?? []) {
    const m = Math.trunc(b?.m ?? -1);
    if (!Number.isFinite(m) || m < 0 || m >= n) continue;
    const d = dense[m];
    d.total += b.total ?? 0;
    d.toolUse += b.toolUse ?? 0;
    d.toolResult += b.toolResult ?? 0;
    d.assistant += b.assistant ?? 0;
    d.system += b.system ?? 0;
    d.taskStarted += b.taskStarted ?? 0;
    d.errors += b.errors ?? 0;
    d.results += b.results ?? 0;
    d.costUsd += b.costUsd ?? 0;
    d.runs = Math.max(d.runs, b.runs ?? 0);
    d.topTool = d.topTool ?? b.topTool ?? null;
  }
  return dense;
}

/**
 * Contiguous regions of >= `threshold` events per minute, merged across gaps
 * of up to `gap` quiet minutes. Ascending, non-overlapping.
 */
export function bursts(
  buckets: readonly ReplayBucket[],
  threshold = BURST_THRESHOLD,
  gap = BURST_GAP,
): Burst[] {
  const out: Burst[] = [];
  let cur: Burst | null = null;
  let quiet = 0;
  for (let i = 0; i < buckets.length; i++) {
    const total = buckets[i]?.total ?? 0;
    if (total >= threshold) {
      if (!cur) {
        cur = { fromMin: i, toMin: i, peak: total, total: 0 };
      }
      // Quiet minutes bridged INTO the burst still count toward its total.
      for (let j = cur.toMin + 1; j < i; j++) cur.total += buckets[j]?.total ?? 0;
      cur.toMin = i;
      cur.peak = Math.max(cur.peak, total);
      cur.total += total;
      quiet = 0;
    } else if (cur) {
      quiet += 1;
      if (quiet > gap) {
        out.push(cur);
        cur = null;
        quiet = 0;
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * The next burst strictly after `minute`, wrapping to the first one.
 *
 * Wrapping is deliberate: `next burst` is the demo move, and a button that
 * goes dead once you pass the last burst reads as broken on stage.
 */
export function nextBurst(list: readonly Burst[], minute: number): Burst | null {
  if (list.length === 0) return null;
  for (const b of list) if (b.fromMin > minute) return b;
  return list[0];
}

// ── Marks ───────────────────────────────────────────────────────────────────

function markMs(mark: ReplayMark): number {
  const v = Date.parse(mark.t);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Marks whose instant lies in (t0, t1]. `marks` MUST already be ascending by
 * `t` (the route guarantees it) — binary search, so the ticker can call this
 * four times a second over 1,200 marks without showing up in a profile.
 *
 * Half-open at the low end so consecutive calls with t0 = previous t1 never
 * emit the same mark twice.
 */
export function marksBetween(
  marks: readonly ReplayMark[],
  t0: number,
  t1: number,
): ReplayMark[] {
  if (marks.length === 0 || !(t1 >= t0)) return [];
  // First index with ms > t0.
  let lo = 0;
  let hi = marks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (markMs(marks[mid]) > t0) hi = mid;
    else lo = mid + 1;
  }
  const start = lo;
  // First index with ms > t1.
  hi = marks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (markMs(marks[mid]) > t1) hi = mid;
    else lo = mid + 1;
  }
  return marks.slice(start, lo);
}

/** Human label for a ticker row. Never invents information it does not have. */
export function markLabel(mark: ReplayMark): string {
  switch (mark.kind) {
    case 'run_start':
      return 'run started';
    case 'run_end':
      return mark.label ? `run ${mark.label}` : 'run ended';
    case 'bus':
      return `bus ${mark.label ?? 'message'} ${mark.from ?? '?'} -> ${mark.to ?? '?'}`;
    case 'result':
      return 'result';
    case 'spawn':
      return mark.label ? `spawned ${mark.label}` : 'spawned subtask';
    case 'error':
      return mark.label ? `error ${mark.label}` : 'error';
    default:
      return mark.kind;
  }
}

// ── Row -> wire mappers (shared by the route, tested here) ──────────────────

export function runState(status: string | null | undefined): RunState {
  const s = (status ?? '').trim().toLowerCase();
  if (s === 'done' || s === 'completed' || s === 'success') return 'done';
  if (s === 'failed' || s === 'error') return 'failed';
  if (s === 'running' || s === 'active') return 'running';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'unknown';
}

/**
 * agent_messages rows -> BusEvent[].
 *
 * Deliberately NOT `aggregateBus(rows).recent`: that path is capped at
 * RECENT_EVENT_CAP (240) and would silently drop the tail of a busy day. The
 * busiest measured day is 132 messages, but a cap that is invisible when it
 * bites is exactly the class of bug this codebase keeps finding.
 */
export function busEventsFromRows(rows: readonly BusMessageRow[]): BusEvent[] {
  const out: BusEvent[] = [];
  for (const row of rows ?? []) {
    const created = Date.parse(row.created_at);
    if (!Number.isFinite(created)) continue;
    let replyS: number | null = null;
    if (row.responded_at) {
      const done = Date.parse(row.responded_at);
      if (Number.isFinite(done)) replyS = Math.max(0, (done - created) / 1000);
    }
    out.push({
      id: String(row.id),
      from: normalizeAgent(row.from_agent),
      to: normalizeAgent(row.to_agent),
      kind: (row.kind ?? 'unknown').trim() || 'unknown',
      status: (row.status ?? 'unknown').trim() || 'unknown',
      createdAt: row.created_at,
      respondedAt: row.responded_at,
      replyS,
    });
  }
  return out.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** run_start / run_end marks. agent_runs is tiny (<= 25 rows/day). */
export function runMarks(runs: readonly LiveRun[]): ReplayMark[] {
  const out: ReplayMark[] = [];
  for (const r of runs ?? []) {
    if (r.startedAt) {
      out.push({ t: r.startedAt, kind: 'run_start', runId: r.runId, agent: r.agent });
    }
    if (r.completedAt) {
      out.push({
        t: r.completedAt,
        kind: 'run_end',
        runId: r.runId,
        agent: r.agent,
        costUsd: r.costUsd,
        label: r.state,
      });
    }
  }
  return out;
}

/** bus marks, one per message (a reply is not a separate row in this table). */
export function busMarks(bus: readonly BusEvent[]): ReplayMark[] {
  return (bus ?? []).map((b) => ({
    t: b.createdAt,
    kind: 'bus' as const,
    from: b.from,
    to: b.to,
    agent: b.to,
    label: b.kind,
  }));
}

/** Merge every mark source into one ascending stream. */
export function mergeMarks(...groups: readonly ReplayMark[][]): ReplayMark[] {
  const all: ReplayMark[] = [];
  for (const g of groups) for (const m of g ?? []) all.push(m);
  return all.sort((a, b) => markMs(a) - markMs(b));
}

// ── Lanes ───────────────────────────────────────────────────────────────────

/**
 * The swimlane model: one lane per RUN (see the header for why not per agent),
 * then one lane per agent that sent or received on the bus that day. Each
 * group is ordered by its first activity, which makes the wall read
 * top-to-bottom as "the order the day happened in".
 */
export function laneModel(runs: readonly LiveRun[], bus: readonly BusEvent[]): Lane[] {
  const runLanes: Lane[] = [];
  for (const r of runs ?? []) {
    const startMs = Date.parse(r.startedAt);
    const endMs = r.completedAt ? Date.parse(r.completedAt) : NaN;
    runLanes.push({
      id: `run:${r.runId}`,
      kind: 'run',
      agent: r.agentKey || normalizeAgent(r.agent),
      label: r.agent || r.agentKey || 'run',
      runId: r.runId,
      startMs: Number.isFinite(startMs) ? startMs : null,
      endMs: Number.isFinite(endMs) ? endMs : null,
      state: r.state,
      costUsd: r.costUsd ?? 0,
      firstMs: Number.isFinite(startMs) ? startMs : Number.MAX_SAFE_INTEGER,
      messages: 0,
    });
  }
  runLanes.sort((a, b) => a.firstMs - b.firstMs || a.id.localeCompare(b.id));

  const busAcc = new Map<string, { first: number; count: number }>();
  for (const b of bus ?? []) {
    const ms = Date.parse(b.createdAt);
    if (!Number.isFinite(ms)) continue;
    for (const agent of [b.from, b.to]) {
      const cur = busAcc.get(agent);
      if (!cur) busAcc.set(agent, { first: ms, count: 1 });
      else {
        cur.count += 1;
        if (ms < cur.first) cur.first = ms;
      }
    }
  }
  const busLanes: Lane[] = [...busAcc.entries()]
    .map(([agent, v]) => ({
      id: `bus:${agent}`,
      kind: 'bus' as const,
      agent,
      label: agent,
      runId: null,
      startMs: null,
      endMs: null,
      state: 'unknown' as RunState,
      costUsd: 0,
      firstMs: v.first,
      messages: v.count,
    }))
    .sort((a, b) => a.firstMs - b.firstMs || a.id.localeCompare(b.id));

  return [...runLanes, ...busLanes];
}

/** Lane id -> index, for O(1) arc endpoint lookup in the draw loop. */
export function laneIndex(lanes: readonly Lane[]): Map<string, number> {
  const m = new Map<string, number>();
  lanes.forEach((l, i) => m.set(l.id, i));
  return m;
}

// ── Stats ───────────────────────────────────────────────────────────────────

/**
 * The subtitle's numbers, computed from the sparse buckets so the route never
 * has to issue a second COUNT against a 1.7GB table.
 *
 * `firstEventAt` / `lastEventAt` are MINUTE-precision by construction (they
 * come from bucket boundaries, not from a min(ts)). That is deliberate: an
 * extra aggregate to gain 59 seconds of precision on a label is not worth a
 * round trip. `peakMinute` is -1 when the day has no events at all.
 */
export function dayStats(
  day: string,
  buckets: readonly ReplayBucket[],
  runs: readonly LiveRun[],
  bus: readonly BusEvent[],
): ReplayDay['stats'] {
  const start = dayStartMs(day);
  let events = 0;
  let costUsd = 0;
  let peakMinute = -1;
  let peak = -1;
  let firstMin = -1;
  let lastMin = -1;
  for (const b of buckets ?? []) {
    const total = b.total ?? 0;
    events += total;
    costUsd += b.costUsd ?? 0;
    if (total > peak) {
      peak = total;
      peakMinute = b.m;
    }
    if (total > 0) {
      if (firstMin < 0 || b.m < firstMin) firstMin = b.m;
      if (b.m > lastMin) lastMin = b.m;
    }
  }
  const iso = (min: number): string | null =>
    min < 0 || !Number.isFinite(start) ? null : new Date(start + min * MS_PER_MINUTE).toISOString();
  return {
    events,
    runs: runs?.length ?? 0,
    messages: bus?.length ?? 0,
    costUsd: Math.round(costUsd * 10000) / 10000,
    peakMinute,
    firstEventAt: iso(firstMin),
    lastEventAt: iso(lastMin),
  };
}
