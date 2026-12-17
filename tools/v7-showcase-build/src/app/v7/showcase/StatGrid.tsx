'use client';

// StatGrid — recruiter mode's public counts under the hero (round 4,
// 2026-10-05 design review: on a phone twelve tiles, about 1,350 px, sat
// between the hero and the card deck). The four strongest counts lead; on a
// phone the rest open from one "more" row, so the deck starts on the second
// screen. iPad and up show every tile (showcase.module.css).

import { useState } from 'react';
import { formatStat, type Stat } from './showcase-model';
import s from './showcase.module.css';

/** The counts that lead, strongest first: skills, scheduled automations,
 *  automated tests, changes shipped. */
export const LEAD_STATS = ['stats.skills', 'stats.automations', 'metrics.tests_estate', 'stats.ships_last_30d'];

export function StatTile({ stat, extra }: { stat: Stat; extra?: boolean }) {
  return (
    <div className={s.stat} data-extra={extra || undefined} data-stat={stat.key}>
      <span className={s.statValue}>{formatStat(stat)}</span>
      <span className={s.statLabel}>{stat.label}</span>
    </div>
  );
}

export function StatGrid({ stats }: { stats: Stat[] }) {
  const [open, setOpen] = useState(false);
  const lead = LEAD_STATS.map((k) => stats.find((x) => x.key === k)).filter((x): x is Stat => !!x);
  const rest = stats.filter((x) => !LEAD_STATS.includes(x.key));
  const ordered = [...lead, ...rest];
  const shown = Math.max(lead.length, Math.min(4, ordered.length));
  const hidden = ordered.length - shown;
  return (
    <div className={s.statBlock} data-open={open || undefined} data-testid="stat-grid">
      <div className={s.grid}>
        {ordered.map((x, i) => <StatTile key={x.key} stat={x} extra={i >= shown} />)}
      </div>
      {hidden > 0 && (
        <button type="button" className={s.moreStats} aria-expanded={open} onClick={() => setOpen((v) => !v)}
          data-testid="stat-more">
          {open ? 'Fewer numbers' : `${hidden} more numbers`}
        </button>
      )}
    </div>
  );
}
