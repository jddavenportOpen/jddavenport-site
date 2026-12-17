// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/math.ts — the pure numeric kernel every /viz canvas shares.
//
// Everything here is deterministic and side-effect free so it can be unit
// tested without a DOM. The two load-bearing rules from the visual language:
//   • every watched value moves by EXPONENTIAL APPROACH, never a linear tween
//   • ambient drift is a PURE FUNCTION of (id, t) so layout stays stable
//     across re-renders and across the five surfaces
// ═══════════════════════════════════════════════════════════════════════════

/** Clamp `v` into [min, max]. NaN-safe (returns `min`). */
export function clamp(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return min;
  return v < min ? min : v > max ? max : v;
}

/** Linear interpolation. `t` is NOT clamped — callers that need it use clamp. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Exponential approach — the ONLY interpolation used for anything a human
 * watches (camera, node radius, edge alpha, scrubber head). `k` is the
 * per-frame fraction of the remaining distance; 0.08 is the house value.
 *
 * Snaps when within 1e-4 so a value actually settles instead of asymptoting
 * forever and keeping the rAF loop dirty.
 */
export function approach(cur: number, target: number, k = 0.08): number {
  const next = cur + (target - cur) * clamp(k, 0, 1);
  return Math.abs(target - next) < 1e-4 ? target : next;
}

/**
 * Normalise `v` onto 0..1 across [min, max] on a LOG scale.
 *
 * Reply latency spans 0.05s .. 205,822s in the real data (measured), so a
 * linear ramp puts 99% of edges in the first pixel of the gradient. Values at
 * or below `min` return 0, at or above `max` return 1.
 */
export function logNorm(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 0;
  const lo = Math.max(min, 1e-6);
  const hi = Math.max(max, lo * 1.000001);
  if (v <= lo) return 0;
  if (v >= hi) return 1;
  return (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
}

/**
 * FNV-1a 32-bit hash. Deterministic across runs and platforms — this is what
 * makes wedge placement, drift phase and jitter stable, so a re-render never
 * reshuffles the graph.
 */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    // 32-bit FNV prime multiply, done with shifts to stay in int32 range.
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}

/** A stable 0..2pi phase for an id. Same id, same phase, forever. */
export function seededPhase(id: string): number {
  return (hashString(id) % 100000) / 100000 * Math.PI * 2;
}

/**
 * The one piece of ambient motion in the system: a ~1.5px sine drift with a
 * per-id phase and a 6..9s period. Pure in (id, t), so it never accumulates
 * and never fights the layout.
 */
export function driftOffset(
  id: string,
  tMs: number,
  ampPx = 1.5,
): { dx: number; dy: number } {
  const phase = seededPhase(id);
  const periodMs = 6000 + (hashString(`${id}:p`) % 3000);
  const w = (tMs / periodMs) * Math.PI * 2;
  return {
    dx: Math.cos(w + phase) * ampPx,
    dy: Math.sin(w * 0.73 + phase * 1.31) * ampPx,
  };
}

/** Median of a numeric array. Returns null for an empty array. Non-mutating. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Mean of a numeric array. Returns null for an empty array. */
export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

// ── Formatters (Geist Mono `.tabular` is applied by the caller) ─────────────

/** "1.4s" / "2m 05s" / "1h 12m" / "3d 4h". Negative and NaN clamp to "0s". */
export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const s = ms / 1000;
  if (s < 1) return `${Math.round(ms)}ms`;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(Math.round(s % 60)).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

/** "$0.0042" / "$1.24" / "$318" — precision scales down as the number grows. */
export function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return '$0';
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a === 0) return '$0';
  if (a < 0.01) return `${sign}$${a.toFixed(4)}`;
  if (a < 10) return `${sign}$${a.toFixed(2)}`;
  if (a < 1000) return `${sign}$${a.toFixed(0)}`;
  return `${sign}$${(a / 1000).toFixed(1)}k`;
}

/** "938" / "2.1k" / "1.7M". */
export function fmtCount(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a < 1000) return `${sign}${Math.round(a)}`;
  if (a < 1_000_000) return `${sign}${(a / 1000).toFixed(a < 10_000 ? 1 : 0)}k`;
  return `${sign}${(a / 1_000_000).toFixed(1)}M`;
}
