'use client';

// FlowTop — "how work flows through the tools" as a RANKED LIST of the most
// common next steps (2026-10-05 polish round 2). The ELK graph fitted into a
// card drew its node labels at 5-6 px on a phone and a desktop alike, the same
// failure the agent tree had. A ranked list stays at reading size at any width
// and answers the card's question directly: after one tool, which one comes
// next, and how often. The full graph stays on /flow (the card's link).
//
// Pure DOM from the caller's FlowGraph: the operator's 7-day feed, or the
// recruiter door after cleanFlow (allowlisted tool names, the rest folded
// into "Other tools"). This component never fetches.

import { ArrowRight } from '@phosphor-icons/react';
import type { FlowGraph } from '@/lib/flow';
import type { CardMode } from './ShowCard';
import { compact } from './showcase-model';
import f from './flowtop.module.css';

export interface TransitionRow {
  from: string;
  to: string;
  count: number;
  /** Share of every tool-to-tool step in the window, 0..1. */
  share: number;
}

/** The `n` most common moves from one tool to a DIFFERENT one, busiest first
 *  (ties by name, so the list is stable between refreshes), each with its
 *  share of every move. A tool followed by itself (Bash then Bash is ~3 in 4
 *  of all moves) is one number, `repeat`, not the top of the list. */
export function topTransitions(graph: Pick<FlowGraph, 'transitions'>, n: number):
  { rows: TransitionRow[]; total: number; repeat: number } {
  const valid = graph.transitions.filter((t) => t.count > 0 && t.from && t.to);
  const total = valid.reduce((k, t) => k + t.count, 0);
  const repeat = valid.filter((t) => t.from === t.to).reduce((k, t) => k + t.count, 0);
  const rows = valid.filter((t) => t.from !== t.to)
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    .slice(0, n)
    .map((t) => ({ from: t.from, to: t.to, count: t.count, share: total ? t.count / total : 0 }));
  return { rows, total, repeat };
}

/** Internal tool names as a reader says them (round 4: "SubagentHandback" on
 *  the flow card read as a code identifier). Anything not here prints as is. */
const TOOL_WORDS: Record<string, string> = {
  SubagentHandback: 'Subagent reply',
  Task: 'Spawn subagent',
  TaskCreate: 'Create task',
  TodoWrite: 'To-do list',
  StructuredOutput: 'Structured output',
  SlashCommand: 'Slash command',
  EnterWorktree: 'Enter worktree',
  ExitWorktree: 'Exit worktree',
  WebFetch: 'Web fetch',
  WebSearch: 'Web search',
  MultiEdit: 'Multi-edit',
  NotebookEdit: 'Notebook edit',
  SendMessage: 'Send message',
};

export function toolWord(name: string): string {
  return TOOL_WORDS[name] ?? name;
}

function pct(share: number): string {
  const p = share * 100;
  return p >= 10 ? `${Math.round(p)}%` : p >= 1 ? `${p.toFixed(1)}%` : '<1%';
}

export default function FlowTop({ graph, mode = 'card' }: { graph: FlowGraph; mode?: CardMode }) {
  // A card shows five switches: six or more were cut mid-row at a phone
  // card's foot (round 4). Full screen shows twenty.
  const { rows, total, repeat } = topTransitions(graph, mode === 'full' ? 20 : 5);
  const tools = [...graph.tools].sort((a, b) => b.count - a.count).slice(0, mode === 'full' ? 10 : 5);
  const max = rows[0]?.count ?? 1;
  return (
    <div className={f.wrap} data-testid="flow-top">
      <div className={f.tools} aria-label="Most used tools">
        {tools.map((t) => {
          const err = t.count ? Math.round((t.errors / t.count) * 100) : 0;
          return (
            <span key={t.name} className={f.tool}>
              <span className={f.toolName}>{toolWord(t.name)}</span>
              <span className={f.toolCount}>{compact(t.count)}</span>
              {err >= 1 && <span className={f.toolErr}>{err}% err</span>}
            </span>
          );
        })}
      </div>
      <p className={f.caption}>
        Of {compact(total)} moves from one tool to the next, {pct(total ? repeat / total : 0)} use the same tool
        again. The most common switches:
      </p>
      <ol className={f.list} aria-label="Most common next steps between tools">
        {rows.map((r, i) => (
          <li key={`${r.from}->${r.to}`} className={f.row} data-testid="flow-top-row">
            <span className={f.rank}>{i + 1}</span>
            <span className={f.path}>
              <span className={f.name}>{toolWord(r.from)}</span>
              <ArrowRight size={12} weight="bold" className={f.arrow} aria-hidden />
              <span className="sr-only">then</span>
              <span className={f.name}>{toolWord(r.to)}</span>
            </span>
            <span className={f.count}>{compact(r.count)} <span className={f.share}>{pct(r.share)}</span></span>
            <span className={f.bar} aria-hidden><span style={{ width: `${Math.max(2, (r.count / max) * 100)}%` }} /></span>
          </li>
        ))}
      </ol>
    </div>
  );
}
