'use client';

// HistoryList — the Build history card's list, both modes (round 4,
// 2026-10-05 design review):
//   - It was clipped mid-row at the card's foot (a half "Th..." row on an
//     iPhone). In a card the list now shows the rows that FIT, measured after
//     layout, and a "+N more" line; full screen it shows every row.
//   - Every row read "2026". Rows are grouped under their year (printed once)
//     and carry their month and day.
//   - The rows are the milestone titles (outcomes, from the curated public
//     list) newest first, then the public work by name.
// Round 5 (2026-10-06): the list's newest rows were Jul 18 under a page
// dated Oct 5, read as "stopped shipping in July". Its label now says how far
// the curated milestones run ("Milestones, through Sep 28"), so it can never
// claim to be more current than it is.
// Pure DOM; the fit is imperative (row.hidden), so measuring never re-renders.

import { useLayoutEffect, useRef } from 'react';
import s from './panels.module.css';

export interface HistoryRow {
  /** YYYY-MM-DD when known (milestones), else only the year. */
  date?: string | null;
  year: number;
  label: string;
  /** "milestone" rows first; "work" rows are public repos or products. */
  kind: 'milestone' | 'work';
  href?: string | null;
}

const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Apr 16" for a dated row, null for a year-only one. */
export function rowDate(r: Pick<HistoryRow, 'date'>): string | null {
  if (!r.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const t = Date.parse(`${r.date}T00:00:00Z`);
  return Number.isFinite(t) ? monthDay.format(t) : null;
}

/** Milestones newest first, then the public work newest first, each group
 *  split by year (the year is a heading, never repeated on every row). */
export function historyGroups(rows: readonly HistoryRow[]): { key: string; title: string; rows: HistoryRow[] }[] {
  const order = (a: HistoryRow, b: HistoryRow) => (b.date ?? `${b.year}`).localeCompare(a.date ?? `${a.year}`);
  const out: { key: string; title: string; rows: HistoryRow[] }[] = [];
  for (const kind of ['milestone', 'work'] as const) {
    const list = rows.filter((r) => r.kind === kind).sort(order);
    for (const r of list) {
      const title = kind === 'milestone' ? String(r.year) : `Public work, ${r.year}`;
      const last = out[out.length - 1];
      if (last && last.title === title) last.rows.push(r);
      else out.push({ key: `${kind}-${r.year}`, title, rows: [r] });
    }
  }
  return out;
}

/** The list's label: how far the milestones run ("Milestones, through
 *  Sep 28"), or "What shipped" when there is none dated. */
export function historyLabel(rows: readonly HistoryRow[]): string {
  const newest = rows.filter((r) => r.kind === 'milestone' && r.date && rowDate(r))
    .sort((a, b) => (b.date as string).localeCompare(a.date as string))[0];
  return newest ? `Milestones, through ${rowDate(newest)}` : 'What shipped';
}

export function HistoryList({ rows, fit, label }: {
  rows: readonly HistoryRow[];
  /** In a card: show the rows that fit and "+N more". Full screen: all. */
  fit: boolean;
  label?: string;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLParagraphElement | null>(null);
  const groups = historyGroups(rows);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const more = moreRef.current;
    if (!box || !more) return;
    const run = () => {
      const items = [...box.querySelectorAll<HTMLElement>('[data-history-row]')];
      const heads = [...box.querySelectorAll<HTMLElement>('[data-history-head]')];
      for (const el of [...items, ...heads]) el.hidden = false;
      more.hidden = true;
      if (!fit) return;
      const room = box.clientHeight;
      if (!room || box.scrollHeight <= room + 1) return;
      more.hidden = false;
      const limit = room - more.offsetHeight - 4;
      // offsetTop is measured from the box (it is the rows' offset parent).
      let k = items.findIndex((el) => el.offsetTop + el.offsetHeight > limit);
      if (k < 0) k = items.length;
      for (const el of items.slice(k)) el.hidden = true;
      // A year heading with no visible row under it goes too.
      for (const h of heads) {
        const own = items.filter((el) => el.dataset.group === h.dataset.group);
        h.hidden = own.every((el) => el.hidden);
      }
      more.textContent = `+${items.length - k} more`;
    };
    run();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(run);
    ro.observe(box);
    return () => ro.disconnect();
  }, [rows, fit]);

  if (!rows.length) return null;
  return (
    <div className={fit ? `${s.history} ${s.historyFit}` : s.history} ref={boxRef} data-testid="history-list">
      <p className={s.historyLabel} data-testid="history-label">{label ?? historyLabel(rows)}</p>
      {groups.map((g) => (
        <div key={g.key} className={s.historyGroup}>
          <p className={s.historyYear} data-history-head data-group={g.key}>{g.title}</p>
          <ul className={s.items}>
            {g.rows.map((r, k) => {
              const d = rowDate(r);
              return (
                <li key={`${r.label}-${k}`} className={s.item} data-history-row data-group={g.key}>
                  {d && <span className={s.itemYear}>{d}</span>}
                  <span className={s.itemName}>
                    {r.href ? <a href={r.href} target="_blank" rel="noopener noreferrer">{r.label}</a> : r.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className={s.historyMore} ref={moreRef} hidden data-testid="history-more" />
    </div>
  );
}

export default HistoryList;
