// ═══════════════════════════════════════════════════════════════════════════
// src/lib/viz/agentKey.ts — one canonical identity for an agent across all
// five /viz surfaces.
//
// The bus, the run ledger and the workflow registry all name agents slightly
// differently. If org-graph, spawn-tree and cost-map each invent their own
// normalisation, a click on one surface stops resolving on the next — which is
// exactly the cross-surface selection contract in ./selection.
//
// Derived from the LIVE roster (91 distinct names in agent_messages, probed
// 2026-09-06). The shapes that actually occur:
//   ceo · donna · cos.work_queue                       -> hubs
//   health · growth · school · life-ops · ai-foundry    -> domain seats
//   account-creator · telegram-operator · harness       -> shared services
//   project/god-mind · project/cpn-cert-mastery         -> project seats
//   health-worker · school-agent · mba-office-worker    -> domain workers
//   worker:school-4.0-strategy-r3 · ceo-worker-portfolio-> ad-hoc workers
//   drainer:mbp:fleet:5347f889 · fleet:95f787de         -> infra runners
//
// DELIBERATE DEVIATION FROM THE SPEC, flagged rather than silently taken:
// the spec's normalizeAgent says "strip domain/, project/" but its agentTier
// says "service = ... project/*". Those cannot both hold. We strip `domain/`
// (an unambiguous alias for the same seat) and PRESERVE `project/` (a distinct
// seat that also appears under its bare slug in the same table — merging them
// would silently fuse two real senders into one node).
// ═══════════════════════════════════════════════════════════════════════════

import { DOMAINS, DOMAIN_IDS } from '@/config/domains';
import { normalizeAgent } from './agentName';
import type { AgentTier } from './types';
import type { VizPalette } from './palette';

/** The two gravity wells. 311 + 234 inbound messages between them. */
const HUB_KEYS = new Set(['ceo', 'donna']);

/** Shared-service seats every domain can reach (registry `type: shared-service`). */
const SERVICE_KEYS = new Set([
  'account-creator',
  'telegram-operator',
  'harness',
  'linkedin',
  'ea',
  'email',
  'architect',
  'warden',
  'fleet-drainer',
  'agent-bus-probe',
]);

/** Prefixes that mark a seat as a hub even with a suffix (cos.work_queue). */
const HUB_PREFIXES = ['cos.', 'chief_of_staff', 'clawd-ceo'];

// normalizeAgent lives in ./agentName (no imports), so a module that only
// needs the canonical key (replay.ts, and through it the Showcase hero) does
// not pull the domain registry into its chunk. Re-exported for every caller.
export { normalizeAgent };

/**
 * The host segment of a colon-addressed runner key.
 * `drainer:mbp:fleet:5347f889` -> `mbp`. Returns null when there is no
 * `<prefix>:<host>:<role>` shape.
 */
export function agentHost(key: string): string | null {
  const parts = normalizeAgent(key).split(':');
  return parts.length >= 3 && parts[1] ? parts[1] : null;
}

/**
 * The role segment of a colon-addressed runner key.
 * `drainer:mbp:fleet:5347f889` -> `fleet`.
 */
export function agentRole(key: string): string | null {
  const parts = normalizeAgent(key).split(':');
  return parts.length >= 3 && parts[2] ? parts[2] : null;
}

/** True when `key` starts with `id` at a token boundary (-, :, ., /, or end). */
function startsAtBoundary(key: string, id: string): boolean {
  if (!key.startsWith(id)) return false;
  if (key.length === id.length) return true;
  return /[-:./]/.test(key.charAt(id.length));
}

// Longest-first so `mba-office` wins over a hypothetical `mba`, and
// `ai-foundry` is never shadowed.
const DOMAIN_IDS_BY_LENGTH = [...DOMAINS.map((d) => d.id)].sort(
  (a, b) => b.length - a.length,
);

function isHub(key: string): boolean {
  if (HUB_KEYS.has(key)) return true;
  return HUB_PREFIXES.some((p) => key === p || key.startsWith(p));
}

/**
 * The domain a key belongs to, or null.
 *
 * Hubs return null on purpose: `donna` IS a DOMAINS id, but on these surfaces
 * she is a hub at the centre, not a wedge on the domain ring. Letting her claim
 * a wedge would put a 234-inbound gravity well on the rim.
 *
 * Resolution order: exact id -> strip a `worker:` / `ceo-worker-` prefix and
 * re-match -> boundary-prefix match (`health-worker` -> health,
 * `school-4.0-strategy-r3` -> school).
 */
export function agentDomain(rawKey: string): string | null {
  const key = normalizeAgent(rawKey);
  if (isHub(key)) return null;
  if (DOMAIN_IDS.has(key)) return key;

  let probe = key;
  if (probe.startsWith('worker:')) probe = probe.slice('worker:'.length);
  else if (probe.startsWith('ceo-worker-')) probe = probe.slice('ceo-worker-'.length);
  else if (probe.startsWith('project/')) probe = probe.slice('project/'.length);
  if (DOMAIN_IDS.has(probe)) return probe;

  for (const id of DOMAIN_IDS_BY_LENGTH) {
    if (startsAtBoundary(probe, id)) return id;
  }
  return null;
}

/**
 * Which ring a node sits on.
 *
 * hub     — ceo / donna / cos.*
 * domain  — resolves to a DOMAINS id AND is not obviously an ad-hoc worker
 * service — a named shared service, or a `project/` seat
 * worker  — the long tail: `worker:*`, `*-worker`, `fleet:*`, `task:*`,
 *           `drainer:*`, one-off session names
 *
 * NOTE the radial layout ALSO promotes any node with fan-in >= 5 to the domain
 * ring regardless of tier — see ./layout. Tier is identity; ring is geometry.
 */
export function agentTier(rawKey: string): AgentTier {
  const key = normalizeAgent(rawKey);
  if (isHub(key)) return 'hub';
  if (SERVICE_KEYS.has(key)) return 'service';
  if (key.startsWith('project/')) return 'service';

  const workerish =
    key.startsWith('worker:') ||
    key.startsWith('ceo-worker') ||
    key.startsWith('fleet') ||
    key.startsWith('task:') ||
    key.startsWith('drainer:') ||
    key.endsWith('-worker') ||
    key.endsWith('-session') ||
    key.endsWith('-task');

  if (DOMAIN_IDS.has(key)) return 'domain';
  if (workerish) return 'worker';
  if (agentDomain(key) !== null && key.endsWith('-agent')) return 'domain';
  return 'worker';
}

const DOMAIN_COLOR = new Map(DOMAINS.map((d) => [d.id, d.color]));

/**
 * The categorical colour for a node.
 *
 * Domain seats get their dashboard hex (the same one /org and the sidebar use,
 * so the vocabulary carries across surfaces). Everything else stays on the
 * neutral ink ramp — per the visual language, ~90% of every frame is dim and
 * saturation is spent only on the hot path.
 */
export function agentColor(rawKey: string, palette: VizPalette): string {
  const key = normalizeAgent(rawKey);
  const tier = agentTier(key);
  if (tier === 'hub') return palette.ink2;
  const dom = agentDomain(key);
  if (dom) return DOMAIN_COLOR.get(dom) ?? palette.ink3;
  if (tier === 'service') return palette.ink3;
  return palette.ink4;
}

/** Short display label: drops a `project/` prefix and any trailing run hash. */
export function agentLabel(rawKey: string): string {
  const key = normalizeAgent(rawKey);
  const noPrefix = key.startsWith('project/') ? key.slice('project/'.length) : key;
  return noPrefix.replace(/[:-][0-9a-f]{6,}$/i, '');
}
