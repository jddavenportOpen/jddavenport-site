'use client';

// MemoryGalaxy — the "memory galaxy" hero view. Renders every snapshot node as
// a glowing point on a dark field (degree = size, entity type = hue, hubs pulled
// toward the core). Canvas-based so 2.4k points stay smooth. Hover for a label,
// click to select. This is the competitor "Memory Galaxy" idiom, over JD's real
// mnemosyne graph instead of a screensaver.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  toGalaxy, entityColor, galaxyRadii, drawnRadius, type MemNode, type MemEdge, type GalaxyPoint, type MemEntityType,
} from '@/lib/memory-graph';

interface Props {
  nodes: MemNode[];
  edges: MemEdge[];
  activeTypes: Set<string>;
  query: string;
  onSelect: (node: MemNode | null) => void;
  selectedId: string | null;
  /** No hover label, no click: the picture only (the Showcase recruiter
   *  galaxy, whose points carry neutral kinds and no labels). */
  noHover?: boolean;
  /** Colour per point kind; default is the entity palette. */
  colorOf?: (type: string) => string;
}

/** The twinkle is a slow wobble: 30 redraws a second carry it, and halve the
 *  cost of a 1,500-point glow on a phone or an iPad. */
const FRAME_MS = 1000 / 30;

export default function MemoryGalaxy({ nodes, edges, activeTypes, query, onSelect, selectedId, noHover, colorOf }: Props) {
  const colour = colorOf ?? entityColor;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ p: GalaxyPoint; sx: number; sy: number } | null>(null);
  const ptsRef = useRef<GalaxyPoint[]>([]);
  const hoverIdRef = useRef<string | null>(null);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const points = useMemo(() => toGalaxy(nodes), [nodes]);
  ptsRef.current = points;

  // R5: the galaxy drew only dots — no relational structure despite ~2.6k edges.
  // pointById = id→placed point; adj = id→neighbor-id set (for focus highlight).
  const pointById = useMemo(() => new Map(points.map((p) => [p.id, p])), [points]);
  const adj = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const e of edges) {
      (m.get(e.source) ?? m.set(e.source, new Set()).get(e.source)!).add(e.target);
      (m.get(e.target) ?? m.set(e.target, new Set()).get(e.target)!).add(e.source);
    }
    return m;
  }, [edges]);

  const q = query.trim().toLowerCase();

  // draw loop — gentle twinkle via a time-based alpha wobble
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let t0: number | null = null;
    let lastDraw = -Infinity;
    // Off screen or in a hidden tab: keep the loop, skip the drawing.
    const visible = { current: true };
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { visible.current = e.isIntersecting; }, { threshold: 0 })
      : null;
    io?.observe(wrap);
    // The wiring underlay only changes with the size or the filter: drawn once
    // into its own layer, then copied each frame.
    const wires = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const wctx = wires?.getContext('2d') ?? null;
    let wiresKey = '';

    // A resize clears the canvas. Off screen the loop skips drawing, so a
    // canvas resized (or first sized) while off screen stayed a black box
    // until scrolled into view (the Showcase's full-page view, 2026-10-05):
    // one frame is always drawn after a resize, visible or not.
    let needsFrame = true;
    const resize = () => {
      needsFrame = true;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    // Disc sizes for THIS canvas (galaxyRadii): recomputed only when it resizes.
    let sized = { w: -1, h: -1, g: galaxyRadii(points, 1, 1) };
    const render = (ts: number) => {
      raf = requestAnimationFrame(render);
      if (!needsFrame && (!visible.current || document.hidden || ts - lastDraw < FRAME_MS - 1)) return;
      needsFrame = false;
      lastDraw = ts;
      if (t0 === null) t0 = ts;
      const elapsed = (ts - t0) / 1000;
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (sized.w !== w || sized.h !== h) sized = { w, h, g: galaxyRadii(points, w, h) };
      ctx.clearRect(0, 0, w, h);

      // faint core glow
      const cx = w / 2, cy = h / 2;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * 0.55);
      grad.addColorStop(0, 'rgba(245,166,35,0.05)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // R5 — faint wiring underlay. One batched stroke for all visible edges
      // (single beginPath → sub-millisecond for ~2.6k segments).
      const focusId = selectedId ?? hoverIdRef.current;
      const neigh = focusId ? adj.get(focusId) : null;
      const dpr = canvas.width / Math.max(1, w);
      const key = `${w}x${h}@${dpr}`;
      if (wires && wctx && key !== wiresKey) {
        wiresKey = key;
        wires.width = canvas.width;
        wires.height = canvas.height;
        wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        wctx.lineWidth = 0.5;
        wctx.strokeStyle = 'rgba(255,255,255,0.035)';
        wctx.beginPath();
        for (const e of edges) {
          const a = pointById.get(e.source);
          const b = pointById.get(e.target);
          if (!a || !b) continue;
          if (!activeTypes.has(a.type) || !activeTypes.has(b.type)) continue;
          wctx.moveTo(a.x * w, a.y * h);
          wctx.lineTo(b.x * w, b.y * h);
        }
        wctx.stroke();
        // The halos, once (2026-10-05 round 3: WebKit on an iPhone drew the
        // recruiter galaxy at 51 fps). A halo depends only on the size, the
        // kind filter, the query and the selection, all of which rebuild this
        // layer, so it is painted here with the wiring instead of every frame;
        // its twinkle (0.78-1.0 of a 0.10 alpha) was never visible. Each frame
        // now fills only the small cores over one drawImage.
        const g0 = galaxyRadii(points, w, h);
        for (const p of points) {
          const typeOn = activeTypes.has(p.type);
          const matches = !q || p.label.toLowerCase().includes(q);
          const isSel = p.id === selectedId;
          if (!((typeOn && (matches || !q)) || isSel)) continue;
          const base = drawnRadius(p.r, g0);
          const r = (isSel ? base * 1.8 : base) * (matches || !q ? 1 : 0.7);
          wctx.beginPath();
          wctx.arc(p.x * w, p.y * h, r * 2.4, 0, Math.PI * 2);
          wctx.fillStyle = hexA(colour(p.type), 0.09);
          wctx.fill();
        }
      }
      if (wires && wires.width > 0) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(wires, 0, 0);
        ctx.restore();
      }

      // incident edges of the focused (selected/hovered) node, drawn bright.
      if (focusId) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(245,166,35,0.38)';
        ctx.beginPath();
        for (const e of edges) {
          if (e.source !== focusId && e.target !== focusId) continue;
          const a = pointById.get(e.source);
          const b = pointById.get(e.target);
          if (!a || !b) continue;
          ctx.moveTo(a.x * w, a.y * h);
          ctx.lineTo(b.x * w, b.y * h);
        }
        ctx.stroke();
      }

      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const typeOn = activeTypes.has(p.type);
        const matches = !q || p.label.toLowerCase().includes(q);
        const isSel = p.id === selectedId;
        let alpha = typeOn ? 0.85 : 0.06;
        if (q) alpha = matches ? 0.95 : 0.04;
        if (!typeOn && !isSel) alpha = Math.min(alpha, 0.05);
        // dim non-neighbours of the focused node so its ego-network pops
        if (focusId && p.id !== focusId && !(neigh && neigh.has(p.id))) {
          alpha = Math.min(alpha, 0.08);
        }
        const twinkle = 0.78 + 0.22 * Math.sin(elapsed * 1.4 + i * 0.7);
        const x = p.x * w;
        const y = p.y * h;
        const base = drawnRadius(p.r, sized.g);
        const r = (isSel ? base * 1.8 : base) * (matches || !q ? 1 : 0.7);
        const col = colour(p.type);

        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = hexA(col, alpha * twinkle);
        ctx.fill();
        if (isSel) {
          ctx.beginPath();
          ctx.arc(x, y, r + 4, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.8)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    };
    raf = requestAnimationFrame(render);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io?.disconnect(); };
  }, [points, edges, pointById, adj, activeTypes, q, selectedId, colour]);

  // hit-testing for hover/click
  const pick = (clientX: number, clientY: number): { p: GalaxyPoint; sx: number; sy: number } | null => {
    const wrap = wrapRef.current;
    if (!wrap) return null;
    const rect = wrap.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = rect.width, h = rect.height;
    let best: { p: GalaxyPoint; sx: number; sy: number } | null = null;
    let bestD = 14 * 14;
    const g = galaxyRadii(ptsRef.current, w, h);
    for (const p of ptsRef.current) {
      if (!activeTypes.has(p.type)) continue;
      const x = p.x * w, y = p.y * h;
      const d = (x - mx) ** 2 + (y - my) ** 2;
      const rr = Math.max(8, drawnRadius(p.r, g) + 4);
      if (d < Math.max(bestD, rr * rr)) { best = { p, sx: x, sy: y }; bestD = d; }
    }
    return best;
  };

  return (
    <div
      ref={wrapRef}
      style={{ position: 'relative', width: '100%', height: '100%', background: 'var(--bg-canvas)', overflow: 'hidden' }}
      onMouseMove={noHover ? undefined : (e) => { const hit = pick(e.clientX, e.clientY); hoverIdRef.current = hit?.p.id ?? null; setHover(hit); }}
      onMouseLeave={noHover ? undefined : () => { hoverIdRef.current = null; setHover(null); }}
      onClick={noHover ? undefined : (e) => { const hit = pick(e.clientX, e.clientY); onSelect(hit ? byId.get(hit.p.id) ?? null : null); }}
    >
      <canvas ref={canvasRef} style={{ display: 'block', cursor: hover ? 'pointer' : 'default' }} />
      {hover && !noHover && (
        <div
          style={{
            position: 'absolute', left: hover.sx + 12, top: hover.sy - 8, pointerEvents: 'none',
            background: 'var(--surface-3)', border: '1px solid var(--border-default)', borderRadius: 6,
            padding: '4px 8px', fontSize: 12, color: 'var(--text-1)', whiteSpace: 'nowrap', zIndex: 5,
            transform: hover.sx > (wrapRef.current?.clientWidth ?? 9999) - 180 ? 'translateX(-110%)' : 'none',
          }}
        >
          <span style={{ color: colour(hover.p.type), fontWeight: 600 }}>{hover.p.label}</span>
          <span style={{ color: 'var(--text-3)', marginLeft: 6 }}>{hover.p.type} · {hover.p.degree} links</span>
        </div>
      )}
    </div>
  );
}

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

export type { MemEntityType };
