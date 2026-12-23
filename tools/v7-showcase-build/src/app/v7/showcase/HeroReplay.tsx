'use client';

// HeroReplay — the showcase's opening shot: a recorded day of the fleet as a
// stage of role lanes on a compressed clock (hero-stage.ts, HeroStage.tsx),
// with counters that tick as sessions start and finish. "The org works
// around the clock" (headline made honest for day-heavy windows too,
// 2026-12-21 — see the Day-and-night round below).
//
// Day-and-night round (2026-12-21, JD: "should we showcase it building
// during the day too? not just at night"). The old headline was a hardcoded
// constant ("The org works while I sleep.") true only on the nights the
// focus window happened to land on night; a day-heavy 24h window still
// showed it next to a daytime-only stage. The headline is now computed from
// stage.opensAtNight (same source replayLabel already read), and a new stat
// (complementSessions, hero-stage.ts) shows the OTHER half's real count
// right beside the focus window's — "98 overnight" next to "41 during the
// day" — from the same pills, so the two can never drift or double-count.
//
// Round 3 (2026-10-05 design review):
//   - The claim and its proof come FIRST: headline, then the three live
//     counters, then the clock and its controls, then the stage. On a phone
//     the headline used to sit under the stage at about y = 1600 of 2000.
//   - The stage shows the whole night (the model's focus window) on every
//     viewport and opens with most of it drawn and the last of it playing.
//   - The second counter is "agents at work so far" (distinct agents that
//     have started a session), not "agents working now": sessions last about
//     12 seconds, so the instant count was 0 most of the time, a big "0 agents
//     working now" right under the headline.
//
// Round 4 (2026-10-05 design review):
//   - ONE CLOCK. The readout and the playhead's tag were drawn from two
//     readings of the clock (a 5 Hz React state and the canvas frame), so they
//     disagreed by a minute to ten (5:10 vs 5:20). The stage now hands every
//     frame's instant to onFrame, which writes the readout's text directly in
//     the same tick, with the same formatter (heroClock).
//   - HONEST COUNTERS. "8 agents at work" counted every agent since the
//     replayed day began while the stage showed one or two live rings. The
//     three counters now count from the focus start and say so ("since
//     10 PM"): sessions started, agents that ran one, tool calls finished.
//   - The import of the reduced-motion hook is from its own module, not the
//     design-system barrel (which pulled the agent registry into this chunk).
//
// Round 5 (2026-10-06 design review): ONE WINDOW. The counters said "137
// sessions since 10 PM" and the stat row right under them "98 overnight", so
// a reader saw an error. The counters' line now says where they run to ("Since
// 10 PM, to 8:30 AM", written in the same tick as the clock), and the stat
// row's window count is taken from the same pills over the same start
// (hero-stage.windowSessions: "98 between 10 PM and 6 AM"), so at the last
// frame it is never larger than the counters.
//
// Tree-grows (2026-10-06, JD: "agent tree is not spawning with the showcase"):
// the AGENT TREE is on the first screen. On a desktop it is the hero's right
// column beside the stage; on an iPad it sits beside the stage under the
// headline; on a phone it follows the hero directly. It grows in (owner,
// orchestrator, areas, agents) and each agent lights while the stage shows
// one of its sessions running, read from the SAME clock ref the stage
// advances (HeroTree.tsx, hero-tree.ts). Recruiter mode maps sessions to nodes
// by the doors' generic role words, never by an id.
//
// Tree-grows fix (2026-10-06): the tree was wiped and grown again every 60 s
// and on every return to the tab, and the replay jumped back to its opening
// frame. Every feed answer carries a fresh `served_at`, so each poll handed
// down a new (but equal) view and org, and the memos below were keyed on
// object identity. The view and the built tree are now kept by CONTENT
// (useContentStable / contentKey); HeroTree also remembers, outside its
// effect, that it has grown, so a real change repaints the tree whole.
//
// Reduced motion: no auto-play. The clock parks at the end of the focus (a
// still frame of the whole night) and Play starts it.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowCounterClockwise, Moon, Pause, Play, Sun } from '@phosphor-icons/react';
import { usePrefersReducedMotion } from '@/components/ds/motion';
import { useVizPalette } from '@/lib/viz/palette';
import '@/components/viz/viz-surface.css';
import type { OrgApiResponse } from '@/types/org';
import type { HeroCounts, ReplayView } from './recruiter-doors';
import HeroTree from './HeroTree';
import { buildHeroTree, contentKey, treeActivity, treeKeyIndex } from './hero-tree';
import HeroStage, { heroClock, type StageClock } from './HeroStage';
import { buildStage, complementSessions, stageCounts, tAt, windowSessions } from './hero-stage';
import { compact } from './showcase-model';
import s from './hero.module.css';

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

/** The day line under the clock: "Monday, Oct 5, night". */
function dayLine(t: number): string {
  return `${dayFmt.format(t)}${isNight(t) ? ', night' : ''}`;
}

function isNight(t: number): boolean {
  const h = new Date(t).getHours();
  return h >= 22 || h < 6;
}

/** "1 agent working now" / "3 agents working now". */
/** `value` itself until its CONTENT changes: a poll that hands back an equal
 *  object (a new `served_at` on the envelope, the same day) keeps the one the
 *  page already has, so nothing downstream is rebuilt, regrown or rewound. */
export function useContentStable<T>(value: T): T {
  const key = useMemo(() => contentKey(value), [value]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => value, [key]);
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function Stat({ value, label, testid, live }: { value: string; label: string; testid?: string; live?: boolean }) {
  return (
    <div className={s.stat} data-testid={testid} data-live={live || undefined}>
      <span className={s.statValue}>{value}</span>
      <span className={s.statLabel}>{label}</span>
    </div>
  );
}

export function HeroReplay({
  view: viewIn,
  loading,
  counts,
  recruiter,
  why,
  tree = null,
  treeLoading = false,
}: {
  view: ReplayView | null;
  loading: boolean;
  counts: HeroCounts;
  recruiter: boolean;
  /** Shown when there is no day to replay. */
  why?: string | null;
  /** The agent tree beside the stage: the operator's tree feed, or the
   *  recruiter door after cleanTree (`hidden` = agents left out, one node). */
  tree?: { org: OrgApiResponse; hidden: number } | null;
  /** True while the tree is still being read (draws a placeholder). */
  treeLoading?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const view = useContentStable(viewIn);
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const palette = useVizPalette(scopeRef);
  // Recruiter lanes merge by role word; the operator sees one lane per agent.
  const stage = useMemo(() => (view ? buildStage(view, { byRole: recruiter }) : null), [view, recruiter]);
  const clockRef = useRef<StageClock>({ x: 0, playing: false });
  const [playing, setPlaying] = useState(false);
  // Seeded from the stage's own opening position (near the end of the
  // focus window, or the still frame under reduced motion), never from
  // zero: a first paint — or a crawler that never runs the effects below —
  // must not read "0 sessions, 0 agents active, 0 tool calls".
  const [readout, setReadout] = useState(() => {
    if (!stage) return { sessions: 0, agents: 0, tools: 0 };
    const x0 = reduced ? stage.stillX : stage.openX;
    return stageCounts(stage, tAt(stage, x0), stage.focusT0);
  });
  // The instant the stage last DREW, and the readout's text nodes, which the
  // stage's frame writes directly (one clock: heroClock of that instant).
  const drawnT = useRef<number | null>(null);
  const clockEl = useRef<HTMLParagraphElement | null>(null);
  const timeEl = useRef<HTMLSpanElement | null>(null);
  const dayEl = useRef<HTMLSpanElement | null>(null);
  const toEl = useRef<HTMLSpanElement | null>(null);
  const headEl = useRef<HTMLSpanElement | null>(null);
  /** The counters' line: from when they count, and its two wordings. */
  const sinceRef = useRef<{ from: number; since: string; before: string } | null>(null);
  const onFrame = useCallback((t: number) => {
    drawnT.current = t;
    const label = heroClock(t);
    if (timeEl.current && timeEl.current.textContent !== label) timeEl.current.textContent = label;
    // Before the focus start the counters have not begun: the line says when
    // they will, never "since 10 PM, to 7:10 PM".
    const counting = sinceRef.current == null || t >= sinceRef.current.from;
    const to = counting ? label : '';
    if (toEl.current && toEl.current.textContent !== to) toEl.current.textContent = to;
    const head = sinceRef.current ? (counting ? sinceRef.current.since : sinceRef.current.before) : '';
    if (headEl.current && head && headEl.current.textContent !== head) headEl.current.textContent = head;
    const day = dayLine(t);
    if (dayEl.current && dayEl.current.textContent !== day) dayEl.current.textContent = day;
    const night = isNight(t) ? 'night' : 'day';
    if (clockEl.current && clockEl.current.dataset.tod !== night) clockEl.current.dataset.tod = night;
  }, []);

  // A new day: open most of the way through the focus and play, or park at
  // its end (the whole night drawn) when motion is reduced.
  useEffect(() => {
    if (!stage) return;
    clockRef.current = reduced ? { x: stage.stillX, playing: false } : { x: stage.openX, playing: true };
    setPlaying(!reduced);
  }, [stage, reduced]);

  // Counters: 5 Hz from the instant the stage last drew (never a second
  // reading of the clock), counting from the focus start.
  useEffect(() => {
    if (!stage) return;
    const read = () => {
      const t = drawnT.current ?? tAt(stage, clockRef.current.x);
      // During the loop's lead-in (before the focus window starts), counting
      // from focusT0 would read as all zeros — the night's own totals are
      // more honest AND never a flashed "0 sessions, 0 agents active, 0 tool
      // calls" on a loop a recruiter happens to be watching.
      const c = t < stage.focusT0 ? stageCounts(stage, stage.focusT1, stage.focusT0) : stageCounts(stage, t, stage.focusT0);
      setReadout((prev) => (prev.sessions === c.sessions && prev.agents === c.agents && prev.tools === c.tools ? prev : c));
    };
    read();
    const id = window.setInterval(read, 200);
    return () => window.clearInterval(id);
  }, [stage]);

  const toggle = useCallback(() => {
    const c = clockRef.current;
    c.playing = !c.playing;
    setPlaying(c.playing);
  }, []);
  const replay = useCallback(() => {
    if (!stage) return;
    clockRef.current = { x: stage.loopX0, playing: true };
    setPlaying(true);
  }, [stage]);

  const hasStage = !!stage && stage.pills.length > 0;
  // The tree and which of its nodes each replayed session lights.
  const builtTree = useMemo(() => (tree && tree.org.nodes.length ? buildHeroTree(tree.org, { hidden: tree.hidden }) : null), [tree]);
  const heroTree = useContentStable(builtTree);
  const activity = useMemo(() => {
    if (!heroTree || !stage || !view) return null;
    return treeActivity(stage, treeKeyIndex(heroTree, view.lanes, recruiter), heroTree.nodes.length);
  }, [heroTree, stage, view, recruiter]);
  const showTree = !!heroTree || treeLoading;
  const treeLabel = heroTree
    ? `The agent tree: ${recruiter ? 'the principal' : 'the owner'}, the orchestrator, ${heroTree.counts.areas} areas and ${heroTree.counts.agents} agents. `
      + 'Each agent lights while the replay shows it running.'
    : 'The agent tree';
  const openTree = useCallback(() => {
    document.getElementById('show-tree')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start', inline: 'start' });
  }, [reduced]);
  const st = view?.stats;
  // The first frame's text (the stage's frames own it from then on).
  const t0 = stage ? tAt(stage, reduced ? stage.stillX : stage.openX) : 0;
  const since = hasStage && stage ? `Since ${hourFmt.format(stage.focusT0)}, to ` : '';
  useEffect(() => {
    sinceRef.current = hasStage && stage
      ? { from: stage.focusT0, since, before: `Counting starts at ${hourFmt.format(stage.focusT0)}` } : null;
  }, [hasStage, stage, since]);
  // The stat row's window: the same pills, the same start (windowSessions).
  const win = hasStage && stage ? windowSessions(stage) : null;
  const winLabel = win && win.sessions > 0
    ? `${compact(win.sessions)} between ${hourFmt.format(win.from)} and ${hourFmt.format(win.to)}` : null;
  // The honest other half: whichever of day/night the focus window did NOT
  // pick, so the hero never reads as "only while I sleep" when the data has
  // real daytime work too (JD 2026-12-21).
  const comp = hasStage && stage ? complementSessions(stage) : null;
  const compLabel = comp && comp.sessions > 0 ? (stage?.opensAtNight ? 'sessions during the day' : 'sessions overnight') : null;
  // The loop now plays the whole day, not just the focus window (2026-12-21
  // day-and-night round) — "Replay the day", not "Replay the night", since
  // night is no longer the only thing on stage.
  const replayLabel = 'Replay the day';
  // Honest headline (JD 2026-12-21: "should we showcase it building during
  // the day too? not just at night"). The old copy ("The org works while I
  // sleep.") was a hardcoded constant, true only on nights the focus window
  // happened to land on — a visitor who opened the page on a day-heavy
  // 24h window saw a night-only claim next to a day-only stage.
  //
  // Round 2 (independent review, 2026-12-21): the FIRST fix still used
  // `stage.opensAtNight` to pick the claim, but that flag names which window
  // the REPLAY focuses on (the busiest CONTIGUOUS stretch), not which half
  // had more sessions overall — on a day-heavy day it stayed night-focused
  // (the night was still the busiest unbroken run) while the headline then
  // claimed "most of it while I sleep" with 689 day vs 235 night sitting
  // right underneath it. The headline now reads the SAME win/comp numbers
  // the stat row prints, so the two can never contradict each other. No
  // em dash (JD's house style bans them): a period, not a dash.
  const nightCount = stage?.opensAtNight ? win?.sessions : comp?.sessions;
  const dayCount = stage?.opensAtNight ? comp?.sessions : win?.sessions;
  // JD 2026-12-23: no slogan headline ("The org works around the clock. ...").
  // The stat row under the stage says what happened, in numbers.
  void nightCount; void dayCount; void hasStage;
  const headline: string | null = null;
  return (
    <section className={`${s.hero} viz-surface`} ref={scopeRef} aria-label="Yesterday, replayed" data-testid="showcase-hero"
      data-tree={showTree || undefined}>
      <div className={s.intro}>
        <div className={s.claim}>
          <p className={s.kicker}>{hasStage ? 'Yesterday, replayed' : 'A recorded day'}</p>
          {headline && <h2 className={s.headline}>{headline}</h2>}
        </div>
        <div className={s.liveBlock}>
          {since && (
            <p className={s.since} data-testid="hero-since">
              <span ref={headEl}>{t0 >= (stage?.focusT0 ?? 0) ? since : `Counting starts at ${hourFmt.format(stage!.focusT0)}`}</span>
              <span ref={toEl} data-testid="hero-since-to">{t0 >= (stage?.focusT0 ?? 0) ? heroClock(t0) : ''}</span>
            </p>
          )}
          <div className={s.live} aria-live="off">
            <Stat value={hasStage ? compact(readout.sessions) : '?'}
              label={plural(readout.sessions, 'session', 'sessions')} testid="hero-events" live />
            <Stat value={hasStage ? compact(readout.agents) : '?'}
              label={plural(readout.agents, 'agent active', 'agents active')} testid="hero-open" live />
            <Stat value={hasStage ? compact(readout.tools) : '?'}
              label={plural(readout.tools, 'tool call', 'tool calls')} testid="hero-tools" live />
          </div>
        </div>
      </div>
      {hasStage && (
        <div className={s.readout}>
          <p className={s.clock} data-testid="hero-clock" ref={clockEl} data-tod={isNight(t0) ? 'night' : 'day'}>
            <Moon size={16} weight="fill" aria-hidden className={s.moon} />
            <Sun size={16} weight="fill" aria-hidden className={s.sun} />
            <span className={s.clockTime} ref={timeEl} data-testid="hero-clock-time">{heroClock(t0)}</span>
            <span className={s.clockDay} ref={dayEl}>{dayLine(t0)}</span>
          </p>
          <div className={s.controls}>
            {/* No aria-pressed: the accessible name itself swaps between
                "Play" and "Pause" (a media-button pattern, not a toggle with
                a fixed label), so adding aria-pressed={playing} made a
                screen reader announce "Pause, pressed" while playing —
                readable as "currently paused" (independent review,
                2026-12-21). */}
            <button type="button" className={s.btn} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}
              title={playing ? 'Pause' : 'Play'} data-testid="hero-play">
              {playing ? <Pause size={18} weight="fill" aria-hidden /> : <Play size={18} weight="fill" aria-hidden />}
              <span className={s.btnLabel}>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button type="button" className={s.btn} onClick={replay} aria-label={replayLabel} title={replayLabel} data-testid="hero-busiest">
              <ArrowCounterClockwise size={18} aria-hidden />
              <span className={s.btnLabel}>{replayLabel}</span>
            </button>
          </div>
        </div>
      )}
      <div className={s.canvas} data-testid="hero-canvas">
        {hasStage && <HeroStage stage={stage} palette={palette} clockRef={clockRef} reduced={reduced} onFrame={onFrame} />}
        {!hasStage && (
          <div className={s.empty} data-visual-loading={loading || undefined}>
            {loading ? <span className={s.loadingLine}>Reading yesterday's sessions</span> : why || 'No recorded day to replay yet.'}
          </div>
        )}
      </div>
      {/* The tree follows the stage in the DOM too, so a phone reads (and
          tabs) it in the order it shows it: stage, tree, totals. */}
      {showTree && (
        <div className={s.tree} data-testid="hero-tree-panel">
          <div className={s.treeHead}>
            <p className={s.kicker}>The agent tree</p>
            {heroTree && (
              <span className={s.treeMeta} data-testid="hero-tree-meta">
                {/* The hero's own counts (the tree card's meta reads the same), so
                    the two never disagree; the drawing's when they are unknown. */}
                {compact(counts.agents ?? heroTree.counts.agents)} agents · {compact(counts.domains ?? heroTree.counts.areas)} areas
              </span>
            )}
          </div>
          {heroTree ? (
            <HeroTree tree={heroTree} stage={hasStage ? stage : null} activity={hasStage ? activity : null} clockRef={clockRef}
              palette={palette} reduced={reduced} label={treeLabel} />
          ) : (
            <div className={s.treeStage} data-visual-loading>
              <span className={`${s.loadingLine} ${s.treeLoading}`}>Reading the org</span>
            </div>
          )}
          <p className={s.treeFoot}>
            {hasStage ? 'An agent lights in its row\u2019s colour while it runs in the replay. ' : ''}
            <button type="button" className={s.treeLink} onClick={openTree} data-testid="hero-tree-open">Open the whole tree</button>
          </p>
        </div>
      )}
      <div className={s.overlay}>
        <div className={s.stats}>
          <Stat value={st ? compact(Math.max(st.sessions || st.runs, win?.sessions ?? 0)) : '?'} testid="hero-day"
            label={winLabel ? `sessions that day, ${winLabel}` : 'sessions that day'} />
          {compLabel && comp && <Stat value={compact(comp.sessions)} label={compLabel} testid="hero-complement" />}
          <Stat value={compact(counts.runs_24h)} label="runs, last 24 hours" testid="hero-runs24" />
          <Stat value={compact(counts.agents)} label="agents" testid="hero-agents" />
        </div>
        {hasStage && (
          <p className={s.hint}>
            {recruiter ? 'Each colour is one role' : 'Each colour is one agent'}. An arc is a report one agent sent
            another (a ring: it is waiting in that agent&apos;s inbox); a fan is subagents being spawned. Quiet stretches
            are compressed so the whole day fits, day and night{stage.handoff ? ' (with the morning hand-off marked)' : ''};
            the faint band is local night, and the taller a lane&apos;s band, the more sessions ran at once.
          </p>
        )}
        {hasStage && st && (
          <p className={s.srOnly}>
            {`${compact(st.sessions || st.runs)} agent sessions that day across ${stage.lanes.length} lanes`}
            {winLabel ? `, ${winLabel}.` : '.'}
          </p>
        )}
      </div>
    </section>
  );
}

export default HeroReplay;
