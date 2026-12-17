'use client';

// OrgChart — the Showcase agent tree, readable at first sight (2026-10-05
// polish; replaces the ELK radial drawing in the card, which fitted 172 px
// boxes into a card at 5-6 px labels).
//
//   wide (>= 600 px of card)  an org chart: owner -> orchestrator -> a bracket
//                             -> Areas (tiles, one dot per team member, tap to
//                             open the team), Reports directly, Tool servers.
//                             It REFLOWS to the width instead of zooming, so no
//                             label is ever smaller than 12 px.
//   phone, full screen        the same org chart, reflowed to two columns of
//                             tiles (round 4: it drew the picture AND an outline
//                             below it, the tree twice; one layout per
//                             breakpoint now).
//   phone card preview        a picture: owner -> orchestrator, the busiest
//                             direct reports, then a 3-column grid of area
//                             tiles (busiest first), with the tap hint in its
//                             own row at the foot, never over a tile.
//
// Recruiter mode: personal areas are left out of the door; `hidden` says how
// many agents that is, and the chart summarises them as one tile, never by name.
//
// Tap (or hover, with a mouse) any node for its card. Hovering a tool server
// lights the agents that use it, and the reverse. Pure DOM: it renders on the
// first paint, so the card is never blank, and there is no layout engine.
//
// Round 3 (2026-10-05 design review: "a grid, not a tree"):
//   - CONNECTORS. The bracket under the orchestrator connected to nothing. The
//     chart now draws real org-chart wires (combPath, measured after layout):
//     a trunk from the orchestrator, a spine down the left, a bus over each
//     row of area tiles with a drop into every tile, a tick into the
//     single-agent areas and the direct reports, and inside an open tile a
//     comb from the lead to each team member. The phone picture draws the
//     same wires.
//   - LEADS WITHOUT A TEAM are one compact row of chips ("Single-agent
//     areas"), not five to seven full-size empty "Lead only" tiles, so the
//     populated teams dominate.
//   - DOTS READ THE LEDGER (org-chart.showTone): a node that ran a session in
//     24 hours is green whatever its heartbeat says; one with no heartbeat and
//     no run is a small dim "quiet" dot, not a hollow "No signal" ring (68 of
//     98 agents are on-demand specialists with no heartbeat, so the ring was
//     the dominant mark). Each area says how many of its members ran today.
//   - PHONE: the legend sits under the owner and orchestrator, so the card
//     preview can never clip it; the preview ends in a fade with a tap hint;
//     the node card is a bottom sheet over a scrim, so no outline row shows
//     under or around it.
//
// Round 4 (2026-10-05 design review: "still reads as a dead org"):
//   - ONE COUNT SOURCE (org-chart.areaStats) for the Areas band on every
//     viewport; tiles busiest first (24 h sessions across the area); each tile
//     says its 24 h runs and draws the members who ran as dots, the quiet ones
//     as "+N quiet", so grey is never the dominant mark. Quiet chips fold into
//     one "N quiet today" chip that opens them.
//   - WIRES end at the last row of area tiles: no tick runs into the
//     "Single-agent areas" or "Reports directly" labels. They are re-measured
//     when any tile resizes and once the fonts have loaded.
//   - THE NODE CARD on a wide layout sits under the node it describes,
//     clamped inside the chart (it was fixed to the viewport's corner and
//     clipped at the card's right edge). On a phone it stays a bottom sheet.
//
// Round 5 (2026-10-06 design review):
//   - TWO GREENS WERE ONE. "Active" and "Ran today" were the same green dot,
//     so the legend said nothing and the 21 active / 14 ran split was
//     invisible. Active is green with a ring (and its pulse); ran today is the
//     working blue, a step quieter.
//   - AN OPEN TILE'S WIRES. The bus over an open area tile dropped at the
//     tile's centre, which is mid-row once the tile spans the row, so a half
//     bracket hung at the closed tile's old width above and below its header.
//     An open tile is now met at its title (Box.anchor), and so is its lead.
//   - THE PHONE PICTURE ENDS CLEANLY. Its area tiles were sliced through
//     their second line by a fade, with the tap hint over them, and the
//     legend sat inside the wire that runs down from the orchestrator. The
//     legend now heads the picture (outside every wire), the fade is gone,
//     and only WHOLE rows are drawn: the busiest chips give up their second
//     row first, then any tile row that would be cut is left out, and the tap
//     hint below says how many areas the full tree adds.
//
// Round 6 (2026-10-06 design review 3: "the hierarchy is upside down on
// desktop and iPad"):
//   - BUSIEST TODAY LEADS. The first row under the orchestrator is the agents
//     that report to it directly and ran the most in 24 h (up to six chips with
//     their run counts, org-chart.splitBusiest), wired to it like the phone
//     picture; the rest of the direct reports open from one "N more" chip.
//     The separate "Reports directly" band lower down is gone (it was the same
//     agents, after five rows of quiet tiles).
//   - QUIET AREAS FOLD. Area tiles are the teams that ran today; the teams
//     with no run in 24 h are one compact chip row ("Quiet today"), each chip
//     opening its team as a full tile. No "Quiet today" tile leads the grid.
//   - THE AREAS LINE LEADS WITH WORK: "142 runs, 24 h · 18 leads · 6 of 71 ran
//     today" (areaLine), on every viewport.
//
// The data is the caller's: the operator's own tree feed, or recruiter-doors
// cleanTree(...) (generic role words only; the card shows no description,
// model or tool-server names). This component never fetches.

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CaretRight, X } from '@phosphor-icons/react';
import type { NodeStatus, OrgApiResponse } from '@/types/org';
import { TIER_WORD } from '@/app/v7/showcase/recruiter-doors';
import {
  areaRuns, areaStats, buildOrgChart, busiestReports, chartAgents, combPath, descendants, mergeAlike, num, pruneModel, RUN_TONES,
  runsText, showTone, splitAreas, splitBusiest, splitQuiet, splitQuietAreas, teamActivity, teamRunsText, tonesIn, type Box,
  type ChartNode, type OrgChartModel, type ShowTone,
} from './org-chart';
import c from './orgchart.module.css';

const WIDE_PX = 600;

const STATUS_WORD: Record<NodeStatus, string> = {
  active: 'Active', idle: 'Idle', stale: 'Stale', error: 'Error', unknown: 'No signal',
};

function ago(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

const kindWord = (k: string) => k.replace(/[-_]+/g, ' ').replace(/^\w/, (ch) => ch.toUpperCase());

/** What each dot means, on the Showcase and on /v7/org alike (org-chart.showTone;
 *  /v7/org SPEC §4: one name per state everywhere). The card and the list say
 *  the long form (org-view.toneLong), e.g. "On demand, no run in 7 days". */
export const TONE_WORD: Record<ShowTone, string> = {
  off: 'Off', active: 'Running now', ran: 'Ran today', idle: 'Ran this week', stale: 'Late', error: 'Error',
  quiet: 'On demand',
};
/** The Showcase's legend before the page says which tones it draws. */
const LEGEND_DEFAULT: ShowTone[] = ['active', 'ran', 'stale', 'quiet'];

/** The run ledger is dark: every dot whose tone a run decides draws as
 *  "unknown", never a run colour nobody could check (M2). Set by the chart
 *  (its runsUnknown prop) and by /v7/org around its list and card. */
export const RunsUnknownContext = createContext(false);

/** A dot's drawn state: its tone, or "unknown" while the runs are dark. */
type DotState = ShowTone | 'unknown';

export function StatusDot({ node, tone, size = 8, pulse }: {
  node?: Pick<ChartNode, 'status' | 'sessions'> & { node?: ChartNode['node'] }; tone?: DotState; size?: number;
  /** /v7/org: epoch ms of this node's newest run pulse; the ring plays once (SPEC §9). */
  pulse?: number;
}) {
  const dark = useContext(RunsUnknownContext);
  const raw = tone ?? (node ? showTone(node) : 'quiet');
  // A tool server's dot is its probe, never a run: it keeps its colour.
  const t: DotState = dark && raw !== 'unknown' && RUN_TONES.has(raw) && node?.node?.type !== 'mcp' ? 'unknown' : raw;
  if (pulse == null) return <span className={c.dot} data-status={t} style={{ width: size, height: size }} aria-hidden />;
  return (
    <span className={c.dotWrap} aria-hidden>
      <span className={c.dot} data-status={t} style={{ width: size, height: size }} />
      <span key={pulse} className={c.pulse} data-pulse={pulse} />
    </span>
  );
}

/** Measure the boxes of a laid-out chart and draw its wires (combPath). Runs
 *  after every layout change: a resize of the chart or of any tile, a tile
 *  opening, new data, and once the fonts have loaded (a reflow after the
 *  first measure left the second row's drops off their tiles). */
function useWires(ref: RefObject<HTMLElement | null>, deps: unknown[], prep?: (el: HTMLElement) => void): string {
  const [d, setD] = useState('');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      // Whatever decides what is drawn (the phone picture's fit) runs first,
      // so the wires never reach a tile that was left out.
      prep?.(el);
      const base = el.getBoundingClientRect();
      if (!base.width) { setD(''); return; }
      // A zoomed canvas (/v7/org, transform: scale) measures in screen px;
      // the wires draw inside the scaled box, so divide the scale back out.
      const k = el.offsetWidth ? base.width / el.offsetWidth : 1;
      const box = (n: Element): Box => {
        const r = n.getBoundingClientRect();
        return { left: (r.left - base.left) / k, top: (r.top - base.top) / k, width: r.width / k, height: r.height / k };
      };
      const root = el.querySelector('[data-tree-root]');
      const parts: string[] = [];
      // An OPEN tile spans its row: a wire meets it at its title, not its
      // middle (round 5). A tile the picture left out gets no wire.
      const meet = (n: Element): Box => {
        const b = box(n);
        return (n as HTMLElement).dataset.open != null ? { ...b, anchor: b.left + 24 } : b;
      };
      const tiles = [...el.querySelectorAll<HTMLElement>('[data-tree-tile]')].filter((t) => t.dataset.cut == null).map(meet);
      // Round 6: the busiest direct reports (the first row under the
      // orchestrator) get a drop each, like the tiles; the quiet areas' chip
      // row gets one tick. Nothing below them is wired, so the spine still
      // ends above the next band's label.
      const busy = [...el.querySelectorAll<HTMLElement>('[data-tree-busy]')].map(box);
      const quietRow = el.querySelector('[data-tree-quiet-areas]');
      const ticks = quietRow ? [box(quietRow)] : [];
      if (root && (tiles.length || busy.length || ticks.length)) {
        const spine = el.querySelector('[data-tree-spine]');
        const spineX = spine ? box(spine).left - 10 : 6;
        parts.push(combPath(box(root), [...busy, ...tiles], spineX, ticks, 16));
      }
      // Inside an open tile: the lead to each member of its team, measured on
      // the member's CHIP (the list item spans the column, so a drop at its
      // centre hung in empty space right of the chip). One column of chips
      // (a phone) gets a tick into each chip's side, like an outline.
      for (const team of el.querySelectorAll('[data-tree-team]')) {
        const lead = team.parentElement?.querySelector('[data-tree-lead]');
        const chips = [...team.querySelectorAll(':scope > [data-tree-member] > button')].map(box);
        if (!lead || !chips.length) continue;
        // The lead is the open tile's whole header: its wire leaves from the
        // title, not from mid-row (round 5).
        const lb = box(lead);
        const from = { ...lb, anchor: lb.left + 24 };
        const oneColumn = chips.every((k) => Math.abs(k.left - chips[0].left) < 2);
        parts.push(oneColumn
          ? combPath(from, [], box(team).left + 8, chips, 10)
          : combPath(from, chips, box(team).left + 8, [], 10));
      }
      const next = parts.join('');
      setD((prev) => (prev === next ? prev : next));
    };
    measure();
    let dead = false;
    document.fonts?.ready?.then(() => { if (!dead) measure(); }).catch(() => {});
    if (typeof ResizeObserver === 'undefined') return () => { dead = true; };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const t of el.querySelectorAll('[data-tree-tile]')) ro.observe(t);
    return () => { dead = true; ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return d;
}

function Wires({ d }: { d: string }) {
  if (!d) return null;
  return (
    <svg className={c.wires} aria-hidden data-testid="tree-wires">
      <path d={d} />
    </svg>
  );
}

function NodeDetails({ node, model, recruiter, onClose, sheet, wrap }: {
  node: ChartNode; model: OrgChartModel; recruiter: boolean; onClose: () => void; sheet: boolean;
  wrap: RefObject<HTMLDivElement | null>;
}) {
  const d = node.node.data;
  const team = descendants(node).length;
  const rows: [string, string][] = [];
  rows.push(['Kind', recruiter || !d.kind ? TIER_WORD[node.tier] ?? node.tier : kindWord(d.kind)]);
  const dark = useContext(RunsUnknownContext);
  const tone = showTone(node);
  rows.push(['Status', node.tier === 'mcp' ? STATUS_WORD[node.status]
    : `${TONE_WORD[tone]}${dark && RUN_TONES.has(tone) ? ' (unknown)' : ''}`]);
  if (node.sessions != null) rows.push(['Sessions, 24 h', num(node.sessions)]);
  if (team) rows.push(['Team', `${team} ${team === 1 ? 'agent' : 'agents'}`]);
  if (team) rows.push(['Team runs, 24 h', num(areaRuns(node))]);
  if (node.count && node.count > 1) rows.push(['Agents', `${node.count} with this role`]);
  if (node.tier === 'mcp') rows.push(['Used by', `${model.usersOf.get(node.id)?.size ?? 0} agents`]);
  if (!recruiter) {
    if (d.model) rows.push(['Model', d.model]);
    // The /v7/org door splits the heartbeat from "any signal" (SPEC §12).
    const hb = ago(d.last_signal ?? d.last_heartbeat);
    if (hb) rows.push(['Last seen', hb]);
    const servers = [...(model.mcpsOf.get(node.id) ?? [])].map((id) => model.mcps.find((m) => m.id === id)?.label).filter(Boolean);
    if (servers.length) rows.push(['Tool servers', servers.join(', ')]);
  }
  // Wide: under the node it describes, clamped inside the chart (round 4: it
  // was fixed to the viewport corner and clipped at the card's right edge).
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const host = wrap.current;
    if (sheet || !el || !host) return;
    const anchor = host.querySelector(`[data-node-id="${CSS.escape(node.id)}"]`);
    const hb = host.getBoundingClientRect();
    const ab = anchor?.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const pad = 8;
    // Beside the node when there is room (right, then left), so it never
    // covers an open team; else under it (or over it at the chart's foot).
    let left: number;
    let top: number;
    if (ab && ab.right - hb.left + 10 + w <= hb.width - pad) {
      left = ab.right - hb.left + 10;
      top = ab.top - hb.top;
    } else if (ab && ab.left - hb.left - 10 - w >= pad) {
      left = ab.left - hb.left - 10 - w;
      top = ab.top - hb.top;
    } else {
      left = ab ? ab.left - hb.left : hb.width - w - pad;
      top = ab ? ab.bottom - hb.top + 6 : pad;
      if (ab && top + h > hb.height - pad) top = ab.top - hb.top - h - 6;
    }
    left = Math.max(pad, Math.min(left, hb.width - w - pad));
    top = Math.max(pad, Math.min(top, hb.height - h - pad));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.dataset.placed = 'true';
  }); // every render: a team opening under it moves its node
  return (
    <>
    {sheet && <button type="button" tabIndex={-1} className={c.scrim} onClick={onClose} aria-hidden data-testid="tree-node-scrim" />}
    <div ref={ref} className={c.details} data-sheet={sheet || undefined} role="region" aria-label={`${node.label} details`}
      data-testid="tree-node-card">
      <div className={c.detailsHead}>
        <StatusDot node={node} size={10} />
        <strong className={c.detailsTitle}>{node.label}</strong>
        <button type="button" className={c.iconBtn} onClick={onClose} aria-label="Close the node card">
          <X size={16} aria-hidden />
        </button>
      </div>
      <dl className={c.kv}>
        {rows.map(([k, v]) => <div key={k} className={c.kvRow}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {!recruiter && d.description && <p className={c.detailsBody}>{d.description}</p>}
    </div>
    </>
  );
}

// ── the org chart (wide, and the phone's full screen) ───────────────────────

interface Lit { kind: 'mcp' | 'agent'; id: string }

function isLit(model: OrgChartModel, lit: Lit | null, id: string): boolean {
  if (!lit) return false;
  if (lit.kind === 'mcp') return model.usersOf.get(lit.id)?.has(id) ?? false;
  return model.mcpsOf.get(lit.id)?.has(id) ?? false;
}

/** A tile's dots: the lead, then each member who ran today; the quiet ones
 *  are a count, not a row of grey dots. */
function TeamDots({ area, size, max = 24 }: { area: ChartNode; size: number; max?: number }) {
  const team = descendants(area);
  const ran = team.filter((m) => { const t = showTone(m); return t === 'active' || t === 'ran' || t === 'stale' || t === 'error'; });
  const quiet = team.length - ran.length;
  return (
    <span className={c.teamDots} aria-label={`${team.length} on the team`}>
      <span className={c.leadDot}><StatusDot node={area} size={size + 1} /></span>
      {ran.slice(0, max).map((m) => <StatusDot key={m.id} node={m} size={size} />)}
      {ran.length > max && <span className={c.dotMore}>+{ran.length - max}</span>}
      {quiet > 0 && <span className={c.dotMore}>{ran.length ? '+' : ''}{quiet} quiet</span>}
    </span>
  );
}

/** /v7/org's Overview density (SPEC §6): every member of a team is one dot,
 *  a real button with the member's name in its label and its tooltip, so the
 *  whole org fits a screen and no name is ever shrunk under 11 px. */
function MemberDots({ area, opts, select, selectedId }: {
  area: ChartNode; opts: ChartOpts; select: (n: ChartNode) => void; selectedId: string | null;
}) {
  const team = descendants(area);
  return (
    <span className={c.memberDots} role="group" aria-label={`${area.label} team, ${team.length}`}>
      {team.map((m) => (
        <button key={m.id} type="button" className={c.dotBtn} data-org-node={m.id} data-node-id={m.id}
          data-selected={selectedId === m.id || undefined} data-match={opts.matchIds?.has(m.id) || undefined}
          aria-label={opts.nodeLabel ? opts.nodeLabel(m) : m.label} title={m.label} onClick={() => select(m)}>
          <StatusDot node={m} size={8} pulse={opts.pulses?.get(m.id)} />
        </button>
      ))}
    </span>
  );
}

/** The engine's controlled options (/v7/org SPEC §6). Every one omitted is the
 *  Showcase exactly as it was. */
export interface ChartOpts {
  /** False: nothing is folded (no "N quiet today", no quiet-area chip row,
   *  every direct report drawn), so every agent is on the chart once. */
  foldQuiet: boolean;
  /** Overview hides member names: a team is a row of dots. Small (/v7/org's
   *  85% step): names, with the small words drawn at 13 px before the scale,
   *  so nothing lands under 11 px (ORG-4). */
  density: 'overview' | 'names' | 'small';
  /** The run ledger is dark (/v7/org): every run claim reads "?" (ORG-7),
   *  never the snapshot's "No run in 24 h" or "9 of 80 ran today". */
  runsUnknown?: boolean;
  /** Merge identical leaves into "Role ×N" (recruiter words). */
  merge: boolean;
  matchIds?: ReadonlySet<string>;
  pulses?: ReadonlyMap<string, number>;
  /** The node's accessible name ("Credit Expert, specialist, Ran today, 3 runs in 24 hours"). */
  nodeLabel?: (n: ChartNode) => string;
  /** A tool server chip's meta (/v7/org: "Down · 3 users"); omitted, its user count. */
  mcpMeta?: (n: ChartNode) => string | undefined;
  /** Controlled selection: a tile's header selects its lead instead of folding its team. */
  controlled: boolean;
  /** The pointer can hover (a mouse), not the width: a touch iPad is wide (M4). */
  hover?: boolean;
  /** The tool band's count line (/v7/org's probe counts: "14 tool servers · 14 working · ..."). */
  mcpLine?: string;
}

const DEFAULT_OPTS: ChartOpts = { foldQuiet: true, density: 'names', merge: true, controlled: false, hover: true };

function Chart({ model, expanded, toggle, select, selectedId, setPeek, lit, setLit, hidden, narrow, opts = DEFAULT_OPTS }: {
  model: OrgChartModel; expanded: Set<string>; toggle: (id: string) => void;
  select: (n: ChartNode) => void; selectedId: string | null; setPeek: (n: ChartNode | null) => void;
  lit: Lit | null; setLit: (l: Lit | null) => void; hidden: number; narrow: boolean; opts?: ChartOpts;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [openQuiet, setOpenQuiet] = useState<Set<string>>(() => new Set());
  const wires = useWires(ref, [model, expanded, hidden, openQuiet, narrow, opts.density, opts.foldQuiet]);
  const merge = opts.merge ? mergeAlike : (l: readonly ChartNode[]) => [...l];
  const fold = opts.foldQuiet;
  const overview = opts.density === 'overview';
  // A hover peek is for a mouse. On a phone a tap fires mouseenter first: the
  // peek opened the bottom sheet's scrim under the finger and the tap's own
  // click then landed on the scrim and closed it (round 4).
  const hover = (n: ChartNode) => ({
    onMouseEnter: () => { if (!narrow && opts.hover) setPeek(n); setLit({ kind: n.tier === 'mcp' ? 'mcp' : 'agent', id: n.id }); },
    onMouseLeave: () => { setPeek(null); setLit(null); },
    onFocus: () => setLit({ kind: n.tier === 'mcp' ? 'mcp' : 'agent', id: n.id }),
    onBlur: () => setLit(null),
  });
  /** The attributes every drawn node carries: one `data-org-node` per agent,
   *  its match outline, and (on /v7/org) its spoken name. */
  const nodeAttrs = (n: ChartNode) => ({
    'data-node-id': n.id,
    'data-org-node': n.id,
    'data-match': opts.matchIds?.has(n.id) || undefined,
    ...(opts.nodeLabel ? { 'aria-label': opts.nodeLabel(n) } : {}),
  });
  const chip = (n: ChartNode, extra?: string, attrs: Record<string, unknown> = {}) => (
    <button key={n.id} type="button" className={c.chip} data-selected={selectedId === n.id || undefined} {...nodeAttrs(n)}
      data-lit={isLit(model, lit, n.id) || undefined} onClick={() => select(n)} {...hover(n)} {...attrs}>
      <StatusDot node={n} pulse={opts.pulses?.get(n.id)} />
      <span className={c.chipLabel}>{n.label}{n.count && n.count > 1 ? ` ×${n.count}` : ''}</span>
      {extra && <span className={c.chipMeta}>{extra}</span>}
    </button>
  );
  /** A direct report's chip; one with a team of its own (a specialist such as
   *  LinkedIn Agent: not an area, so not an Areas tile) carries its team
   *  beside it, so every agent is still drawn once under its real lead (r4). */
  const lead = (n: ChartNode, meta?: string, attrs: Record<string, unknown> = {}): React.ReactNode => (
    n.children.length === 0 ? chip(n, meta, attrs) : (
      <span key={n.id} className={c.chipTeam} data-chip-team={n.id}>
        {chip(n, meta, attrs)}
        <span className={c.chipTeamKids} role="group" aria-label={`${n.label}'s team, ${descendants(n).length}`}>
          {merge(n.children).map((k) => lead(k, k.sessions ? num(k.sessions) : undefined))}
        </span>
      </span>
    )
  );
  /** Chips that ran today, then one "N quiet today" chip that opens the rest. */
  const chipRow = (key: string, list: ChartNode[], meta: (n: ChartNode) => string | undefined) => {
    const { live, quiet } = splitQuiet(list);
    const open = !fold || openQuiet.has(key) || quiet.length < 3;
    return (
      <div className={c.chips}>
        {(open ? [...live, ...quiet] : live).map((n) => lead(n, meta(n)))}
        {!open && (
          <button type="button" className={c.chip} data-quiet-more onClick={() => setOpenQuiet((p) => new Set(p).add(key))}
            aria-label={`Show ${quiet.length} more, quiet today`}>
            <StatusDot tone="quiet" />
            <span className={c.chipLabel}>{quiet.length} quiet today</span>
          </button>
        )}
      </div>
    );
  };
  const member = (n: ChartNode): React.ReactNode => (
    <li key={n.id} className={c.member} data-tree-member>
      {chip(n, n.sessions ? num(n.sessions) : undefined)}
      {n.children.length > 0 && <ul className={c.subTeam}>{merge(n.children).map(member)}</ul>}
    </li>
  );
  const { teams, solo } = splitAreas(model.areas);
  const stats = areaStats(model);
  const { busy, rest } = splitBusiest(model, 6, opts.merge);
  const directCount = model.direct.length + model.loose.length;
  const restOpen = !fold || openQuiet.has('direct');
  // Tiles: the teams that ran today, and any quiet team someone opened. Not
  // folding (/v7/org), every team is a tile.
  const { busy: busyTeams, quiet: quietTeams } = splitQuietAreas(teams);
  const tileTeams = fold ? teams.filter((a) => areaRuns(a) > 0 || expanded.has(a.id)) : teams;
  const foldedQuiet = fold ? quietTeams.filter((a) => !expanded.has(a.id)) : [];
  const mcpsAll = merge(model.mcps);
  const root = model.orchs.length ? null : model.owner?.id;
  // Not folding, the busiest few lead and the rest are their own band below.
  const busyRow = fold || busy.length === 0 ? (restOpen ? [...busy, ...rest] : busy) : busy;
  const restBand = !fold && busy.length > 0 ? rest : [];
  return (
    <div className={c.chart} ref={ref} data-narrow={narrow || undefined} data-density={opts.density} data-every={!fold || undefined}>
      <Wires d={wires} />
      <div className={c.apex}>
        {model.owner && (
          <button type="button" className={c.apexNode} data-selected={selectedId === model.owner.id || undefined}
            data-tree-root={root === model.owner.id || undefined} {...nodeAttrs(model.owner)}
            onClick={() => select(model.owner!)} {...hover(model.owner)}>
            <StatusDot node={model.owner} size={10} />
            <span className={c.apexLabel}>{model.owner.label}</span>
          </button>
        )}
        {model.owner && model.orchs.length > 0 && <span className={c.stem} aria-hidden />}
        {model.orchs.length > 0 && (
          <div className={c.orchRow}>
            {model.orchs.map((o, i) => (
              <button key={o.id} type="button" className={c.apexNode} data-orch data-tree-root={i === 0 || undefined}
                {...nodeAttrs(o)} data-selected={selectedId === o.id || undefined} onClick={() => select(o)} {...hover(o)}>
                <StatusDot node={o} size={10} pulse={opts.pulses?.get(o.id)} />
                <span className={c.apexLabel}>{o.label}</span>
                {/* Telemetry is mono (the number); the words are prose (sans). */}
                <span className={c.apexMeta}>
                  <span className={c.apexNum}>{o.children.length}</span> {fold ? 'reports' : 'report directly'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {(busy.length > 0 || rest.length > 0) && (
        <section className={c.band} aria-label={busy.length ? `Busiest today, ${busy.length} by runs in 24 hours` : `Reports directly, ${directCount}`}
          data-testid="tree-busiest">
          {/* One count says "report directly": the apex's. This band names
              what its chip numbers are (runs in 24 h), not a second head count
              (round 2: "51 report directly" 50 px above "26 report directly"). */}
          <h4 className={c.bandHead}>
            <span className={c.eyebrow}>{busy.length ? 'Busiest today' : 'Reports directly'}</span>
            <span className={c.bandCount}>{busy.length ? 'runs in 24\u00a0h' : `${directCount} agents`}</span>
          </h4>
          {/* Nobody ran: the plain row, quiet ones folded into one chip. */}
          {busy.length === 0 ? chipRow('direct', rest, (n) => (n.sessions ? num(n.sessions) : undefined)) : (
          <div className={`${c.chips} ${c.busyChips}`} data-tree-spine>
            {busyRow.map((n) =>
              lead(n, n.sessions ? num(n.sessions) : undefined, { 'data-tree-busy': '' }))}
            {fold && !restOpen && rest.length > 0 && (
              <button type="button" className={c.chip} data-quiet-more onClick={() => setOpenQuiet((p) => new Set(p).add('direct'))}
                aria-label={`Show the other ${rest.length} that report directly`}>
                <span className={c.chipLabel}>{rest.length} more</span>
                <CaretRight size={12} weight="bold" aria-hidden />
              </button>
            )}
          </div>
          )}
        </section>
      )}

      {(tileTeams.length > 0 || foldedQuiet.length > 0 || hidden > 0) && (
        <section className={c.band} aria-label={`Areas, ${model.areas.length}`}>
          <h4 className={c.bandHead}>
            <span className={c.eyebrow}>Areas</span>
            <span className={c.bandCount} data-testid="tree-area-stats">{areaLine(stats, hidden, opts.runsUnknown)}</span>
          </h4>
          <div className={c.tiles} data-tree-spine>
            {tileTeams.map((a) => {
              const open = expanded.has(a.id) && !overview;
              const team = descendants(a);
              const act = teamActivity(a);
              const runs = teamRunsText(areaRuns(a));
              return (
                <div key={a.id} className={c.tile} data-open={open || undefined} data-lit={isLit(model, lit, a.id) || undefined}
                  data-selected={selectedId === a.id || undefined} data-tree-tile data-active={showTone(a) === 'active' || undefined}
                  data-ran={act.ran > 0 || undefined}>
                  {/* A tile shows its own details; hovering it only lights its tool
                      servers (a peek card sat over the team the click opened).
                      Controlled (/v7/org), the header selects the lead: every
                      team is already open, or a row of dots. */}
                  <button type="button" className={c.tileBtn} aria-expanded={opts.controlled ? undefined : open} data-tree-lead
                    {...nodeAttrs(a)} data-selected={opts.controlled && selectedId === a.id ? true : undefined}
                    onClick={() => (opts.controlled ? select(a) : toggle(a.id))}
                    onMouseEnter={() => setLit({ kind: 'agent', id: a.id })} onMouseLeave={() => setLit(null)}
                    onFocus={() => setLit({ kind: 'agent', id: a.id })} onBlur={() => setLit(null)}>
                    <span className={c.tileTop}>
                      <span className={c.tileLabel}>{a.label}</span>
                      <span className={c.tileCount}>
                        {team.length}
                        {!opts.controlled && <CaretRight size={12} weight="bold" className={c.caret} aria-hidden />}
                      </span>
                    </span>
                    {overview || !fold ? (
                      <span className={c.tileLine}>
                        <StatusDot node={a} size={9} pulse={opts.pulses?.get(a.id)} />
                        <span className={c.tileMeta} data-quiet={!runs || undefined}>
                          {opts.runsUnknown ? '?\u00a0team\u00a0runs, 24\u00a0h' : runs ?? 'No team run in 24\u00a0h'}
                        </span>
                      </span>
                    ) : (
                      <>
                        <TeamDots area={a} size={7} />
                        <span className={c.tileMeta} data-quiet={!runs || undefined}>{runs ?? 'Quiet today'}</span>
                      </>
                    )}
                  </button>
                  {overview && team.length > 0 && <MemberDots area={a} opts={opts} select={select} selectedId={selectedId} />}
                  {open && <ul className={c.team} data-tree-team>{merge(a.children).map(member)}</ul>}
                </div>
              );
            })}
            {hidden > 0 && <PersonalTile hidden={hidden} />}
          </div>
          {foldedQuiet.length > 0 && (
            <div className={c.quietAreas} data-tree-quiet-areas data-testid="tree-quiet-areas"
              aria-label={`${foldedQuiet.length} areas with no run in 24 hours`}>
              <span className={c.eyebrow}>{busyTeams.length ? 'Quiet today' : 'No runs today'}</span>
              {foldedQuiet.map((a) => (
                <button key={a.id} type="button" className={c.chip} aria-expanded={false} data-node-id={a.id} data-org-node={a.id}
                  data-lit={isLit(model, lit, a.id) || undefined} onClick={() => toggle(a.id)}
                  onMouseEnter={() => setLit({ kind: 'agent', id: a.id })} onMouseLeave={() => setLit(null)}
                  onFocus={() => setLit({ kind: 'agent', id: a.id })} onBlur={() => setLit(null)}
                  aria-label={`${a.label}, ${descendants(a).length} on the team, no run in 24 hours. Open its team`}>
                  <StatusDot node={a} />
                  <span className={c.chipLabel}>{a.label}</span>
                  <span className={c.chipMeta}>{descendants(a).length}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {solo.length > 0 && (
        <section className={c.band} aria-label={`Single-agent areas, ${solo.length}`}>
          <h4 className={c.bandHead}>
            <span className={c.eyebrow}>Single-agent areas</span>
            <span className={c.bandCount}>{solo.length} of the {stats.leads} {solo.length === 1 ? 'has' : 'have'} no team yet</span>
          </h4>
          {chipRow('solo', solo, (n) => (n.sessions ? num(n.sessions) : undefined))}
        </section>
      )}

      {restBand.length > 0 && (
        <section className={c.band} aria-label={`Reports directly, ${restBand.length} more`} data-testid="tree-direct">
          <h4 className={c.bandHead}>
            <span className={c.eyebrow}>Reports directly</span>
            <span className={c.bandCount}>{restBand.length} more, quietest last</span>
          </h4>
          <div className={c.chips}>
            {restBand.map((n) => lead(n, n.sessions ? num(n.sessions) : undefined))}
          </div>
        </section>
      )}

      {model.mcps.length > 0 && (
        <section className={c.band} data-mcps aria-label={`Tool servers, ${model.mcps.length}`}>
          <h4 className={c.bandHead}>
            <span className={c.eyebrow}>Tool servers</span>
            {/* One count line (M4): /v7/org hands its probe counts in, so no
                second tool line repeats this band; the verb follows the
                POINTER (a touch iPad is wide but cannot hover). */}
            <span className={c.bandCount}>
              {opts.mcpLine ? <span data-testid="org-tool-line">{opts.mcpLine}</span> : model.mcps.length}
              {' · '}<span data-testid="tree-tool-hint">{opts.hover ? 'hover' : 'tap'} one to see who uses it</span>
            </span>
          </h4>
          <div className={c.chips}>
            {mcpsAll.map((m) => chip(m, opts.mcpMeta ? opts.mcpMeta(m)
              : m.count && m.count > 1 ? undefined : `${model.usersOf.get(m.id)?.size ?? 0}`))}
          </div>
        </section>
      )}
    </div>
  );
}

/** The Areas band's one line, from the ONE count (areaStats). */
export function areaLine(st: ReturnType<typeof areaStats>, hidden = 0, runsUnknown = false): string {
  // The head count reconciles with the header's areas: the areas drawn here
  // plus the ones inside a team ("24 areas + 4 inside a team" under "28
  // areas"; r4: "25 leads" agreed with nothing on the page).
  const heads = `${st.leads} ${st.leads === 1 ? 'area' : 'areas'}${st.nested > 0 ? ` + ${st.nested} inside a team` : ''}${hidden > 0 ? ' + personal' : ''}`;
  // The run ledger is dark: who ran is unknown, never the snapshot's count (ORG-7).
  if (runsUnknown) return `${heads} · ? of ${st.total} ran today`;
  // Round 6: the work leads ("142 runs, 24 h"), the head count follows.
  const runs = runsText(st.runs);
  return `${runs ? `${runs} · ` : ''}${heads} · ${st.ran} of ${st.total} ran today`;
}

/** Recruiter mode's stand-in for the areas the door leaves out: one tile,
 *  a count, no names. */
function PersonalTile({ hidden, mini }: { hidden: number; mini?: boolean }) {
  if (mini) {
    return (
      <div className={c.sumTile} data-personal data-testid="tree-personal" data-tree-tile data-fit="tile">
        <span className={c.sumLabel}>{PERSONAL_LABEL}</span>
        <span className={c.sumMeta}>{hidden} agents, summarised</span>
      </div>
    );
  }
  return (
    <div className={c.tile} data-personal data-testid="tree-personal" data-tree-tile>
      <span className={c.tileBtnStatic}>
        <span className={c.tileTop}>
          <span className={c.tileLabel}>{PERSONAL_LABEL}</span>
          <span className={c.tileCount}>{hidden}</span>
        </span>
        <span className={c.tileMeta}>{hidden} agents, summarised</span>
      </span>
    </div>
  );
}

export const PERSONAL_LABEL = 'Personal areas';

/** What each dot on the page means: every tone a dot there has, and only
 *  those (M1: it named 4 of the 6 drawn; "Ran this week" and "Off" had no
 *  entry). With the run ledger dark, the run tones are one "Run unknown"
 *  entry and no run colour is shown (M2). */
function Legend({ tones = LEGEND_DEFAULT, runsUnknown }: { tones?: readonly ShowTone[]; runsUnknown?: boolean }) {
  const dark = useContext(RunsUnknownContext) || !!runsUnknown;
  const items: { key: string; dot: DotState; word: string }[] = [];
  if (dark && tones.some((t) => RUN_TONES.has(t))) items.push({ key: 'unknown', dot: 'unknown', word: 'Run unknown' });
  for (const t of tones) if (!(dark && RUN_TONES.has(t))) items.push({ key: t, dot: t, word: TONE_WORD[t] });
  return (
    <span className={c.legend} aria-label="Legend" data-testid="org-legend">
      {items.map((it) => (
        <span key={it.key} className={c.legendItem} data-tone={it.dot}>
          <StatusDot tone={it.dot} />{it.word}
        </span>
      ))}
    </span>
  );
}

/** A phone tile's label: the area's name without a trailing "Agent" (every
 *  tile in the Areas band is an agent; the word only pushed the name into an
 *  ellipsis at 12 px). */
export function areaWord(label: string): string {
  return label.replace(/\s+agent\b.*$/i, '').trim() || label;
}

/** The phone card's picture of the org: owner -> orchestrator, the busiest
 *  direct reports (round 4: lead with work, not with quiet tiles), the area
 *  tiles busiest first, then the leads that work alone, with the org-chart
 *  wires. A preview: the card's tap layer opens the full chart. */
/** The phone picture's fit (round 5): only WHOLE rows are drawn. The busiest
 *  chips give way first (the last of them first); then every area tile whose bottom
 *  would be cut is left out (visibility, so nothing reflows), and so is a
 *  line under them that would be. Writes the count of areas left out to
 *  `hint` ("Tap to open the whole tree · 3 more areas"). Pure DOM. */
export function fitPicture(el: HTMLElement, hint: HTMLElement | null): number {
  const items = [...el.querySelectorAll<HTMLElement>('[data-fit]')];
  for (const it of items) { it.style.removeProperty('display'); it.style.removeProperty('visibility'); delete it.dataset.cut; }
  const limit = el.clientHeight - (parseFloat(getComputedStyle(el).paddingBottom) || 0);
  const bottom = (it: HTMLElement) => it.offsetTop + it.offsetHeight;
  const tiles = items.filter((it) => it.dataset.fit === 'tile');
  // The quietest of the busiest chips give way first, from the end of the
  // list (so the list stays the busiest few, in order), until the first row
  // of tiles fits or one chip is left.
  const chips = items.filter((it) => it.dataset.fit === 'busy');
  for (let k = chips.length - 1; k >= 1 && limit > 0 && tiles.length && bottom(tiles[0]) > limit; k--) {
    chips[k].style.display = 'none';
  }
  let cut = 0;
  if (limit > 0) {
    for (const it of items) {
      if (it.dataset.fit === 'busy' || bottom(it) <= limit) continue;
      it.style.visibility = 'hidden';
      it.dataset.cut = '';
      if (it.dataset.fit === 'tile') cut += 1;
    }
  }
  if (hint) hint.textContent = cut > 0 ? `Tap to open the whole tree \u00b7 ${cut} more ${cut === 1 ? 'area' : 'areas'}` : 'Tap to open the whole tree';
  return cut;
}

function Summary({ model, hidden, hintRef, tones }: {
  model: OrgChartModel; hidden: number; hintRef?: RefObject<HTMLSpanElement | null>; tones: readonly ShowTone[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const wires = useWires(ref, [model, hidden], (el) => { fitPicture(el, hintRef?.current ?? null); });
  const { teams, solo } = splitAreas(model.areas);
  const stats = areaStats(model);
  const busy = busiestReports(model, 4);
  return (
    <div className={c.summary} data-testid="tree-summary" ref={ref}>
      <Wires d={wires} />
      {/* The legend heads the picture, outside every wire (round 5: it sat
          inside the wire from the orchestrator down the left edge). */}
      <Legend tones={tones} />
      <div className={c.sumApex}>
        {model.owner && (
          <span className={c.sumNode} data-tree-root={model.orchs.length === 0 || undefined}>
            <StatusDot node={model.owner} /><span className={c.sumNodeLabel}>{model.owner.label}</span>
          </span>
        )}
        {model.orchs.map((o, i) => (
          <span key={o.id} className={c.sumChain}>
            <CaretRight size={12} weight="bold" className={c.sumArrow} aria-hidden />
            <span className={c.sumNode} data-orch data-tree-root={i === 0 || undefined}>
              <StatusDot node={o} />
              <span className={c.sumNodeLabel}>{o.label}</span>
            </span>
          </span>
        ))}
      </div>
      {busy.length > 0 && (
        <div className={c.sumBusy}>
          <span className={c.sumHead}>
            <span className={c.eyebrow}>Busiest today</span>
            <span className={c.bandCount}>runs in 24&nbsp;h</span>
          </span>
          <div className={c.sumChips}>
            {busy.map((n) => (
              <span key={n.id} className={c.sumChip} data-busy data-fit="busy">
                <StatusDot node={n} size={7} />
                <span>{n.label}{n.count && n.count > 1 ? ` \u00d7${n.count}` : ''}</span>
                <span className={c.chipMeta}>{(n.sessions ?? 0).toLocaleString('en-US')}</span>
              </span>
            ))}
          </div>
        </div>
      )}
      {(teams.length > 0 || hidden > 0) && (
        <>
          <span className={c.sumHead}>
            <span className={c.eyebrow}>Areas</span>
            <span className={c.bandCount} data-testid="tree-area-stats">{areaLine(stats, hidden)}</span>
          </span>
          <div className={c.sumGrid} data-tree-spine>
            {teams.map((a) => {
              const team = descendants(a);
              const act = teamActivity(a);
              const runs = areaRuns(a);
              return (
                <span key={a.id} className={c.sumTile} data-tree-tile data-fit="tile" data-active={showTone(a) === 'active' || undefined}
                  data-ran={act.ran > 0 || undefined}
                  aria-label={`${a.label}, ${TONE_WORD[showTone(a)]}, ${team.length} on the team, ${runs} runs in 24 hours`}>
                  <span className={c.sumLabel}>{areaWord(a.label)}</span>
                  <TeamDots area={a} size={6} max={8} />
                  <span className={c.sumMeta}>{runs ? `${runs.toLocaleString('en-US')}\u00a0runs` : 'Quiet'}</span>
                </span>
              );
            })}
            {hidden > 0 && <PersonalTile hidden={hidden} mini />}
          </div>
        </>
      )}
      {solo.length > 0 && (
        <span className={c.sumSoloLine} data-fit="line">
          <span className={c.eyebrow}>Single-agent areas</span>
          <span className={c.bandCount}>{solo.length}, {splitQuiet(solo).live.length} ran today</span>
        </span>
      )}
    </div>
  );
}

// ── the component ───────────────────────────────────────────────────────────

export default function OrgChart({
  data,
  recruiter,
  interactive = true,
  hidden = 0,
  expandAll = false,
  foldQuiet = true,
  visibleIds,
  matchIds,
  selectedId,
  onSelect,
  pulses,
  density = 'names',
  cardMode = 'inline',
  nodeLabel,
  mcpMeta,
  showToolbar = true,
  runsUnknown = false,
  mcpLine,
}: {
  /** Only the nodes and edges are read. */
  data: Pick<OrgApiResponse, 'nodes' | 'edges'>;
  recruiter: boolean;
  /** False for the phone card's preview (a tap opens it full screen). */
  interactive?: boolean;
  /** Recruiter mode: agents the door left out (personal areas), drawn as one
   *  summary tile with this count. */
  hidden?: number;
  // ── controlled props (/v7/org SPEC §6; each omitted = the Showcase as it was)
  /** Every team starts open. */
  expandAll?: boolean;
  /** False draws every agent: nothing folds into "N quiet today". */
  foldQuiet?: boolean;
  /** Only these nodes (and their path to the root) are drawn. */
  visibleIds?: ReadonlySet<string> | null;
  /** Outlined as search matches. */
  matchIds?: ReadonlySet<string>;
  /** Controlled selection: pass both, and the chart never holds its own. */
  selectedId?: string | null;
  onSelect?: (n: ChartNode | null) => void;
  /** Node id -> epoch ms of its newest run; the dot rings once. */
  pulses?: ReadonlyMap<string, number>;
  density?: 'overview' | 'names' | 'small';
  /** The run ledger is dark: run claims read "?" (ORG-7). */
  runsUnknown?: boolean;
  /** External: the caller draws its own card (no inline node card). */
  cardMode?: 'inline' | 'external';
  nodeLabel?: (n: ChartNode) => string;
  /** A tool server chip's meta (its probe word on /v7/org). */
  mcpMeta?: (n: ChartNode) => string | undefined;
  /** The "Open every team" bar with its legend. */
  showToolbar?: boolean;
  /** The tool band's count line (/v7/org: its probe counts), in place of a second line below. */
  mcpLine?: string;
}) {
  const full = useMemo(() => buildOrgChart(data), [data]);
  const model = useMemo(() => (visibleIds ? pruneModel(full, visibleIds) : full), [full, visibleIds]);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState<boolean | null>(null);
  const allAreas = useMemo(() => full.areas.filter((a) => a.children.length).map((a) => a.id), [full]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(expandAll ? allAreas : []));
  const [ownSelected, setOwnSelected] = useState<ChartNode | null>(null);
  const [peek, setPeek] = useState<ChartNode | null>(null);
  const [lit, setLit] = useState<Lit | null>(null);
  const hintRef = useRef<HTMLSpanElement | null>(null);
  const controlled = onSelect !== undefined;
  // M4: "hover" only for a pointer that can; a touch iPad is wide and cannot.
  const [canHover, setCanHover] = useState(true);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const read = () => setCanHover(mq.matches);
    read();
    mq.addEventListener?.('change', read);
    return () => mq.removeEventListener?.('change', read);
  }, []);
  // M1: the legend names the tones this chart draws (the whole org's, so a
  // search never shrinks the key under the dots still drawn).
  const tones = useMemo(() => tonesIn(chartAgents(full)), [full]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setWide(el.clientWidth >= WIDE_PX);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // expandAll: an area that appears on a later refresh opens too.
  useEffect(() => {
    if (!expandAll) return;
    setExpanded((prev) => (allAreas.every((id) => prev.has(id)) ? prev : new Set([...prev, ...allAreas])));
  }, [expandAll, allAreas]);

  const toggle = useCallback((id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  const byId = useMemo(() => {
    const m = new Map<string, ChartNode>();
    const walk = (n: ChartNode) => { m.set(n.id, n); n.children.forEach(walk); };
    if (full.owner) walk(full.owner);
    full.loose.forEach(walk);
    full.mcps.forEach(walk);
    return m;
  }, [full]);
  const selected = controlled ? (selectedId ? byId.get(selectedId) ?? null : null) : ownSelected;
  const select = useCallback((n: ChartNode) => {
    if (onSelect) onSelect(selectedId === n.id ? null : n);
    else setOwnSelected((cur) => (cur?.id === n.id ? null : n));
  }, [onSelect, selectedId]);
  const clear = useCallback(() => { if (onSelect) onSelect(null); else setOwnSelected(null); setPeek(null); }, [onSelect]);
  useEffect(() => {
    if (!selected || cardMode === 'external') return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') clear(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, cardMode, clear]);
  const allOpen = allAreas.length > 0 && allAreas.every((id) => expanded.has(id));
  const shown = selected ?? (cardMode === 'external' ? null : peek);
  const isWide = wide ?? true;
  // ONE layout per breakpoint: the card preview on a phone is the picture;
  // everything else (wide, and the phone's full screen) is the org chart.
  const picture = !interactive && !isWide;
  const opts: ChartOpts = useMemo(() => ({
    foldQuiet, density, merge: recruiter || foldQuiet, matchIds, pulses, nodeLabel, mcpMeta, controlled, hover: canHover,
    ...(runsUnknown ? { runsUnknown } : {}), ...(mcpLine ? { mcpLine } : {}),
  }), [foldQuiet, density, recruiter, matchIds, pulses, nodeLabel, mcpMeta, controlled, runsUnknown, canHover, mcpLine]);

  return (
    <RunsUnknownContext.Provider value={runsUnknown}>
    <div ref={wrapRef} className={c.wrap} data-testid={recruiter ? 'tree-recruiter' : 'tree-operator'}
      data-layout={picture ? 'picture' : 'chart'} data-narrow={(!isWide && !picture) || undefined}
      data-preview={picture || undefined} data-calm={controlled || undefined} inert={!interactive || undefined}>
      {picture ? (
        <>
          <Summary model={model} hidden={hidden} hintRef={hintRef} tones={tones} />
          {/* The tap hint has its own row at the card's foot: it never sits
              over a tile's text (round 4: it covered "Personal areas"). */}
          <span className={c.previewHint} aria-hidden data-testid="tree-preview-fade"><span ref={hintRef}>Tap to open the whole tree</span></span>
        </>
      ) : (
        <>
          {interactive && showToolbar && allAreas.length > 0 && (
            <div className={c.toolbar}>
              <button type="button" className={c.toolBtn} onClick={() => setExpanded((prev) => {
                const next = new Set(prev);
                for (const id of allAreas) { if (allOpen) next.delete(id); else next.add(id); }
                return next;
              })}>
                {allOpen ? 'Collapse all teams' : 'Open every team'}
              </button>
              <Legend tones={tones} />
            </div>
          )}
          <Chart model={model} expanded={expanded} toggle={toggle} select={select}
            selectedId={selected?.id ?? null} setPeek={setPeek} lit={lit} setLit={setLit} hidden={hidden} narrow={!isWide}
            opts={opts} />
        </>
      )}
      {shown && interactive && cardMode === 'inline' && (
        <NodeDetails node={shown} model={full} recruiter={recruiter} sheet={!isWide} wrap={wrapRef} onClose={clear} />
      )}
    </div>
    </RunsUnknownContext.Provider>
  );
}

export { Legend as OrgLegend };
