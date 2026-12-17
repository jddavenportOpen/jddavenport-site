'use client';

// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/palette.ts — resolve the .viz-surface CSS tokens into concrete
// rgb() strings a canvas can actually draw with.
//
// Canvas 2D cannot read `var(--viz-accent)`. The tokens are authored once in
// viz-surface.css (in oklch, with a scoped light override) and resolved here
// through the browser's own computed-style engine, so:
//   • one source of truth for colour (the stylesheet, not a TS hex table)
//   • flipping data-theme re-resolves every VIZ token with no redraw code
//   • no surface ever hardcodes a hex, which is the house rule
//
// Scope of the light path, stated honestly: this resolves the SCOPED
// `.viz-surface` light override only. NC6 has no cockpit-wide light theme and
// nothing in the app ever sets `data-theme` — globals.css has no
// `:root[data-theme='light']` block for the shell tokens, so forcing the
// attribute on gives a light canvas inside a dark shell. `theme: 'light'` on
// the palette below therefore means "the viz tokens resolved light", never
// "the cockpit is in light mode". Full note + the precondition list:
// src/components/viz/viz-surface.css header.
//
// The mechanism, in two steps -- BOTH are load-bearing:
//   1. A probe element with `color: var(--x)` resolves the cascade, so the
//      scoped `.viz-surface` / `[data-theme='light']` override is honoured.
//      Reading the custom property directly hands back the literal `oklch(...)`
//      declaration instead.
//   2. The computed string is then rasterised through a 1x1 canvas and read
//      back as sRGB bytes. This step is NOT optional: measured 2026-09-06 in
//      Chromium, `getComputedStyle().color` on an oklch() source serialises as
//      `lab(3.36% 0.51 1.11)`, and a token authored as rgba() comes back as
//      `#ffffffed`. Neither parses as rgb(), so withAlpha() and mixColors()
//      would silently no-op -- and "resting elements are drawn at ink-4" is the
//      entire dim-by-default rule. The readback normalises every colour space,
//      every notation, and preserves alpha.
// ═══════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from 'react';
import { interpolateRgb } from 'd3-interpolate';
import { clamp, logNorm } from './math';

/** Every token a viz surface may draw with, resolved to a paintable string. */
export interface VizPalette {
  canvas: string;
  surface: string;
  ink1: string;
  ink2: string;
  ink3: string;
  ink4: string;
  line: string;
  accent: string;
  working: string;
  ready: string;
  attention: string;
  error: string;
  /** Multiplier applied to additive glow (1.0 dark, .55 light). */
  glowAlpha: number;
  /** 'dark' | 'light' — which resolution produced these values. */
  theme: 'dark' | 'light';
}

const VAR_NAMES = {
  canvas: '--viz-canvas',
  surface: '--viz-surface',
  ink1: '--viz-ink-1',
  ink2: '--viz-ink-2',
  ink3: '--viz-ink-3',
  ink4: '--viz-ink-4',
  line: '--viz-line',
  accent: '--viz-accent',
  working: '--viz-working',
  ready: '--viz-ready',
  attention: '--viz-attention',
  error: '--viz-error',
} as const;

/**
 * SSR / test fallback. These are the DARK values from viz-surface.css written
 * out as rgb — used only when there is no DOM to resolve against. A surface
 * that renders with these and then re-resolves on mount shows no flash because
 * they match the stylesheet.
 */
export const FALLBACK_PALETTE: VizPalette = {
  canvas: 'rgb(12, 11, 10)',
  surface: 'rgb(23, 21, 15)',
  ink1: 'rgba(255, 255, 255, 0.93)',
  ink2: 'rgba(255, 255, 255, 0.66)',
  ink3: 'rgba(255, 255, 255, 0.5)',
  ink4: 'rgba(255, 255, 255, 0.26)',
  line: 'rgba(255, 255, 255, 0.07)',
  accent: 'rgb(245, 166, 35)',
  working: 'rgb(125, 176, 199)',
  ready: 'rgb(88, 178, 129)',
  attention: 'rgb(228, 150, 55)',
  error: 'rgb(203, 84, 66)',
  glowAlpha: 1,
  theme: 'dark',
};

const cache = new Map<string, string>();

let rasterCtx: CanvasRenderingContext2D | null | undefined;

function getRasterCtx(): CanvasRenderingContext2D | null {
  if (rasterCtx !== undefined) return rasterCtx;
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    rasterCtx = c.getContext('2d', { willReadFrequently: true });
  } catch {
    rasterCtx = null;
  }
  return rasterCtx;
}

/**
 * Normalise ANY CSS colour notation to `rgba(r, g, b, a)` by painting it and
 * reading the pixel back. Handles oklch / lab / color-mix / #rrggbbaa / named
 * colours identically, which a regex over `rgb()` cannot.
 *
 * Returns the input unchanged when there is no 2D context (SSR, a locked-down
 * test env) so a caller still gets something paintable.
 */
export function toRgbaString(color: string): string {
  if (!color) return color;
  const ctx = getRasterCtx();
  if (!ctx) return color;
  try {
    // Reset to a known value first: per spec an INVALID fillStyle is IGNORED
    // and the previous value stays, so without this a bad input would silently
    // return whatever colour was rasterised last.
    ctx.fillStyle = 'rgba(0, 0, 0, 0)';
    ctx.fillStyle = color;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
  } catch {
    return color;
  }
}

/**
 * Resolve one CSS custom property, in the cascade context of `el`, to a
 * concrete `rgba()` string. Cached per (theme, varName).
 *
 * Returns '' when there is no DOM or the property is undefined, so callers can
 * fall back rather than painting `undefined`.
 */
export function resolveCssColor(el: Element | null, varName: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  const theme = document.documentElement.getAttribute('data-theme') ?? 'auto';
  const key = `${theme}:${varName}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const host = el ?? document.body;
  if (!host) return '';
  const probe = document.createElement('span');
  probe.style.cssText =
    'position:absolute;width:0;height:0;opacity:0;pointer-events:none;';
  probe.style.color = `var(${varName})`;
  host.appendChild(probe);
  let computed = '';
  try {
    computed = window.getComputedStyle(probe).color || '';
  } finally {
    probe.remove();
  }
  const out = computed ? toRgbaString(computed) : '';
  cache.set(key, out);
  return out;
}

function resolveNumber(el: Element | null, varName: string, dflt: number): number {
  if (typeof window === 'undefined') return dflt;
  const host = el ?? document.body;
  if (!host) return dflt;
  const raw = window.getComputedStyle(host).getPropertyValue(varName).trim();
  const n = Number(raw);
  return Number.isFinite(n) ? n : dflt;
}

function readPalette(el: Element | null): VizPalette {
  if (typeof window === 'undefined' || !el) return FALLBACK_PALETTE;
  const theme =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const pick = (k: keyof typeof VAR_NAMES): string =>
    resolveCssColor(el, VAR_NAMES[k]) || FALLBACK_PALETTE[k];
  return {
    canvas: pick('canvas'),
    surface: pick('surface'),
    ink1: pick('ink1'),
    ink2: pick('ink2'),
    ink3: pick('ink3'),
    ink4: pick('ink4'),
    line: pick('line'),
    accent: pick('accent'),
    working: pick('working'),
    ready: pick('ready'),
    attention: pick('attention'),
    error: pick('error'),
    glowAlpha: resolveNumber(el, '--viz-glow-alpha', 1),
    theme,
  };
}

/**
 * Live palette for a `.viz-surface` subtree.
 *
 * Re-resolves on mount, whenever `data-theme` changes on <html>, and on resize
 * (a zoom change can alter computed values). Pass the ref of the element that
 * carries the `.viz-surface` class — resolution happens in ITS cascade, which
 * is what makes the scoped light override apply.
 */
export function useVizPalette(ref: { current: HTMLElement | null }): VizPalette {
  const [palette, setPalette] = useState<VizPalette>(FALLBACK_PALETTE);
  const refresh = useCallback(() => {
    cache.clear();
    setPalette(readPalette(ref.current));
  }, [ref]);

  useEffect(() => {
    refresh();
    if (typeof window === 'undefined') return;

    const mo = new MutationObserver(refresh);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    window.addEventListener('resize', refresh);
    return () => {
      mo.disconnect();
      window.removeEventListener('resize', refresh);
    };
  }, [refresh]);

  return palette;
}

// ── Colour maths ────────────────────────────────────────────────────────────

const RGB_RE = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.%]+))?\s*\)/i;

/** Parse an `rgb()/rgba()` string into channels. Returns null when unparseable. */
export function parseRgb(color: string): { r: number; g: number; b: number; a: number } | null {
  const m = RGB_RE.exec(color);
  if (!m) return null;
  let a = 1;
  if (m[4] != null) {
    a = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    if (!Number.isFinite(a)) a = 1;
  }
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
}

/**
 * Re-alpha a resolved colour. Multiplies into any alpha the token already
 * carries, so `withAlpha(ink4, 0.5)` on a 26%-alpha token yields 13% — which
 * is the intent ("half of the resting ink"), not a reset to 50%.
 */
export function withAlpha(color: string, a: number): string {
  const p = parseRgb(color) ?? parseRgb(toRgbaString(color));
  const alpha = clamp(a, 0, 1);
  if (!p) return color;
  return `rgba(${Math.round(p.r)}, ${Math.round(p.g)}, ${Math.round(p.b)}, ${(p.a * alpha).toFixed(3)})`;
}

/** Blend two resolved colours in sRGB. `t` is clamped to 0..1. */
export function mixColors(a: string, b: string, t: number): string {
  try {
    // d3-interpolate only understands CSS Color Level 3, so an oklch()/lab()
    // input must be rasterised first or the interpolation silently degrades.
    const out = interpolateRgb(toRgbaString(a), toRgbaString(b))(clamp(t, 0, 1));
    return out || (t < 0.5 ? a : b);
  } catch {
    return t < 0.5 ? a : b;
  }
}

/**
 * The latency ramp: fast is BRIGHT AND GREEN, slow is DIM AND GREY.
 *
 * Range: 30s .. 86,400s on a log scale. The spec named 72,000s as the ceiling;
 * the live data actually reaches 205,822s (measured), so anything past a day
 * is pinned fully dim rather than pretending the ramp still discriminates up
 * there. Below 30s everything is "instant" and gets the full bright end.
 *
 * `null` (never answered) is the working hue at .6 — it is in flight, not slow.
 */
export const LATENCY_MIN_S = 30;
export const LATENCY_MAX_S = 86_400;

export function latencyColor(seconds: number | null, palette: VizPalette): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return withAlpha(palette.working, 0.6);
  }
  const t = logNorm(seconds, LATENCY_MIN_S, LATENCY_MAX_S);
  const hue = mixColors(palette.ready, palette.ink4, t);
  const alpha = 0.9 - 0.65 * t;
  return withAlpha(hue, alpha);
}

/** Convenience for surfaces that need the ref-free read (e.g. a one-off draw). */
export function readPaletteFrom(el: HTMLElement | null): VizPalette {
  return readPalette(el);
}
