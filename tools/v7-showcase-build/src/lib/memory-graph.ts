// ═══════════════════════════════════════════════════════════════════════════
// Memory Graph — types + pure transforms for the /memory page (mnemosyne viz).
//
// Source of truth: the `memory_graph_snapshot` Supabase table, written nightly
// by ~/agent-system/scripts/memory-graph-snapshot.py from the Kùzu graph.
// The raw graph is ~2.4k nodes — a hairball if drawn whole (the exact failure
// mode competitor "memory galaxy" viz fall into). So the cockpit renders the
// GALAXY (all nodes as points, degree=size) for the wow-shot, and the GRAPH
// (top-N by degree, type-clustered) for navigation. Both are pure transforms
// of the same snapshot, computed here so they're unit-testable.
// ═══════════════════════════════════════════════════════════════════════════

export type MemEntityType =
  | 'Person' | 'Company' | 'Project' | 'Topic' | 'Course' | 'MemberGroup' | 'MemoryEpisode';

export interface MemNode {
  id: string;
  type: MemEntityType;
  label: string;
  degree: number;
}

export interface MemEdge {
  source: string;
  target: string;
  type: string;
}

export interface MemGraphSnapshot {
  generated_at: string;
  nodes: MemNode[];
  edges: MemEdge[];
  stats: {
    node_count: number;
    edge_count: number;
    by_type: Record<string, number>;
    by_rel: Record<string, number>;
  };
}

// One muted, warm-graphite-compatible hue per entity type. Person is the
// rationed amber accent (the people are the point of the CRM brain).
export const ENTITY_COLOR: Record<MemEntityType, string> = {
  Person: '#f5a623',       // amber — the accent, people are the spine
  Company: '#6fb7c2',      // muted cyan
  Project: '#9b8cf0',      // muted violet
  Topic: '#7c8aa0',        // instrument grey-blue
  Course: '#5fb98e',       // muted green
  MemberGroup: '#d98ab0',  // muted rose
  MemoryEpisode: '#d99a4e',// muted clay
};

export const ENTITY_ORDER: MemEntityType[] = [
  'Person', 'Project', 'Company', 'MemberGroup', 'Course', 'Topic', 'MemoryEpisode',
];

export function entityColor(t: string): string {
  return ENTITY_COLOR[t as MemEntityType] ?? '#7c8aa0';
}

// Deterministic 0..1 hash from a string id — used to scatter galaxy points
// reproducibly (no Math.random, so the layout is stable across renders).
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // map to [0,1)
  return ((h >>> 0) % 100000) / 100000;
}

export interface GalaxyPoint {
  id: string;
  type: MemEntityType;
  label: string;
  degree: number;
  x: number;   // normalized 0..1
  y: number;   // normalized 0..1
  r: number;   // point radius in px (degree-scaled)
}

// Lay every node out as a galaxy point using a Vogel/Fibonacci sunflower:
// uniform-density disc packing (golden-angle spiral) so points fill the whole
// field instead of collapsing onto a ring. Nodes are sorted by degree DESC
// first, so hubs get the low indices (small radius = central core) and leaves
// fan outward — giving both even density AND hubs-at-center. Pure +
// deterministic (no Math.random); point size still scales by degree.
//
// Replaces the old polar formula, whose `0.12 + (1-√degNorm)*0.80` term put the
// ~99% of degree-0 leaves at radius ≈0.46, i.e. a hard elliptical ring with a
// dead center — the single most damaging artifact in the System Map.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ≈2.39996 rad

export function toGalaxy(nodes: MemNode[]): GalaxyPoint[] {
  if (!nodes.length) return [];
  const N = nodes.length;
  // hubs first → low i → small radius → central
  const ordered = [...nodes].sort((a, b) => b.degree - a.degree);
  return ordered.map((n, i) => {
    // golden-angle spiral with a touch of deterministic hash jitter so the
    // phyllotaxis spokes read as an organic galaxy, not a sunflower diagram.
    const a = i * GOLDEN_ANGLE + (hash01(n.id) - 0.5) * 0.28;
    const jr = (hash01(n.id + '#r') - 0.5) * 0.04;
    // C = 0.5 keeps x,y inside [0,1]; sqrt() gives area-uniform density.
    const posR = Math.max(0, Math.min(0.5, 0.5 * Math.sqrt((i + 0.5) / N) + jr));
    const x = 0.5 + Math.cos(a) * posR;
    const y = 0.5 + Math.sin(a) * posR;
    const r = 1.4 + Math.sqrt(n.degree) * 1.6;
    return { id: n.id, type: n.type, label: n.label, degree: n.degree, x, y, r };
  });
}

/** How the galaxy's discs are sized on a given canvas. toGalaxy sizes a point
 *  by degree alone (1.4 + 1.6 * sqrt(degree)), which is right on /memory's
 *  wide canvas but not on a phone: a hub of degree 2,000 is a 73 px disc, and
 *  1,500 of them on a 340 x 300 card painted one solid blob (operator mode on
 *  an iPhone, 2026-10-05). So the radius is capped relative to the canvas and
 *  every disc shrinks until all of them together cover at most `coverage` of
 *  the canvas area (0.35: the recruiter galaxy, which reads well on a phone,
 *  sits near it unscaled). On a canvas where they already fit, nothing changes. */
export function galaxyRadii(
  points: readonly { r: number }[],
  w: number,
  h: number,
  coverage = 0.35,
): { cap: number; scale: number; min: number } {
  const side = Math.max(1, Math.min(w, h));
  const cap = Math.max(3, side * 0.04);
  let area = 0;
  for (const p of points) {
    const r = Math.min(p.r, cap);
    area += Math.PI * r * r;
  }
  const room = coverage * Math.max(1, w) * Math.max(1, h);
  const scale = area > room ? Math.sqrt(room / area) : 1;
  return { cap, scale, min: 0.7 };
}

/** One point's drawn radius under galaxyRadii. */
export function drawnRadius(r: number, g: { cap: number; scale: number; min: number }): number {
  return Math.max(g.min, Math.min(r, g.cap) * g.scale);
}

// Pick the top-N nodes by degree (the navigable constellation) plus every edge
// among them. Optionally restrict to a set of entity types.
export function topByDegree(
  snap: MemGraphSnapshot,
  limit = 120,
  types?: Set<string>,
): { nodes: MemNode[]; edges: MemEdge[] } {
  const pool = types && types.size
    ? snap.nodes.filter((n) => types.has(n.type))
    : snap.nodes;
  const nodes = [...pool].sort((a, b) => b.degree - a.degree).slice(0, limit);
  const keep = new Set(nodes.map((n) => n.id));
  const edges = snap.edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  return { nodes, edges };
}

// The ego-graph around one node: the node, its 1-hop neighbors, and the edges
// between them. This is the "search lights up the subgraph" interaction.
export function egoGraph(
  snap: MemGraphSnapshot,
  centerId: string,
): { nodes: MemNode[]; edges: MemEdge[] } {
  const neighborIds = new Set<string>([centerId]);
  for (const e of snap.edges) {
    if (e.source === centerId) neighborIds.add(e.target);
    if (e.target === centerId) neighborIds.add(e.source);
  }
  const nodes = snap.nodes.filter((n) => neighborIds.has(n.id));
  const edges = snap.edges.filter(
    (e) => neighborIds.has(e.source) && neighborIds.has(e.target),
  );
  return { nodes, edges };
}

// Type-centroid cluster layout for the React Flow constellation (R10).
// The old version laid every type on a concentric RING sharing one center, so
// most edges (hub→leaf) crossed the middle → a "sunburst" with no readable
// grouping. Now each entity type gets its own CENTROID on a ring, and its nodes
// are packed around that centroid with a Fibonacci sunflower (hubs near the
// centroid, leaves outward). Result: visually-separated type communities you
// can actually read, with intra-cluster edges short. Deterministic.
const CLUSTER_RING = 980;   // distance of each type centroid from the origin
const CLUSTER_R = 360;      // max packing radius within a single type cluster

export function clusterLayout(nodes: MemNode[]): Record<string, { x: number; y: number }> {
  const byType = new Map<string, MemNode[]>();
  for (const n of nodes) {
    const arr = byType.get(n.type) ?? [];
    arr.push(n);
    byType.set(n.type, arr);
  }
  const pos: Record<string, { x: number; y: number }> = {};
  const usedTypes = ENTITY_ORDER.filter((t) => byType.has(t));
  const T = usedTypes.length;
  usedTypes.forEach((t, ti) => {
    // centroid for this type, evenly spaced on a ring (single type → centered)
    const ca = (ti / Math.max(1, T)) * Math.PI * 2 - Math.PI / 2;
    const cx = T <= 1 ? 0 : Math.cos(ca) * CLUSTER_RING;
    const cy = T <= 1 ? 0 : Math.sin(ca) * CLUSTER_RING;
    const arr = (byType.get(t) ?? []).sort((a, b) => b.degree - a.degree);
    const n = arr.length;
    arr.forEach((node, i) => {
      const a = i * GOLDEN_ANGLE;
      const rr = Math.sqrt((i + 0.5) / Math.max(1, n)) * CLUSTER_R;
      pos[node.id] = { x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr };
    });
  });
  return pos;
}
