// scripts/bake.ts — build-time only. Reads the raw recruiter-door envelopes
// (fetched from the local bridge, which already redacts them field-by-field;
// see bridge/routes/v7_showcase.py) and re-applies the SAME client-side wall
// (recruiterView, from the real showcase-model.ts/recruiter-doors.ts, copied
// verbatim) before baking the result into a static JSON file the page
// imports at build time. No network call happens at runtime.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  recruiterView, recruiterCounts, treeMeta, busMeta, seriesValues, daySpan, windowSeries, shortDate, compact,
} from '../src/app/v7/showcase/showcase-model';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BAKE_DIR = process.env.BAKE_DIR || '/tmp/showcase-bake';

function load(name: string): any {
  return JSON.parse(readFileSync(join(BAKE_DIR, `${name}.json`), 'utf8'));
}

const recruiterEnv = load('recruiter');
const data = recruiterEnv.data;
const views = {
  tree: load('recruiter-tree').data,
  replay: load('recruiter-replay').data,
  flow: load('recruiter-flow').data,
  bus: load('recruiter-bus').data,
  tokens: load('recruiter-tokens').data,
  timeline: load('recruiter-timeline').data,
};

const view = recruiterView(data, views);
if (!view) {
  console.error('BAKE REFUSED: recruiterView() returned null (a shape leak rule fired, or the data was malformed).');
  process.exit(1);
}

// JSON cannot carry a Map (JSON.stringify(new Map()) -> "{}"); ReplayView
// carries two (runTools, laneCells). Freeze them as [k, v][] here; page.tsx
// reconstructs the Map the real components expect before rendering.
if (view.replay) {
  const r = view.replay as any;
  if (r.runTools instanceof Map) r.runTools = Array.from(r.runTools.entries());
  if (r.laneCells instanceof Map) r.laneCells = Array.from(r.laneCells.entries());
}

const counts = (view.stats ?? []).filter((x: any) => (x.kind === 'count' || x.kind === 'year' || x.kind === 'date')
  && !(view.counts && new Set(['stats.agents', 'fleet.runs_24h', 'memory.nodes']).has(x.key)));
const spark = view.stats.find((x: any) => x.kind === 'spark');
const ships = view.stats.find((x: any) => x.kind === 'int_series');
const sparkDays = spark && Array.isArray(spark.value) ? spark.value : [];
const shipValues = ships ? seriesValues(ships) : [];
const shipSpan = daySpan(view.as_of, shipValues.length);
const spanText = (sp: any) => (sp ? `, ${shortDate(sp.from)} to ${shortDate(sp.to)}` : '');
const shipsMeta = `${compact(shipValues.reduce((n: number, v: number) => n + v, 0))} changes shipped in ${shipValues.length} days${spanText(shipSpan)}`;
const win = shipSpan ?? daySpan(view.as_of, 30);
const tok = view.tokens && win ? windowSeries(view.tokens.days, view.tokens.values, win) : null;

const page = {
  baked_at: new Date().toISOString(),
  view,
  counts,
  spark,
  ships,
  sparkDays,
  shipValues,
  shipSpan,
  shipsMeta,
  win,
  tok,
  heroCounts: recruiterCounts(view),
  treeMeta: view.tree ? treeMeta(view.tree) : null,
  busMeta: view.bus ? busMeta(view.bus.graph.stats, view.bus.windowDays) : null,
};

const outDir = join(__dirname, '..', 'src', 'app', 'v7', 'showcase', 'data');
mkdirSync(outDir, { recursive: true });
// Site rule: no em or en dashes in copy. Upstream labels carry them ("The cockpit \u2014 a live web chat").
writeFileSync(join(outDir, 'snapshot.json'), JSON.stringify(page).replace(/\s*[\u2013\u2014]\s*/g, ': '));
console.log('baked snapshot ->', join(outDir, 'snapshot.json'), `(${JSON.stringify(page).length} bytes)`);
