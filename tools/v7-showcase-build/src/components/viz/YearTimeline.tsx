'use client';

// YearTimeline — the "building since <year>" strip, shared by /portfolio and
// /v7/showcase (extracted from src/app/portfolio/page.tsx, 2026-10-05; the
// drawing is unchanged).
//
// buildTimeline is computed from EVERY item, archive included, on purpose: the
// 2017-2019 rows ARE the archive tier, and hiding them would delete the
// "building since 2017" story the strip exists to tell.
//
// `milestones` is optional: { year, label } markers drawn as a dot over that
// year's bar, with the non-empty labels listed under the strip. Labels are
// rendered as given; the caller decides what is safe to pass (the showcase's
// recruiter mode passes years only, with empty labels).

import { motion } from 'framer-motion';

export interface YearBucket {
  year: number;
  count: number;
}

export interface YearMilestone {
  year: number;
  label: string;
}

export function buildTimeline(items: readonly { year_started: number | null }[], nowYear: number): YearBucket[] {
  const byYear = new Map<number, number>();
  for (const i of items) {
    const y = i.year_started;
    // Guard the axis against junk years — one bad row must not stretch the
    // strip across a century of empty columns.
    if (typeof y !== 'number' || !Number.isFinite(y)) continue;
    if (y < 1990 || y > nowYear + 1) continue;
    byYear.set(y, (byYear.get(y) ?? 0) + 1);
  }
  return fillYears(byYear, nowYear);
}

/** Dense year buckets from a sparse year -> count map, first year to now. */
export function fillYears(byYear: ReadonlyMap<number, number>, nowYear: number): YearBucket[] {
  if (byYear.size === 0) return [];
  const years = [...byYear.keys()];
  const first = Math.min(...years);
  const last = Math.max(nowYear, ...years);
  const out: YearBucket[] = [];
  for (let y = first; y <= last; y++) out.push({ year: y, count: byYear.get(y) ?? 0 });
  return out;
}

/** A strip column: one year, or a run of empty years drawn as one gap. */
export type YearColumn =
  | { kind: 'year'; year: number; count: number }
  | { kind: 'gap'; from: number; to: number };

/** Runs of at least `minRun` consecutive empty years become ONE gap column
 *  (2026-10-05 round 3: in the showcase card the 0/0/0/0 columns for
 *  2021-2024 were the most prominent pattern after the 2026 bar, so the strip
 *  read as "did nothing for four years" instead of the 322 spike). The first
 *  and the current year are never folded. */
export function collapseYears(buckets: readonly YearBucket[], minRun = 2): YearColumn[] {
  const out: YearColumn[] = [];
  let i = 0;
  while (i < buckets.length) {
    let j = i;
    while (j < buckets.length && buckets[j].count === 0) j += 1;
    const run = j - i;
    if (run >= minRun && i > 0 && j < buckets.length) {
      out.push({ kind: 'gap', from: buckets[i].year, to: buckets[j - 1].year });
      i = j;
      continue;
    }
    out.push({ kind: 'year', year: buckets[i].year, count: buckets[i].count });
    i += 1;
  }
  return out;
}

export function TimelineStripYears({
  buckets,
  nowYear,
  totalItems,
  milestones,
  testid = 'portfolio-timeline',
  bare = false,
}: {
  buckets: YearBucket[];
  nowYear: number;
  totalItems: number;
  milestones?: YearMilestone[];
  testid?: string;
  /** Drop the card chrome (the showcase draws its own card). */
  bare?: boolean;
}) {
  if (buckets.length === 0) return null;
  const max = Math.max(...buckets.map((b) => b.count), 1);
  const since = buckets[0].year;
  const dated = buckets.reduce((n, b) => n + b.count, 0);
  const marked = new Set((milestones ?? []).map((m) => m.year));
  const labelled = (milestones ?? []).filter((m) => m.label);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.24, duration: 0.3 }}
      data-testid={testid}
      className={bare ? '' : 'rounded-lg border border-hairline bg-surface-1 p-4'}
    >
      {bare ? (
        // The showcase card says it in plain words (2026-10-06 design review:
        // "10 YEARS ON THE BOARD · 349 OF 356 DATED" read as jargon).
        <div className="flex items-baseline gap-2 mb-3 flex-wrap">
          <h2 className="text-sm weight-strong text-1">Since {since}, {totalItems.toLocaleString('en-US')} things built</h2>
          {dated < totalItems && (
            <span className="text-xs text-3">{dated.toLocaleString('en-US')} with a known year, drawn below</span>
          )}
        </div>
      ) : (
        <div className="flex items-baseline gap-2 mb-3 flex-wrap">
          <h2 className="text-sm weight-strong text-1">Building since {since}</h2>
          <span className="eyebrow">
            {buckets.length} years on the board · {dated} of {totalItems} dated
          </span>
        </div>
      )}
      {/* In a showcase card (bare) every year from the first one shares the
          card's width, so a phone shows the whole since-2017 arc (2026-10-05:
          it used to scroll to the newest six years, which drew "0 0 0 0 1 322"
          under a "since 2017" heading). /portfolio keeps the scrolling strip. */}
      <div className={bare ? '' : 'overflow-x-auto'}>
        <div className={`flex items-end gap-1.5 ${bare ? 'w-full h-32' : 'min-w-max h-24'}`}>
          {(bare ? collapseYears(buckets) : buckets.map((b) => ({ kind: 'year' as const, ...b }))).map((col) => {
            if (col.kind === 'gap') {
              return (
                <div
                  key={`gap-${col.from}`}
                  data-testid={`${testid}-gap`}
                  className="flex flex-col items-center justify-end gap-1.5 h-full flex-1 min-w-0 max-w-10"
                  title={`${col.from}-${col.to}: no dated work`}
                >
                  <span className="text-[10px] font-mono tabular text-3">&nbsp;</span>
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div className="w-full h-2 border-t border-dashed border-border-strong" aria-hidden />
                  </div>
                  <span className="text-[10px] font-mono tabular text-3 whitespace-nowrap">
                    {String(col.from).slice(2)}-{String(col.to).slice(2)}
                  </span>
                </div>
              );
            }
            const b = col;
            const isNow = b.year === nowYear;
            // SQRT, not linear. The current year holds an order of magnitude
            // more rows than any other (257 vs 11 in the seeded data), so a
            // linear scale floors every early year to the same 6% stub and the
            // since-2017 arc reads as a flat line with one spike. sqrt keeps the
            // ordering exact while making a year with 11 items visibly taller
            // than a year with 1.
            //
            // In a showcase card (bare) the scale is LOG: a year with 11 items
            // reads as a real bar beside a year with 322, which is the "building
            // since 2017" story; the exact count is printed above every bar.
            const pct = bare
              ? Math.round((Math.log1p(b.count) / Math.log1p(max)) * 100)
              : Math.round(Math.sqrt(b.count / max) * 100);
            const floor = b.count > 0 ? 8 : 2;
            return (
              <div
                key={b.year}
                data-testid={`${testid}-year`}
                data-year={b.year}
                data-count={b.count}
                className={`flex flex-col items-center justify-end gap-1.5 h-full ${bare ? 'flex-1 min-w-0 max-w-10' : 'w-10 shrink-0'}`}
                title={`${b.year}: ${b.count} items`}
              >
                <span
                  className={`text-[10px] font-mono tabular ${isNow ? 'text-accent-text' : 'text-3'}`}
                >
                  {b.count}
                </span>
                <div className="w-full flex-1 flex items-end relative">
                  {marked.has(b.year) && (
                    <span
                      aria-hidden
                      className="absolute left-1/2 -translate-x-1/2 -top-1 w-1.5 h-1.5 rounded-full bg-accent"
                    />
                  )}
                  <div
                    className={`w-full rounded-sm ${isNow ? 'bg-accent' : 'bg-surface-3'}`}
                    style={{ height: `${Math.max(pct, floor)}%` }}
                  />
                </div>
                <span
                  className={`text-[10px] font-mono tabular ${isNow ? 'text-1 weight-strong' : 'text-3'}`}
                >
                  {String(b.year).slice(2)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {labelled.length > 0 && (
        <ol className="mt-3 flex flex-col gap-1" data-testid={`${testid}-milestones`}>
          {labelled.map((m, i) => (
            <li key={`${m.year}-${i}`} className="flex gap-2 text-xs text-2 min-w-0">
              <span className="font-mono tabular text-3 shrink-0">{m.year}</span>
              <span className="min-w-0 break-words">{m.label}</span>
            </li>
          ))}
        </ol>
      )}
    </motion.div>
  );
}
