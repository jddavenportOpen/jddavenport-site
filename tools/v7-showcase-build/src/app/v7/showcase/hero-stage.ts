// ═══════════════════════════════════════════════════════════════════════════
// hero-stage.ts — the Showcase hero's model: one recorded day as a stage of
// role lanes on a COMPRESSED clock. Pure; HeroStage.tsx draws it.
//
// Why compressed, not skipped (2026-10-05 polish). The day's agent sessions
// last seconds (median 12 s) and arrive in bursts. A linear one-hour window
// showed ~13 dim pills on an empty grid, and jumping the quiet stretches cut
// the picture. Here every minute of the day has a weight: 1 when anything
// started, ran or talked in it, QUIET_WEIGHT otherwise. A pill sits at its
// compressed position, so a quiet hour is a sliver and a busy minute is full
// width: the stage is always busy, and nothing is cut or invented. The clock
// readout maps the compressed position back to the real time.
//
// A busy minute is WIDER when more sessions started in it (up to 4 units), so a
// burst of eight cron sessions in one minute spreads out instead of stacking.
//
// Lanes are ROLES, not runs: one lane per agent (operator) or per generic role
// word (recruiter: lanes that share a word merge), busiest first, the rest in
// one "Other agents" lane. A lane never re-casts during play. A lane's sessions
// spread over tracks in proportion to how busy it was (one track per
// RUNS_PER_TRACK sessions, at most MAX_TRACKS): the day's busiest role is a
// thick band of work, a quiet one a single line. Nothing is invented: every
// pill is one real session on its own role's lane.
//
// Where it opens: "the org works while I sleep". The hour it opens on is the
// one with the most DIFFERENT lanes at work (then the most sessions), taken from
// the local night when the night had real work, else from the whole day.
//
// BURSTS (2026-10-05 polish, round 2). Most sessions last ~12 s, so even on a
// compressed clock one session is a few pixels: the phone hero read as ~20
// green dots on a dark grid. A lane's sessions now draw as BURSTS: each session
// is at least a fixed number of PIXELS wide (24 on a phone), sessions whose
// drawn spans touch merge into one segment, and the segment is as tall as the
// most sessions open at once in it (buildBursts: the concurrency steps). "Agents working now" is
// counted from the SAME open spans (workingAt), so the counter never disagrees
// with what is drawn at the playhead.
//
// THE WHOLE NIGHT ON SCREEN (2026-10-05 round 3). The stage zoomed to a fixed
// number of pixels per unit, so a phone showed about two hours of the night
// and an iPad 3-5 AM. Now the model names a FOCUS window: the local night
// (22:00-06:00) when it held real work, else the busiest eight hours. The
// renderer zooms so that the focus fills the stage, on every viewport. Lanes
// are ranked by the sessions they ran IN the focus window (then the day), so
// the agents that worked the night are the ones with their own lane and
// colour. The loop plays from just before the focus to just after it; it
// opens with most of the night already drawn and the last of it playing.
//
// ARCS (round 3). A message on the bus is an arc between its two lanes, and a
// spawn (a session starting subagents) sprouts arcs off its lane. The bus
// names its endpoints with prefixes the ledger does not ("worker:<agent>",
// "ceo-worker:<agent>"), so no arc ever resolved; resolveAgent strips them,
// and an endpoint with no lane of its own is "Other agents" (another agent,
// which is what it is), never dropped.
//
// ROUND 4 (2026-10-05 design review, 7 must-fixes on the hero):
//   - THE MORNING HAND-OFF. The night itself carries no messages and no
//     spawns on the bus (the 2026-10-05 replay: the reports land at 06:52 and
//     07:56, the fan-outs at 06:54 and 08:00), so a frame inside the night had
//     no arc to draw and none may be invented. The focus now runs from the
//     night's start to the last message or spawn of the morning hand-off (up
//     to HANDOFF_MAX_MIN after the night ends), and play opens just before
//     that last hand-off: the whole night is drawn to the left, the reports
//     and fan-outs that close it land in the first seconds.
//   - A LANE EARNS ITS ROW. A lane is its own row only with MIN_LANE_MARKS
//     separate marks in the replayed window (counted at a phone's zoom; a
//     message landing in its inbox is a mark) or BAND_MIN_SESSIONS sessions;
//     everything else is Other agents, which now has a colour of its own. A
//     row holding one mark (Warden: 7 sessions in one minute) was 15% of the
//     stage each.
//   - ARCS ARE ANCHORED. A message is drawn from the sender's session that was
//     open when it was sent (a sender with no session then, a script, has no
//     capsule to anchor on and is not drawn) to the receiver's session open
//     when it answered, or, when it had not answered by then, to the
//     receiver's inbox on its row at the send time. A message's lane never
//     holds an empty row open: the arc is drawn only when both rows have work
//     on stage.
//   - COUNTERS COUNT FROM THE FOCUS START ("since 10 PM"), so a counter never
//     claims sessions the stage does not show.
//
// ROUND 5 (2026-10-06 design review):
//   - ONE WINDOW. The hero said "137 sessions since 10 PM" and the stat row
//     under it "98 overnight": two windows (10 PM to the replay clock, and
//     the producer's own overnight), read as an error. Both numbers now come
//     from the stage's pills: the counters from the focus start to the clock
//     (the label says "to 8:30 AM"), the stat row's from the focus start to
//     the night's end (windowSessions, "98 between 10 PM and 6 AM"), so the
//     stat can never exceed the counters' final frame.
//   - THE AXIS SAYS WHERE IT IS COMPRESSED. A quiet stretch (QUIET_GAP_MIN
//     minutes or more with nothing running) is a sliver of the stage, so the
//     hour ticks fell at irregular steps with nothing marking why. quietGaps
//     names those stretches (HeroStage draws a break at each), and axisMarks
//     labels the hours at ONE even step (1, 2, 3, 4 or 6 hours) everywhere.
// ═══════════════════════════════════════════════════════════════════════════

import { MS_PER_MINUTE } from '@/lib/viz/replay';
import type { RunState } from '@/lib/viz/types';
import type { ReplayView } from './recruiter-doors';

export const MINUTES = 1440;
/** Weight of a minute in which nothing happened. */
export const QUIET_WEIGHT = 0.06;
/** Weight of a minute in which sessions were only OPEN (nothing started, no
 *  message, no spawn): round 4. A long fleet run (06:09-08:01) made every one
 *  of its minutes full width, so the morning hand-off took more of the stage
 *  than the whole night and drew one giant capsule. */
export const OPEN_WEIGHT = 0.3;
/** A pill is at least this wide (compressed minutes). */
export const MIN_PILL_UNITS = 0.35;
/** Lanes drawn, the last one shared by everyone else. */
export const MAX_LANES = 10;
export const OTHER_LANE = 'Other agents';
/** The busiest-window helper's default span. */
export const DENSE_WINDOW_MIN = 60;
/** The focus when the night was quiet: the busiest this many minutes. */
export const FOCUS_MIN = 480;
/** The focus plays in about this many seconds at the least (the speed rises
 *  with a long focus, never falls below SPEED_UNITS_PER_S). Superseded by
 *  DAY_PLAY_S below for the loop's own speed (2026-12-21 day-and-night
 *  round); still read for openX/refX's OPEN_AT fraction of the focus. */
export const FOCUS_PLAY_S = 30;
/** The whole day's loop (2026-12-21: "should we showcase it building during
 *  the day too? not just at night") plays in about this many seconds at the
 *  least — longer than FOCUS_PLAY_S because it is a longer loop, not a
 *  slower one; never falls below SPEED_UNITS_PER_S. */
export const DAY_PLAY_S = 60;
/** Where the hero opens: this share of the way through the focus (a focus
 *  with a morning hand-off opens just before its last hand-off instead). */
export const OPEN_AT = 0.82;
/** The morning hand-off: a message or spawn this many minutes or fewer after
 *  the night ends extends the focus to the last of them, plus a pad. */
export const HANDOFF_MAX_MIN = 180;
export const HANDOFF_PAD_MIN = 20;
/** Seconds of play from the opening frame to the last hand-off. */
export const OPEN_BACK_S = 0.6;
/** A lane is its own row only with this many separate marks in the replayed
 *  window (counted at REF_ROOM_PX, a phone's stage)... */
export const MIN_LANE_MARKS = 4;
/** ...or this many sessions in it (a band of work whose sessions merge into a
 *  few wide marks is not a wasted row). */
export const BAND_MIN_SESSIONS = 24;
/** Whatever the rule says, the busiest this many keep their rows (a small
 *  day is never a stage of one "Other agents" row). */
export const MIN_OWN_LANES = 2;
/** The phone stage marks are counted at: px left of the playhead, the
 *  smallest a session is drawn, and the gap that merges two. */
export const REF_ROOM_PX = 360;
export const REF_MIN_PX = 12;
export const REF_GAP_PX = 4;
/** Zoom limits (px per compressed minute); HeroStage draws with these. */
export const PPU_MIN = 0.6;
export const PPU_MAX_PHONE = 9;
export const PPU_MAX_WIDE = 16;
/** A message is anchored on a session open within this many minutes of it. */
export const ANCHOR_TOL_MIN = 2;
/** Playback speed, compressed minutes per second. */
export const SPEED_UNITS_PER_S = 4.5;
/** A busy minute is at most this wide (units), at one more unit per two starts. */
export const MAX_MINUTE_UNITS = 4;
/** A lane's sessions spread over at most this many tracks... */
export const MAX_TRACKS = 6;
/** ...one per this many sessions that day (overlaps add one when needed). */
export const RUNS_PER_TRACK = 24;
/** The night is where the hero opens when it held at least this many sessions. */
export const NIGHT_MIN_SESSIONS = 12;
/** Sessions the ledger could not attribute to an agent: short headless jobs
 *  (cron runs, classifiers). Named for what they are, not for the gap. */
export const UNATTRIBUTED = 'Background jobs';
/** The recruiter door's word for an anonymous seat; it joins OTHER_LANE
 *  rather than leading the stage as a lane called "Agent". */
export const ANON_ROLE = 'Agent';

/** Short words written in capitals when a slug becomes a display name. */
const ACRONYMS: Record<string, string> = {
  ai: 'AI', api: 'API', byu: 'BYU', ceo: 'CEO', cpn: 'CPN', ea: 'EA', gpt: 'GPT', llm: 'LLM', mba: 'MBA',
  mcp: 'MCP', nc6: 'NC6', os: 'OS', pm: 'PM', ppt: 'PPT', qa: 'QA', ui: 'UI', ux: 'UX', vc: 'VC',
};

/** An operator lane label as a person reads it: "shared-services" ->
 *  "Shared services", "qa-agent" -> "QA agent", the ledger's "other" ->
 *  "Background jobs". A label that is already words is kept as it is. */
export function displayName(raw: string): string {
  const s = raw.trim();
  if (!s) return s;
  if (s.toLowerCase() === 'other') return UNATTRIBUTED;
  if (!/^[a-z0-9][a-z0-9._/-]*$/.test(s)) return s;
  const base = s.split('/').filter(Boolean).pop() ?? s;
  const words = base.split(/[-_.]+/).filter(Boolean)
    .map((w) => ACRONYMS[w] ?? (/\d/.test(w) ? w.toUpperCase() : w));
  if (!words.length) return s;
  if (words[0] === words[0].toLowerCase()) words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);
  return words.join(' ');
}

export interface StageLane {
  id: string;
  label: string;
  /** Sessions in this lane that day. */
  runs: number;
  /** Tracks the lane's overlapping sessions need (1..MAX_TRACKS). */
  tracks: number;
  /** Colour slot (0 = the focus window's busiest lane); -1 for Other agents,
   *  which is drawn neutral. */
  tone: number;
  /** Sessions it ran inside the focus window. */
  focusRuns: number;
  /** Sessions it ran inside the replayed (loop) window: the count its label
   *  shows, so a row never claims more than the stage draws. */
  loopRuns: number;
}

export interface StagePill {
  lane: number;
  /** Which of the lane's tracks it sits on. */
  track: number;
  /** Real start / end, ms epoch. `e` is null for a run still open at day end. */
  s: number;
  e: number | null;
  /** Compressed start / end. */
  x0: number;
  x1: number;
  state: RunState;
  tools: number;
  /** The agent key (operator slug or the recruiter door's minted id), for
   *  "agents at work so far". Never drawn. */
  agent: string;
}

export interface StageArc {
  from: number;
  to: number;
  /** When it was sent (compressed), on the sender's open session. */
  x: number;
  /** When the receiver answered it, on the receiver's session open then;
   *  null when it was not answered that day. Until the playhead reaches it the
   *  message sits in the receiver's inbox, drawn on its row at the send time. */
  toX: number | null;
}

export interface StageMark {
  lane: number;
  x: number;
}

export interface Stage {
  day: string;
  dayStart: number;
  lanes: StageLane[];
  /** Sorted by x0. */
  pills: StagePill[];
  /** Bus messages between two lanes, sorted by x. */
  arcs: StageArc[];
  /** Spawns, sorted by x. */
  marks: StageMark[];
  /** cum[m] = compressed position of the start of minute m (length 1441). */
  cum: Float64Array;
  weight: Float64Array;
  /** First activity .. last activity end (compressed). */
  startX: number;
  endX: number;
  /** The focus window (the night, else the busiest hours), compressed. Used
   *  to pick which lanes earn a row and where play opens; the renderer zooms
   *  to the LOOP below, not to this span. */
  focusX0: number;
  focusX1: number;
  /** The loop: the whole day's activity, startX to endX. The renderer zooms
   *  so this span fills the stage — day and night both play. */
  loopX0: number;
  loopX1: number;
  /** Where play opens (most of the focus drawn, the rest about to play), and
   *  the reduced-motion still frame (the whole focus drawn). */
  openX: number;
  stillX: number;
  /** True when the focus is the local night. */
  opensAtNight: boolean;
  /** True when the focus runs on into the morning hand-off. */
  handoff: boolean;
  /** Real time of the focus start: the counters count from here. */
  focusT0: number;
  /** Real time of the focus end (the night's end, or the end of its morning
   *  hand-off). */
  focusT1: number;
  /** Real time the NIGHT ends inside the focus (6 AM), null when the focus is
   *  not the night: the end of the stat row's window (windowSessions). */
  nightT1: number | null;
  /** Playback speed, compressed minutes per second. */
  speed: number;
  /** Longest pill, for culling (compressed). */
  maxSpan: number;
  /** Sessions started in each minute, and the busiest minute's count (the
   *  pulse along the foot of the stage). */
  perMinute: number[];
  peakPerMinute: number;
}

const clampMinute = (m: number) => Math.max(0, Math.min(MINUTES, m));

/** px per compressed minute so that `units` fill `room` px (clamped). The
 *  stage passes the whole loop window (round 4: the playhead SWEEPS a fixed
 *  window instead of the window scrolling under a fixed playhead). */
export function zoomFor(room: number, units: number, wide: boolean): number {
  const ppu = room / Math.max(1, units);
  return Math.max(PPU_MIN, Math.min(wide ? PPU_MAX_WIDE : PPU_MAX_PHONE, ppu));
}

/** Separate marks a list of sessions draws as at a zoom: sessions at least
 *  `minUnits` wide that overlap or sit within `gapUnits` merge (buildBursts'
 *  rule). `spans` sorted by start. */
export function markCount(spans: readonly { x0: number; x1: number }[], minUnits: number, gapUnits: number): number {
  let n = 0;
  let end = -Infinity;
  for (const p of spans) {
    const pe = Math.max(p.x1, p.x0 + minUnits);
    if (n && p.x0 <= end + gapUnits) end = Math.max(end, pe);
    else { n += 1; end = pe; }
  }
  return n;
}

/** Real ms -> compressed position. */
export function xAt(stage: Pick<Stage, 'dayStart' | 'cum' | 'weight'>, t: number): number {
  const m = clampMinute((t - stage.dayStart) / MS_PER_MINUTE);
  const mi = Math.floor(m);
  if (mi >= MINUTES) return stage.cum[MINUTES];
  return stage.cum[mi] + (m - mi) * stage.weight[mi];
}

/** Compressed position -> real ms (the inverse of xAt). */
export function tAt(stage: Pick<Stage, 'dayStart' | 'cum' | 'weight'>, x: number): number {
  const { cum } = stage;
  if (x <= 0) return stage.dayStart;
  if (x >= cum[MINUTES]) return stage.dayStart + MINUTES * MS_PER_MINUTE;
  let lo = 0;
  let hi = MINUTES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= x) lo = mid; else hi = mid;
  }
  const frac = (x - cum[lo]) / (stage.weight[lo] || 1);
  return stage.dayStart + (lo + Math.min(1, frac)) * MS_PER_MINUTE;
}

/** Start minute of the busiest `span`-minute window by sessions started. */
export function densestWindow(started: readonly number[], span = DENSE_WINDOW_MIN): number {
  let sum = 0;
  for (let m = 0; m < Math.min(span, started.length); m++) sum += started[m] ?? 0;
  let best = sum;
  let at = 0;
  for (let m = span; m < started.length; m++) {
    sum += (started[m] ?? 0) - (started[m - span] ?? 0);
    if (sum > best) { best = sum; at = m - span + 1; }
  }
  return at;
}

const isNightHour = (h: number) => h >= 22 || h < 6;

/** The focus window, in minutes [m0, m1): the longest stretch of local night
 *  that held the most sessions, when the night held NIGHT_MIN_SESSIONS or
 *  more; else the busiest FOCUS_MIN minutes of the day. A night focus runs on
 *  into the MORNING HAND-OFF: when messages or spawns (`events`, minutes)
 *  happen up to HANDOFF_MAX_MIN after the night ends, the focus ends
 *  HANDOFF_PAD_MIN after the last of them, and `handoffM` is that minute. */
export function focusWindow(started: readonly number[], night: readonly boolean[], events: readonly number[] = []):
  { m0: number; m1: number; atNight: boolean; handoffM: number | null } {
  const n = Math.min(MINUTES, started.length);
  const nightSessions = started.reduce((k, x, m) => k + (night[m] ? x : 0), 0);
  if (nightSessions >= NIGHT_MIN_SESSIONS) {
    let best: { m0: number; m1: number; sessions: number } | null = null;
    let m0 = -1;
    let sessions = 0;
    for (let m = 0; m <= n; m++) {
      const on = m < n && night[m];
      if (on && m0 < 0) { m0 = m; sessions = 0; }
      if (on) sessions += started[m] ?? 0;
      if (!on && m0 >= 0) {
        if (!best || sessions > best.sessions || (sessions === best.sessions && m - m0 > best.m1 - best.m0)) {
          best = { m0, m1: m, sessions };
        }
        m0 = -1;
      }
    }
    if (best) {
      const after = events.filter((m) => m >= best!.m1 && m < Math.min(n, best!.m1 + HANDOFF_MAX_MIN));
      const last = after.length ? Math.max(...after) : null;
      return { m0: best.m0, m1: last == null ? best.m1 : Math.min(n, last + HANDOFF_PAD_MIN), atNight: true,
        handoffM: last };
    }
  }
  const span = Math.min(FOCUS_MIN, n);
  const m0 = densestWindow(started, span);
  return { m0, m1: m0 + span, atNight: false, handoffM: null };
}

/** A bus endpoint as a lane's agent key. The bus writes "worker:<agent>",
 *  "ceo-worker:<agent>" and similar where the ledger writes "<agent>"; the
 *  part after the last colon (then after the last slash) is tried in turn.
 *  null when nothing matches (the caller puts it on Other agents). */
export function resolveAgent(key: string, known: ReadonlyMap<string, number>): number | null {
  if (known.has(key)) return known.get(key)!;
  const afterColon = key.slice(key.lastIndexOf(':') + 1);
  if (known.has(afterColon)) return known.get(afterColon)!;
  const afterSlash = afterColon.slice(afterColon.lastIndexOf('/') + 1);
  if (known.has(afterSlash)) return known.get(afterSlash)!;
  return null;
}

/** The stage for one day. `byRole` merges lanes that share a label (recruiter
 *  mode: the labels are generic role words). `hourOf` is the local hour of an
 *  instant (the device's clock by default). `minMarks` is the marks a lane
 *  needs for a row of its own (MIN_LANE_MARKS). */
export function buildStage(view: ReplayView, opts: { byRole?: boolean; maxLanes?: number;
  hourOf?: (ms: number) => number; minMarks?: number } = {}): Stage {
  const hourOf = opts.hourOf ?? ((ms: number) => new Date(ms).getHours());
  const maxLanes = Math.max(2, opts.maxLanes ?? MAX_LANES);
  const minMarks = Math.max(1, opts.minMarks ?? MIN_LANE_MARKS);
  const dayStart = view.dayStart;
  const dayEnd = dayStart + MINUTES * MS_PER_MINUTE;
  const runs = view.lanes.filter((l) => l.kind === 'run' && l.startMs != null && l.startMs < dayEnd);
  const minuteOf = (ms: number) => Math.floor((ms - dayStart) / MS_PER_MINUTE);
  const inDay = (m: number) => m >= 0 && m < MINUTES;

  // Sessions started per minute, the minutes a message or spawn happened in,
  // and the focus window (the night and its morning hand-off, else the
  // busiest hours).
  const startedAt = new Array<number>(MINUTES).fill(0);
  for (const r of runs) {
    const m = minuteOf(r.startMs as number);
    if (inDay(m)) startedAt[m] += 1;
  }
  const events: number[] = [];
  for (const b of view.bus) {
    const m = minuteOf(Date.parse(b.createdAt));
    if (inDay(m)) events.push(m);
  }
  for (const mk of view.marks) {
    if (mk.kind !== 'spawn') continue;
    const m = minuteOf(Date.parse(mk.t));
    if (inDay(m)) events.push(m);
  }
  const night = Array.from({ length: MINUTES }, (_, m) => isNightHour(hourOf(dayStart + m * MS_PER_MINUTE)));
  const focus = focusWindow(startedAt, night, events);

  // Weights: a minute is full width (wider with more starts) when a session
  // started or a message or spawn happened in it; OPEN_WEIGHT when sessions
  // were only open; QUIET_WEIGHT when nothing ran.
  const busy = new Uint8Array(MINUTES); // 2 = something happened, 1 = only open
  const open = (m0: number, m1: number) => {
    for (let m = Math.max(0, m0); m <= Math.min(MINUTES - 1, m1); m++) busy[m] = Math.max(busy[m], 1);
  };
  for (let m = 0; m < MINUTES; m++) {
    if ((view.started[m] ?? 0) > 0) busy[m] = 2;
    else if ((view.active[m] ?? 0) > 0) busy[m] = Math.max(busy[m], 1);
  }
  for (const r of runs) {
    const s = r.startMs as number;
    const e = r.endMs ?? s;
    open(minuteOf(s), minuteOf(Math.max(s, e)));
    const m = minuteOf(s);
    if (inDay(m)) busy[m] = 2;
  }
  for (const m of events) busy[m] = 2;
  const weight = new Float64Array(MINUTES);
  const cum = new Float64Array(MINUTES + 1);
  for (let m = 0; m < MINUTES; m++) {
    weight[m] = busy[m] === 2 ? Math.min(MAX_MINUTE_UNITS, 1 + Math.max(0, startedAt[m] - 1) * 0.5)
      : busy[m] === 1 ? OPEN_WEIGHT : QUIET_WEIGHT;
    cum[m + 1] = cum[m] + weight[m];
  }
  const base = { dayStart, cum, weight };

  // Every session's compressed span (its lane comes later).
  const spanOf = (r: { startMs: number | null; endMs: number | null }) => {
    const s = r.startMs as number;
    const e = r.endMs != null && r.endMs >= s ? Math.min(r.endMs, dayEnd) : null;
    const x0 = xAt(base, s);
    return { s, e, x0, x1: Math.max(xAt(base, e ?? dayEnd), x0 + MIN_PILL_UNITS) };
  };
  const spans = runs.map(spanOf);

  // Where the stage plays: the focus, the loop around it and where it opens.
  const startX = spans.length ? Math.max(0, Math.min(...spans.map((p) => p.x0)) - 1) : 0;
  const endX = spans.length ? spans.reduce((m, p) => Math.max(m, p.x1), 0) + 1 : cum[MINUTES];
  const focusX0 = cum[focus.m0];
  const focusX1 = cum[Math.min(MINUTES, focus.m1)];
  const span = Math.max(1, focusX1 - focusX0);
  // The loop is the WHOLE day (2026-12-21, JD: "should we showcase it
  // building during the day too? not just at night") — day and night both
  // play, not just a window around the focus. The focus still decides which
  // lanes earn a row (byKey below) and where play opens (openX); it no
  // longer crops what plays. Speed comes from the full loop's span so a
  // longer day does not play slower, just longer (DAY_PLAY_S).
  const loopX0 = startX;
  const loopX1 = endX;
  const loopSpan = Math.max(1, loopX1 - loopX0);
  const speed = Math.max(SPEED_UNITS_PER_S, loopSpan / DAY_PLAY_S);
  // A focus with a morning hand-off opens OPEN_BACK_S of play before its last
  // hand-off (the whole night drawn, the last fan-out landing in the first
  // second) and reaches its end, the first full picture, a few seconds in;
  // any other opens most of the way through.
  const handoffX = focus.handoffM == null ? null : xAt(base, dayStart + focus.handoffM * MS_PER_MINUTE);
  // The first full picture: the focus end (with a hand-off) or the open.
  const refX = Math.max(startX, Math.min(endX, handoffX == null ? focusX0 + OPEN_AT * span : focusX1));
  const openX = handoffX == null ? refX : Math.max(focusX0, Math.min(refX, handoffX) - OPEN_BACK_S * speed);

  // Lanes: one per agent (or role word). Recruiter mode folds the anonymous
  // "Agent" seats into the shared lane: a lane named "Agent" says nothing,
  // and leading the stage with it hid the named roles.
  const keyOf = (l: { agent: string; label: string }) => (opts.byRole ? l.label : l.agent);
  const folded = (l: { label: string }) => !!opts.byRole && l.label.trim() === ANON_ROLE;
  const inFocus = (ms: number) => { const m = minuteOf(ms); return m >= focus.m0 && m < focus.m1; };
  const inLoop = (p: { x0: number }) => p.x0 >= loopX0 && p.x0 <= loopX1;

  // Messages: each end resolved to an agent that ran a session that day; the
  // sender must have had a session open when it sent it (a capsule to start
  // from), the receiver's end is its session open when it answered, else its
  // inbox at the send time.
  const tol = ANCHOR_TOL_MIN * MS_PER_MINUTE;
  const agentIdx = new Map<string, number>();
  const runsOf = new Map<string, number[]>();
  runs.forEach((r, i) => {
    if (!agentIdx.has(r.agent)) agentIdx.set(r.agent, agentIdx.size);
    (runsOf.get(r.agent) ?? runsOf.set(r.agent, []).get(r.agent)!).push(i);
  });
  const agentKeys = [...agentIdx.keys()];
  const agentOfEnd = (key: string) => {
    const i = resolveAgent(key, agentIdx);
    return i == null ? null : agentKeys[i];
  };
  const openRun = (agent: string, t: number) => (runsOf.get(agent) ?? []).find((i) => {
    const p = spans[i];
    return p.s - tol <= t && (p.e ?? dayEnd) + tol >= t;
  });
  const messages: { from: string; to: string; t: number; fromRun: number; toRun: number | null; rt: number | null }[] = [];
  for (const b of view.bus) {
    const t = Date.parse(b.createdAt);
    if (!Number.isFinite(t) || t < dayStart || t >= dayEnd) continue;
    const from = agentOfEnd(b.from);
    const to = agentOfEnd(b.to);
    if (from == null || to == null || from === to) continue;
    const fromRun = openRun(from, t);
    if (fromRun == null) continue;
    const rt = b.respondedAt ? Date.parse(b.respondedAt) : NaN;
    const answered = Number.isFinite(rt) && rt >= t && rt < dayEnd ? rt : null;
    const toRun = answered == null ? null : openRun(to, answered) ?? null;
    messages.push({ from, to, t, fromRun, toRun, rt: toRun == null ? null : answered });
  }

  // Which keys earn a row: marks in the first full picture (refX) at a
  // phone's zoom (an inbox landing is a mark), so that picture never has a
  // one-mark row; or a band of sessions anywhere in the loop.
  const refPpu = zoomFor(REF_ROOM_PX, loopX1 - loopX0, false);
  const refMin = REF_MIN_PX / refPpu;
  const refGap = REF_GAP_PX / refPpu;
  const inOpen = (x: number) => x >= loopX0 && x <= refX;
  const byKey = new Map<string, { label: string; runs: number; focus: number; loop: number; first: number;
    spans: { x0: number; x1: number }[]; inbox: number }>();
  let foldedRuns = 0;
  let foldedFocus = 0;
  let foldedLoop = 0;
  runs.forEach((r, i) => {
    const f = inFocus(r.startMs as number) ? 1 : 0;
    if (folded(r)) { foldedRuns += 1; foldedFocus += f; foldedLoop += inLoop(spans[i]) ? 1 : 0; return; }
    const k = keyOf(r);
    let cur = byKey.get(k);
    if (!cur) {
      const label = opts.byRole ? (r.label.trim().toLowerCase() === 'other' ? UNATTRIBUTED : r.label) : displayName(r.label);
      cur = { label, runs: 0, focus: 0, loop: 0, first: r.startMs as number, spans: [], inbox: 0 };
      byKey.set(k, cur);
    }
    cur.runs += 1;
    cur.focus += f;
    cur.first = Math.min(cur.first, r.startMs as number);
    if (inLoop(spans[i])) cur.loop += 1;
    if (inOpen(spans[i].x0)) cur.spans.push(spans[i]);
  });
  const keyOfAgent = (agent: string) => {
    const r = runs[(runsOf.get(agent) ?? [])[0]];
    return r && !folded(r) ? keyOf(r) : null;
  };
  for (const m of messages) {
    const k = keyOfAgent(m.to);
    const x = xAt(base, m.t);
    const waiting = m.rt == null || xAt(base, m.rt) > refX;
    if (k != null && waiting && inOpen(x)) byKey.get(k)!.inbox += 1;
  }
  const marksOf = (v: { spans: { x0: number; x1: number }[]; inbox: number }) =>
    markCount([...v.spans].sort((a, b) => a.x0 - b.x0), refMin, refGap) + v.inbox;
  // Busiest in the focus window first, then in the loop, then that day; a tie
  // goes to whoever started first.
  const ranked = [...byKey.entries()]
    .sort((a, b) => b[1].focus - a[1].focus || b[1].loop - a[1].loop || b[1].runs - a[1].runs || a[1].first - b[1].first);
  const earned = (v: { spans: { x0: number; x1: number }[]; inbox: number; loop: number }) =>
    marksOf(v) >= minMarks || v.loop >= BAND_MIN_SESSIONS;
  const earns = ranked.filter(([, v]) => earned(v));
  // A small day is never a stage of one "Other agents" row: the busiest keep
  // rows until there are MIN_OWN_LANES.
  for (const e of ranked) {
    if (earns.length >= Math.min(MIN_OWN_LANES, ranked.length)) break;
    if (!earns.includes(e)) earns.push(e);
  }
  earns.sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
  const room = maxLanes - (foldedRuns > 0 || earns.length < ranked.length ? 1 : 0);
  const own = earns.length <= room ? earns : earns.slice(0, maxLanes - 1);
  const lanes: StageLane[] = own.map(([, v], i) => ({ id: `l${i + 1}`, label: v.label, runs: v.runs, tracks: 1,
    tone: i, focusRuns: v.focus, loopRuns: v.loop }));
  const laneOfKey = new Map(own.map(([k], i) => [k, i]));
  if (ranked.length > own.length || foldedRuns > 0) {
    const rest = ranked.filter(([k]) => !laneOfKey.has(k));
    lanes.push({ id: 'l-other', label: OTHER_LANE, runs: rest.reduce((n, [, v]) => n + v.runs, 0) + foldedRuns,
      tracks: 1, tone: -1, focusRuns: rest.reduce((n, [, v]) => n + v.focus, 0) + foldedFocus,
      loopRuns: rest.reduce((n, [, v]) => n + v.loop, 0) + foldedLoop });
  }
  const otherLane = lanes[lanes.length - 1]?.id === 'l-other' ? lanes.length - 1 : null;
  const laneOfRun = (r: { agent: string; label: string }) =>
    (folded(r) ? otherLane ?? 0 : laneOfKey.get(keyOf(r)) ?? otherLane ?? 0);

  const pills: StagePill[] = runs.map((r, i) => ({ lane: laneOfRun(r), track: 0, s: spans[i].s, e: spans[i].e,
    x0: spans[i].x0, x1: spans[i].x1, state: r.state, tools: view.runTools.get(r.runId ?? '') ?? 0, agent: r.agent }))
    .sort((a, b) => a.x0 - b.x0);
  // Each lane's sessions go round its tracks (the next free one from a turning
  // pointer), so a busy lane's work spreads evenly over its band.
  const want = lanes.map((l) => Math.min(MAX_TRACKS, Math.max(1, Math.ceil(l.runs / RUNS_PER_TRACK))));
  const trackEnds = lanes.map((_, i) => new Array<number>(want[i]).fill(-Infinity));
  const turn = lanes.map(() => 0);
  for (const p of pills) {
    const ends = trackEnds[p.lane];
    const k = ends.length;
    let t = -1;
    for (let j = 0; j < k; j++) {
      const c = (turn[p.lane] + j) % k;
      if (ends[c] + 0.12 <= p.x0) { t = c; break; }
    }
    if (t < 0 && k < MAX_TRACKS) { ends.push(-Infinity); t = k; }
    if (t < 0) t = ends.indexOf(Math.min(...ends));
    turn[p.lane] = t + 1;
    ends[t] = Math.max(ends[t], p.x1);
    p.track = t;
  }
  lanes.forEach((l, i) => { l.tracks = trackEnds[i].length; });

  // Arcs: an anchored message between two different rows (a message inside
  // one row has nothing to draw between).
  const arcs: StageArc[] = [];
  for (const m of messages) {
    const from = laneOfRun(runs[m.fromRun]);
    const to = laneOfRun(runs[(runsOf.get(m.to) ?? [])[0]]);
    if (from === to) continue;
    const x = xAt(base, m.t);
    arcs.push({ from, to, x, toX: m.rt == null ? null : xAt(base, m.rt) });
  }
  arcs.sort((a, b) => a.x - b.x);

  const pillLane = new Map(runs.map((r) => [r.runId, laneOfRun(r)]));
  const marks: StageMark[] = [];
  for (const mk of view.marks) {
    if (mk.kind !== 'spawn' || !mk.runId) continue;
    const t = Date.parse(mk.t);
    const lane = pillLane.get(mk.runId);
    if (Number.isFinite(t) && lane != null) marks.push({ lane, x: xAt(base, t) });
  }
  marks.sort((a, b) => a.x - b.x);

  return {
    day: view.day, dayStart, lanes, pills, arcs, marks, cum, weight, startX, endX,
    focusX0, focusX1, loopX0, loopX1,
    openX,
    stillX: Math.max(loopX0, Math.min(loopX1, focusX1)),
    opensAtNight: focus.atNight,
    handoff: focus.handoffM != null,
    focusT0: dayStart + focus.m0 * MS_PER_MINUTE,
    focusT1: dayStart + Math.min(MINUTES, focus.m1) * MS_PER_MINUTE,
    nightT1: focus.atNight ? dayStart + nightEnd(night, focus.m0) * MS_PER_MINUTE : null,
    speed,
    perMinute: startedAt,
    peakPerMinute: startedAt.reduce((m, n) => Math.max(m, n), 0),
    maxSpan: pills.reduce((m, p) => Math.max(m, p.x1 - p.x0), MIN_PILL_UNITS),
  };
}

/** The first minute at or after `m0` that is not night (MINUTES when the
 *  night runs to the day's end). */
function nightEnd(night: readonly boolean[], m0: number): number {
  let m = m0;
  while (m < MINUTES && night[m]) m += 1;
  return m;
}

/** The stat row's window (round 5: ONE window with the counters): sessions
 *  started from the focus start to the night's end (or to the focus end when
 *  the focus is not the night), counted from the SAME pills the counters
 *  count. The counters' final frame (the clock at the focus end) counts a
 *  superset, so this is never larger than it. */
export function windowSessions(stage: Pick<Stage, 'pills' | 'focusT0' | 'focusT1' | 'nightT1'>):
  { sessions: number; from: number; to: number } {
  const to = stage.nightT1 ?? stage.focusT1;
  let n = 0;
  for (const p of stage.pills) if (p.s >= stage.focusT0 && p.s < to) n += 1;
  return { sessions: n, from: stage.focusT0, to };
}

/** The honest complement to windowSessions (JD 2026-12-21: "should we
 *  showcase it building during the day too? not just at night"). The focus
 *  window is always ONE of day or night (whichever had the busiest
 *  contiguous stretch, see focusWindow above); a reader who only sees "98
 *  overnight" never learns the other half ran too. Counted from the SAME
 *  pills windowSessions reads, so the two numbers can never drift or
 *  double-count a session. */
export function complementSessions(stage: Pick<Stage, 'pills' | 'focusT0' | 'focusT1' | 'nightT1'>):
  { sessions: number } {
  const to = stage.nightT1 ?? stage.focusT1;
  let n = 0;
  for (const p of stage.pills) if (p.s < stage.focusT0 || p.s >= to) n += 1;
  return { sessions: n };
}

/** A quiet stretch is a compressed gap on the axis from this many minutes
 *  (shorter ones barely move an hour tick; marking every 20-minute lull put a
 *  break beside nearly every hour). */
export const QUIET_GAP_MIN = 30;

/** Stretches of at least `minMinutes` minutes in which nothing ran (each a
 *  sliver of the stage at QUIET_WEIGHT): the compressed gaps the axis marks
 *  with a break. Compressed [x0, x1) and real [t0, t1). */
export function quietGaps(stage: Pick<Stage, 'dayStart' | 'cum' | 'weight'>, minMinutes = QUIET_GAP_MIN):
  { x0: number; x1: number; t0: number; t1: number }[] {
  const out: { x0: number; x1: number; t0: number; t1: number }[] = [];
  let m0 = -1;
  for (let m = 0; m <= MINUTES; m++) {
    const quiet = m < MINUTES && stage.weight[m] <= QUIET_WEIGHT;
    if (quiet && m0 < 0) m0 = m;
    if (!quiet && m0 >= 0) {
      if (m - m0 >= minMinutes) {
        out.push({ x0: stage.cum[m0], x1: stage.cum[m], t0: stage.dayStart + m0 * MS_PER_MINUTE,
          t1: stage.dayStart + m * MS_PER_MINUTE });
      }
      m0 = -1;
    }
  }
  return out;
}

/** The hour steps the axis may label at. */
export const AXIS_STEPS = [1, 2, 3, 4, 6, 12];

/** The axis: which hour ticks carry a label, at ONE even step everywhere
 *  (the smallest step at which no two labels are closer than `minPx`; when
 *  even the largest collides somewhere, the step with the fewest
 *  collisions), and where the breaks go (the middle of each quiet gap, px;
 *  two within 30 px are one). A tick inside a gap is not drawn (the break
 *  stands for it); a label that would still touch the one before it is
 *  dropped, never moved. `px` maps a compressed position to pixels. */
export function axisMarks(ticks: readonly { x: number; t: number }[], gaps: readonly { x0: number; x1: number }[],
  px: (x: number) => number, hourOf: (t: number) => number, minPx: number):
  { step: number; labels: { x: number; t: number }[]; breaks: number[] } {
  const inGap = (x: number) => gaps.some((g) => x > g.x0 && x < g.x1);
  const live = ticks.filter((tk) => !inGap(tk.x));
  const collisions = (k: number) => {
    let prev: number | null = null;
    let n = 0;
    for (const tk of live) {
      if (hourOf(tk.t) % k !== 0) continue;
      const x = px(tk.x);
      if (prev != null && x - prev < minPx) { n += 1; continue; }
      prev = x;
    }
    return n;
  };
  let step = AXIS_STEPS[0];
  let best = Infinity;
  for (const k of AXIS_STEPS) {
    const n = collisions(k);
    if (n < best) { best = n; step = k; }
    if (n === 0) break;
  }
  const labels: { x: number; t: number }[] = [];
  for (const tk of live) {
    if (hourOf(tk.t) % step !== 0) continue;
    const last = labels[labels.length - 1];
    if (last && px(tk.x) - px(last.x) < minPx) continue;
    labels.push(tk);
  }
  const breaks: number[] = [];
  for (const g of gaps) {
    const bx = px((g.x0 + g.x1) / 2);
    if (breaks.length && bx - breaks[breaks.length - 1] < 30) continue;
    breaks.push(bx);
  }
  return { step, labels, breaks };
}

/** First pill index whose x0 could still be on screen at `leftX`. */
export function firstVisible(stage: Pick<Stage, 'pills' | 'maxSpan'>, leftX: number): number {
  const target = leftX - stage.maxSpan;
  let lo = 0;
  let hi = stage.pills.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stage.pills[mid].x0 < target) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** The live counters at real time `t`, counting the sessions started at or
 *  after `from` (the hero passes the focus start: "since 10 PM"): sessions
 *  started, how many different agents started one, and the tool calls of
 *  those sessions finished so far. All three only ever grow as the replay plays, so none of
 *  them reads 0 beside a stage full of work (the old "agents working now"
 *  was the sessions open at one instant: with 12-second sessions that was 0
 *  most of the time, right under "The org works while I sleep."). */
export function stageCounts(stage: Pick<Stage, 'pills'>, t: number, from = -Infinity):
  { sessions: number; agents: number; tools: number } {
  let sessions = 0;
  let tools = 0;
  const agents = new Set<string>();
  for (const p of stage.pills) {
    if (p.s > t || p.s < from) continue;
    sessions += 1;
    agents.add(p.agent);
    const end = p.e ?? Number.POSITIVE_INFINITY;
    if (t >= end) tools += p.tools;
  }
  return { sessions, agents: agents.size, tools };
}

/** Local-time night (22:00-06:00 on this device) as compressed ranges. */
export function nightRanges(stage: Pick<Stage, 'dayStart' | 'cum' | 'weight'>,
  hourOf: (ms: number) => number = (ms) => new Date(ms).getHours()): [number, number][] {
  const out: [number, number][] = [];
  let open: number | null = null;
  for (let m = 0; m <= MINUTES; m++) {
    const h = m < MINUTES ? hourOf(stage.dayStart + m * MS_PER_MINUTE) : -1;
    const night = h >= 22 || (h >= 0 && h < 6);
    if (night && open == null) open = stage.cum[m];
    if (!night && open != null) { out.push([open, stage.cum[m]]); open = null; }
  }
  return out;
}

/** Local-time hour boundaries as compressed positions, for the axis. */
export function hourTicks(stage: Pick<Stage, 'dayStart' | 'cum' | 'weight'>,
  minuteOf: (ms: number) => number = (ms) => new Date(ms).getMinutes()): { x: number; t: number }[] {
  const out: { x: number; t: number }[] = [];
  for (let m = 0; m < MINUTES; m++) {
    const t = stage.dayStart + m * MS_PER_MINUTE;
    if (minuteOf(t) === 0) out.push({ x: stage.cum[m], t });
  }
  return out;
}

// ── bursts: what the hero actually draws ─────────────────────────────────────

export interface StageBurst {
  lane: number;
  /** Compressed start / end of the segment (every member at least `minUnits` wide). */
  x0: number;
  x1: number;
  /** Members' start positions, sorted (each one blooms when the playhead reaches it). */
  starts: number[];
  /** Start positions of the members that failed. */
  failed: number[];
  /** Concurrency steps: from xs[i] until xs[i + 1] (or x1), ns[i] members are open. */
  xs: number[];
  ns: number[];
  /** The most members open at once. */
  peak: number;
}

/** A lane's sessions as segments. Every session spans at least `minUnits`
 *  (the caller turns a pixel minimum into units for its zoom); sessions whose
 *  spans overlap or sit within `gapUnits` of each other merge into ONE segment
 *  whose height follows how many of them are open. Sorted by x0. */
export function buildBursts(stage: Pick<Stage, 'pills' | 'lanes'>, minUnits: number,
  gapUnits = minUnits * 0.25): StageBurst[] {
  const byLane: StagePill[][] = stage.lanes.map(() => []);
  for (const p of stage.pills) byLane[p.lane]?.push(p);
  const out: StageBurst[] = [];
  const close = (lane: number, members: StagePill[]) => {
    const ev: [number, number][] = [];
    for (const p of members) {
      ev.push([p.x0, 1]);
      ev.push([Math.max(p.x1, p.x0 + minUnits), -1]);
    }
    // At one position, ends before starts: a chain of back-to-back sessions
    // never dips to zero between them.
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const xs: number[] = [];
    const ns: number[] = [];
    let n = 0;
    for (const [x, d] of ev) {
      n += d;
      if (xs.length && xs[xs.length - 1] === x) ns[ns.length - 1] = n;
      else { xs.push(x); ns.push(n); }
    }
    const x1 = xs.pop() as number; // the last step is the close (0 open)
    ns.pop();
    out.push({
      lane, x0: xs[0], x1, xs, ns,
      starts: members.map((p) => p.x0),
      failed: members.filter((p) => p.state === 'failed').map((p) => p.x0),
      peak: ns.reduce((m, k) => Math.max(m, k), 0),
    });
  };
  byLane.forEach((list, lane) => {
    let members: StagePill[] = [];
    let end = -Infinity;
    for (const p of list) {
      const pe = Math.max(p.x1, p.x0 + minUnits);
      if (members.length && p.x0 <= end + gapUnits) {
        members.push(p);
        end = Math.max(end, pe);
      } else {
        if (members.length) close(lane, members);
        members = [p];
        end = pe;
      }
    }
    if (members.length) close(lane, members);
  });
  return out.sort((a, b) => a.x0 - b.x0);
}

/** Members open at `x` in one burst (0 outside it). */
export function openAt(b: Pick<StageBurst, 'x0' | 'x1' | 'xs' | 'ns'>, x: number): number {
  if (x < b.x0 || x >= b.x1) return 0;
  let lo = 0;
  let hi = b.xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (b.xs[mid] <= x) lo = mid; else hi = mid - 1;
  }
  return b.ns[lo];
}

/** Longest burst, for culling. */
export function maxBurstSpan(bursts: readonly StageBurst[]): number {
  return bursts.reduce((m, b) => Math.max(m, b.x1 - b.x0), 0);
}

/** First burst index whose x0 could still be on screen at `leftX`. */
export function firstBurst(bursts: readonly StageBurst[], leftX: number, maxSpan: number): number {
  const target = leftX - maxSpan;
  let lo = 0;
  let hi = bursts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bursts[mid].x0 < target) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** "Agents working now": sessions open at the playhead, counted from the
 *  same spans the stage draws (so a segment visibly running at the playhead
 *  is never next to a counter that says 0). */
export function workingAt(bursts: readonly StageBurst[], x: number, maxSpan = maxBurstSpan(bursts)): number {
  let n = 0;
  for (let i = firstBurst(bursts, x, maxSpan); i < bursts.length; i++) {
    const b = bursts[i];
    if (b.x0 > x) break;
    n += openAt(b, x);
  }
  return n;
}

/** Each lane's busiest moment (for lane heights). */
export function lanePeaks(stage: Pick<Stage, 'lanes'>, bursts: readonly StageBurst[]): number[] {
  const out = stage.lanes.map(() => 1);
  for (const b of bursts) if (b.lane < out.length) out[b.lane] = Math.max(out[b.lane], b.peak);
  return out;
}
