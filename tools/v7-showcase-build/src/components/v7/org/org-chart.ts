// ═══════════════════════════════════════════════════════════════════════════
// org-chart.ts — the Showcase agent tree as an ORG CHART: owner, orchestrator,
// then the areas (each with its team) and the agents that report directly,
// then the tool servers. Pure; OrgChart.tsx draws it.
//
// Why not a graph layout (2026-10-05 polish). The orchestrator has ~43 direct
// reports. Any layered or radial drawing of that fan-out, fitted into a card,
// shrinks a 172 px node to 5-6 px labels (the radial hairball JD saw). An org
// chart groups the fan-out into bands that REFLOW to the width, so every label
// stays at reading size and every agent is still on screen (as a tile, a chip
// or a team dot).
//
// The input is whatever the caller has: the operator's own feed, or the
// recruiter door after cleanTree (generic labels, private areas removed).
// ═══════════════════════════════════════════════════════════════════════════

import type { NodeStatus, NodeTier, OrgApiResponse, OrgNode } from '@/types/org';

export interface ChartNode {
  id: string;
  label: string;
  tier: NodeTier;
  status: NodeStatus;
  /** Sessions in the last 24 hours, when the source says. */
  sessions: number | null;
  node: OrgNode;
  children: ChartNode[];
  depth: number;
  /** More than one agent drawn as this one entry (identical leaves merged). */
  count?: number;
}

export interface OrgChartModel {
  owner: ChartNode | null;
  orchs: ChartNode[];
  /** Reports with a team (or a domain lead), busiest team first. */
  areas: ChartNode[];
  /** Reports without a team. */
  direct: ChartNode[];
  mcps: ChartNode[];
  /** Agents no hierarchy edge reaches (drawn with the direct reports). */
  loose: ChartNode[];
  /** agent id -> tool server ids it uses, and the reverse. */
  mcpsOf: Map<string, Set<string>>;
  usersOf: Map<string, Set<string>>;
  counts: { agents: number; areas: number; direct: number; mcps: number; active: number };
}

const STATUS_RANK: Record<NodeStatus, number> = { active: 0, error: 1, stale: 2, idle: 3, unknown: 4 };

/** A node's status in the chart's own words. A tool server's probe word from
 *  the /v7/org door (working / down / unchecked, SPEC §12) maps onto the
 *  chart's: working -> active, down -> error, anything unprobed -> unknown.
 *  The raw word stays on node.data for the page to print. */
export function nodeStatus(n: OrgNode): NodeStatus {
  const st = n.data?.status as string | undefined;
  if (st === 'working') return 'active';
  if (st === 'down') return 'error';
  return st && st in STATUS_RANK ? (st as NodeStatus) : 'unknown';
}

function byActivity(a: ChartNode, b: ChartNode): number {
  return (b.sessions ?? 0) - (a.sessions ?? 0) || STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.label.localeCompare(b.label);
}

/** Leaves that read exactly alike (same label and tier, no team) drawn as one
 *  entry with a count: recruiter mode's generic words would otherwise list
 *  "Specialist" nine times. The status is the liveliest of them; sessions add
 *  up. Operator labels are unique, so nothing merges there. */
export function mergeAlike(list: readonly ChartNode[]): ChartNode[] {
  const out: ChartNode[] = [];
  const byKey = new Map<string, ChartNode>();
  for (const n of list) {
    if (n.children.length) { out.push(n); continue; }
    const key = `${n.tier}\u0000${n.label}`;
    const cur = byKey.get(key);
    if (!cur) {
      const entry = { ...n };
      byKey.set(key, entry);
      out.push(entry);
      continue;
    }
    cur.count = (cur.count ?? 1) + 1;
    if (STATUS_RANK[n.status] < STATUS_RANK[cur.status]) cur.status = n.status;
    if (n.sessions != null) cur.sessions = (cur.sessions ?? 0) + n.sessions;
  }
  return out;
}

/** Every descendant, depth first (a team's dots). */
export function descendants(n: ChartNode): ChartNode[] {
  const out: ChartNode[] = [];
  const walk = (c: ChartNode) => { for (const k of c.children) { out.push(k); walk(k); } };
  walk(n);
  return out;
}

export function buildOrgChart(org: Pick<OrgApiResponse, 'nodes' | 'edges'>, hideProjects = true): OrgChartModel {
  const nodes = org.nodes.filter((n) => !(hideProjects && n.type === 'project'));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map<string, string>();
  const kids = new Map<string, string[]>();
  const mcpsOf = new Map<string, Set<string>>();
  const usersOf = new Map<string, Set<string>>();
  for (const e of org.edges) {
    if (!byId.has(e.source) || !byId.has(e.target) || e.source === e.target) continue;
    if (e.type === 'mcp-use' || byId.get(e.target)!.type === 'mcp') {
      if (byId.get(e.target)!.type !== 'mcp') continue;
      (mcpsOf.get(e.source) ?? mcpsOf.set(e.source, new Set()).get(e.source)!).add(e.target);
      (usersOf.get(e.target) ?? usersOf.set(e.target, new Set()).get(e.target)!).add(e.source);
      continue;
    }
    if (parent.has(e.target)) continue; // one parent per node, first edge wins
    parent.set(e.target, e.source);
    (kids.get(e.source) ?? kids.set(e.source, []).get(e.source)!).push(e.target);
  }
  // Break any cycle: walk up from each node; a node that reaches itself loses its parent.
  for (const n of nodes) {
    const seen = new Set([n.id]);
    let cur = parent.get(n.id);
    while (cur) {
      if (seen.has(cur)) {
        const p = parent.get(n.id)!;
        parent.delete(n.id);
        kids.set(p, (kids.get(p) ?? []).filter((k) => k !== n.id));
        break;
      }
      seen.add(cur);
      cur = parent.get(cur);
    }
  }

  const make = (id: string, depth: number, trail: Set<string>): ChartNode => {
    const n = byId.get(id)!;
    const next = new Set(trail).add(id);
    const children = (kids.get(id) ?? [])
      .filter((k) => !next.has(k) && byId.get(k)?.type !== 'mcp')
      .map((k) => make(k, depth + 1, next))
      .sort(byActivity);
    const sessions = typeof n.data?.sessions_24h === 'number' && Number.isFinite(n.data.sessions_24h) ? n.data.sessions_24h : null;
    return { id, label: n.label, tier: n.type, status: nodeStatus(n), sessions, node: n, children, depth };
  };

  const agentsOnly = nodes.filter((n) => n.type !== 'mcp');
  const ownerNode = agentsOnly.find((n) => n.type === 'human' && !parent.has(n.id)) ?? null;
  const owner = ownerNode ? make(ownerNode.id, 0, new Set()) : null;
  const reached = new Set<string>();
  const mark = (c: ChartNode) => { reached.add(c.id); c.children.forEach(mark); };
  if (owner) mark(owner);

  const orchs: ChartNode[] = [];
  const reports: ChartNode[] = [];
  for (const c of owner?.children ?? []) {
    if (c.tier === 'orch') { orchs.push(c); reports.push(...c.children); } else reports.push(c);
  }
  const loose = agentsOnly
    .filter((n) => !reached.has(n.id) && !parent.has(n.id) && n.type !== 'human')
    .map((n) => make(n.id, 1, new Set()))
    .sort(byActivity);
  for (const l of loose) mark(l);

  // An area is a folder-backed area lead (tier domain), the set the header's
  // "28 areas" counts. A specialist with a team (LinkedIn Agent) is drawn with
  // the direct reports, its team under it, so the Areas band never counts a
  // lead the header does not (r4: "25 leads" under "28 areas"). A feed with no
  // domain-tier node (an old one) keeps the old rule: anything with a team.
  const folderBacked = reports.some((c) => c.tier === 'domain');
  const isArea = (c: ChartNode) => (folderBacked ? c.tier === 'domain' : c.children.length > 0 || c.tier === 'domain');
  const areas = reports.filter(isArea)
    .sort((a, b) => descendants(b).length - descendants(a).length || byActivity(a, b));
  const direct = reports.filter((c) => !isArea(c)).sort(byActivity);
  const mcps = nodes.filter((n) => n.type === 'mcp').map((n) => make(n.id, 1, new Set()))
    .sort((a, b) => (usersOf.get(b.id)?.size ?? 0) - (usersOf.get(a.id)?.size ?? 0) || a.label.localeCompare(b.label));

  const all = [...reached].map((id) => byId.get(id)!).filter((n) => n.type !== 'human' && n.type !== 'mcp');
  return {
    owner,
    orchs,
    areas,
    direct,
    mcps,
    loose,
    mcpsOf,
    usersOf,
    counts: {
      agents: all.length,
      areas: areas.length,
      direct: direct.length + loose.length,
      mcps: mcps.length,
      active: all.filter((n) => n.data?.status === 'active').length,
    },
  };
}

// ── what the dots say (round 3) ──────────────────────────────────────────────

/** How the Showcase draws a node's dot. The registry status alone made most
 *  of the tree read dead: 68 of 98 agents are on-demand specialists with no
 *  heartbeat, so they were hollow "No signal" rings, the dominant mark on the
 *  card. The dot now also reads the ledger: a node that ran a session in the
 *  last 24 hours is "ran" (green, no pulse) whatever its heartbeat says, and
 *  a node with neither a heartbeat nor a run is "quiet": a small dim dot, not
 *  a hollow ring that reads as broken. Stale and error stay loud.
 *
 *  THE ONE TONE MODEL (2026-10-06, /v7/org SPEC §4, D5). The box computes the
 *  status (v7_showcase_feeds.node_status); this reads it together with the
 *  fields the /v7/org door adds, when they are there, first match wins:
 *    off     JD turned it off (registry_state dormant)
 *    error   the box says error
 *    active  the box says active, or a run in the last 15 min (a live pulse)
 *    stale   it missed its cadence ("Late")
 *    ran     a session in the last 24 h
 *    idle    a run (or, without a run count, any signal) in the last 7 days
 *    quiet   none of that: on demand, no run in 7 days
 *  The Showcase and /v7/org both call this, so a node reads the same word on
 *  both. Without the door fields it is the round-3 rule exactly. */
export type ShowTone = 'off' | 'active' | 'ran' | 'idle' | 'stale' | 'error' | 'quiet';

const ACTIVE_MS = 15 * 60_000;
const WEEK_MS = 7 * 24 * 3_600_000;

function within(iso: string | null | undefined, ms: number, now: number): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && now - t <= ms && now - t >= -ms;
}

const TONES: ReadonlySet<string> = new Set<ShowTone>(['off', 'active', 'ran', 'idle', 'stale', 'error', 'quiet']);

/** Every tone in one order, liveliest first (the legend, the filter). */
export const TONE_ORDER: ShowTone[] = ['active', 'ran', 'idle', 'stale', 'error', 'quiet', 'off'];

/** The tones a RUN decides (ORG-3): with the run ledger dark each of them is
 *  a guess from a heartbeat, so a dot draws "unknown" and a word says so.
 *  Error (the heartbeat's own word) and Off (the registry) need no run. */
export const RUN_TONES: ReadonlySet<ShowTone> = new Set<ShowTone>(['active', 'ran', 'idle', 'stale', 'quiet']);

/** The tones present among these nodes, in TONE_ORDER (M1: the legend names
 *  every tone a dot on the page can have, and only those). Tool servers have
 *  their own words, so they are left out. */
export function tonesIn(nodes: Iterable<Pick<ChartNode, 'status' | 'sessions' | 'tier'> & { node?: OrgNode }>, now: number = Date.now()): ShowTone[] {
  const seen = new Set<ShowTone>();
  for (const n of nodes) if (n.tier !== 'mcp') seen.add(showTone(n, now));
  return TONE_ORDER.filter((t) => seen.has(t));
}

/** Every agent node the model draws (owner, orchestrators, reports, teams). */
export function chartAgents(model: Pick<OrgChartModel, 'owner' | 'loose'>): ChartNode[] {
  const out: ChartNode[] = [];
  const walk = (n: ChartNode) => { out.push(n); n.children.forEach(walk); };
  if (model.owner) walk(model.owner);
  model.loose.forEach(walk);
  return out;
}

export function showTone(n: Pick<ChartNode, 'status' | 'sessions'> & { node?: OrgNode }, now: number = Date.now()): ShowTone {
  const d = n.node?.data;
  if (d?.registry_state === 'dormant') return 'off';
  // The box's own tone wins when the door sent one (lane org/data: "Late"
  // only on a stated cadence, so a domain without one never reads late). The
  // only thing the client adds is the live pulse: a run in the last 15 min.
  if (d?.tone && TONES.has(d.tone)) {
    if (d.tone !== 'off' && d.tone !== 'error' && within(d.last_run, ACTIVE_MS, now)) return 'active';
    return d.tone;
  }
  if (n.status === 'error') return 'error';
  if (n.status === 'active' || within(d?.last_run, ACTIVE_MS, now)) return 'active';
  if (n.status === 'stale') return 'stale';
  if ((n.sessions ?? 0) > 0) return 'ran';
  if (typeof d?.runs_7d === 'number' && d.runs_7d > 0) return 'idle';
  if (n.status !== 'idle') return 'quiet';
  // The box says idle: within twice its cadence, or parked (seen over a week
  // ago). Parked is not "this week".
  const signal = d?.last_signal ?? d?.last_heartbeat ?? null;
  if (typeof d?.runs_7d === 'number') return within(signal, WEEK_MS, now) ? 'idle' : 'quiet';
  return !signal || within(signal, WEEK_MS, now) ? 'idle' : 'quiet';
}

/** Ran in the last 24 hours (or is running now). */
export function ranToday(n: Pick<ChartNode, 'status' | 'sessions'>): boolean {
  const t = showTone(n);
  return t === 'active' || t === 'ran';
}

/** "3 of 10 ran today": members of an area (the lead and its whole team). */
export function teamActivity(area: ChartNode): { ran: number; total: number } {
  const members = [area, ...descendants(area)];
  return { ran: members.filter(ranToday).length, total: members.length };
}

/** Sessions in the last 24 hours across an area: the lead and its whole team. */
export function areaRuns(area: ChartNode): number {
  return [area, ...descendants(area)].reduce((n, m) => n + Math.max(0, m.sessions ?? 0), 0);
}

/** Busiest first: 24 h sessions across the area, then members who ran, then
 *  team size (round 4: Learning, stale with 0 of 13, led the band). */
export function byAreaActivity(a: ChartNode, b: ChartNode): number {
  return areaRuns(b) - areaRuns(a) || teamActivity(b).ran - teamActivity(a).ran
    || descendants(b).length - descendants(a).length || a.label.localeCompare(b.label);
}

/** Areas with a team (busiest first), and the leads that work alone (drawn as
 *  one compact row of chips instead of full-size empty "Lead only" tiles). */
export function splitAreas(areas: readonly ChartNode[]): { teams: ChartNode[]; solo: ChartNode[] } {
  return {
    teams: areas.filter((a) => a.children.length > 0).sort(byAreaActivity),
    solo: areas.filter((a) => a.children.length === 0).sort(byActivity),
  };
}

/** THE count for the Areas band, on every viewport (round 4: the desktop said
 *  "4 ran today", the phone "5 of 40", the full shot "4 of 40" — three sums
 *  over three different sets). Leads, team members, how many of all of them
 *  ran a session in 24 h, and how many sessions that was. */
export function areaStats(model: Pick<OrgChartModel, 'areas'>): {
  leads: number; nested: number; members: number; total: number; ran: number; runs: number;
} {
  let members = 0;
  let nested = 0;
  let ran = 0;
  let runs = 0;
  for (const a of model.areas) {
    const team = descendants(a);
    members += team.length;
    // Areas drawn inside another area's team (Credit Expert in Donna): the
    // header counts them, so the band says them (leads + nested = the header).
    nested += team.filter((d) => d.tier === 'domain').length;
    ran += teamActivity(a).ran;
    runs += areaRuns(a);
  }
  return { leads: model.areas.length, nested, members, total: model.areas.length + members, ran, runs };
}

/** The agents that report straight to the orchestrator (no team), alike ones
 *  merged, split into the busiest few that ran a session in 24 h (busiest
 *  first) and the rest (in their activity order). Round 6: the wide chart
 *  leads with this row directly under the orchestrator, wired to it, the way
 *  the phone card already did; the desktop opened on "Quiet today" tiles and
 *  the busiest agent (Researcher, 274 runs) sat below the fold of the card. */
export function splitBusiest(model: Pick<OrgChartModel, 'direct' | 'loose'>, n = 6, merge = true): { busy: ChartNode[]; rest: ChartNode[] } {
  const both = [...model.direct, ...model.loose];
  const all = merge ? mergeAlike(both) : both;
  // An agent JD switched off is never "Busiest today" (ORG-7: the Warden,
  // off since 09-11, ranked sixth on a canary's runs). It stays in the rest,
  // where its word is Off.
  const busy = all.filter((x) => (x.sessions ?? 0) > 0 && showTone(x) !== 'off')
    .sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0) || a.label.localeCompare(b.label)).slice(0, n);
  const taken = new Set(busy);
  return { busy, rest: all.filter((x) => !taken.has(x)) };
}

/** The direct reports that ran a session in 24 h, busiest first (the phone
 *  card leads with these: Researcher 274, the shared library 124, ...). The
 *  same list as the wide chart's "Busiest today" row (splitBusiest). */
export function busiestReports(model: Pick<OrgChartModel, 'direct' | 'loose'>, n = 6): ChartNode[] {
  return splitBusiest(model, n).busy;
}

/** Areas with a team split into the ones that ran in 24 h (tiles) and the
 *  quiet ones (round 6: folded into one compact chip row, so the first row of
 *  tiles is never "Quiet today"). Both keep byAreaActivity's order. */
export function splitQuietAreas(teams: readonly ChartNode[]): { busy: ChartNode[]; quiet: ChartNode[] } {
  return { busy: teams.filter((a) => areaRuns(a) > 0), quiet: teams.filter((a) => areaRuns(a) === 0) };
}

/** A row of chips split into the ones that ran today (drawn) and the quiet
 *  ones (folded into one "N quiet today" chip that opens them), so a hollow or
 *  grey dot is never the dominant mark on the card. */
export function splitQuiet(list: readonly ChartNode[]): { live: ChartNode[]; quiet: ChartNode[] } {
  const live: ChartNode[] = [];
  const quiet: ChartNode[] = [];
  for (const n of list) {
    const t = showTone(n);
    (t === 'quiet' || t === 'idle' ? quiet : live).push(n);
  }
  return { live, quiet };
}

/** "84 runs, 24 h" with no break inside "24 h", or null for none. */
export function runsText(n: number): string | null {
  if (n <= 0) return null;
  return `${n.toLocaleString('en-US')}\u00a0${n === 1 ? 'run' : 'runs'},\u00a024\u00a0h`;
}

/** An area tile's runs: the lead's AND its team's, and it says so ("1,290
 *  team runs, 24 h"; the nit: the tile summed the team while the card showed
 *  the lead alone, and neither said which). */
export function teamRunsText(n: number): string | null {
  if (n <= 0) return null;
  return `${n.toLocaleString('en-US')}\u00a0team\u00a0${n === 1 ? 'run' : 'runs'},\u00a024\u00a0h`;
}

/** A count with a thousands separator ("1,213"), the one number format. */
export const num = (n: number): string => n.toLocaleString('en-US');

// ── connectors (round 3) ─────────────────────────────────────────────────────

export interface Box {
  left: number; top: number; width: number; height: number;
  /** Where a wire meets this box (x), when not its centre: an OPEN area tile
   *  spans the whole row, and a drop at its centre hung in mid-air at the
   *  closed tile's old width (round 5, 2026-10-06). */
  anchor?: number;
}

/** The x a wire meets a box at: its anchor, else its centre. */
export const anchorX = (b: Box): number => b.anchor ?? b.left + b.width / 2;

/** The org-chart connector from a parent to its children, as one SVG path:
 *  a short trunk down from the parent that elbows left to a spine at
 *  `spineX`, the spine down to every row of children, a bus over each row
 *  with a drop into each child's top, and a tick from the spine to each of
 *  `ticks` (a row of chips or a band heading that also reports to the
 *  parent). The trunk elbows to the left margin instead of dropping straight
 *  down so it never crosses the band heading or the legend between the parent
 *  and the first row. Children in one row share a top (within 6 px). Pure, so
 *  it is tested without a layout engine; OrgChart measures the boxes. */
export function combPath(parent: Box, kids: readonly Box[], spineX: number, ticks: readonly Box[] = [], gap = 16): string {
  if (!kids.length && !ticks.length) return '';
  const px = anchorX(parent);
  const rows: Box[][] = [];
  for (const k of [...kids].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].top - k.top) <= 6) row.push(k); else rows.push([k]);
  }
  const r = (v: number) => Math.round(v) + 0.5;
  const d: string[] = [];
  const buses = rows.map((row) => row[0].top - gap / 2);
  const tickYs = ticks.map((t) => t.top + t.height / 2);
  const elbow = parent.top + parent.height + Math.min(10, gap / 2);
  const lastY = Math.max(...buses, ...tickYs);
  // Trunk: down from the parent, then left to the spine.
  d.push(`M${r(px)} ${r(parent.top + parent.height)}V${r(elbow)}H${r(spineX)}`);
  // Spine: down the left to the last bus or tick.
  d.push(`M${r(spineX)} ${r(elbow)}V${r(lastY)}`);
  rows.forEach((row, i) => {
    const y = buses[i];
    const right = Math.max(...row.map(anchorX));
    d.push(`M${r(spineX)} ${r(y)}H${r(right)}`);
    for (const k of row) d.push(`M${r(anchorX(k))} ${r(y)}V${r(k.top)}`);
  });
  ticks.forEach((t, i) => d.push(`M${r(spineX)} ${r(tickYs[i])}H${r(t.left)}`));
  return d.join('');
}


// ── /v7/org: search and filter (SPEC §6, ORG-2/3) ────────────────────────────

/** The model with only the nodes in `visible` (and any node with a visible
 *  descendant, so a match keeps its path to the root). Counts are the whole
 *  org's: the page says "Showing n of total" from its own match count. */
export function pruneModel(model: OrgChartModel, visible: ReadonlySet<string>): OrgChartModel {
  const keep = (c: ChartNode): ChartNode | null => {
    const kids = c.children.map(keep).filter((k): k is ChartNode => k !== null);
    if (!visible.has(c.id) && kids.length === 0) return null;
    return kids.length === c.children.length && kids.every((k, i) => k === c.children[i]) ? c : { ...c, children: kids };
  };
  const list = (l: readonly ChartNode[]) => l.map(keep).filter((k): k is ChartNode => k !== null);
  const orchs = list(model.orchs);
  const owner = model.owner && (visible.has(model.owner.id) || orchs.length || model.owner.children.some((c) => keep(c)))
    ? keep(model.owner) ?? { ...model.owner, children: [] } : null;
  return {
    ...model,
    owner,
    orchs,
    areas: list(model.areas),
    direct: list(model.direct),
    loose: list(model.loose),
    mcps: model.mcps.filter((m) => visible.has(m.id)),
  };
}
