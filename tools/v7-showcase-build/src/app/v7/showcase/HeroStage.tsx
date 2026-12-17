'use client';

// HeroStage — the canvas behind the Showcase hero: role lanes on a compressed
// clock (hero-stage.ts). A lane's sessions draw as BURSTS: every session is at
// least a fixed number of pixels wide, touching sessions merge into one
// capsule, and the capsule is as tall as the most sessions open at once in it
// so far, with a hairline at each session's start. Each session blooms when it
// starts, a running segment glows, a finished one settles; messages between
// agents arc between their lanes and a spawn sprouts arcs off its lane; local
// night is a faint band; the pulse along the foot is how many sessions started
// each minute. One rAF loop, which advances the shared clock while playing and
// stops drawing when the hero is off screen or the tab is hidden.
//
// Round 3 (2026-10-05 design review):
//   - ZOOM TO THE FOCUS. The stage used a fixed zoom, so a phone showed about
//     two hours of the night. The zoom is now whatever makes the model's focus
//     window (the whole night) fill the space left of the playhead, on every
//     viewport; the pixel minimum per session drops to match, so the night is
//     dozens of distinct marks, not a few merged blobs.
//   - ONE COLOUR PER LANE. Every lane was the same --state-working green, so
//     lanes did not separate at a glance. Each lane takes a tone from
//     laneTones (the state hues and mixes of them, all from the viz tokens);
//     "Other agents" is neutral ink.
//   - ARCS STAY. A message arc used to flash for about three seconds; it now
//     stays drawn (settled) while it is in view, like the capsules, and a
//     spawn draws a fan of sprouting arcs instead of a 4 px diamond.
//
// Round 4 (2026-10-05 design review):
//   - THE PLAYHEAD SWEEPS a fixed window (the loop: a little of the evening,
//     the night, the morning hand-off) instead of the window scrolling under a
//     fixed playhead. The time axis stands still, the night fills in left to
//     right, and "Replay the night" never starts over an empty stretch left
//     of the replayed day. What has not happened yet is dimmed.
//   - ONE CLOCK. The clock over the stage and the playhead's tag read the same
//     instant: this loop formats it (heroClock) and hands it to `onFrame` in
//     the same tick it draws the tag, so the two strings are identical in
//     every frame (they were a minute or ten apart: 5:10 vs 5:20).
//   - A ROW IS ON STAGE ONLY WITH WORK IN VIEW. A message used to hold its
//     receiver's empty row open; now an arc is drawn only between two rows
//     that are already on stage with capsules.
//   - ANCHORED ARCS. A message starts on the sender's open capsule and lands
//     on the receiver's capsule open when it answered; until then it lands in
//     the receiver's inbox: a ring on its row at the send time, and a dashed
//     wait line along the row to the playhead. A spawn is a fan of arcs from
//     the parent capsule to one dot per subagent. Arcs fade as they age
//     toward the left edge, like trails, instead of a 3 s flash.
//   - OTHER AGENTS has a colour of its own (it was ink-3 grey, the dullest
//     mark on the stage for the busiest row).
//
// Round 5 (2026-10-06 design review):
//   - THE AXIS MARKS ITS COMPRESSION. Each quiet stretch (hero-stage
//     quietGaps) is a break: a short double slash on the axis and a dashed
//     line down the stage. The hour labels sit at ONE even step (axisMarks),
//     so 7 PM, 9 PM, 11 PM, 1 AM, 3 AM, 4 AM no longer reads as a typo.
//   - BEFORE THE COUNT. The loop opens a little before the focus (the
//     evening), but the counters count from the focus start: that stretch is
//     shaded and labelled "BEFORE 10 PM", so the stage and the "since 10 PM"
//     counters agree about where counting starts.
//   - A FAN STAYS IN ITS ROW. A spawn fan rose up to 58 px over its lane, so
//     the fan-outs crossed the row above and its label. Its height is now
//     the lane's own room above the capsule; it spreads sideways instead.
//
// Colours are the .viz-surface tokens resolved by useVizPalette (no hex here).
// Reduced motion: the caller parks the clock and never plays it; this draws
// that still frame with no blooms and no glow.

import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { mixColors, withAlpha, type VizPalette } from '@/lib/viz/palette';
import {
  axisMarks, buildBursts, firstBurst, hourTicks, lanePeaks, maxBurstSpan, nightRanges, openAt, quietGaps, tAt,
  workingAt, zoomFor, type Stage, type StageBurst,
} from './hero-stage';

export { zoomFor };

export interface StageClock {
  /** Compressed position of the playhead. */
  x: number;
  playing: boolean;
}

/** Bloom, flash and fresh-arc lengths, in seconds of playback. */
const BLOOM_S = 0.7;
const FLASH_S = 0.45;
const ARC_FRESH_S = 1.6;
/** Wide layouts get a label gutter; a phone labels each lane above its band. */
const GUTTER_MIN_W = 640;
const GUTTER = 156;
/** Room kept right of the window's end (px). The playhead SWEEPS the loop
 *  window (round 4): the time axis stands still and the night fills in; a
 *  scrolling window started "Replay the night" over an empty stretch left of
 *  the replayed day. */
const PAD_R = 10;
/** The smallest a session is drawn (px), and the gap that merges two (px). */
const MIN_PX_PHONE = 12;
const MIN_PX_WIDE = 16;
const GAP_PX = 4;
/** Lane padding above and below its band, and the phone's label row. */
const LANE_PAD_WIDE = 7;
const LANE_PAD_PHONE = 3;
const LABEL_ROW_PHONE = 16;
/** Segment height: one open session, and each one more. */
const SEG_MIN_H_PHONE = 11;
const SEG_STEP_H_PHONE = 4;
const SEG_MIN_H_WIDE = 15;
const SEG_STEP_H_WIDE = 6;
const SEG_MAX_H = 44;
/** The pulse: sessions started per minute, along the foot of the stage. */
const PULSE_H_PHONE = 40;
const PULSE_H_WIDE = 56;
/** How quickly lanes ease to their new places. */
const EASE_MS = 260;
/** A spawn fan: at most this many distinct sprouts per cluster. */
const SPROUTS = 12;
/** Arcs older than this many px of stage fade to their trail alpha. */
const TRAIL_PX = 220;
/** A lane joins the stage this far (compressed minutes) before its next
 *  session starts. */
const LOOKAHEAD_U = 1.5;

const hourFmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat(undefined, { hour: 'numeric' }) : null;
/** Hour labels never closer than this (px). */
const AXIS_MIN_PX = 46;
const clockFmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }) : null;

/** The hero's clock string for an instant: the ONE format both the readout
 *  over the stage and the playhead's tag print. */
export function heroClock(t: number): string {
  return clockFmt ? clockFmt.format(t) : new Date(t).toISOString().slice(11, 16);
}

/** One colour per lane slot, from the viz tokens only: the state hues, then
 *  even mixes of them, so neighbouring lanes never share a hue. `neutral` is
 *  Other agents' own colour: a rose slate (ink-2 with a little of the error
 *  hue), not the ink-3 grey that made the busiest row the dullest mark on the stage. */
export function laneTones(p: Pick<VizPalette, 'working' | 'ready' | 'attention' | 'error' | 'ink1' | 'ink2' | 'ink3'>): {
  tones: string[]; neutral: string;
} {
  return {
    tones: [
      // Round 4 order: the first six are as far apart as the tokens allow
      // (blue, green, orange, olive, violet, coral); the light blue that was
      // fourth read as the first lane's blue, and a coral fourth as the third
      // lane's orange.
      p.working,
      p.ready,
      p.attention,
      mixColors(p.ready, p.attention, 0.5),
      mixColors(p.error, p.working, 0.5),
      mixColors(p.error, p.attention, 0.4),
      mixColors(p.working, p.ready, 0.5),
      mixColors(p.attention, p.ink1, 0.5),
      mixColors(p.working, p.ink1, 0.55),
    ],
    neutral: mixColors(p.ink2, p.error, 0.22),
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

/** A label in at most two lines of `max` px, breaking between words; only a
 *  second line that still does not fit is shortened. */
export function wrapTwo(measure: (s: string) => number, text: string, max: number): string[] {
  if (measure(text) <= max) return [text];
  const words = text.split(/\s+/);
  let first = words[0];
  let i = 1;
  while (i < words.length && measure(`${first} ${words[i]}`) <= max) { first = `${first} ${words[i]}`; i += 1; }
  const rest = words.slice(i).join(' ');
  return rest ? [first, rest] : [first];
}

/** hOf: the drawn height of a segment with `n` sessions open. */
function hOf(n: number, wide: boolean): number {
  const min = wide ? SEG_MIN_H_WIDE : SEG_MIN_H_PHONE;
  const step = wide ? SEG_STEP_H_WIDE : SEG_STEP_H_PHONE;
  return n <= 0 ? 3 : Math.min(SEG_MAX_H, min + (n - 1) * step);
}

export default function HeroStage({
  stage,
  palette,
  clockRef,
  reduced,
  onFrame,
}: {
  stage: Stage;
  palette: VizPalette;
  clockRef: MutableRefObject<StageClock>;
  reduced: boolean;
  /** Called in the SAME tick each frame is drawn, with the instant the
   *  playhead is at: the readout over the stage prints heroClock(t) from it,
   *  so it always matches the playhead's tag. */
  onFrame?: (t: number) => void;
}) {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nights = useMemo(() => nightRanges(stage), [stage]);
  const ticks = useMemo(() => hourTicks(stage), [stage]);
  const gaps = useMemo(() => quietGaps(stage), [stage]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!wrap || !canvas || !ctx) return;

    // Fonts: the cockpit's own families, resolved once (a canvas cannot read var()).
    const probe = document.createElement('span');
    probe.style.fontFamily = 'var(--font-mono)';
    wrap.appendChild(probe);
    const mono = getComputedStyle(probe).fontFamily || 'monospace';
    const ui = getComputedStyle(wrap).fontFamily || 'sans-serif';
    probe.remove();

    const { tones, neutral } = laneTones(palette);
    const toneOf = (lane: number) => {
      const t = stage.lanes[lane]?.tone ?? -1;
      return t >= 0 ? tones[t % tones.length] : neutral;
    };
    const speed = stage.speed;

    let w = 0;
    let h = 0;
    let dirty = true;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dirty = true;
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(wrap);

    const visible = { current: true };
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { visible.current = e.isIntersecting; dirty = true; }, { threshold: 0.02 })
      : null;
    io?.observe(wrap);

    // The bursts depend on the zoom (a pixel minimum is a different number of
    // units at each zoom), so they are rebuilt when the zoom changes.
    let builtFor = '';
    let bursts: StageBurst[] = [];
    let bspan = 0;
    let peaks: number[] = [];
    const layoutFor = (ppu: number, wide: boolean) => {
      const key = `${wide ? 'w' : 'p'}${ppu.toFixed(2)}`;
      if (key === builtFor) return;
      builtFor = key;
      bursts = buildBursts(stage, (wide ? MIN_PX_WIDE : MIN_PX_PHONE) / ppu, GAP_PX / ppu);
      bspan = maxBurstSpan(bursts);
      peaks = lanePeaks(stage, bursts);
    };

    // The axis (labels at one even step, breaks at the quiet gaps) depends on
    // the zoom and the gutter only.
    let axisFor = '';
    let axis: ReturnType<typeof axisMarks> = { step: 1, labels: [], breaks: [] };

    // Lanes on stage: the lanes with a session (or an arc) in view, in the
    // focus window's busiest-first order. They ease in and out instead of
    // cutting.
    const L = stage.lanes.length;
    const laneY = new Float64Array(L);
    const laneH = new Float64Array(L);
    const laneA = new Float64Array(L);
    const want = new Float64Array(L);
    let laid = false;
    let lastTs = 0;
    const draw = (x: number, ts: number) => {
      const wide = w >= GUTTER_MIN_W;
      const gutter = wide ? GUTTER : 0;
      const pad = wide ? LANE_PAD_WIDE : LANE_PAD_PHONE;
      const labelRow = wide ? 0 : LABEL_ROW_PHONE;
      const pulseH = wide ? PULSE_H_WIDE : PULSE_H_PHONE;
      const top = 22;
      const bottom = h - 8;
      const leftX = stage.loopX0;
      const rightX = stage.loopX1;
      const ppu = zoomFor(w - gutter - PAD_R, rightX - leftX, wide);
      layoutFor(ppu, wide);
      const px = (u: number) => gutter + (u - leftX) * ppu;
      const playX = px(x);
      const freshU = ARC_FRESH_S * speed;
      const tNow = tAt(stage, x);
      ctx.clearRect(0, 0, w, h);

      // Which lanes are on stage.
      const first = firstBurst(bursts, leftX, bspan);
      const on = new Uint8Array(L);
      // A lane joins just before its next session starts (never in a still
      // frame, where it would stay an empty lane).
      const joinX = x + (reduced ? 0 : LOOKAHEAD_U);
      for (let i = first; i < bursts.length; i++) {
        const b = bursts[i];
        if (b.x0 > joinX) break;
        if (b.x1 >= leftX) on[b.lane] = 1;
      }
      // Only work holds a row on stage: a message never holds its receiver's
      // empty row open (round 4); its arc is drawn only between two rows
      // already on stage.
      const arcLeft = leftX;
      let count = 0;
      for (let i = 0; i < L; i++) if (on[i]) count += 1;
      if (!count && L) { on[0] = 1; count = 1; }
      // Each lane is as tall as its busiest moment needs, scaled into the room.
      const room = bottom - top - pulseH - 6;
      let sum = 0;
      for (let i = 0; i < L; i++) {
        want[i] = hOf(peaks[i] ?? 1, wide) + pad * 2 + labelRow;
        if (on[i]) sum += want[i];
      }
      const scale = sum > room ? room / sum : 1;
      // Spare height goes to the lanes (round 4: on a phone a quarter of the
      // stage sat empty above and below five lanes).
      const extra = sum < room ? Math.min(wide ? 40 : 56, (room - sum) / Math.max(1, count)) : 0;
      let used = 0;
      for (let i = 0; i < L; i++) if (on[i]) used += want[i] * scale + extra;
      let ty = top + Math.max(0, (room - used) / 2);
      const k = reduced || !laid ? 1 : Math.min(1, (ts - lastTs) / EASE_MS);
      lastTs = ts;
      laid = true;
      for (let i = 0; i < L; i++) {
        if (on[i]) {
          const target = want[i] * scale + extra;
          laneY[i] += (ty - laneY[i]) * k;
          if (laneA[i] === 0) laneY[i] = ty; // a lane arriving starts in place
          laneH[i] += (target - laneH[i]) * k;
          ty += target;
        } else {
          laneH[i] += (0 - laneH[i]) * k;
        }
        laneA[i] += ((on[i] ? 1 : 0) - laneA[i]) * k;
        if (laneA[i] < 0.01 && !on[i]) { laneA[i] = 0; laneH[i] = 0; }
      }
      const inner = (i: number) => Math.max(2, laneH[i] - pad * 2 - labelRow);
      const mid = (i: number) => laneY[i] + pad + labelRow + inner(i) / 2;

      // Local night: a faint band.
      for (const [a, b] of nights) {
        if (b < leftX || a > rightX) continue;
        const x0 = Math.max(gutter, px(a));
        const x1 = Math.min(w, px(b));
        ctx.fillStyle = withAlpha(palette.working, 0.06);
        ctx.fillRect(x0, top - 6, x1 - x0, bottom - top + 10);
      }

      // Lane bands: a hairline between lanes, and a wash of the lane's own
      // colour so each band reads as one agent's row.
      for (let i = 0; i < L; i++) {
        if (laneA[i] <= 0 || laneH[i] < 1) continue;
        ctx.fillStyle = withAlpha(toneOf(i), 0.035 * laneA[i]);
        ctx.fillRect(gutter, laneY[i] + 1, w - gutter, laneH[i] - 1);
        ctx.strokeStyle = withAlpha(palette.ink4, 0.28 * laneA[i]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        const yb = Math.round(laneY[i] + laneH[i]) + 0.5;
        ctx.moveTo(gutter, yb);
        ctx.lineTo(w, yb);
        ctx.stroke();
      }

      // The clock label's box (hour labels give way to it).
      let clock: { label: string; x: number; w: number } | null = null;
      {
        ctx.font = `600 11px ${mono}`;
        const label = heroClock(tNow);
        const tw = ctx.measureText(label).width;
        const right = playX + 6;
        const lx = right + tw + 10 <= w ? right : playX - tw - 8;
        clock = { label, x: lx, w: tw };
      }

      // Local hour ticks: ONE even step, none inside a compressed gap
      // (round 5), and a break at each quiet stretch.
      const aKey = `${ppu.toFixed(3)}|${gutter}|${w}`;
      if (aKey !== axisFor) {
        axisFor = aKey;
        const vis = ticks.filter((tk) => tk.x >= leftX - 1 && tk.x <= rightX && px(tk.x) >= gutter);
        const vgaps = gaps.filter((g) => g.x1 > leftX && g.x0 < rightX);
        axis = axisMarks(vis, vgaps, px, (t) => new Date(t).getHours(), AXIS_MIN_PX);
      }
      ctx.font = `500 10px ${mono}`;
      const labelBoxes: [number, number][] = [];
      for (const tk of axis.labels) {
        const tx = Math.round(px(tk.x)) + 0.5;
        ctx.strokeStyle = withAlpha(palette.ink4, 0.3);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx, top - 4);
        ctx.lineTo(tx, bottom);
        ctx.stroke();
        if (!hourFmt) continue;
        const text = hourFmt.format(tk.t);
        const tw = ctx.measureText(text).width;
        const clash = clock && tx + 4 < clock.x + clock.w + 8 && tx + 4 + tw > clock.x - 8;
        if (!clash) {
          ctx.fillStyle = palette.ink3;
          ctx.fillText(text, tx + 4, 12);
          labelBoxes.push([tx, tx + 4 + tw]);
        }
      }
      // A break: a dashed line down the stage and a double slash on the axis
      // (the slash gives way to an hour label or the clock; the line stays).
      for (const bx0 of axis.breaks) {
        const bx = Math.round(bx0) + 0.5;
        if (bx < gutter + 4 || bx > w - 4) continue;
        const onLabel = labelBoxes.some(([a, b]) => bx + 7 > a && bx - 7 < b)
          || (clock && bx > clock.x - 10 && bx < clock.x + clock.w + 10);
        ctx.strokeStyle = withAlpha(palette.ink4, 0.45);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(bx, top - 4);
        ctx.lineTo(bx, bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        if (onLabel) continue;
        ctx.fillStyle = palette.canvas;
        ctx.fillRect(bx - 6, 2, 12, 14);
        ctx.strokeStyle = palette.ink3;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(bx - 5, 14);
        ctx.lineTo(bx - 1, 4);
        ctx.moveTo(bx + 1, 14);
        ctx.lineTo(bx + 5, 4);
        ctx.stroke();
      }

      // The bursts: everything that has started, grown to the playhead.
      let sessions = 0;
      let segments = 0;
      for (let i = first; i < bursts.length; i++) {
        const b = bursts[i];
        if (b.x0 > x) break;
        if (b.x1 < leftX) continue;
        const la = laneA[b.lane];
        if (la <= 0.02 || laneH[b.lane] < 2) continue;
        const tone = toneOf(b.lane);
        const end = Math.min(b.x1, x);
        const cy = mid(b.lane);
        const cap = inner(b.lane);
        // One capsule per burst, as tall as the most sessions open at once so
        // far: it fattens as the playhead reaches each new overlap.
        let peakSoFar = 0;
        for (let j = 0; j < b.xs.length && b.xs[j] <= end; j++) peakSoFar = Math.max(peakSoFar, b.ns[j]);
        const bh = Math.min(cap, hOf(Math.max(1, peakSoFar), wide));
        const a0 = px(b.x0);
        const a1 = Math.max(a0 + 6, px(end));
        const running = x < b.x1;
        const open = running ? openAt(b, x) : 0;
        // Older capsules settle (dimmer toward the left edge); a running one is full.
        const age = running ? 1 : Math.max(0, Math.min(1, (a1 - gutter) / Math.max(1, playX - gutter)));
        // A lone short session is a pill; a tall stack is a bar with soft
        // corners (a 12 px wide, 30 px tall pill read as a bean).
        roundRect(ctx, a0, cy - bh / 2, a1 - a0, bh, Math.min(bh / 2, 5));
        if (running && open > 0 && !reduced) {
          ctx.save();
          ctx.shadowColor = withAlpha(tone, 0.85 * la);
          ctx.shadowBlur = 14;
          ctx.fillStyle = withAlpha(tone, la);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = withAlpha(tone, (running ? 1 : 0.5 + 0.45 * age) * la);
          ctx.fill();
        }
        // The sessions inside it: a hairline at each one's start, so a fat
        // segment reads as a stack of real sessions, not one long one.
        if (b.starts.length > 1 && bh >= 8) {
          ctx.strokeStyle = withAlpha(palette.canvas, 0.4 * la);
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let j = 1; j < b.starts.length; j++) {
            const sx = px(b.starts[j]);
            if (sx > a1 - 3) break;
            if (sx - a0 < 3) continue;
            ctx.moveTo(Math.round(sx) + 0.5, cy - bh / 2 + 2);
            ctx.lineTo(Math.round(sx) + 0.5, cy + bh / 2 - 2);
          }
          ctx.stroke();
        }
        segments += 1;
        for (const s0 of b.starts) if (s0 <= x) sessions += 1;
        // Failed sessions: a short error tick on the top edge.
        for (const f of b.failed) {
          if (f > x) break;
          const fx = px(f);
          ctx.fillStyle = withAlpha(palette.error, la);
          ctx.fillRect(fx, cy - bh / 2 - 1, 3, Math.min(8, bh / 2));
        }
        if (!reduced) {
          for (const s0 of b.starts) {
            const kb = (x - s0) / (BLOOM_S * speed);
            if (kb < 0) break;
            if (kb >= 1) continue;
            ctx.strokeStyle = withAlpha(tone, 0.9 * (1 - kb) * la);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(px(s0), cy, 4 + 20 * kb, 0, Math.PI * 2);
            ctx.stroke();
          }
          const kf = (x - b.x1) / (FLASH_S * speed);
          if (kf >= 0 && kf < 1) {
            ctx.strokeStyle = withAlpha(palette.ink1, 0.8 * (1 - kf) * la);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(px(b.x1), cy, 3 + 12 * kf, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }

      // Messages between agents (round 4: anchored). The arc leaves the
      // sender's capsule at the send time. When the receiver has answered by
      // now it lands on the receiver's capsule at the answer; until then it
      // lands in the receiver's inbox: a ring on its row at the send time and
      // a dashed wait line along the row to the playhead. Drawn only when both
      // rows are on stage with work. Older arcs fade toward the left edge (a
      // trail), never below a readable alpha.
      const trailOf = (ax: number) => 0.45 + 0.55 * Math.max(0, Math.min(1, 1 - (playX - ax) / TRAIL_PX));
      let arcsDrawn = 0;
      let msgs = 0;
      let inboxes = 0;
      for (const a of stage.arcs) {
        if (a.x > x) break;
        if (a.x < arcLeft) continue;
        if (!on[a.from] || !on[a.to]) continue;
        const alpha = Math.min(laneA[a.from], laneA[a.to]);
        if (alpha <= 0.02) continue;
        const ka = (x - a.x) / freshU;
        const fresh = ka < 1 && !reduced;
        const ax = px(a.x);
        const answered = a.toX != null && a.toX <= x;
        const bx = answered ? px(a.toX as number) : ax;
        const y0 = mid(a.from);
        const y1 = mid(a.to);
        const k0 = (fresh ? 1 : 0.8) * trailOf(ax) * alpha;
        const grad = ctx.createLinearGradient(ax, y0, bx === ax ? ax + 1 : bx, y1 === y0 ? y0 + 1 : y1);
        grad.addColorStop(0, withAlpha(toneOf(a.from), k0));
        grad.addColorStop(1, withAlpha(toneOf(a.to), k0));
        ctx.strokeStyle = grad;
        ctx.lineWidth = fresh ? 2.6 : 2;
        ctx.beginPath();
        ctx.moveTo(ax, y0);
        // A same-time arc bows left of the send time; an answered one is an S
        // from the send to the answer.
        const bend = Math.max(30, Math.abs(y1 - y0) * 0.6);
        let c1x = ax - bend;
        let c1y = (y0 + y1) / 2;
        if (answered && bx - ax > 12) {
          ctx.bezierCurveTo(ax + (bx - ax) * 0.5, y0, ax + (bx - ax) * 0.5, y1, bx, y1);
          c1x = ax + (bx - ax) * 0.5;
          c1y = (y0 + y1) / 2;
        } else {
          ctx.quadraticCurveTo(c1x, c1y, bx, y1);
        }
        ctx.stroke();
        // The sender's end: a dot on its capsule.
        ctx.fillStyle = withAlpha(toneOf(a.from), Math.min(1, k0 + 0.1));
        ctx.beginPath();
        ctx.arc(ax, y0, 3, 0, Math.PI * 2);
        ctx.fill();
        if (answered) {
          // Lands on the receiver's capsule: an arrowhead.
          const dir = y1 >= y0 ? 1 : -1;
          ctx.fillStyle = withAlpha(toneOf(a.to), k0);
          ctx.beginPath();
          ctx.moveTo(bx, y1);
          ctx.lineTo(bx - 7, y1 - 3 * dir);
          ctx.lineTo(bx - 3, y1 - 8 * dir);
          ctx.closePath();
          ctx.fill();
        } else {
          // Lands in the receiver's inbox: a ring, and a dashed wait line to
          // the playhead (it is still waiting there).
          const wy = y1;
          ctx.strokeStyle = withAlpha(toneOf(a.to), 0.55 * alpha);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(bx + 6, wy);
          ctx.lineTo(playX, wy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = withAlpha(toneOf(a.to), Math.min(1, k0 + 0.15));
          ctx.lineWidth = 2;
          ctx.fillStyle = withAlpha(palette.canvas, 0.9);
          ctx.beginPath();
          ctx.arc(bx, wy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          inboxes += 1;
        }
        arcsDrawn += 1;
        msgs += 1;
        if (fresh) {
          const u = ka;
          let qx: number;
          let qy: number;
          if (answered && bx - ax > 12) {
            const m1 = 1 - u;
            qx = m1 * m1 * m1 * ax + 3 * m1 * m1 * u * c1x + 3 * m1 * u * u * c1x + u * u * u * bx;
            qy = m1 * m1 * m1 * y0 + 3 * m1 * m1 * u * y0 + 3 * m1 * u * u * y1 + u * u * u * y1;
          } else {
            qx = (1 - u) * (1 - u) * ax + 2 * (1 - u) * u * c1x + u * u * bx;
            qy = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * c1y + u * u * y1;
          }
          ctx.fillStyle = withAlpha(palette.ink1, alpha);
          ctx.beginPath();
          ctx.arc(qx, qy, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Spawns: a session starting subagents throws a fan of arcs from its
      // capsule, one per subagent, each ending in a dot (a dozen distinct
      // arcs at most per burst of spawns; the rest share them). The fan opens
      // upward over the row, so it reads as one burst of new agents.
      let cluster = -Infinity;
      let clusterY = 0;
      let ci = 0;
      let fans = 0;
      for (const m of stage.marks) {
        if (m.x > x) break;
        if (m.x < arcLeft || !on[m.lane] || laneA[m.lane] <= 0.02) continue;
        const mx = px(m.x);
        if (mx - cluster > 10) { cluster = mx; clusterY = mid(m.lane); ci = 0; fans += 1; } else ci += 1;
        if (ci >= SPROUTS) continue;
        const ka = (x - m.x) / freshU;
        const fresh = ka < 1 && !reduced;
        const grow = fresh ? Math.min(1, 0.35 + ka) : 1;
        const reach = Math.min(wide ? 58 : 44, Math.max(26, laneH[m.lane] * 1.1)) * grow;
        // Round 5: the fan stays inside its own row. Its height is the room
        // between the capsule's centre and the row's top (under a phone's
        // label row); it spreads sideways instead of up into the row above.
        const room = Math.max(8, clusterY - (laneY[m.lane] + (wide ? 3 : labelRow + 3)));
        const reachY = Math.min(reach, room * grow);
        // Angles from 25 to 155 degrees, interleaved so the first few spread.
        const slot = [0, 11, 5, 8, 2, 10, 4, 7, 1, 9, 3, 6][ci] ?? ci;
        const ang = (25 + (130 * slot) / (SPROUTS - 1)) * (Math.PI / 180);
        const tx = cluster + Math.cos(ang) * reach * 1.15;
        const ty = clusterY - Math.sin(ang) * reachY;
        const k1 = (fresh ? 1 : 0.85) * trailOf(cluster) * laneA[m.lane];
        ctx.strokeStyle = withAlpha(palette.attention, k1);
        ctx.lineWidth = fresh ? 2 : 1.6;
        ctx.beginPath();
        ctx.moveTo(cluster, clusterY);
        ctx.quadraticCurveTo(cluster + (tx - cluster) * 0.2, ty, tx, ty);
        ctx.stroke();
        ctx.fillStyle = withAlpha(palette.attention, Math.min(1, k1 + 0.15));
        ctx.beginPath();
        ctx.arc(tx, ty, fresh ? 3.2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
        arcsDrawn += 1;
      }

      // The pulse: how many sessions started in each minute, drawn up to the
      // playhead along the foot of the stage (square-root scaled, so a quiet
      // minute with one session still shows).
      if (stage.peakPerMinute > 0) {
        const base = bottom;
        const peak = Math.sqrt(stage.peakPerMinute);
        const cum = stage.cum;
        const grad = ctx.createLinearGradient(0, base - pulseH, 0, base);
        grad.addColorStop(0, withAlpha(palette.working, 0.95));
        grad.addColorStop(1, withAlpha(palette.working, 0.25));
        const m0 = Math.max(0, Math.floor((tAt(stage, leftX) - stage.dayStart) / 60_000));
        const m1 = Math.min(1439, Math.ceil((tAt(stage, x) - stage.dayStart) / 60_000));
        for (let m = m0; m <= m1; m++) {
          const n = stage.perMinute[m];
          if (!n) continue;
          const xa = px(cum[m]);
          const xb = Math.min(playX, px(cum[m + 1]));
          if (xb <= gutter || xa >= playX) continue;
          const hh = Math.max(3, (Math.sqrt(n) / peak) * pulseH);
          const bx = Math.max(gutter, xa);
          const bw = Math.max(1.5, xb - xa - 1);
          const fresh = Math.max(0, 1 - (playX - xb) / 160);
          ctx.globalAlpha = 0.7 + 0.3 * fresh;
          ctx.fillStyle = grad;
          ctx.fillRect(bx, base - hh, bw, hh);
          ctx.globalAlpha = 1;
          ctx.fillStyle = withAlpha(palette.ink1, 0.25 + 0.5 * fresh);
          ctx.fillRect(bx, base - hh, bw, 1.5);
        }
        ctx.strokeStyle = withAlpha(palette.ink4, 0.4);
        ctx.beginPath();
        ctx.moveTo(gutter, base + 0.5);
        ctx.lineTo(w, base + 0.5);
        ctx.stroke();
      }

      // Before the count: the stretch of the loop ahead of the focus start is
      // context (the counters count from the focus start), shaded OVER its
      // marks, with a rule at the focus start, and named below.
      if (stage.focusX0 > leftX) {
        const x1 = Math.min(w, px(stage.focusX0));
        if (x1 > gutter + 2) {
          ctx.fillStyle = withAlpha(palette.canvas, 0.38);
          ctx.fillRect(gutter, top - 6, x1 - gutter, bottom - top + 10);
          ctx.strokeStyle = withAlpha(palette.ink3, 0.55);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(Math.round(x1) + 0.5, top - 6);
          ctx.lineTo(Math.round(x1) + 0.5, bottom + 4);
          ctx.stroke();
        }
      }

      // "NIGHT" over the pulse at the start of each night band, and "BEFORE
      // 10 PM" over the shaded stretch ahead of the count.
      ctx.font = `600 10px ${mono}`;
      if (stage.focusX0 > leftX && hourFmt) {
        const x1 = Math.min(w, px(stage.focusX0));
        const label = `BEFORE ${hourFmt.format(stage.focusT0).toUpperCase()}`;
        const tw = ctx.measureText(label).width;
        if (x1 - gutter >= tw + 12) {
          ctx.fillStyle = withAlpha(palette.ink3, 0.95);
          ctx.fillText(label, x1 - tw - 6, bottom - pulseH - 4);
        }
      }
      for (const [a, b] of nights) {
        if (b < leftX || a > rightX) continue;
        const lx = Math.max(px(a) + 6, gutter + 8);
        if (lx + 40 > Math.min(w, px(b))) continue;
        ctx.fillStyle = withAlpha(palette.working, 0.95);
        ctx.fillText('NIGHT', lx, bottom - pulseH - 4);
      }

      // The playhead: a glow trailing into it, a softer one ahead of it, the
      // line, and the local time it is at.
      const glow = ctx.createLinearGradient(playX - 48, 0, playX, 0);
      glow.addColorStop(0, withAlpha(palette.accent, 0));
      glow.addColorStop(1, withAlpha(palette.accent, 0.14));
      ctx.fillStyle = glow;
      ctx.fillRect(playX - 48, top - 6, 48, bottom - top + 10);
      // What has not happened yet in the replay: the axis carries on, dimmed.
      ctx.fillStyle = withAlpha(palette.canvas, 0.45);
      ctx.fillRect(playX, top - 6, w - playX, bottom - top + 10);
      const ahead = ctx.createLinearGradient(playX, 0, Math.min(w, playX + 60), 0);
      ahead.addColorStop(0, withAlpha(palette.accent, 0.1));
      ahead.addColorStop(1, withAlpha(palette.accent, 0));
      ctx.fillStyle = ahead;
      ctx.fillRect(playX, top - 6, Math.min(60, w - playX), bottom - top + 10);
      ctx.strokeStyle = withAlpha(palette.accent, 0.95);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(playX) + 0.5, 18);
      ctx.lineTo(Math.round(playX) + 0.5, bottom + 4);
      ctx.stroke();
      if (clock) {
        ctx.font = `600 11px ${mono}`;
        ctx.fillStyle = withAlpha(palette.canvas, 0.85);
        ctx.fillRect(clock.x - 4, 2, clock.w + 8, 15);
        ctx.fillStyle = palette.accent;
        ctx.fillText(clock.label, clock.x, 13);
      }

      // Lane labels, each with its lane's colour: a gutter on wide layouts
      // (two lines when one is not enough), above the band on a phone.
      if (gutter) {
        ctx.fillStyle = palette.canvas;
        ctx.fillRect(0, 0, gutter, h);
      }
      for (let i = 0; i < L; i++) {
        // A lane easing in or out draws its label only once it has the room
        // (two half-height lanes' labels used to overlap mid-ease).
        const la = laneA[i] * laneA[i];
        if (la <= 0.05 || laneH[i] < (gutter ? 14 : LABEL_ROW_PHONE + pad * 2 + 6)) continue;
        const lane = stage.lanes[i];
        const tone = toneOf(i);
        if (gutter) {
          const y = laneY[i] + laneH[i] / 2;
          ctx.font = `500 11px ${mono}`;
          // The sessions this row holds in the replayed window, never the day's.
          const countText = String(lane.loopRuns);
          const cw = ctx.measureText(countText).width;
          ctx.font = `500 12px ${ui}`;
          const max = gutter - 42 - cw;
          const lines = wrapTwo((t) => ctx.measureText(t).width, lane.label, max);
          const y0 = lines.length > 1 ? y - 3 : y + 4;
          ctx.fillStyle = withAlpha(tone, la);
          ctx.beginPath();
          ctx.arc(17, y0 - 4, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = withAlpha(palette.ink2, la);
          ctx.fillText(lines[0], 28, y0);
          if (lines[1]) ctx.fillText(fit(ctx, lines[1], max), 28, y0 + 15);
          ctx.font = `500 11px ${mono}`;
          ctx.fillStyle = withAlpha(palette.ink3, la);
          ctx.fillText(countText, gutter - 14 - cw, y0);
        } else {
          ctx.font = `500 12px ${ui}`;
          const label = fit(ctx, lane.label, w * 0.6);
          const y = laneY[i] + 1;
          const tw = ctx.measureText(label).width;
          ctx.fillStyle = withAlpha(palette.canvas, 0.82 * la);
          roundRect(ctx, 6, y, tw + 24, LABEL_ROW_PHONE, 5);
          ctx.fill();
          ctx.fillStyle = withAlpha(tone, la);
          ctx.beginPath();
          ctx.arc(14, y + 8, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = withAlpha(palette.ink2, la);
          ctx.fillText(label, 22, y + 12);
        }
      }
      let lanesOn = 0;
      for (let i = 0; i < L; i++) if (on[i]) lanesOn += 1;
      // Marks per row on stage (capsules plus inbox rings), for QA.
      const marksPer = new Array<number>(L).fill(0);
      for (let i = first; i < bursts.length; i++) {
        const b = bursts[i];
        if (b.x0 > x) break;
        if (b.x1 >= leftX && on[b.lane]) marksPer[b.lane] += 1;
      }
      for (const a of stage.arcs) {
        if (a.x > x) break;
        if (a.x >= arcLeft && on[a.from] && on[a.to] && !(a.toX != null && a.toX <= x)) marksPer[a.to] += 1;
      }
      const minMarks = marksPer.reduce((m, n, i) => (on[i] ? Math.min(m, n) : m), Infinity);
      return { sessions, segments, working: workingAt(bursts, x, bspan), arcs: arcsDrawn, msgs, lanes: lanesOn,
        fans, inboxes, minMarks: Number.isFinite(minMarks) ? minMarks : 0, clock: clock?.label ?? heroClock(tNow), t: tNow };
    };

    let raf = 0;
    let last = performance.now();
    let lastX = Number.NaN;
    let lastKey = '';
    // After a pause or a jump the lanes still ease for a moment: keep drawing.
    let settling = false;
    let settleUntil = 0;
    const frame = (now: number) => {
      raf = window.requestAnimationFrame(frame);
      const dt = Math.min(100, now - last);
      last = now;
      if (!visible.current || document.hidden || w === 0) return;
      const c = clockRef.current;
      if (c.x !== lastX && !c.playing) settleUntil = now + EASE_MS * 3;
      if (c.playing) {
        let nx = c.x + (dt / 1000) * speed;
        if (nx > stage.loopX1) nx = stage.loopX0;
        c.x = nx;
      }
      if (!dirty && c.x === lastX && !settling) return;
      dirty = false;
      lastX = c.x;
      const out = draw(c.x, now);
      // The readout over the stage reads the instant this frame drew.
      onFrameRef.current?.(out.t);
      canvas.dataset.clock = out.clock;
      settling = !reduced && !c.playing && settleUntil > now;
      // What the frame drew, for QA (the review's "30 marks, 2 arcs" checks)
      // and for anything that reads the stage without a screenshot.
      const key = `${out.sessions}|${out.segments}|${out.working}|${out.arcs}|${out.msgs}|${out.lanes}|${out.fans}|${out.minMarks}`;
      if (key !== lastKey) {
        lastKey = key;
        canvas.dataset.pills = String(out.sessions);
        canvas.dataset.bursts = String(out.segments);
        canvas.dataset.working = String(out.working);
        canvas.dataset.arcs = String(out.arcs);
        canvas.dataset.msgs = String(out.msgs);
        canvas.dataset.lanes = String(out.lanes);
        canvas.dataset.fans = String(out.fans);
        canvas.dataset.inboxes = String(out.inboxes);
        canvas.dataset.minMarks = String(out.minMarks);
      }
    };
    raf = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [stage, palette, clockRef, reduced, nights, ticks, gaps]);

  return (
    <div ref={wrapRef} style={{ position: 'absolute', inset: 0 }}>
      <canvas ref={canvasRef} data-testid="hero-stage" aria-hidden />
    </div>
  );
}
