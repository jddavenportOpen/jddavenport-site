'use client';

// FreshnessChip — the honest "updated N min ago" stamp (JD 2026-12-21:
// "/showcase is not dynamic and current"). The page itself is a static
// export with zero runtime calls (see page.tsx's header comment), so there
// is nothing to poll: this just turns the ALREADY-FROZEN bake timestamp
// (snapshot.baked_at, stamped by scripts/bake.ts at build time) into a
// relative string that keeps counting up on the client, the same way a
// "posted 4m ago" chip does anywhere else. It never claims to be live data;
// it tells you how old the data you ARE looking at is.
//
// If bake.ts ever fails to run (the Mini is down, a door fetch 500s), the
// static export simply keeps serving the last good snapshot — there is no
// error state, only an honestly aging chip. That IS the failure mode this
// page is built to degrade into (see scripts/refresh-v7-showcase-public.sh).
import { useEffect, useState } from 'react';

function relative(fromIso: string, nowMs: number): string {
  const from = Date.parse(fromIso);
  if (Number.isNaN(from)) return '';
  const deltaS = Math.max(0, Math.round((nowMs - from) / 1000));
  if (deltaS < 60) return 'updated just now';
  const mins = Math.round(deltaS / 60);
  if (mins < 60) return `updated ${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `updated ${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `updated ${days} day${days === 1 ? '' : 's'} ago`;
}

export function FreshnessChip({ bakedAt, className }: { bakedAt: string; className?: string }) {
  // Seeded with a real reading at mount, not a build-time constant, so the
  // very first render (before hydration settles) already shows the right age.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (!bakedAt || nowMs === null) return null;
  return (
    <span className={className} data-testid="showcase-freshness" title={new Date(bakedAt).toLocaleString()}>
      <span aria-hidden="true" style={{ opacity: 0.6 }}>&#9679;</span> {relative(bakedAt, nowMs)}
    </span>
  );
}

export default FreshnessChip;
