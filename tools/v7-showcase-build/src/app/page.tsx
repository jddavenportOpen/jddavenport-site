'use client';

// jddavenport.com/showcase — the cockpit's V7 Showcase, recruiter-safe view,
// baked for public hosting (JD 2026-12-16: "we have one already built just
// use that one"). Every visual here is the REAL recruiter-mode component
// from nerve-center-v6 (src/app/v7/showcase/*), copied verbatim. The only
// thing that changed is where the data comes from: at build time
// (scripts/bake.ts) the raw recruiter-door envelopes are read from the local
// bridge — which already redacts them field by field (bridge/routes/
// v7_showcase.py) — then run through the SAME client-side wall
// (recruiterView, from the real showcase-model.ts/recruiter-doors.ts) that
// the live cockpit runs them through before painting a pixel. The result is
// frozen into data/snapshot.json and imported here. Nothing on this page
// calls the cockpit, or anything else, at runtime: no fetch, no SWR, no
// operator session. It is a snapshot, refreshed every 30 minutes by a cron +
// bake step (scripts/refresh-v7-showcase-public.sh), never a live view — the
// FreshnessChip below the title says how old the one you're looking at is.
import { useMemo } from 'react';
import { HeroReplay } from './v7/showcase/HeroReplay';
import { CardDeck, ShowCard, useMedia, PORTRAIT_PHONE_MQ } from './v7/showcase/ShowCard';
import { StatGrid } from './v7/showcase/StatGrid';
import {
  RecruiterTreePanel, RecruiterFlowPanel, RecruiterBusPanel, RecruiterGalaxyPanel, RecruiterTimelinePanel, TokenBars,
} from './v7/showcase/RecruiterPanels';
import { LegacyHarness } from './LegacyHarness';
import { FreshnessChip } from './v7/showcase/FreshnessChip';
import snapshot from './v7/showcase/data/snapshot.json';
import s from './v7/showcase/showcase.module.css';
import p from './page.module.css';

// Written-out date ("December 21, 2026"), fixed and non-locale so the server
// render and the client re-render agree. Site rule: no numeric dates in copy.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : iso;
}

export default function Page() {
  const portraitPhone = useMedia(PORTRAIT_PHONE_MQ);
  const view = snapshot.view as any;
  // The harness section below reuses this SAME number — never a second,
  // separately-fetched "ships" figure that can drift from the one above.
  const shipsCount = (snapshot.counts as any[]).find((c) => c.key === 'stats.ships_last_30d')?.value ?? 0;
  // A fixed (non-locale) UTC format, not toLocaleString: this renders once
  // server-side for the initial HTML, and a locale-dependent format would
  // mismatch the client's re-render (hydration error). The live, ticking
  // "updated N min ago" relative version is the header's FreshnessChip,
  // which defers to useEffect for exactly this reason.
  const bakedAtLabel = (snapshot as any).baked_at
    ? longDate(new Date((snapshot as any).baked_at).toISOString()) : '';
  const heroTree = useMemo(() => (view.tree ? { org: view.tree.org, hidden: view.tree.hidden } : null), [view.tree]);
  // bake.ts freezes ReplayView's two Maps (runTools, laneCells) as [k, v][]
  // arrays (JSON cannot carry a Map); reconstruct them here.
  const replay = useMemo(() => (view.replay ? {
    ...view.replay,
    runTools: new Map(view.replay.runTools ?? []),
    laneCells: new Map(view.replay.laneCells ?? []),
  } : null), [view.replay]);

  return (
    <>
    <div className={p.page}>
      <header className={p.head}>
        <div className={p.headRow}>
          {/* PM positioning (round 2, 2026-12-21): the Anthropic hiring manager and
              the Microsoft recruiter both independently flagged this as the
              highest-leverage fix in round 1 — "Principal PM, National Grid" wasn't
              in the page's own text, so a PM-req recruiter's 30-second skim never saw
              it without opening the resume PDF. From the approved fact bank
              (APPROVED-FACTS.json: national-grid.title = "Principal Product Manager",
              2022-2025), not invented. */}
          <span className={p.kicker}>
            JD Davenport &middot; AI Product Manager &middot; Managing Director - Lead PM, BYU AI Foundry
          </span>
          <a className={p.badge} href="https://book.jddavenport.com" data-testid="hero-book-cta">Book time</a>
        </div>
        <h1 className={p.title}>My agent system, live</h1>
        {(snapshot as any).baked_at && <FreshnessChip bakedAt={(snapshot as any).baked_at} className={p.freshness} />}
      </header>
      <div className={s.stack}>
        <HeroReplay view={replay} loading={false} counts={snapshot.heroCounts as any} recruiter
          why={replay ? null : 'The replay is not available right now.'}
          tree={heroTree} treeLoading={false} />
        {snapshot.counts.length > 0 && <StatGrid stats={snapshot.counts as any} />}
        <CardDeck label="The system, in pictures">
          {view.tree && (
            <ShowCard id="tree" title="The agent tree" wide tall fit
              meta={snapshot.treeMeta ?? undefined}
              note={`Roles only. ${view.tree.hidden > 0 ? 'Personal areas are one tile, never named. ' : ''}Tap a role for its card.`}>
              {(m) => <RecruiterTreePanel tree={view.tree} mode={m} />}
            </ShowCard>
          )}
          {view.galaxy && (
            <ShowCard id="galaxy" title="Everything the agents remember" wide tall
              meta={`${view.galaxy.shape.nodes.length.toLocaleString()} of the most connected memories`}
              note={portraitPhone ? 'Turn the phone sideways for the full picture.' : undefined}>
              {() => <RecruiterGalaxyPanel shape={view.galaxy.shape} />}
            </ShowCard>
          )}
          {view.flow && (
            <ShowCard id="flow" title="How work flows through the tools"
              meta={`${view.flow.stats.tool_calls.toLocaleString()} tool calls`}>
              {(m) => <RecruiterFlowPanel flow={view.flow} mode={m} />}
            </ShowCard>
          )}
          {view.bus && (
            <ShowCard id="bus" title="Agents talking to each other"
              meta={snapshot.busMeta ?? undefined}
              note="Messages on the durable bus between agents. Roles only.">
              {() => <RecruiterBusPanel bus={view.bus} />}
            </ShowCard>
          )}
          {view.tokens && snapshot.tok && snapshot.win ? (
            <ShowCard id="tokens" title="Model tokens per day"
              meta={`${snapshot.tok.total.toLocaleString()} tokens in ${snapshot.tok.days} days`}>
              {() => <TokenBars values={snapshot.tok!.values} label="Model tokens per day" unit="tokens"
                from={snapshot.win!.from} to={snapshot.win!.to} />}
            </ShowCard>
          ) : snapshot.spark && (
            <ShowCard id="tokens" title={(snapshot.spark as any).label}>
              {() => <TokenBars values={(snapshot.sparkDays as any[]).map(() => 0)} label={(snapshot.spark as any).label} unit="tokens" />}
            </ShowCard>
          )}
          {snapshot.ships && (
            <ShowCard id="ships" title="Changes shipped per day" meta={snapshot.shipsMeta}>
              {() => <TokenBars values={snapshot.shipValues} label="Changes shipped per day" unit="changes"
                from={snapshot.shipSpan?.from} to={snapshot.shipSpan?.to} />}
            </ShowCard>
          )}
          {view.timeline && (
            <ShowCard id="history" title="Build history" wide
              meta={`${view.timeline.milestones.length} milestones and the public work, by name`}>
              {(m) => <RecruiterTimelinePanel timeline={view.timeline} mode={m} />}
            </ShowCard>
          )}
        </CardDeck>
        <p className={s.recruiterFoot} data-testid="recruiter-foot">
          Counts and shapes only{view.as_of ? `, as of ${longDate(view.as_of)}` : ''}. Built and run by one person.
        </p>
      </div>
    </div>
    <LegacyHarness
      agents={snapshot.heroCounts.agents}
      domains={snapshot.heroCounts.domains}
      ships={shipsCount}
      asOf={bakedAtLabel}
    />
    </>
  );
}
