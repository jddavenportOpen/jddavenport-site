// ═══════════════════════════════════════════════════════════════════════════
// hero-tree.ts — the agent tree that GROWS beside the Showcase replay (JD
// 2026-10-06: "agent tree is not spawning with the showcase"). Pure; HeroTree
// draws it.
//
// Before: the first screen was all replay, and the tree was a static org
// chart card starting at y = 1006 on a 900 px desktop. Now a radial picture of
// the same org sits beside the replay (under it on a phone) and
//
//   1. GROWS on load, in order: the owner, the orchestrator, the areas, then
//      the agents (each area's team after its lead), sweeping round the hub
//      (spawnOrder / bornAt);
//   2. LIGHTS IN SYNC WITH THE REPLAY: a session the stage shows starting
//      lights its agent's node in that lane's colour, then it fades; the line
//      up to the orchestrator glows with it. Both read the replay's clock (the
//      compressed position, heatAt), never a second clock.
//
// The mapping from a replayed session to a tree node (treeKeyIndex):
//   operator   the session's agent key is the registry slug, and the tree's
//              node id is "agent-<slug>" (bus-style keys "worker:<slug>" and
//              paths "<dir>/<slug>" are tried as the stage does).
//   recruiter  NO slugs: the recruiter doors re-mint every id (a1, n1), so
//              the only shared word is the generic ROLE label both doors emit
//              ("Researcher", "Architect"). A label maps only when exactly one
//              node in the tree carries it; "Agent" and a word many nodes share
//              ("Specialist") light nothing rather than a guess.
//
// Recruiter mode is drawn from cleanTree's output only: generic labels, the
// personal areas as ONE unnamed node with a count.
// ═══════════════════════════════════════════════════════════════════════════

import type { NodeTier, OrgApiResponse } from '@/types/org';
import { buildOrgChart, descendants, type ChartNode } from '@/components/v7/org/org-chart';
import type { Stage } from './hero-stage';

/** The recruiter stand-in for the personal areas (OrgChart.PERSONAL_LABEL). */
export const PERSONAL_LABEL = 'Personal areas';
/** The anonymous role word: never mapped to a node. */
export const ANON_ROLE = 'Agent';

export type TreeKind = 'owner' | 'orch' | 'area' | 'agent' | 'personal';

export interface TreeNode {
  id: string;
  label: string;
  kind: TreeKind;
  tier: NodeTier | 'personal';
  /** 0 owner, 1 orchestrator, 2 an area or a direct report, 3+ a team member. */
  depth: number;
  /** Index of the parent in `nodes` (always lower than this node's), -1 for the root. */
  parent: number;
  /** Position in unit space: the orchestrator at (0, 0), the outer ring at radius 1. */
  x: number;
  y: number;
  /** Sessions in the last 24 hours, when the feed says. */
  sessions: number;
  /** Agents this node stands for (the personal tile's count, else 1). */
  count: number;
  /** When it grows in, ms after the tree starts growing. */
  born: number;
}

export interface HeroTree {
  /** In spawn order: every parent before its children. */
  nodes: TreeNode[];
  /** Node indexes to print a label beside, in priority order: the owner, the
   *  orchestrator, then the first ring busiest first (every busy one, so a
   *  crowded stage can label the next busiest where the busiest has no room),
   *  then the personal tile. */
  labelled: number[];
  /** How many of the first ring (not counting the personal tile) get a label. */
  ringLabels: number;
  counts: { agents: number; areas: number };
  /** ms until the last node has grown in. */
  growMs: number;
}

/** Ring radii (unit space). */
export const R_AREA = 0.42;
export const R_DIRECT = 0.6;
export const R_TEAM = 0.82;
export const R_DEEP = 0.98;
/** The wedge at the top kept for the owner (radians each side of straight up). */
export const TOP_GAP = 0.42;
/** Growth timing (ms): owner, orchestrator, then the areas' sweep, then the agents' sweep. */
export const BORN_ORCH = 220;
export const BORN_AREAS = 460;
export const SWEEP_AREAS = 480;
export const BORN_AGENTS = BORN_AREAS + SWEEP_AREAS + 60;
export const SWEEP_AGENTS = 800;
export const DEPTH_LAG = 140;
/** How long one node takes to grow in (ms). */
export const GROW_MS = 380;
/** How long a lit node takes to fade, in seconds of replay playback. */
export const DECAY_S = 0.9;

const angleAt = (frac: number) => TOP_GAP + frac * (2 * Math.PI - 2 * TOP_GAP);
/** Unit-space point at angle `a` (0 = straight up, clockwise) and radius `r`. */
const polar = (a: number, r: number) => ({ x: Math.sin(a) * r, y: -Math.cos(a) * r });

/** Spread `small` evenly between the entries of `big` (areas with the direct
 *  reports between them, so neither bunches on one side of the hub). */
export function interleave<T>(big: readonly T[], small: readonly T[]): T[] {
  if (!big.length) return [...small];
  const out: T[] = [];
  let used = 0;
  big.forEach((b, i) => {
    out.push(b);
    const upto = Math.round(((i + 1) * small.length) / big.length);
    while (used < upto) out.push(small[used++]);
  });
  while (used < small.length) out.push(small[used++]);
  return out;
}

/** The tree for one org (the operator feed, or cleanTree's output). `hidden`
 *  is the recruiter door's count of agents left out (one unnamed node). */
export function buildHeroTree(org: OrgApiResponse, opts: { hidden?: number; labels?: number } = {}): HeroTree {
  const model = buildOrgChart(org);
  const hidden = Math.max(0, Math.floor(opts.hidden ?? 0));
  const nodes: TreeNode[] = [];
  const push = (n: Omit<TreeNode, 'born'>) => { nodes.push({ ...n, born: 0 }); return nodes.length - 1; };
  const sess = (c: ChartNode) => Math.max(0, c.sessions ?? 0);

  const ownerIdx = model.owner
    ? push({ id: model.owner.id, label: model.owner.label, kind: 'owner', tier: model.owner.tier, depth: 0, parent: -1,
      ...polar(0, R_AREA), sessions: sess(model.owner), count: 1 })
    : -1;
  const hub = model.orchs[0] ?? null;
  const hubIdx = hub
    ? push({ id: hub.id, label: hub.label, kind: 'orch', tier: hub.tier, depth: 1, parent: ownerIdx, x: 0, y: 0,
      sessions: sess(hub), count: 1 })
    : ownerIdx;
  // Further orchestrators (rare) join the first ring as areas would.
  type Slot = { c: ChartNode | null; weight: number; personal?: boolean };
  const firstRing: Slot[] = [];
  const areas: Slot[] = [...model.orchs.slice(1), ...model.areas].map((c) => ({ c, weight: Math.max(1, descendants(c).length) }));
  if (hidden > 0) areas.push({ c: null, weight: Math.min(6, hidden), personal: true });
  const direct: Slot[] = [...model.direct, ...model.loose].map((c) => ({ c, weight: 1 }));
  firstRing.push(...interleave(areas, direct));

  const total = firstRing.reduce((n, e) => n + e.weight, 0) || 1;
  let acc = 0;
  const sectors: { lo: number; hi: number }[] = [];
  for (const e of firstRing) { sectors.push({ lo: acc / total, hi: (acc + e.weight) / total }); acc += e.weight; }

  // Ring 1, in angle order (the sweep), then each team in its own sector.
  const ringIdx: number[] = [];
  firstRing.forEach((e, i) => {
    const mid = angleAt((sectors[i].lo + sectors[i].hi) / 2);
    if (e.personal) {
      ringIdx.push(push({ id: 'personal', label: PERSONAL_LABEL, kind: 'personal', tier: 'personal', depth: 2,
        parent: hubIdx, ...polar(mid, R_AREA), sessions: 0, count: hidden }));
      return;
    }
    const c = e.c!;
    const isArea = c.children.length > 0 || c.tier === 'domain' || c.tier === 'orch';
    ringIdx.push(push({ id: c.id, label: c.label, kind: isArea ? 'area' : 'agent', tier: c.tier, depth: 2,
      parent: hubIdx, ...polar(mid, isArea ? R_AREA : R_DIRECT), sessions: sess(c), count: 1 }));
  });
  firstRing.forEach((e, i) => {
    if (!e.c || !e.c.children.length) return;
    const { lo, hi } = sectors[i];
    const place = (kids: ChartNode[], parent: number, depth: number, a0: number, a1: number) => {
      const n = kids.length;
      kids.forEach((k, j) => {
        const f = a0 + ((j + 0.5) / n) * (a1 - a0);
        const r = depth >= 4 ? R_DEEP : R_TEAM + (n > 4 && j % 2 ? 0.07 : 0);
        const idx = push({ id: k.id, label: k.label, kind: 'agent', tier: k.tier, depth, parent, ...polar(angleAt(f), r),
          sessions: sess(k), count: 1 });
        if (k.children.length) {
          const w = (a1 - a0) / n;
          place(k.children, idx, depth + 1, f - w / 2, f + w / 2);
        }
      });
    };
    place(e.c.children, ringIdx[i], 3, lo, hi);
  });

  bornAt(nodes);
  const labels = Math.max(0, opts.labels ?? 5);
  const ring = nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.depth === 2 && n.kind !== 'personal');
  const busiest = ring.filter(({ n }) => n.sessions > 0).sort((a, b) => b.n.sessions - a.n.sessions).map(({ i }) => i);
  const labelled = [ownerIdx, hubIdx === ownerIdx ? -1 : hubIdx, ...busiest,
    ...nodes.map((n, i) => (n.kind === 'personal' ? i : -1))].filter((i) => i >= 0);
  const agents = nodes.filter((n) => n.kind !== 'owner' && n.kind !== 'personal').length + hidden;
  return {
    nodes,
    labelled: [...new Set(labelled)],
    ringLabels: labels,
    counts: { agents, areas: nodes.filter((n) => n.kind === 'area' || n.kind === 'personal').length },
    growMs: nodes.reduce((m, n) => Math.max(m, n.born), 0) + GROW_MS,
  };
}

/** The growth schedule, written onto `nodes`: owner, orchestrator, the areas
 *  sweeping round the hub, then the agents sweeping round (each at least a
 *  beat after its parent). */
export function bornAt(nodes: TreeNode[]): void {
  const frac = (n: TreeNode) => {
    const a = Math.atan2(n.x, -n.y); // 0 = up, clockwise
    const t = (a < 0 ? a + 2 * Math.PI : a) - TOP_GAP;
    return Math.max(0, Math.min(1, t / (2 * Math.PI - 2 * TOP_GAP)));
  };
  nodes.forEach((n) => {
    let t: number;
    if (n.kind === 'owner') t = 0;
    else if (n.kind === 'orch') t = BORN_ORCH;
    else if (n.depth === 2 && (n.kind === 'area' || n.kind === 'personal')) t = BORN_AREAS + frac(n) * SWEEP_AREAS;
    else t = BORN_AGENTS + frac(n) * SWEEP_AGENTS + Math.max(0, n.depth - 3) * DEPTH_LAG;
    if (n.parent >= 0) t = Math.max(t, nodes[n.parent].born + DEPTH_LAG);
    n.born = Math.round(t);
  });
}

/** Grown-in fraction of a node `ms` after growth started (0..1, eased). */
export function grownAt(n: Pick<TreeNode, 'born'>, ms: number): number {
  const p = Math.max(0, Math.min(1, (ms - n.born) / GROW_MS));
  return 1 - (1 - p) ** 3;
}

/** The spawn order as the kinds it passes through (for tests and QA). */
export function spawnPhases(tree: Pick<HeroTree, 'nodes'>): TreeKind[] {
  const order = tree.nodes.map((n, i) => ({ n, i })).sort((a, b) => a.n.born - b.n.born || a.i - b.i);
  const out: TreeKind[] = [];
  for (const { n } of order) {
    const k: TreeKind = n.kind === 'personal' ? 'area' : n.kind === 'agent' && n.depth === 2 ? 'agent' : n.kind;
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

// ── replay -> tree ──────────────────────────────────────────────────────────

/** The replay's agent keys -> tree node indexes. `lanes` are the replay's run
 *  lanes (agent key + label); see the header for the two modes. */
export function treeKeyIndex(tree: Pick<HeroTree, 'nodes'>, lanes: readonly { agent: string; label: string; kind?: string }[],
  recruiter: boolean): Map<string, number> {
  const out = new Map<string, number>();
  const nodes = tree.nodes;
  if (recruiter) {
    const byLabel = new Map<string, number[]>();
    nodes.forEach((n, i) => {
      if (n.kind === 'personal' || n.kind === 'owner') return;
      (byLabel.get(n.label) ?? byLabel.set(n.label, []).get(n.label)!).push(i);
    });
    for (const l of lanes) {
      if (l.kind && l.kind !== 'run') continue;
      const hit = byLabel.get(l.label);
      if (l.label !== ANON_ROLE && hit && hit.length === 1) out.set(l.agent, hit[0]);
    }
    return out;
  }
  const byKey = new Map<string, number>();
  nodes.forEach((n, i) => {
    if (n.kind === 'personal') return;
    byKey.set(n.id, i);
    const bare = n.id.replace(/^agent[-:]/, '');
    if (!byKey.has(bare)) byKey.set(bare, i);
  });
  const find = (k: string) => {
    const afterColon = k.slice(k.lastIndexOf(':') + 1);
    const afterSlash = afterColon.slice(afterColon.lastIndexOf('/') + 1);
    for (const c of [k, `agent-${k}`, afterColon, `agent-${afterColon}`, afterSlash, `agent-${afterSlash}`]) {
      if (byKey.has(c)) return byKey.get(c)!;
    }
    return null;
  };
  for (const l of lanes) {
    if (l.kind && l.kind !== 'run') continue;
    if (out.has(l.agent)) continue;
    const i = find(l.agent);
    if (i != null) out.set(l.agent, i);
  }
  return out;
}

export interface TreeActivity {
  /** Per node: compressed start positions of its sessions, sorted. */
  starts: number[][];
  /** Per node: the stage lane most of its sessions sit on (its colour), -1 for none. */
  lane: number[];
  /** Sessions on the stage that light a node, of all sessions. */
  mapped: number;
  total: number;
}

/** Which node each of the stage's sessions lights, by the replay's own pills. */
export function treeActivity(stage: Pick<Stage, 'pills'>, keyToNode: ReadonlyMap<string, number>, count: number): TreeActivity {
  const starts: number[][] = Array.from({ length: count }, () => []);
  const laneVotes: Map<number, number>[] = Array.from({ length: count }, () => new Map());
  let mapped = 0;
  for (const p of stage.pills) {
    const i = keyToNode.get(p.agent);
    if (i == null || i < 0 || i >= count) continue;
    starts[i].push(p.x0);
    laneVotes[i].set(p.lane, (laneVotes[i].get(p.lane) ?? 0) + 1);
    mapped += 1;
  }
  for (const s of starts) s.sort((a, b) => a - b);
  const lane = laneVotes.map((v) => {
    let best = -1;
    let n = 0;
    for (const [l, c] of v) if (c > n || (c === n && l < best)) { best = l; n = c; }
    return best;
  });
  return { starts, lane, mapped, total: stage.pills.length };
}

/** Index of the last start at or before `x` (-1 for none). */
function lastAtOrBefore(starts: readonly number[], x: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= x) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** How lit a node is with the playhead at `x`: 1 the instant a session of it
 *  starts, fading to 0 over `decayU` compressed units. Only sessions at or
 *  after `from` count (the replay's loop start, so a wrap starts dark). */
export function heatAt(starts: readonly number[], x: number, decayU: number, from = -Infinity): number {
  const i = lastAtOrBefore(starts, x);
  if (i < 0 || starts[i] < from) return 0;
  const age = x - starts[i];
  if (decayU <= 0) return age === 0 ? 1 : 0;
  return Math.max(0, 1 - age / decayU);
}

/** Sessions of a node started in [from, x] (the reduced-motion highlight: ran so far). */
export function startsBetween(starts: readonly number[], from: number, x: number): number {
  const hi = lastAtOrBefore(starts, x);
  if (hi < 0) return 0;
  const lo = lastAtOrBefore(starts, from - 1e-9);
  return Math.max(0, hi - lo);
}

/** Heat carried up the tree: a parent glows at `carry` of its hottest child,
 *  so the line from the orchestrator to a running agent lights with it.
 *  Writes into `heat` (children after parents in `nodes`). */
export function carryHeat(nodes: readonly Pick<TreeNode, 'parent'>[], heat: Float64Array, carry = 0.55,
  tone?: Int16Array): void {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const p = nodes[i].parent;
    if (p >= 0 && heat[i] * carry > heat[p]) {
      heat[p] = heat[i] * carry;
      // The parent glows in the colour of the child that lit it.
      if (tone) tone[p] = tone[i];
    }
  }
}

// ── layout and labels (pure; HeroTree paints what these return) ─────────────

/** Node radius (px at R = 200) by kind. */
export const NODE_R = { owner: 7, orch: 9, area: 5.5, personal: 6.5, agent: 3 } as const;
/** Room kept round the rings for labels (px). */
export const TREE_PAD = 26;
/** The smallest text Warm Graphite allows (the 11 px eyebrow): a tree label
 *  is never drawn under it. A stage too small for its labels drops some of
 *  them (placeLabels), it never shrinks them. */
export const LABEL_MIN_PX = 11;
/** A label plate's height (px): the 11-12 px line with a little air. */
export const LABEL_PLATE_H = 18;
/** Room kept round a node's disc that no label plate may cover (px). */
export const DISC_PAD = 2;
/** The furthest a label's plate may sit from its own node's edge (px). */
export const MAX_LABEL_GAP = 14;

/** The label font size (CSS px) at stage scale `k`, never under LABEL_MIN_PX. */
export function labelPx(k: number): number {
  return Math.max(LABEL_MIN_PX, Math.round(11 * Math.min(1.1, k)));
}

export interface TreeLayout {
  /** Stage scale (1 at a 200 px ring). */
  k: number;
  px: Float64Array;
  py: Float64Array;
  /** Disc radius per node (px). */
  pr: Float64Array;
  /** The accent ring drawn round the owner and the orchestrator, beyond the disc (px). */
  ring: number;
}

/** Where every node sits on a `w` x `h` stage: an ellipse that fills a tall
 *  column (the desktop's right column is half again as tall as it is wide),
 *  a circle in a square. */
export function layoutTree(nodes: readonly Pick<TreeNode, 'x' | 'y' | 'kind' | 'sessions'>[], w: number, h: number): TreeLayout {
  let Rx = Math.max(40, Math.min(w / 2, h / 2) - TREE_PAD);
  const Ry = Math.max(40, Math.min(h / 2 - TREE_PAD, Rx * 1.35));
  Rx = Math.max(Rx, Math.min(w / 2 - TREE_PAD, Ry * 1.1));
  const cx = w / 2;
  const cy = h / 2 + Ry * 0.04;
  const k = Math.max(0.7, Math.min(1.3, Math.min(Rx, Ry) / 200));
  const N = nodes.length;
  const px = new Float64Array(N);
  const py = new Float64Array(N);
  const pr = new Float64Array(N);
  nodes.forEach((n, i) => {
    px[i] = cx + n.x * Rx;
    py[i] = cy + n.y * Ry;
    const base = NODE_R[n.kind];
    pr[i] = (n.kind === 'agent' && n.sessions > 0 ? base + 0.6 : base) * k;
  });
  return { k, px, py, pr, ring: 3.5 * k };
}

/** [left, top, width, height] */
export type Rect = [number, number, number, number];
/** Two rects share area (touching edges do not). */
export const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

export interface PlacedLabel {
  /** The node it names. */
  i: number;
  text: string;
  /** Where the text starts (left, vertical middle). */
  x: number;
  y: number;
  /** The plate behind it. */
  rect: Rect;
}

/** The text a node's label prints. */
export const labelText = (n: Pick<TreeNode, 'kind' | 'label' | 'count'>): string =>
  (n.kind === 'personal' ? `${n.label} · ${n.count}` : n.label);

/** A disc (a node, with the room kept round it): centre and radius. */
export interface Disc { i: number; x: number; y: number; r: number }
/** A rect covers part of a disc (touching does not count). */
export const rectHitsDisc = (a: Rect, d: Pick<Disc, 'x' | 'y' | 'r'>): boolean => {
  const dx = Math.max(a[0] - d.x, 0, d.x - (a[0] + a[2]));
  const dy = Math.max(a[1] - d.y, 0, d.y - (a[1] + a[3]));
  return dx * dx + dy * dy < d.r * d.r;
};

/** Every drawn node's disc as a label must leave it: the disc, the accent
 *  ring round the owner and the orchestrator, and DISC_PAD round that. */
export function nodeDiscs(nodes: readonly Pick<TreeNode, 'kind'>[], layout: Pick<TreeLayout, 'px' | 'py' | 'pr' | 'ring'>,
  drawn: (i: number) => boolean = () => true): Disc[] {
  const out: Disc[] = [];
  nodes.forEach((n, i) => {
    if (!drawn(i)) return;
    const r = layout.pr[i] + (n.kind === 'owner' || n.kind === 'orch' ? layout.ring : 0) + DISC_PAD;
    out.push({ i, x: layout.px[i], y: layout.py[i], r });
  });
  return out;
}

/** Where each of `labelled` is printed, or left out. A label tries outward
 *  first, then the other side, then below, then above (the orchestrator:
 *  below, above, right, left); on a crowded stage, then the clear spot
 *  nearest its own node (no further off its edge than MAX_LABEL_GAP, twice
 *  that for the owner and the orchestrator, whose labels sit centred on the
 *  tree's axis). A spot is taken only when its plate covers NO other node's
 *  disc (nodeDiscs), no plate already placed, and stays on the stage; a label
 *  with no such spot is left out. So a plate never cuts a neighbour into a
 *  half-moon, and a crowded stage thins its labels rather than shrinking them.
 *
 *  `drawn(i)`: node i is on the canvas (an obstacle); `ready(i)`: it has grown
 *  enough to carry its label. `measure` is the text width at the label font. */
export function placeLabels(opts: {
  nodes: readonly Pick<TreeNode, 'kind' | 'label' | 'count' | 'x'>[];
  labelled: readonly number[];
  layout: Pick<TreeLayout, 'px' | 'py' | 'pr' | 'ring'>;
  w: number;
  h: number;
  measure: (text: string) => number;
  drawn?: (i: number) => boolean;
  ready?: (i: number) => boolean;
  /** At most this many first-ring labels (the personal tile aside); the rest of `labelled` are spares. */
  ringMax?: number;
}): PlacedLabel[] {
  const { nodes, labelled, layout, w, h, measure } = opts;
  const ringMax = opts.ringMax ?? Infinity;
  let ringPlaced = 0;
  const { px, py, pr, ring } = layout;
  const drawn = opts.drawn ?? (() => true);
  const ready = opts.ready ?? drawn;
  const half = LABEL_PLATE_H / 2;
  const discs = nodeDiscs(nodes, layout, drawn);
  const out: PlacedLabel[] = [];
  for (const i of labelled) {
    const n = nodes[i];
    if (!n || !ready(i)) continue;
    const head = n.kind === 'owner' || n.kind === 'orch';
    const ringLabel = !head && n.kind !== 'personal';
    if (ringLabel && ringPlaced >= ringMax) continue;
    const text = labelText(n);
    const tw = measure(text);
    const self = { x: px[i], y: py[i], r: pr[i] + (head ? ring : 0) + 1 };
    // The plate reaches 3 px past the text each side: keep it on the stage.
    const clampX = (v: number) => Math.max(3, Math.min(w - tw - 3, v));
    const plateAt = (x: number, y: number): Rect => [x - 3, y - half, tw + 6, LABEL_PLATE_H];
    const clear = (rect: Rect) => rect[1] >= 0 && rect[1] + rect[3] <= h && !rectHitsDisc(rect, self)
      && !out.some((p) => rectsOverlap(rect, p.rect)) && !discs.some((d) => d.i !== i && rectHitsDisc(rect, d));
    const edge = pr[i] + (head ? ring : 0);
    const rightX = clampX(px[i] + edge + 5);
    const leftX = clampX(px[i] - edge - 5 - tw);
    const gap = (head ? ring : 0) + half + 1;
    const [outX, inX] = n.x >= -0.05 ? [rightX, leftX] : [leftX, rightX];
    const midX = clampX(px[i] - tw / 2);
    const below: [number, number] = [midX, py[i] + pr[i] + gap];
    const above: [number, number] = [midX, py[i] - pr[i] - gap];
    const near: [number, number][] = n.kind === 'orch'
      ? [below, above, [rightX, py[i]], [leftX, py[i]]]
      : [[outX, py[i]], [inX, py[i]], below, above];
    let spot = near.find(([x, y]) => clear(plateAt(x, y))) ?? null;
    if (!spot) {
      // A crowded stage: the clear spot nearest the node.
      const maxGap = MAX_LABEL_GAP * (head ? 2 : 1);
      const reach = self.r + maxGap + half;
      let best = Infinity;
      for (let dy = -reach; dy <= reach; dy += 2) {
        for (let x = px[i] - self.r - maxGap - tw; x <= px[i] + self.r + maxGap; x += 3) {
          const cx = clampX(x);
          const rect = plateAt(cx, py[i] + dy);
          const ex = Math.max(rect[0] - px[i], 0, px[i] - rect[0] - rect[2]);
          const ey = Math.max(rect[1] - py[i], 0, py[i] - rect[1] - rect[3]);
          const d = Math.hypot(ex, ey) - pr[i];
          if (d > maxGap || d >= best || !clear(rect)) continue;
          best = d;
          spot = [cx, py[i] + dy];
        }
      }
    }
    if (!spot) continue;
    out.push({ i, text, x: spot[0], y: spot[1], rect: plateAt(spot[0], spot[1]) });
    if (ringLabel) ringPlaced += 1;
  }
  return out;
}

/** A value's CONTENT as a string (a Map or a Set as its entries), so a memo can
 *  keep the object it already has when a poll hands back an equal one.
 *
 *  Why (2026-10-06): the bridge stamps every feed answer with a fresh
 *  `served_at`, so SWR stores a new envelope on every poll and every focus,
 *  and a memo on object identity rebuilt the hero tree (and the stage) each
 *  time: the tree was wiped and grown again every 60 s and on every return to
 *  the tab, and the replay jumped back to its opening frame. */
export function contentKey(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v instanceof Map) return { $map: [...v.entries()] };
    if (v instanceof Set) return { $set: [...v.values()] };
    return v;
  }) ?? '';
}
