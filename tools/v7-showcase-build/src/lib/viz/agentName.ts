// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/agentName.ts — the canonical key for an agent name, with NO
// imports. agentKey.ts re-exports it; replay.ts imports it from here so the
// replay helpers (and the Showcase hero that uses them) never pull
// @/config/domains into a page chunk (2026-10-05 privacy review: the domain
// registry's seat words were copied into a chunk only the Showcase loads).
// ═══════════════════════════════════════════════════════════════════════════
/**
 * Canonical key for an agent name.
 *
 * Lowercases, trims, collapses whitespace, and strips a leading `domain/`.
 * Everything else is preserved verbatim so two genuinely-different senders
 * never collapse into one node. Empty / non-string input returns `'unknown'`
 * rather than throwing — a viz must never crash on a dirty row.
 */
export function normalizeAgent(raw: unknown): string {
  if (typeof raw !== 'string') return 'unknown';
  let k = raw.trim().toLowerCase().replace(/\s+/g, '-');
  if (k.startsWith('domain/')) k = k.slice('domain/'.length);
  k = k.replace(/^\/+|\/+$/g, '');
  return k.length > 0 ? k : 'unknown';
}
