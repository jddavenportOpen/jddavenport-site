'use client';

// RecruiterPanels — recruiter mode's visual cards. Every prop here is already
// the output of recruiterView (the client wall in showcase-model.ts and
// recruiter-doors.ts); these components never fetch and never see a raw door
// answer, let alone an operator one.

import { useMemo } from 'react';
import MemoryGalaxy from '@/app/memory/MemoryGalaxy';
import { entityColor, type MemEdge, type MemEntityType, type MemNode } from '@/lib/memory-graph';
import '@/components/viz/viz-surface.css';
import { fillYears, TimelineStripYears } from '@/components/viz/YearTimeline';
import type { FlowGraph as FlowGraphData } from '@/lib/flow';
import { BusFrame, BusRing, roleWords } from './BusRing';
import FlowTop from './FlowTop';
import { HistoryList, type HistoryRow } from './HistoryList';
import OrgChart from '@/components/v7/org/OrgChart';
import { useIsPhone, type CardMode } from './ShowCard';
import { compact, shortDate, type GalaxyShape } from './showcase-model';
import type { RecruiterBus, RecruiterTimeline, RecruiterTree } from './recruiter-doors';
import s from './panels.module.css';

/** Full screen is "Entire org" (org SPEC §11): every team open, nothing
 *  folded, still only cleanTree's role words; the card stays on /v7/showcase. */
export function RecruiterTreePanel({ tree, mode = 'full' }: { tree: RecruiterTree; mode?: CardMode }) {
  const phone = useIsPhone();
  const full = mode === 'full';
  return <OrgChart data={tree.org} recruiter interactive={!(phone && mode === 'card')} hidden={tree.hidden}
    expandAll={full} foldQuiet={!full} />;
}

/** The tool flow as the most common next steps (FlowTop): the graph's node
 *  labels were 5-6 px in a card. Tool names are cleanFlow's allowlist only. */
export function RecruiterFlowPanel({ flow, mode = 'card' }: { flow: FlowGraphData; mode?: CardMode }) {
  return (
    <div className={s.fill}>
      <FlowTop graph={flow} mode={mode} />
    </div>
  );
}

export function RecruiterTimelinePanel({ timeline, mode = 'card' }: { timeline: RecruiterTimeline; mode?: CardMode }) {
  const nowYear = new Date().getUTCFullYear();
  const buckets = fillYears(new Map(timeline.years.map((y) => [y.year, y.count])), nowYear);
  const total = timeline.years.reduce((n, y) => n + y.count, 0);
  // The strip marks the milestone years (no list of its own); the list is
  // HistoryList: outcomes by date, then the public work, capped to what fits.
  const rows: HistoryRow[] = [
    ...timeline.milestones.map((m) => ({ kind: 'milestone' as const, year: m.year, date: m.date, label: m.label })),
    ...timeline.items.map((i) => ({ kind: 'work' as const, year: i.year, label: i.name })),
  ];
  return (
    <div className={s.historyPanel} data-full={mode === 'full' || undefined}>
      <TimelineStripYears buckets={buckets} nowYear={nowYear} totalItems={timeline.total || total}
        milestones={timeline.milestones.map((m) => ({ year: m.year, label: '' }))} testid="showcase-timeline" bare />
      <HistoryList rows={rows} fit={mode !== 'full'} />
    </div>
  );
}

/** A per-day bar chart with a scale (round 3): the peak value as a labelled
 *  tick on a dashed line at the top of the plot, and the first and last day
 *  under it. The ships card had no total, no dates and no scale, so a
 *  recruiter could not read it. Model tokens use it too (tokens only, never
 *  a dollar). */
export function TokenBars({ values, label, from, to, unit }: {
  values: number[]; label: string; from?: string; to?: string;
  /** What one bar counts, after the peak number ("changes", "tokens"). */
  unit?: string;
}) {
  const max = Math.max(1, ...values);
  const peak = `${compact(max)}${unit ? ` ${unit}` : ''}`;
  const span = from && to ? `, ${shortDate(from)} to ${shortDate(to)}` : '';
  return (
    <div className={s.fill} role="img" aria-label={`${label}: peak ${peak} in a day${span}`} data-testid="day-bars">
      <span className={s.maxTick} data-testid="day-bars-max">{peak}</span>
      <div className={s.bars}>
        <span className={s.maxLine} aria-hidden />
        {values.map((v, i) => (
          <span key={i} className={s.bar} data-peak={v === max || undefined}
            style={{ height: `${Math.max(2, (v / max) * 100)}%` }} />
        ))}
      </div>
      <div className={s.barsFoot}><span>{shortDate(from)}</span><span>{shortDate(to)}</span></div>
    </div>
  );
}

/** The agent message graph, anonymised: node ids ARE generic role words
 *  (recruiter-doors.cleanBus), so BusRing can only print those. Round 4: the
 *  v6 OrgGraphCanvas is gone from recruiter mode (its layout reads the domain
 *  registry, which copied the registry's seat words into this page's chunk);
 *  the card has a colour key and the busiest links under the graph. Round 6:
 *  links are drawn by volume (no red); the delivery rate is the subtitle's. */
export function RecruiterBusPanel({ bus }: { bus: RecruiterBus }) {
  return (
    <BusFrame graph={bus.graph} labelOf={roleWords} encoding="volume">
      <BusRing graph={bus.graph} labelOf={roleWords} encoding="volume" />
    </BusFrame>
  );
}

/** Producer group index -> a colour. The colours are the operator galaxy's own
 *  (agent-system v7_showcase_readers.GALAXY_GROUPS order; the last group is
 *  "other"), resolved HERE once, so the points themselves carry only a neutral
 *  kind ("k0".."k6"): no entity type name ever reaches the recruiter galaxy. */
const GROUP_COLOURS: string[] = (['Topic', 'Person', 'Project', 'Company', 'MemberGroup', 'Course', 'MemoryEpisode'] as const)
  .map((k) => entityColor(k));
const NEUTRAL_KINDS = GROUP_COLOURS.map((_, i) => `k${i}`);
const neutralColour = (kind: string) => GROUP_COLOURS[Number(kind.slice(1))] ?? GROUP_COLOURS[GROUP_COLOURS.length - 1];
const NEUTRAL_ACTIVE = new Set<string>(NEUTRAL_KINDS);

/** The memory galaxy in recruiter mode: the SAME drawing as the operator's
 *  (/memory's MemoryGalaxy), fed anonymous points: ids are indexes, every
 *  label is empty, every kind is neutral, and it is drawn with noHover (no
 *  hover card, no click; the layer also takes no pointer events). Degree comes
 *  back from the point's radius (the producer sized it 1 + 3 * sqrt(degree / max)). */
export function RecruiterGalaxyPanel({ shape }: { shape: GalaxyShape }) {
  const phone = useIsPhone();
  const { nodes, edges } = useMemo(() => {
    // A phone draws the most connected 700 (the shape is ordered by degree).
    const cap = phone ? 700 : shape.nodes.length;
    const ns: MemNode[] = shape.nodes.slice(0, cap).map(([, , g, r], i) => ({
      id: `g${i}`,
      // A neutral kind, typed as the drawing's kind field (it only keys the colour).
      type: NEUTRAL_KINDS[Math.min(NEUTRAL_KINDS.length - 1, Math.max(0, Math.floor(g)))] as MemEntityType,
      label: '',
      degree: Math.max(1, Math.round(100 * ((Math.max(1, r) - 1) / 3) ** 2)),
    }));
    const es: MemEdge[] = shape.edges.filter(([a, b]) => a < cap && b < cap)
      .map(([a, b]) => ({ source: `g${a}`, target: `g${b}`, type: 'link' }));
    return { nodes: ns, edges: es };
  }, [shape, phone]);
  return (
    <div className={s.fill} style={{ pointerEvents: 'none' }} role="img"
      aria-label="The memory graph as points and lines, no labels" data-testid="galaxy-canvas">
      <MemoryGalaxy nodes={nodes} edges={edges} activeTypes={NEUTRAL_ACTIVE} query="" onSelect={() => {}}
        selectedId={null} noHover colorOf={neutralColour} />
    </div>
  );
}
