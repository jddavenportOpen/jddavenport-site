// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/aggregate.ts — the ONE server-side door to heavy aggregation.
//
// SERVER ONLY. Never import this from a client component.
//
// WHY IT EXISTS (measured 2026-09-06, not assumed):
//   • PostgREST silently caps every .limit()/.range() at 1000 rows on this
//     project. `?limit=5000` on agent_run_ledger returned exactly 1000. A
//     25k-event day would be 25 round trips of JSON the browser then throws
//     away. (Note for the record: /api/flow/paths' MAX_EVENTS = 8000 has
//     therefore ALWAYS returned 1000 rows. That is a latent bug in an existing
//     surface — do not fix it in this wave, file it.)
//   • agent_run_events is 2.1M rows / 1.7GB. A bare COUNT(*) across it already
//     TIMED OUT (57014). Aggregation must happen in Postgres.
//   • The measured cost of doing it right: a full-day minute-bucket aggregate
//     over agent_run_events returns in ~130ms.
//
// THE THREE HARD RULES, in order of how badly they bite:
//
//   1. exec_sql RETURNS ONE ROW, SILENTLY.
//      Its body is literally `EXECUTE query INTO result` (verified against
//      pg_get_functiondef). `INTO` takes the FIRST row and discards the rest
//      with NO error. A query returning 500 rows returns row 1 and looks
//      successful. So EVERY list must be collapsed server-side with
//      json_agg(...) into a single scalar. `assertSingleRowShape` below is a
//      static guard against the most common way to get this wrong.
//
//   2. THE RPC 22P02s ON BARE TEXT RESULTS.
//      A query whose result column is text makes PostgREST fail to coerce it
//      to json. Wrap as: SELECT to_jsonb(t) FROM ( ... ) t
//
//   3. NEVER INTERPOLATE A REQUEST VALUE.
//      exec_sql is SECURITY DEFINER — a string that reaches it runs as the
//      table owner. Numbers and ISO dates go through clampInt()/isoDay() and
//      nothing else does. There is no parameterisation available here, so the
//      validation IS the defence. (The anon key can also reach exec_sql — that
//      is a pre-existing property of this database, and the reason this module
//      is server-only and this door is never opened to the browser.)
// ═══════════════════════════════════════════════════════════════════════════

import 'server-only';
import { getServerClient } from '@/lib/supabase';

/** Postgres statement_timeout on this project is 8s; stay inside it. */
export const AGGREGATE_BUDGET_MS = 6_500;

/** The mandatory wrapper prefix, per rule 2 above. */
const REQUIRED_PREFIX = 'SELECT to_jsonb(t) FROM (';

export class VizAggregateError extends Error {
  readonly sqlHead: string;
  readonly cause?: unknown;
  constructor(message: string, sql: string, cause?: unknown) {
    const head = sql.replace(/\s+/g, ' ').trim().slice(0, 80);
    super(`${message} [sql: ${head}]`);
    this.name = 'VizAggregateError';
    this.sqlHead = head;
    this.cause = cause;
  }
}

/**
 * Static guard. Rejects a query that cannot be safe:
 *   - not wrapped in the to_jsonb(t) form (rule 2)
 *   - contains a `;` (statement stacking through a SECURITY DEFINER function)
 *   - contains a line/block comment (the usual way a stacked statement hides)
 * Throws VizAggregateError; never returns false.
 */
export function assertAggregateSql(sql: string): void {
  const trimmed = sql.trim();
  if (!trimmed.toUpperCase().startsWith(REQUIRED_PREFIX.toUpperCase())) {
    throw new VizAggregateError(
      `query must start with "${REQUIRED_PREFIX}" (exec_sql 22P02s on bare text columns)`,
      sql,
    );
  }
  if (trimmed.includes(';')) {
    throw new VizAggregateError('query must not contain ";"', sql);
  }
  if (trimmed.includes('--') || trimmed.includes('/*')) {
    throw new VizAggregateError('query must not contain SQL comments', sql);
  }
}

/**
 * Advisory guard for rule 1. A query that selects a plain column list without
 * any aggregate is almost certainly a multi-row query that exec_sql will
 * silently truncate to one row. We cannot parse SQL here, so this only looks
 * for the positive signal (an aggregate or a LIMIT 1) and warns when absent.
 * Deliberately a console.warn, not a throw: a genuine single-row scalar select
 * (`SELECT count(*)`) is legitimate and common.
 */
function warnIfLikelyMultiRow(sql: string): void {
  const s = sql.toUpperCase();
  const hasAggregate =
    s.includes('JSON_AGG') ||
    s.includes('JSONB_AGG') ||
    s.includes('COUNT(') ||
    s.includes('SUM(') ||
    s.includes('MAX(') ||
    s.includes('MIN(') ||
    s.includes('AVG(') ||
    /LIMIT\s+1\b/.test(s);
  if (!hasAggregate) {
    console.warn(
      '[viz/aggregate] query has no aggregate and no LIMIT 1 — exec_sql ' +
        'returns only the FIRST row and discards the rest SILENTLY. ' +
        'Collapse the list with json_agg(). ' +
        sql.replace(/\s+/g, ' ').slice(0, 120),
    );
  }
}

/**
 * The RPC returns either the bare object (what this project's exec_sql
 * actually does today) or a single-element array wrapping it, depending on
 * how PostgREST decides to serialise `RETURNS json`. Normalise both.
 * `scripts/viz-probe.mjs` prints the live shape so this stays honest.
 */
export function normalizeRpcResult<T>(data: unknown): T {
  if (data == null) return null as unknown as T;
  if (Array.isArray(data)) {
    if (data.length === 0) return null as unknown as T;
    const first = data[0] as Record<string, unknown>;
    if (first && typeof first === 'object' && 'to_jsonb' in first) {
      return first.to_jsonb as T;
    }
    return first as T;
  }
  const obj = data as Record<string, unknown>;
  if (obj && typeof obj === 'object' && 'to_jsonb' in obj) {
    return obj.to_jsonb as T;
  }
  return data as T;
}

/**
 * Run one aggregate through public.exec_sql and return its single JSON value.
 *
 * @throws VizAggregateError on a guard violation, a Postgres error, or a
 *         budget overrun. Callers turn that into `{ populated: false, error }`.
 */
export async function runAggregate<T>(
  sql: string,
  opts: { timeoutMs?: number } = {},
): Promise<T> {
  assertAggregateSql(sql);
  warnIfLikelyMultiRow(sql);

  const budget = opts.timeoutMs ?? AGGREGATE_BUDGET_MS;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), budget);

  try {
    const { data, error } = await getServerClient()
      .rpc('exec_sql', { query: sql })
      .abortSignal(ac.signal);
    if (error) throw new VizAggregateError(error.message, sql, error);
    return normalizeRpcResult<T>(data);
  } catch (err) {
    if (err instanceof VizAggregateError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    const label = ac.signal.aborted ? `aggregate exceeded ${budget}ms` : msg;
    throw new VizAggregateError(label, sql, err);
  } finally {
    clearTimeout(timer);
  }
}

// ── PostgREST paging (the small tables only) ────────────────────────────────

/**
 * Minimal structural type for a supabase-js query builder. We only need
 * `.range()` and awaiting the result, and typing it structurally keeps this
 * module free of supabase-js's deep generic machinery.
 */
export interface RangeableBuilder<Row> {
  range(from: number, to: number): PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
}

/** PostgREST's hard per-request ceiling on this project. Measured, not assumed. */
export const POSTGREST_PAGE = 1000;

/**
 * Walk `.range()` in 1000-row pages until a short page comes back.
 *
 * ONLY for the genuinely small tables: agent_messages (780), agent_runs
 * (2,938), workflows (451), a bounded slice of workflow_runs. Anything that
 * could exceed `max` belongs in runAggregate() instead — this function refuses
 * to become a 25-round-trip event-stream reader.
 */
export async function pageAll<Row>(
  build: (from: number, to: number) => RangeableBuilder<Row>,
  max = 5000,
): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < max; from += POSTGREST_PAGE) {
    const to = Math.min(from + POSTGREST_PAGE, max) - 1;
    const { data, error } = await build(from, to).range(from, to);
    if (error) throw new VizAggregateError(error.message, `pageAll(${from}..${to})`, error);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < to - from + 1) break;
  }
  return out;
}

// ── Request-parameter validation (rule 3) ───────────────────────────────────

/**
 * Validate a `YYYY-MM-DD` day. Returns the canonical string or null.
 * Rejects anything that is not exactly that shape AND not a real calendar
 * date (so `2026-02-31` is refused, not silently rolled to March).
 */
export function isoDay(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const dt = new Date(`${y}-${mo}-${d}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return null;
  if (dt.toISOString().slice(0, 10) !== `${y}-${mo}-${d}`) return null;
  return `${y}-${mo}-${d}`;
}

/**
 * Coerce a request value to an integer inside [min, max], falling back to
 * `dflt` for anything non-numeric. This is the ONLY way a request value is
 * allowed to reach an interpolated SQL string.
 */
export function clampInt(raw: unknown, min: number, max: number, dflt: number): number {
  let n: number;
  if (typeof raw === 'number') {
    n = raw;
  } else {
    const str = String(raw ?? '').trim();
    // Number('') is 0, not NaN. Without this guard `?days=` (an empty param,
    // which is what an unset input element sends) silently means "0 days",
    // which clamps to the MINIMUM window instead of the intended default.
    if (str === '') return dflt;
    n = Number(str);
  }
  if (!Number.isFinite(n)) return dflt;
  const i = Math.trunc(n);
  return i < min ? min : i > max ? max : i;
}
