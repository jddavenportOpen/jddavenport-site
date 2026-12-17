'use client';

// BusRing + BusFrame — the "Agents talking to each other" card (round 4,
// 2026-10-05 design review).
//
// BusFrame is the card's layout in both modes: the graph fills the room
// left, centred, then a ONE-LINE colour key (the red edges read as errors
// with no key) and the three busiest links in words. On a phone the graph
// used to stop at the card's width with ~20% of the card empty under it.
//
// BusRing is recruiter mode's drawing: agents on a ring (the busiest inside),
// bundled curves between them coloured by how the receiver answered, a dot
// riding the busiest links. It replaces the v6 OrgGraphCanvas in recruiter
// mode because that canvas's layout reads @/config/domains (the domain
// registry's seat words) and so copied them into the Showcase page's chunk;
// this file imports nothing from the registries. Node ids here are the
// recruiter wall's role words (recruiter-doors.cleanBus), so nothing else can
// be printed. Pure SVG: no layout engine, sized to its box in pixels so the
// labels stay 11 px on every viewport.
//
// Round 5 (2026-10-06 design review: "the bus reads as broken"):
//   - RED IS WHAT IT SAYS. The review read the red as lazy-held or batched
//     messages drawn as failures. It is not: a held message is pending and a
//     delivered batch is done, neither is red. The red rows are real
//     dead-letters (2026-10-06: 131 of 288 in 30 days), almost all from one
//     drain defect (open loop 69917554: the turn a long delivery hangs up on
//     is cancelled, the row is re-offered and dead-lettered at 3 strikes), so
//     the card shows them. What changed: an edge is red only when MOST of it
//     (more than half, DEAD_SHARE) was dropped, the word the key uses; the key
//     says "mostly dropped", not "undelivered"; and a reply time is an answer
//     (the producer stopped counting a dead-letter's stamp as a reply).
//   - THE BUSIEST LINKS NAME ROLES. A link with an anonymous end ("Agent", a
//     private seat) says nothing ("Agent -> Agent 24"): it is left out of the
//     list (it is still drawn in the graph).
//   - BOTH HUBS ARE LABELLED, whatever else has to give way.
//
// Round 6 (2026-10-06 design review 3: "~40% of the recruiter edges are red,
// with a red dot on a top-ranked link"). The red/grey/green reliability
// encoding is the OPERATOR's diagnostic: it is how the drain defect was found.
// For a recruiter it read as "the system is broken" before anything else, so
// recruiter mode (tone="volume") draws every link by how much went over it,
// on the hero's ink-to-accent ramp (thin ink for a trickle, a wide accent
// line for the busiest), with no red/grey/green key. Reliability is still
// said, once and as a number: the card's subtitle carries the delivery rate
// (showcase-model.busMeta, "288 messages in 30 days, 54% delivered"). Each hub's name sits
// on a plate of the stage's own colour, so it is never read through an edge.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BusEdge, BusGraph } from '@/lib/viz/types';
import { usePrefersReducedMotion } from '@/components/ds/motion';
import { compact } from './showcase-model';
import b from './bus.module.css';

/** An edge's class: most of it dead-lettered, answered within FAST_S (median),
 *  or slow / never answered. */
export type EdgeTone = 'fast' | 'slow' | 'dead';
export const FAST_S = 600;
/** "Mostly": more than half (it was 0.3, so a third read as "mostly"). */
export const DEAD_SHARE = 0.5;

export function edgeTone(e: Pick<BusEdge, 'count' | 'dead' | 'p50ReplyS'>): EdgeTone {
  if (e.count > 0 && e.dead / e.count > DEAD_SHARE) return 'dead';
  return e.p50ReplyS != null && e.p50ReplyS <= FAST_S ? 'fast' : 'slow';
}

/** A recruiter node id ("executive-assistant", "agent-3") as words. */
export function roleWords(id: string): string {
  const w = id.replace(/-\d+$/, '').replace(/[-_]+/g, ' ').trim();
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : id;
}

/** A label that names no role (an anonymous or private seat). */
export const isAnonymous = (label: string) => /^agent$/i.test(label.trim());

/** The busiest links, in words: "Worker -> Executive assistant, 84 messages".
 *  A link with an anonymous end is left out: "Agent -> Agent" says nothing. */
export function busiestLinks(graph: Pick<BusGraph, 'edges'>, n = 3, labelOf: (id: string) => string = roleWords): BusEdge[] {
  return [...graph.edges].filter((e) => e.from !== e.to && e.count > 0
    && !isAnonymous(labelOf(e.from)) && !isAnonymous(labelOf(e.to)))
    .sort((a, c) => c.count - a.count || a.from.localeCompare(c.from)).slice(0, n);
}

const TONE_VAR: Record<EdgeTone, string> = {
  fast: 'var(--state-ready)',
  slow: 'var(--text-3)',
  dead: 'var(--state-error)',
};

/** How the card encodes a link: reliability (the operator's red/grey/green
 *  diagnostic) or volume (recruiter mode: the hero's ink-to-accent ramp). */
export type BusEncoding = 'reliability' | 'volume';

/** A link's colour by how many messages went over it: ink for a trickle, the
 *  accent (the hero's playhead colour) for the busiest. Never red. */
export function volumeInk(count: number, max: number): string {
  const t = max > 0 ? Math.sqrt(Math.max(0, count) / max) : 0;
  return `color-mix(in oklch, var(--accent) ${Math.round(100 * Math.min(1, t))}%, var(--text-3))`;
}

/** Recruiter mode's key: one ramp, fewer to more messages. */
export function VolumeKey() {
  return (
    <p className={b.key} data-testid="bus-key" data-encoding="volume">
      <span className={b.keyItem}>
        <span className={b.keyRamp} aria-hidden />
        wider and brighter: more messages
      </span>
    </p>
  );
}

export function BusKey() {
  return (
    <p className={b.key} data-testid="bus-key">
      <span className={b.keyItem}><span className={b.keyLine} style={{ background: TONE_VAR.fast }} />answered within 10 min</span>
      <span className={b.keyItem}><span className={b.keyLine} style={{ background: TONE_VAR.slow }} />slower, or no answer</span>
      <span className={b.keyItem}><span className={b.keyLine} style={{ background: TONE_VAR.dead }} />mostly dropped by the bus</span>
    </p>
  );
}

/** The card's layout: graph (fills what is left), key, busiest links. */
export function BusFrame({ graph, labelOf, children, encoding = 'reliability' }: {
  graph: BusGraph;
  labelOf: (id: string) => string;
  children: ReactNode;
  encoding?: BusEncoding;
}) {
  const links = busiestLinks(graph, 3, labelOf);
  const maxCount = Math.max(1, ...graph.edges.map((e) => e.count));
  const dot = (e: BusEdge) => (encoding === 'volume' ? volumeInk(e.count, maxCount) : TONE_VAR[edgeTone(e)]);
  return (
    <div className={b.frame} data-testid="bus-frame" data-encoding={encoding}>
      <div className={b.stage}>{children}</div>
      {encoding === 'volume' ? <VolumeKey /> : <BusKey />}
      {links.length > 0 && (
        <ol className={b.links} aria-label="Busiest links">
          {links.map((e) => (
            <li key={`${e.from}>${e.to}`} className={b.link}>
              <span className={b.linkDot} style={{ background: dot(e) }} aria-hidden />
              <span className={b.linkText}>{labelOf(e.from)} <span aria-hidden>{'\u2192'}</span><span className="sr-only">to</span> {labelOf(e.to)}</span>
              <span className={b.linkCount}>{compact(e.count)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

interface Placed { id: string; x: number; y: number; r: number; total: number; inner: boolean }

/** Pixel layout: the INNER busiest (up to 2) near the centre, everyone else
 *  on a ring, the busy ones spread around it (a golden-ratio stride, so the
 *  next busiest never sits beside the last and their labels never pile up). */
export function ringLayout(graph: Pick<BusGraph, 'nodes'>, w: number, h: number):
  { nodes: Placed[]; cx: number; cy: number; R: number } {
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.max(20, Math.min(w, h) / 2 - 34);
  const sorted = [...graph.nodes].sort((a, c) => c.total - a.total || a.id.localeCompare(c.id));
  const max = Math.max(1, sorted[0]?.total ?? 1);
  const inner = sorted.slice(0, Math.min(2, Math.max(0, sorted.length - 3)));
  const outer = sorted.slice(inner.length);
  const rOf = (t: number) => 2.5 + 9 * Math.sqrt(t / max);
  const nodes: Placed[] = [];
  inner.forEach((n, i) => {
    const off = inner.length > 1 ? (i === 0 ? -1 : 1) * R * 0.2 : 0;
    nodes.push({ id: n.id, x: cx + off, y: cy - off * 0.35, r: rOf(n.total) + 2, total: n.total, inner: true });
  });
  const slots = new Array<boolean>(outer.length).fill(false);
  outer.forEach((n, i) => {
    let k = Math.floor((i * 0.6180339887 * outer.length) % outer.length);
    while (slots[k]) k = (k + 1) % outer.length;
    slots[k] = true;
    const a = -Math.PI / 2 + (k / Math.max(1, outer.length)) * Math.PI * 2;
    nodes.push({ id: n.id, x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R, r: rOf(n.total), total: n.total, inner: false });
  });
  return { nodes, cx, cy, R };
}

export function BusRing({ graph, labelOf = roleWords, encoding = 'volume' }: {
  graph: BusGraph; labelOf?: (id: string) => string;
  /** Recruiter mode draws volume (round 6); reliability is the operator's. */
  encoding?: BusEncoding;
}) {
  const volume = encoding === 'volume';
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const lay = useMemo(() => ringLayout(graph, size.w || 320, size.h || 320), [graph, size]);
  const at = useMemo(() => new Map(lay.nodes.map((n) => [n.id, n])), [lay]);
  const maxCount = Math.max(1, ...graph.edges.map((e) => e.count));
  // Drawn bottom to top: (reliability) the dropped links first, then the
  // delivered ones by volume, so the work that went through reads on top;
  // (volume) quietest first, so the busiest reads on top. Every link is drawn.
  const edges = graph.edges.filter((e) => e.from !== e.to && at.has(e.from) && at.has(e.to))
    .sort((a, c) => (volume ? 0 : Number(edgeTone(c) === 'dead') - Number(edgeTone(a) === 'dead')) || a.count - c.count);
  const ink = (e: BusEdge) => (volume ? volumeInk(e.count, maxCount) : TONE_VAR[edgeTone(e)]);
  const path = (e: BusEdge) => {
    const p = at.get(e.from)!;
    const q = at.get(e.to)!;
    const mx = (p.x + q.x) / 2;
    const my = (p.y + q.y) / 2;
    // Bundled toward the centre: the control point is pulled most of the way in.
    const k = 0.62;
    return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${(mx + (lay.cx - mx) * k).toFixed(1)} ${(my + (lay.cy - my) * k).toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
  };
  // Labels: the hubs first and ALWAYS (round 5: the second hub had none),
  // then the busiest nodes with a name worth printing (an anonymous "Agent"
  // says nothing), never two whose boxes overlap. Two hubs side by side: the
  // higher one's label sits above it, the lower one's below, so neither name
  // crosses the other hub.
  const labelled = new Map<string, { x: number; y: number; anchor: 'start' | 'middle' | 'end'; inside: boolean }>();
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const W = size.w || 320;
  const hubs = lay.nodes.filter((n) => n.inner);
  const hubAbove = new Set(hubs.length > 1 ? [hubs.reduce((l, n) => (n.y < l.y ? n : l)).id] : []);
  const outer = lay.nodes.filter((n) => !n.inner).sort((a, c) => c.total - a.total);
  // The hubs' discs are taken: an outer label that flips inside the ring
  // never lands on one.
  for (const h of hubs) boxes.push({ x0: h.x - h.r - 2, x1: h.x + h.r + 2, y0: h.y - h.r - 2, y1: h.y + h.r + 2 });
  for (const n of [...hubs, ...outer]) {
    if (labelled.size >= 7 + hubs.length) break;
    const text = labelOf(n.id);
    if (!n.inner && isAnonymous(text)) continue;
    const tw = text.length * 6.4;
    const dx = n.inner ? 0 : n.x - lay.cx;
    let anchor: 'start' | 'middle' | 'end' = n.inner ? 'middle' : dx > 8 ? 'start' : dx < -8 ? 'end' : 'middle';
    const ly = n.inner ? (hubAbove.has(n.id) ? n.y - n.r - 6 : n.y + n.r + 14)
      : n.y + ((n.y - lay.cy) / (Math.hypot(n.x - lay.cx, n.y - lay.cy) || 1)) * (n.r + 6) + 4;
    let lx = n.inner ? n.x : n.x + (dx / (Math.hypot(dx, n.y - lay.cy) || 1)) * (n.r + 6);
    // Never past the stage's edge: a label that would be cut goes inside the
    // ring instead (it was "Logistic" at a phone's right edge).
    let inside = n.inner;
    if (anchor === 'start' && lx + tw > W - 4) { anchor = 'end'; lx = n.x - n.r - 6; inside = true; }
    if (anchor === 'end' && lx - tw < 4) { anchor = 'start'; lx = n.x + n.r + 6; inside = true; }
    if (anchor === 'middle') lx = Math.max(4 + tw / 2, Math.min(W - 4 - tw / 2, lx));
    const x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - tw : lx - tw / 2;
    const box = { x0: x0 - 3, x1: x0 + tw + 3, y0: ly - 12, y1: ly + 3 };
    if (!n.inner && boxes.some((b2) => box.x0 < b2.x1 && box.x1 > b2.x0 && box.y0 < b2.y1 && box.y1 > b2.y0)) continue;
    boxes.push(box);
    labelled.set(n.id, { x: lx, y: ly, anchor, inside });
  }
  // A rider is a message going through: never on a link the bus mostly dropped.
  const riders = reduced ? [] : edges.filter((e) => edgeTone(e) !== 'dead').sort((a, c) => c.count - a.count).slice(0, 10);
  return (
    <div ref={ref} className={b.ring} role="img"
      aria-label={`${graph.nodes.length} agents and ${graph.edges.length} links between them, busiest in the middle`}
      data-testid="bus-ring">
      {size.w > 0 && (
        <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden>
          <circle cx={lay.cx} cy={lay.cy} r={lay.R} className={b.guide} />
          {edges.map((e, i) => (
            <path key={`${e.from}>${e.to}`} id={`bus-e-${i}`} d={path(e)} className={b.edge} data-tone={volume ? 'volume' : edgeTone(e)}
              style={{ stroke: ink(e), strokeWidth: 0.8 + 3.2 * Math.sqrt(e.count / maxCount),
                strokeOpacity: 0.28 + 0.5 * Math.sqrt(e.count / maxCount) }} />
          ))}
          {riders.map((e) => {
            const i = edges.indexOf(e);
            const dur = 2.4 + 3 * (1 - Math.sqrt(e.count / maxCount));
            // A negative begin starts each rider already on its way: a positive
            // delay parked it at the drawing's origin (a stray dot in the
            // card's corner) until it started.
            return (
              <circle key={`r-${e.from}>${e.to}`} r={2.4} className={b.rider} style={{ fill: volume ? 'var(--accent)' : TONE_VAR[edgeTone(e)] }}>
                <animateMotion dur={`${dur.toFixed(2)}s`} repeatCount="indefinite" begin={`${-Math.round((i % 7) * 37) / 100}s`}>
                  <mpath href={`#bus-e-${i}`} />
                </animateMotion>
              </circle>
            );
          })}
          {lay.nodes.map((n) => (
            <circle key={n.id} cx={n.x} cy={n.y} r={n.r} className={n.inner ? b.hub : b.node} />
          ))}
          {/* A plate of the stage's own colour under each name that sits inside
              the ring (round 6): a hub's name sat on the bundled edges and was
              read through them, and so did a ring label turned inward at the
              stage's edge. The other ring labels sit outside, where no edge runs. */}
          {lay.nodes.filter((n) => labelled.get(n.id)?.inside).map((n) => {
            const at = labelled.get(n.id)!;
            const tw = labelOf(n.id).length * (n.inner ? 7 : 6.4);
            const x0 = at.anchor === 'start' ? at.x : at.anchor === 'end' ? at.x - tw : at.x - tw / 2;
            return (
              <rect key={`p-${n.id}`} x={x0 - 5} y={at.y - (n.inner ? 14 : 13)} width={tw + 10} height={n.inner ? 19 : 17}
                rx={5} className={b.plate} data-plate />
            );
          })}
          {lay.nodes.filter((n) => labelled.has(n.id)).map((n) => {
            const at = labelled.get(n.id)!;
            return (
              <text key={`t-${n.id}`} x={at.x} y={at.y} textAnchor={at.anchor}
                className={n.inner ? `${b.label} ${b.hubLabel}` : b.label} data-hub={n.inner || undefined}>
                {labelOf(n.id)}
              </text>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export default BusRing;
