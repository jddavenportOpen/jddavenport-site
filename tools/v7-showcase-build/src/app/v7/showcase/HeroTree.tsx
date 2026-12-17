'use client';

// HeroTree — the agent tree beside the Showcase replay (hero-tree.ts is the
// model). It grows in when it first comes into view (owner, orchestrator,
// areas, agents), then lights each agent while the replay shows it running,
// in that agent's lane colour, with the line up to the orchestrator glowing.
//
// ONE CLOCK: it reads the replay's own clock ref (the compressed playhead
// position HeroStage advances), never a timer of its own, so a session
// starting on the stage and its node lighting happen in the same frame, a
// pause freezes both, and "Replay the night" starts both dark.
//
// 60 fps on a phone or an iPad (WebKit): the grown tree is painted ONCE to an
// offscreen layer (lines and discs); each frame blits it, draws only the lit
// nodes (a few at a time) on top, then the few labels LAST, so a lit line,
// disc or pulse ring never paints over a label (2026-10-06 review, MF-1). No shadowBlur, no per-frame layout, no React state per
// frame (the "now running" line is written straight to its text node). It
// stops drawing when it is off screen or the tab is hidden.
//
// Grows ONCE (2026-10-06): when it started growing is kept on the component
// (growRef), outside the drawing effect. A new tree, stage or palette re-runs
// the effect; a tree swapped in after the growth is painted whole at once, and
// one swapped in mid-growth carries on from where the growth was. It used to
// be a local of the effect, so every re-run grew the tree from nothing again
// (each feed poll did that: about 2.3 s of a near-empty canvas mid-replay).
// data-grows counts growths (1 for the page's life; 0 with reduced motion).
//
// Reduced motion: no growth, no pulse rings. The tree is drawn whole and the
// agents that ran in the replayed window so far carry a quiet steady
// highlight.

import { useEffect, useRef, type MutableRefObject } from 'react';
import { withAlpha, type VizPalette } from '@/lib/viz/palette';
import { laneTones, type StageClock } from './HeroStage';
import type { Stage } from './hero-stage';
import {
  DECAY_S, carryHeat, grownAt, heatAt, labelPx, layoutTree, placeLabels, startsBetween,
  type HeroTree as Tree, type PlacedLabel, type TreeActivity, type TreeNode,
} from './hero-tree';
import s from './hero.module.css';

/** Heat under this is not drawn. */
const MIN_HEAT = 0.03;

export interface HeroTreeProps {
  tree: Tree;
  stage: Stage | null;
  activity: TreeActivity | null;
  clockRef: MutableRefObject<StageClock>;
  palette: VizPalette;
  reduced: boolean;
  label: string;
}

export default function HeroTree({ tree, stage, activity, clockRef, palette, reduced, label }: HeroTreeProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nowRef = useRef<HTMLSpanElement | null>(null);
  /** When the growth started (the frame clock), null until it has. */
  const growRef = useRef<number | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!wrap || !canvas || !ctx) return;
    const ui = getComputedStyle(wrap).fontFamily || 'sans-serif';
    const { tones } = laneTones(palette);
    const toneOf = (lane: number) => (lane >= 0 ? tones[lane % tones.length] : palette.working);
    const N = tree.nodes.length;
    const edgeInk = withAlpha(palette.ink3, 0.32);
    const ink2dim = withAlpha(palette.ink2, 0.8);
    const accentRing = withAlpha(palette.accent, 0.35);
    const plate = withAlpha(palette.canvas, 0.78);
    const heat = new Float64Array(N);
    const tone = new Int16Array(N);
    const decayU = stage ? stage.speed * DECAY_S : 0;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let lay = layoutTree(tree.nodes, 0, 0);
    let { k, px, py, pr } = lay;
    let labels: PlacedLabel[] = [];
    let labelFont = '';
    let layer: HTMLCanvasElement | null = null;
    let dirty = true;

    const place = () => {
      lay = layoutTree(tree.nodes, w, h);
      ({ k, px, py, pr } = lay);
      // Labels: the owner, the orchestrator, the busiest of the first ring.
      // Never under 11 px; a plate never covers another node's disc, so a
      // label with no clear spot is left out (placeLabels). Placed once per
      // layout against the whole tree, so they never jump as it grows (a
      // growing tree's discs are a subset of the whole one's).
      labelFont = `540 ${labelPx(k)}px ${ui}`;
      ctx.font = labelFont;
      labels = placeLabels({
        nodes: tree.nodes, labelled: tree.labelled, ringMax: tree.ringLabels, layout: lay, w, h,
        measure: (t) => ctx.measureText(t).width,
      });
      // For QA: the label size (CSS px) and the kinds labelled (never the
      // words, so recruiter mode stays generic).
      canvas.dataset.labelPx = String(labelPx(k));
      canvas.dataset.labelKinds = labels.map((l) => tree.nodes[l.i].kind).join(' ');
    };
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      // Setting a canvas's size clears it: only when it changes, so a re-run
      // of this effect never leaves a blank frame before the next draw.
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      place();
      layer = null;
      dirty = true;
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(wrap);

    // Growth starts the first time the tree is on screen (a phone has it
    // under the hero) and never replays (growRef outlives this effect);
    // reduced motion starts it grown.
    const visible = { current: typeof IntersectionObserver === 'undefined' };
    let growStart: number | null = reduced ? -Infinity : growRef.current;
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { visible.current = e.isIntersecting; dirty = true; }, { threshold: 0.15 })
      : null;
    io?.observe(wrap);

    const fill = (n: TreeNode) => {
      if (n.kind === 'owner' || n.kind === 'orch') return palette.accent;
      if (n.kind === 'area') return palette.ink2;
      if (n.kind === 'personal') return palette.ink3;
      return n.sessions > 0 ? palette.ink2 : palette.ink3;
    };
    const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
    };

    /** The tree (lines and discs, no labels) as grown at `ms` (Infinity:
     *  whole), onto `c`. */
    const paintTree = (c: CanvasRenderingContext2D, ms: number) => {
      // Edges: one path per alpha band (cheap), grown from parent to child.
      c.lineWidth = 1;
      c.strokeStyle = edgeInk;
      c.beginPath();
      for (let i = 0; i < N; i++) {
        const p = tree.nodes[i].parent;
        if (p < 0) continue;
        const g = grownAt(tree.nodes[i], ms);
        if (g <= 0) continue;
        c.moveTo(px[p], py[p]);
        c.lineTo(px[p] + (px[i] - px[p]) * g, py[p] + (py[i] - py[p]) * g);
      }
      c.stroke();
      for (let i = 0; i < N; i++) {
        const n = tree.nodes[i];
        const g = grownAt(n, ms);
        if (g <= 0) continue;
        const r = pr[i] * (g < 1 ? 0.4 + 0.6 * g + 0.25 * Math.sin(g * Math.PI) : 1);
        c.globalAlpha = g;
        if (n.kind === 'personal') {
          c.setLineDash([2, 2]);
          c.strokeStyle = ink2dim;
          c.lineWidth = 1.2;
          dot(c, px[i], py[i], r);
          c.stroke();
          c.setLineDash([]);
          continue;
        }
        c.fillStyle = fill(n);
        dot(c, px[i], py[i], r);
        c.fill();
        if (n.kind === 'owner' || n.kind === 'orch') {
          c.strokeStyle = accentRing;
          c.lineWidth = 1;
          dot(c, px[i], py[i], r + lay.ring);
          c.stroke();
        }
      }
      c.globalAlpha = 1;
    };

    /** The labels as grown at `ms`, onto `c`. Painted LAST in every frame,
     *  over the lit lines, discs and pulse rings, so a lit node never paints
     *  over a label's plate or its text (2026-10-06 review, MF-1). */
    const paintLabels = (c: CanvasRenderingContext2D, ms: number) => {
      // Each label on a plate of the canvas colour so a line never runs
      // through it, once its node has grown in enough.
      c.font = labelFont;
      c.textBaseline = 'middle';
      for (const { i, text, x, y, rect } of labels) {
        const n = tree.nodes[i];
        const g = grownAt(n, ms);
        if (g < 0.6) continue;
        c.globalAlpha = g;
        c.fillStyle = plate;
        c.fillRect(rect[0], rect[1], rect[2], rect[3]);
        c.fillStyle = n.kind === 'owner' || n.kind === 'orch' ? palette.ink1 : palette.ink2;
        c.fillText(text, x, y);
      }
      c.globalAlpha = 1;
    };

    const buildLayer = () => {
      const l = document.createElement('canvas');
      l.width = canvas.width;
      l.height = canvas.height;
      const lc = l.getContext('2d');
      if (!lc) return null;
      lc.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintTree(lc, Infinity);
      return l;
    };

    let lastNow = '';
    let lastLit = -1;
    /** The lit overlay at playhead `x`: the lines up to the orchestrator, the
     *  discs and the pulse rings, then the "now running" line. */
    const paintLit = (x: number, growing: boolean, ms: number) => {
      if (!activity || !stage) return;
      // Heat from the replay's clock: a session starting lights its node.
      heat.fill(0);
      for (let i = 0; i < N; i++) {
        const st = activity.starts[i];
        if (!st.length) continue;
        heat[i] = reduced
          ? (startsBetween(st, stage.focusX0, x) > 0 ? 0.55 : 0)
          : heatAt(st, x, decayU, stage.loopX0);
        tone[i] = activity.lane[i];
      }
      let lit = 0;
      let hottest = -1;
      for (let i = 0; i < N; i++) {
        if (heat[i] > MIN_HEAT) { lit += 1; if (hottest < 0 || heat[i] > heat[hottest]) hottest = i; }
      }
      carryHeat(tree.nodes, heat, 0.55, tone);
      const ownG = (i: number) => (growing ? grownAt(tree.nodes[i], ms) : 1);
      // Lines first (from each lit node to its parent), then the nodes.
      ctx.lineWidth = 1.6;
      for (let i = 0; i < N; i++) {
        const p = tree.nodes[i].parent;
        if (p < 0 || heat[i] <= MIN_HEAT) continue;
        ctx.strokeStyle = toneOf(tone[i]);
        ctx.globalAlpha = Math.min(0.9, heat[i]) * ownG(i);
        ctx.beginPath();
        ctx.moveTo(px[p], py[p]);
        ctx.lineTo(px[i], py[i]);
        ctx.stroke();
      }
      for (let i = 0; i < N; i++) {
        const v = heat[i];
        if (v <= MIN_HEAT) continue;
        const g = ownG(i);
        const c = toneOf(tone[i]);
        const r = pr[i] * (1 + (reduced ? 0.2 : 0.6 * v));
        ctx.fillStyle = c;
        ctx.globalAlpha = (0.35 + 0.65 * Math.min(1, v * 1.4)) * g;
        dot(ctx, px[i], py[i], r);
        ctx.fill();
        if (!reduced) {
          // The pulse: a ring that opens as the node fades.
          ctx.strokeStyle = c;
          ctx.globalAlpha = 0.6 * v * g;
          ctx.lineWidth = 1.2;
          dot(ctx, px[i], py[i], r + (1 - v) * 14 * k + 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      if (lit !== lastLit) { lastLit = lit; canvas.dataset.lit = String(lit); }
      // The "now running" line, written straight to its text node.
      const nowText = hottest >= 0 && !reduced ? tree.nodes[hottest].label : '';
      if (nowText !== lastNow && nowRef.current) {
        lastNow = nowText;
        nowRef.current.textContent = nowText;
        nowRef.current.parentElement!.dataset.on = nowText ? 'true' : 'false';
      }
    };

    let raf = 0;
    let lastX = Number.NaN;
    const frame = (now: number) => {
      raf = window.requestAnimationFrame(frame);
      if (!visible.current || document.hidden || w === 0) return;
      if (growStart == null) {
        growStart = now;
        growRef.current = now;
        canvas.dataset.grows = String(Number(canvas.dataset.grows ?? 0) + 1);
      }
      const ms = now - growStart;
      const growing = ms < tree.growMs;
      const x = clockRef.current.x;
      if (!growing && !dirty && x === lastX) return;
      dirty = false;
      lastX = x;
      ctx.clearRect(0, 0, w, h);
      if (growing) {
        paintTree(ctx, ms);
        canvas.dataset.drawn = String(tree.nodes.filter((n) => n.born <= ms).length);
      } else {
        if (!layer) layer = buildLayer();
        // The layer is the lines and discs only; labels go on last, below.
        if (layer) ctx.drawImage(layer, 0, 0, w, h); else paintTree(ctx, Infinity);
        if (canvas.dataset.drawn !== String(N)) canvas.dataset.drawn = String(N);
        if (canvas.dataset.grown !== 'true') canvas.dataset.grown = 'true';
      }
      paintLit(x, growing, ms);
      paintLabels(ctx, growing ? ms : Infinity);
    };

    raf = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [tree, stage, activity, clockRef, palette, reduced]);

  return (
    <div className={s.treeStage} ref={wrapRef} role="img" aria-label={label} data-testid="hero-tree">
      <canvas ref={canvasRef} data-testid="hero-tree-canvas" data-nodes={tree.nodes.length}
        data-mapped={activity?.mapped ?? 0} aria-hidden />
      <p className={s.treeNow} data-on="false" aria-hidden>
        <span className={s.treeNowDot} />
        <span className={s.treeNowLabel}>Running now</span>
        <span ref={nowRef} className={s.treeNowName} data-testid="hero-tree-now" />
      </p>
    </div>
  );
}
