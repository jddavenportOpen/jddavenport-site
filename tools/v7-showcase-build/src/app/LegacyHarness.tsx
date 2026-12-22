'use client';

// LegacyHarness — everything jddavenport.com/showcase-legacy had that the V7
// recruiter build (page.tsx, above this on the page) does not: the harness
// architecture map, the open-source project cards, the "live things you can
// open" proof list, and a contact CTA. Brought back per JD (2026-12-16
// 11:57 PM MT: "Better, is this the best of both worlds?") after the V7-only
// ship dropped them.
//
// The four big HTML blocks below are the already-reviewed markup from
// showcase-legacy (its own 3-round Anthropic-persona + UI + privacy review),
// copied verbatim and rendered via dangerouslySetInnerHTML so nothing is
// retyped by hand. The CSS is the same file's <style> block, wrapped in
// `@scope (.legacyShowcase)` and with `:root` changed to `:scope` so its
// custom properties cascade from this component's own wrapper instead of
// colliding with the cockpit dark theme the V7 section above uses. The one
// inline <script> at the bottom of that file (the architecture-map tour and
// its node detail sheets) is ported to a plain useEffect below, scoped to
// this component's own root instead of `document`, otherwise unchanged.
//
// The "100+ agents" stat that file hardcoded (never live, and inconsistent
// with the V7 hero's own 127-agent tree count) is gone: AGENTS/DOMAINS/SHIPS
// now come in as props from the SAME baked snapshot the hero reads, so they
// cannot drift apart again. The old client-side /api/metrics fetch that used
// to refresh agents/ships/automations/watchdogs here is gone too — that
// SECOND live source is exactly how "127" vs "61" and "1,283" vs "1,329"
// happened the first time; this page now makes zero runtime network calls.

import { useEffect, useRef, useMemo } from 'react';

const SCOPED_CSS = `@scope (.legacyShowcase) {

/* Same tokens, header and footer as index.html and work.html (the dusk design).
   The page reads dawn, noon, golden, dusk, night, like the home page. */
:scope{
  --f-serif:"Newsreader",Georgia,"Times New Roman",serif;
  --f-sans:"Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
  --f-mono:"Geist Mono",ui-monospace,"SF Mono",Menlo,monospace;
  --coral:#FF8A5C;      /* fill only, always a dark label */
  --gutter:16px;
  --max:1168px; /* matches V7's own 1200px page minus its fixed 16px*2 padding at narrow widths */
}
[data-stage=dawn]  {--bg:#FFFBF6;--ink:#1A2236;--muted:#566079;--blue:#0358F7;--on-blue:#FFFFFF;--sun:#A3481F;--line:rgba(26,34,54,.16);--card:#FFFFFF}
[data-stage=noon]  {--bg:#EAF2FF;--ink:#1A2236;--muted:#3E475E;--blue:#0358F7;--on-blue:#FFFFFF;--sun:#A3481F;--line:rgba(26,34,54,.16);--card:#FFFBF6}
[data-stage=golden]{--bg:#FFDDBF;--ink:#1A2236;--muted:#4E5670;--blue:#0358F7;--on-blue:#FFFFFF;--sun:#8E3C17;--line:rgba(26,34,54,.2);--card:#FFE9D6}
[data-stage=dusk]  {--bg:#0D1B2E;--ink:#F7F0E8;--muted:#A8B2CA;--blue:#8DB0FF;--on-blue:#0D1B2E;--sun:#FFA27A;--line:rgba(247,240,232,.18);--card:#12233A}
[data-stage=night] {--bg:#090D18;--ink:#F6EFE8;--muted:#A3AEC8;--blue:#8DB0FF;--on-blue:#090D18;--sun:#FFA27A;--line:rgba(246,239,232,.16);--card:#0F1524}

*,*::before,*::after{box-sizing:border-box}
.legacyShowcase{-webkit-text-size-adjust:100%;scroll-behavior:smooth;background:#FFFBF6;margin:0;color:#1A2236;font:400 17px/1.6 var(--f-sans);-webkit-font-smoothing:antialiased;overflow-x:hidden;isolation:isolate}
img,svg{max-width:100%}
img{display:block}
p{margin:0}
a{color:var(--blue);text-underline-offset:.18em;text-decoration-thickness:1px}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:2px solid var(--blue);outline-offset:3px;border-radius:3px}
.skip{position:absolute;left:-9999px;top:8px;background:#1A2236;color:#fff;padding:12px 14px;z-index:50}
.skip:focus{left:var(--gutter)}
.tap{display:inline-flex;align-items:center;min-height:44px}
section[data-stage],footer[data-stage],header[data-stage]{background:var(--bg);color:var(--ink)}
.wrap{max-width:var(--max);margin:0 auto;padding:0 var(--gutter)}
@media (min-width:720px){:scope{--gutter:32px;--max:1232px}} /* +32*2 gutter so content width still matches V7's 1168px */
h1,h2,h3{margin:0;font-weight:400}
h2{font:400 clamp(1.85rem,1.3rem + 2.2vw,2.9rem)/1.1 var(--f-serif);letter-spacing:-.012em;max-width:24ch;text-wrap:balance}
.lede{color:var(--muted);max-width:62ch;margin:16px 0 0;font-size:1.0625rem}
.lede b{color:var(--ink);font-weight:600}
.mono{font-family:var(--f-mono);font-variant-numeric:tabular-nums}

/* seams: short cross-fades between solid stages; a STILL gradient even under
   reduced motion (it is not motion) — hiding it is what brings the hard cut
   back between the dark V7 replay above and this section's cream "dawn". */
.seam{height:112px}
@media (min-width:720px){.seam{height:160px}}
.seam.nd{background:linear-gradient(#0A0A0F,#0D1B2E 22%,#FFDDBF 82%,#FFFBF6 100%)}
.seam.dn{background:linear-gradient(#FFE3CC,#F3EDEF 50%,#EAF2FF)}
.seam.ng{background:linear-gradient(#EAF2FF,#F5EBE3 50%,#FFDDBF)}
.seam.dk{height:40px;background:linear-gradient(#0D1B2E,#090D18)}
@media (min-width:720px){.seam.dk{height:64px}}

/* ---------- header (index.html) ---------- */
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-top:6px;padding-bottom:0}
.mark{font:500 19px/1 var(--f-serif);color:var(--ink);text-decoration:none;letter-spacing:-.01em;white-space:nowrap}
.top nav ul{display:flex;gap:10px;list-style:none;margin:0;padding:0;font-size:16px}
.top nav a{color:var(--ink);text-decoration:none}
.top nav a:hover{text-decoration:underline}
.top nav a.cv{min-height:36px;margin:4px 0;padding:0 10px;border:1px solid var(--ink);border-radius:999px}
.top nav a.cv:hover{background:var(--ink);color:var(--bg);text-decoration:none}
@media (min-width:720px){.top{padding-top:18px}.top nav ul{gap:28px}}
@media (max-width:479px){.top{flex-wrap:wrap;row-gap:0}.top nav ul{gap:0 16px;flex-wrap:wrap}}

/* ---------- buttons (index.html) ---------- */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:0 20px;border-radius:999px;font:500 16px/1.2 var(--f-sans);text-decoration:none;border:1px solid transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}
.btn.p{background:var(--blue);color:var(--on-blue)}
.btn.p:hover{background:#0249CF}
.btn.o{border-color:var(--ink);color:var(--ink);background:rgba(255,251,246,.7)}
.btn.o:hover{background:var(--ink);color:var(--bg)}
[data-stage=dusk] .btn.o{background:transparent}
[data-stage=dusk] .btn.p:hover{background:#B3CBFF}
@media (max-width:480px){.btn{padding:0 18px}.ctas .btn.p{width:100%}}

/* ---------- dawn: hero, the afterglow wash is its lower edge ---------- */
section.dawn{position:relative;--wash:260px;
  background:linear-gradient(180deg,#FFFBF6 0,#FFFBF6 calc(100% - var(--wash)),#FFF0E3 calc(100% - var(--wash)*.55),#FFE3CC 100%)}
.hero{padding-top:28px;padding-bottom:48px}
@media (min-width:720px){.hero{padding-top:56px;padding-bottom:72px}}
.hero-id{display:flex;align-items:center;gap:12px;margin-bottom:18px}
.hero-id img{width:52px;height:52px;border-radius:50%;object-fit:cover;flex:none}
.eyebrow{font-size:15px;font-weight:500;color:var(--sun)}
h1{font:400 clamp(2.45rem,1.4rem + 4.4vw,4.9rem)/1.03 var(--f-serif);letter-spacing:-.024em;color:var(--ink);max-width:15ch;text-wrap:balance}
.role{display:block;font:400 clamp(1.125rem,1rem + .55vw,1.45rem)/1.42 var(--f-serif);letter-spacing:0;color:var(--ink);margin-top:14px;max-width:40ch}
.tagline{margin-top:14px;font-size:16px;font-weight:500;color:var(--ink);max-width:64ch}
.tagline strong{font-weight:500}
.ctas{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;margin-top:22px}
@media (min-width:720px){.ctas{margin-top:30px}}

/* ---------- noon: the live system ---------- */
.sec-noon{padding-top:12px;padding-bottom:40px}
.sec-noon2{padding-top:32px;padding-bottom:40px}
.kicker{margin:0 0 10px;font-size:15px;font-weight:500;color:var(--sun)}
.sec-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px}
.chip{display:inline-flex;align-items:center;gap:8px;font:500 14px/1.2 var(--f-sans);padding:7px 12px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--ink);white-space:nowrap}
.chip .dot{width:8px;height:8px;border-radius:50%;background:var(--muted)}
.chip.live{border-color:var(--blue)}
.chip.live .dot{background:var(--blue);animation:ping 2s ease-out infinite}
@keyframes ping{0%{box-shadow:0 0 0 0 rgba(3,88,247,.55)}80%,100%{box-shadow:0 0 0 7px rgba(3,88,247,0)}}
/* the four numbers: one white card, like the proof strip on the home page */
.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 14px;margin-top:24px;padding:16px 16px;background:#FFFFFF;border:1px solid rgba(26,34,54,.14);border-radius:8px;box-shadow:0 1px 2px rgba(26,34,54,.05)}
@media (min-width:720px){.stats{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 28px;padding:20px 24px}}
.stat{min-width:0}
.stat b{display:block;font:600 clamp(1.6rem,1.3rem + 1.1vw,2.35rem)/1.05 var(--f-serif);letter-spacing:-.015em;font-variant-numeric:lining-nums tabular-nums;color:var(--ink);margin-bottom:4px}
.stat span{display:block;font-size:15px;color:var(--muted);line-height:1.35}
.spark{display:block;width:100%;height:24px;margin-top:8px}
.spark rect{fill:var(--blue);opacity:.8}
.fine{font-size:15px;color:var(--muted);margin-top:14px;line-height:1.55;max-width:80ch}
.fine a{position:relative}
.fine a::after{content:"";position:absolute;left:0;right:0;top:50%;height:44px;margin-top:-22px}
.brain-cta{display:flex;align-items:center;gap:14px;margin-top:16px;padding:16px 18px;border-radius:6px;border:1px solid var(--blue);background:var(--card);color:var(--ink);text-decoration:none}
.brain-cta:hover{background:#FFFFFF}
.brain-cta:hover .bc-t{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.18em}
.bc-dot{flex:none;width:14px;height:14px;border-radius:50%;background:var(--coral);border:1px solid #1A2236;animation:pinga 2s ease-out infinite}
@keyframes pinga{0%{box-shadow:0 0 0 0 rgba(255,138,92,.7)}80%,100%{box-shadow:0 0 0 9px rgba(255,138,92,0)}}
.bc-body{display:flex;flex-direction:column;min-width:0;gap:2px}
.bc-k{font-size:15px;font-weight:500;color:var(--sun)}
.bc-t{font:400 1.35rem/1.25 var(--f-serif);letter-spacing:-.005em}
.bc-s{font-size:16px;color:var(--muted);line-height:1.45}
.bc-go{margin-left:auto;font-size:1.4rem;color:var(--blue)}
.sys{margin-top:20px;display:grid;gap:16px}
.diagram{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:14px 12px 12px;min-width:0}
.dtool{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}
.dtool .hint{font-size:15px;color:var(--muted);text-align:right}
/* the map, drawn like the home page drawing: cream boxes, blue wires, coral packets */
#sys{display:block;width:100%;height:auto;overflow:visible}
#sys .band{fill:rgba(3,88,247,.04);stroke:rgba(3,88,247,.65);stroke-width:1;stroke-dasharray:6 5}
#sys .rl{font-family:var(--f-mono);font-size:8px;letter-spacing:.06em;fill:#0358F7}
#sys .edge{fill:none;stroke:#0358F7;stroke-width:1.2;transition:stroke .3s,opacity .3s}
#sys .edge.hl{stroke:#0358F7;stroke-width:2.4}
#sys .pkt{fill:#FF8A5C;stroke:#1A2236;stroke-width:.6}
#sys .node{cursor:pointer;outline:none;transition:opacity .3s;-webkit-tap-highlight-color:transparent}
#sys .node rect{fill:#FFFBF6;stroke:#0358F7;stroke-width:1.2;transition:stroke-width .2s,fill .2s}
#sys .node:hover rect,#sys .node:focus-visible rect{stroke-width:2.2}
#sys .node.sel rect,#sys .node.hl rect{fill:#EAF2FF;stroke:#0358F7;stroke-width:2.2}
#sys .node.accent rect{fill:#EAF2FF;stroke-width:1.6}
#sys .node.heal rect{stroke-dasharray:4 3}
#sys .node.store rect{fill:#FFFFFF}
#sys .node.gate rect{fill:#0358F7;stroke:#0358F7}
#sys .node.gate:hover rect,#sys .node.gate:focus-visible rect,#sys .node.gate.sel rect,#sys .node.gate.hl rect{fill:#0249CF;stroke:#1A2236}
#sys .node rect.hit{fill:transparent!important;stroke:none!important}
#sys .nt{font-family:var(--f-sans);font-size:11px;font-weight:600;fill:#1A2236;text-anchor:middle;pointer-events:none}
#sys .ns{font-family:var(--f-mono);font-size:8.3px;fill:#566079;text-anchor:middle;pointer-events:none}
#sys .node.gate .nt,#sys .node.gate .ns{fill:#FFFFFF}
#sys .pulse{fill:#FF8A5C;stroke:#1A2236;stroke-width:.6;animation:blink 1.6s ease-in-out infinite}
@keyframes blink{50%{opacity:.25}}
#sys.touring .node:not(.hl){opacity:.28}
#sys.touring .edge:not(.hl){opacity:.18}
.cap{min-height:44px;margin-top:10px;padding:10px 12px;border-radius:4px;background:#EAF2FF;border:1px solid var(--line);font-size:15px;color:var(--ink);display:flex;align-items:center;line-height:1.4}
.cap b{color:var(--sun);font-family:var(--f-mono);font-weight:600;font-size:13px;margin-right:8px;white-space:nowrap}
.panel{display:grid;gap:14px;align-content:start;min-width:0}
.box{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:18px 20px}
.dk{font-size:15px;font-weight:500;color:var(--sun);margin-bottom:6px}
.box h3{font:400 1.35rem/1.25 var(--f-serif);letter-spacing:-.005em;margin-bottom:8px}
.box p{color:var(--muted);font-size:16px}
.box p+p{margin-top:10px}
.box .tech{font-family:var(--f-mono);font-size:14px;color:var(--muted);line-height:1.5}
.flow{list-style:decimal;margin:0;padding:0 0 0 22px;color:var(--muted);font-size:16px}
.flow li{padding:4px 0;transition:color .3s}
.flow li::marker{color:var(--muted);font-family:var(--f-mono);font-size:14px}
.flow li.on{color:var(--ink);font-weight:500}
.flow li.on::marker{color:var(--sun)}
#sheet{display:none;position:relative}
#sheet.open{display:block;padding-right:56px}
.x{position:absolute;top:6px;right:6px;width:44px;height:44px;border-radius:999px;border:1px solid var(--ink);background:transparent;color:var(--ink);font-size:1.15rem;cursor:pointer}
.x:hover{background:var(--ink);color:var(--card)}

/* ---------- noon: code you can clone (the build cards on the home page) ---------- */
.cards{display:grid;gap:14px;margin-top:28px}
.card{display:flex;flex-direction:column;padding:20px 20px 16px;border-radius:6px;background:var(--card);border:1px solid var(--line);color:var(--ink);text-decoration:none;transition:border-color .15s}
.card:hover{border-color:var(--blue)}
.card:hover .go{text-decoration-thickness:2px}
.card-top{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 12px}
.card h3{font:600 16.5px/1.3 var(--f-mono);letter-spacing:-.01em;color:var(--ink);word-break:break-word}
.lang{font-size:15px;color:var(--sun);font-weight:500}
.card p{font-size:16px;color:var(--muted);margin-top:8px}
.card .why{color:var(--ink)}
.card .why span{display:block;font-size:15px;font-weight:500;color:var(--sun);margin-bottom:2px}
.go{display:block;margin-top:auto;padding-top:14px;font-size:15px;color:var(--blue);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.18em;word-break:break-all}

/* ---------- golden: live things (links are underlined ink; blue only as large text) ---------- */
[data-stage=golden] a:not(.btn){color:var(--ink)}
.sec-golden{padding-top:12px;padding-bottom:56px}
.proof{list-style:none;margin:28px 0 0;padding:0;display:grid;gap:14px}
.proof li{background:var(--card);border:1px solid var(--line);border-radius:6px;transition:border-color .15s;min-width:0;display:flex;flex-direction:column}
.proof li:hover{border-color:var(--ink)}
.pr{display:block;padding:20px 20px 14px;text-decoration:none}
.badge{display:inline-block;font:500 14px/1 var(--f-sans);padding:6px 10px;border-radius:999px;border:1px solid var(--ink);color:var(--ink)}
.badge.live{background:var(--ink);color:#FFE9D6}
.pr h3{font:400 1.35rem/1.25 var(--f-serif);letter-spacing:-.005em;margin-top:12px}
.pr p{color:var(--muted);font-size:16px;margin-top:6px}
.url{display:block;margin-top:10px;font-size:15px;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.18em;word-break:break-all}
.pr:hover .url{text-decoration-thickness:2px}
.src{display:inline-flex;align-items:center;min-height:44px;margin:-6px 20px 4px;font-size:15px;text-decoration:underline}

/* ---------- dusk: talk to me ---------- */
.sec-dusk{padding-top:72px;padding-bottom:40px}
@media (min-width:720px){.sec-dusk{padding-top:96px}}
.contact{display:grid;gap:4px}
.contact .ctas{margin-top:22px}

/* ---------- night: subscribe + footer (index.html) ---------- */
.sub-strip{padding-top:20px;padding-bottom:72px;display:grid;gap:26px}
@media (min-width:860px){.sub-strip{grid-template-columns:1fr auto;align-items:end;gap:64px;padding-bottom:100px}}
.sub-strip h2{max-width:20ch}
.btn.sun{background:var(--coral);color:#090D18;border-color:var(--coral);font-weight:600;justify-self:start}
.btn.sun:hover{background:#FFA27A;border-color:#FFA27A}
.foot{border-top:1px solid var(--line);padding-top:26px;padding-bottom:40px;display:grid;gap:18px;font-size:16px;color:var(--muted)}
@media (min-width:860px){.foot{grid-template-columns:1fr auto;align-items:start}}
.foot ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:0 22px}
.foot a{color:var(--ink);text-decoration:none}
.foot a:hover{text-decoration:underline}
.foot .who{color:var(--ink);font:400 22px/1.2 var(--f-serif)}
.foot p{margin:6px 0 0}

@media (max-width:899px){
 #sheet.open{position:fixed;left:8px;right:8px;bottom:max(8px,env(safe-area-inset-bottom));z-index:50;max-height:58vh;overflow:auto;box-shadow:0 -12px 48px rgba(26,34,54,.28);border-color:var(--blue)}
}
@media (min-width:720px){
 .cards{grid-template-columns:1fr 1fr;gap:18px}
 .proof{grid-template-columns:1fr 1fr;gap:18px}
}
@media (min-width:900px){
 .sys{grid-template-columns:minmax(0,560px) minmax(0,1fr);gap:28px;align-items:start}
 .panel{position:sticky;top:18px}
}
@media (max-width:480px){
 /* the SVG scales ~1:1 with its viewBox at phone widths, so fixed-size
    subtitles render near-illegible; the same text is already in each
    node's aria-label and in the tapped detail sheet, so drop it here
    and give the box title the room instead. */
 #sys .ns{display:none}
 #sys .nt{font-size:12.5px;dominant-baseline:middle}
 #sys .rl{font-size:10px}
}
@media (prefers-reduced-motion:reduce){
 #sys .pkt{display:none}
 .legacyShowcase{scroll-behavior:auto}
 *{transition:none!important;animation:none!important}
}

/* ---------- about: who's running this (new, bridges V7 into the harness) ---------- */
.about{padding-top:48px;padding-bottom:28px}
@media (min-width:720px){.about{padding-top:72px;padding-bottom:40px}}
.aboutWrap{display:grid;gap:4px}
.aboutWrap .ctas{margin-top:22px}
@media (max-width:479px){
 .aboutWrap .ctas{display:grid;grid-template-columns:1fr 1fr;gap:10px}
 .aboutWrap .ctas .btn.p{grid-column:1/-1}
}

}
`;

const SYSTEM_HTML = `<section id="system" data-stage="noon" aria-labelledby="system-h">
 <div class="wrap sec-noon">
  <div class="sec-head">
   <div>
    <div class="kicker">01 · How it's built</div>
    <h2 id="system-h">The AI operating system I run my work on</h2>
   </div>
   <span id="live-chip" class="chip"><span class="dot"></span><span id="chip-text">Snapshot · __ASOF__</span></span>
  </div>
  <p class="lede">My own agent system. I've been writing software since 2017; this always-on, multi-agent version came together in February 2026 and has run in production since that April. It now runs __AGENTS__ agents across __DOMAINS__ areas. One orchestrator hands out work and a durable job queue holds it. Email or messages to other people pass one gate that waits for my yes by default, apart from three narrow approvals I signed. It runs on a schedule on a Mac mini and republishes its own inventory when it ships.</p>

  <div class="stats">
   <div class="stat"><b>__AGENTS__</b><span>agents in the system (same count as the tree above)</span></div>
   <div class="stat"><b>336</b><span>background jobs</span></div>
   <div class="stat"><b>66</b><span>of those jobs are watchdogs</span></div>
   <div class="stat"><b>__SHIPS__</b><span>shipped-work log entries, last 30 days</span><svg class="spark" id="spark" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="10.9" width="3" height="17.1" rx="1"/><rect x="4" y="12.2" width="3" height="15.8" rx="1"/><rect x="8" y="2.0" width="3" height="26.0" rx="1"/><rect x="12" y="16.2" width="3" height="11.8" rx="1"/><rect x="16" y="12.0" width="3" height="16.0" rx="1"/><rect x="20" y="6.9" width="3" height="21.1" rx="1"/><rect x="24" y="8.3" width="3" height="19.7" rx="1"/><rect x="28" y="20.9" width="3" height="7.1" rx="1"/><rect x="32" y="22.9" width="3" height="5.1" rx="1"/><rect x="36" y="23.9" width="3" height="4.1" rx="1"/><rect x="40" y="22.1" width="3" height="5.9" rx="1"/><rect x="44" y="25.2" width="3" height="2.8" rx="1"/><rect x="48" y="22.5" width="3" height="5.5" rx="1"/><rect x="52" y="22.7" width="3" height="5.3" rx="1"/><rect x="56" y="18.7" width="3" height="9.3" rx="1"/><rect x="60" y="21.5" width="3" height="6.5" rx="1"/><rect x="64" y="18.5" width="3" height="9.5" rx="1"/><rect x="68" y="22.3" width="3" height="5.7" rx="1"/><rect x="72" y="23.3" width="3" height="4.7" rx="1"/><rect x="76" y="24.3" width="3" height="3.7" rx="1"/><rect x="80" y="20.3" width="3" height="7.7" rx="1"/><rect x="84" y="21.1" width="3" height="6.9" rx="1"/><rect x="88" y="25.0" width="3" height="3.0" rx="1"/><rect x="92" y="24.3" width="3" height="3.7" rx="1"/><rect x="96" y="20.9" width="3" height="7.1" rx="1"/><rect x="100" y="19.5" width="3" height="8.5" rx="1"/><rect x="104" y="18.9" width="3" height="9.1" rx="1"/><rect x="108" y="22.5" width="3" height="5.5" rx="1"/><rect x="112" y="23.9" width="3" height="4.1" rx="1"/><rect x="116" y="25.8" width="3" height="2.2" rx="1"/></svg></div>
  </div>
  <p class="fine">These counts are rebuilt from the real system every 30 minutes and baked into this page, the same schedule as the agent tree above: nothing on this page calls the system live while you're looking at it. A background job is one scheduled macOS LaunchAgent or cron entry. A watchdog is a job that checks other work and alerts when it fails. A shipped-work entry is one line in the system's work log.</p>

  <div class="sys">
   <div class="diagram">
    <div class="dtool">
     <button id="tour" class="btn o" type="button" aria-pressed="false">▶︎ Follow one job</button>
     <span class="hint">or tap any box</span>
    </div>
    <svg id="sys" viewBox="0 0 344 596" role="group" aria-label="Architecture map of JD Davenport's multi-agent AI operating system"><rect class="band" x="0.5" y="504" width="343" height="86" rx="10"/><text class="rl" x="10" y="523">MEMORY + STATE · every layer reads and writes here</text><text class="rl" x="0" y="13">IN</text><text class="rl" x="0" y="93">ROUTE</text><text class="rl" x="0" y="179">DISPATCH</text><text class="rl" x="0" y="263">WORK</text><text class="rl" x="0" y="343">GUARD</text><text class="rl" x="0" y="425">SHIP</text><path class="edge" id="e-c1" d="M54 60 C54 80 80 80 80 100"/><path class="edge" id="e-c2" d="M172 60 C172 80 150 80 150 100"/><path class="edge" id="e-c3" d="M290 60 C290 82 210 78 210 100"/><path class="edge" id="e-cb" d="M226 123 L236 123"/><path class="edge" id="e-c4" d="M54 146 L54 186"/><path class="edge" id="e-c5" d="M172 146 L172 186"/><path class="edge" id="e-c6" d="M214 146 C214 166 290 166 290 186"/><path class="edge" id="e-cq" d="M108 208 L118 208"/><path class="edge" id="e-c7" d="M150 230 C150 250 70 250 70 270"/><path class="edge" id="e-c8" d="M172 230 L172 270"/><path class="edge" id="e-c9" d="M290 230 L290 270"/><path class="edge" id="e-c10" d="M54 316 L54 350"/><path class="edge" id="e-c11" d="M172 316 L172 350"/><path class="edge" id="e-c12" d="M290 316 L290 350"/><path class="edge" id="e-c13" d="M83 398 L83 432"/><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M54 60 C54 80 80 80 80 100" keyPoints="0;0;1;1" keyTimes="0;0.0;0.15;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.0;0.01;0.14;0.15;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M172 60 C172 80 150 80 150 100" keyPoints="0;0;1;1" keyTimes="0;0.0;0.15;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.0;0.01;0.14;0.15;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M290 60 C290 82 210 78 210 100" keyPoints="0;0;1;1" keyTimes="0;0.0;0.15;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.0;0.01;0.14;0.15;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M54 146 L54 186" keyPoints="0;0;1;1" keyTimes="0;0.17;0.32;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.17;0.18;0.31;0.32;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M172 146 L172 186" keyPoints="0;0;1;1" keyTimes="0;0.17;0.32;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.17;0.18;0.31;0.32;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M214 146 C214 166 290 166 290 186" keyPoints="0;0;1;1" keyTimes="0;0.17;0.32;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.17;0.18;0.31;0.32;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M150 230 C150 250 70 250 70 270" keyPoints="0;0;1;1" keyTimes="0;0.34;0.49;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.34;0.35;0.48;0.49;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M172 230 L172 270" keyPoints="0;0;1;1" keyTimes="0;0.34;0.49;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.34;0.35;0.48;0.49;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M290 230 L290 270" keyPoints="0;0;1;1" keyTimes="0;0.34;0.49;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.34;0.35;0.48;0.49;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M54 316 L54 350" keyPoints="0;0;1;1" keyTimes="0;0.51;0.66;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.51;0.52;0.65;0.66;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M172 316 L172 350" keyPoints="0;0;1;1" keyTimes="0;0.51;0.66;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.51;0.52;0.65;0.66;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M290 316 L290 350" keyPoints="0;0;1;1" keyTimes="0;0.51;0.66;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.51;0.52;0.65;0.66;1"/></circle><circle class="pkt" r="2.8"><animateMotion dur="6s" repeatCount="indefinite" path="M83 398 L83 432" keyPoints="0;0;1;1" keyTimes="0;0.68;0.82;1" calcMode="linear"/><animate attributeName="opacity" dur="6s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="0;0.68;0.69;0.81;0.82;1"/></circle><g class="node " data-id="tg" tabindex="0" role="button" aria-label="Telegram: text + voice. Show details"><rect x="0" y="20" width="108" height="40" rx="8"/><text class="nt" x="54.0" y="37.0">Telegram</text><text class="ns" x="54.0" y="51.0">text + voice</text></g><g class="node " data-id="cockpit" tabindex="0" role="button" aria-label="Cockpit: web + iOS. Show details"><rect x="118" y="20" width="108" height="40" rx="8"/><text class="nt" x="172.0" y="37.0">Cockpit</text><text class="ns" x="172.0" y="51.0">web + iOS</text></g><g class="node " data-id="sched" tabindex="0" role="button" aria-label="Schedules: jobs + watchers. Show details"><rect x="236" y="20" width="108" height="40" rx="8"/><text class="nt" x="290.0" y="37.0">Schedules</text><text class="ns" x="290.0" y="51.0">jobs + watchers</text></g><g class="node accent" data-id="orch" tabindex="0" role="button" aria-label="Orchestrator: Opus · triage, delegate, verify. Show details"><rect x="0" y="100" width="226" height="46" rx="8"/><circle class="pulse" cx="14" cy="123.0" r="3"/><text class="nt" x="113.0" y="120.0">Orchestrator</text><text class="ns" x="113.0" y="134.0">Opus · triage, delegate, verify</text></g><g class="node " data-id="models" tabindex="0" role="button" aria-label="Model router: one registry. Show details"><rect x="236" y="100" width="108" height="46" rx="8"/><text class="nt" x="290.0" y="120.0">Model router</text><text class="ns" x="290.0" y="134.0">one registry</text></g><g class="node " data-id="queue" tabindex="0" role="button" aria-label="Job queue: Postgres rows. Show details"><rect x="0" y="186" width="108" height="44" rx="8"/><text class="nt" x="54.0" y="205.0">Job queue</text><text class="ns" x="54.0" y="219.0">Postgres rows</text></g><g class="node " data-id="runner" tabindex="0" role="button" aria-label="Durable runner: DBOS workflows. Show details"><rect x="118" y="186" width="108" height="44" rx="8"/><text class="nt" x="172.0" y="205.0">Durable runner</text><text class="ns" x="172.0" y="219.0">DBOS workflows</text></g><g class="node " data-id="bus" tabindex="0" role="button" aria-label="Agent bus: receipted. Show details"><rect x="236" y="186" width="108" height="44" rx="8"/><text class="nt" x="290.0" y="205.0">Agent bus</text><text class="ns" x="290.0" y="219.0">receipted</text></g><g class="node " data-id="domain" tabindex="0" role="button" aria-label="Domain agents: one per area. Show details"><rect x="0" y="270" width="108" height="46" rx="8"/><text class="nt" x="54.0" y="290.0">Domain agents</text><text class="ns" x="54.0" y="304.0">one per area</text></g><g class="node " data-id="fleet" tabindex="0" role="button" aria-label="Worker fleet: own worktree. Show details"><rect x="118" y="270" width="108" height="46" rx="8"/><text class="nt" x="172.0" y="290.0">Worker fleet</text><text class="ns" x="172.0" y="304.0">own worktree</text></g><g class="node " data-id="experts" tabindex="0" role="button" aria-label="Expert agents: KB-grounded. Show details"><rect x="236" y="270" width="108" height="46" rx="8"/><text class="nt" x="290.0" y="290.0">Expert agents</text><text class="ns" x="290.0" y="304.0">KB-grounded</text></g><g class="node gate" data-id="gate" tabindex="0" role="button" aria-label="Ethos gate: checks sends and spends. Show details"><rect x="0" y="350" width="344" height="48" rx="8"/><text class="nt" x="172.0" y="371.0">Ethos gate</text><text class="ns" x="172.0" y="385.0">checks sends and spends</text></g><g class="node " data-id="relay" tabindex="0" role="button" aria-label="Relay outbox: receipt on every send. Show details"><rect x="0" y="432" width="167" height="46" rx="8"/><text class="nt" x="83.5" y="452.0">Relay outbox</text><text class="ns" x="83.5" y="466.0">receipt on every send</text></g><g class="node heal" data-id="warden" tabindex="0" role="button" aria-label="Warden + watchdogs: detect · fix · roll back. Show details"><rect x="177" y="432" width="167" height="46" rx="8"/><text class="nt" x="260.5" y="452.0">Warden + watchdogs</text><text class="ns" x="260.5" y="466.0">detect · fix · roll back</text></g><g class="node store" data-id="pg" tabindex="0" role="button" aria-label="Postgres: Supabase. Show details"><rect x="0" y="534" width="81" height="44" rx="8"/><text class="nt" x="40.5" y="553.0">Postgres</text><text class="ns" x="40.5" y="567.0">Supabase</text></g><g class="node store" data-id="vec" tabindex="0" role="button" aria-label="Qdrant: vectors. Show details"><rect x="87.5" y="534" width="81" height="44" rx="8"/><text class="nt" x="128.0" y="553.0">Qdrant</text><text class="ns" x="128.0" y="567.0">vectors</text></g><g class="node store" data-id="graph" tabindex="0" role="button" aria-label="Kùzu: graph. Show details"><rect x="175" y="534" width="81" height="44" rx="8"/><text class="nt" x="215.5" y="553.0">Kùzu</text><text class="ns" x="215.5" y="567.0">graph</text></g><g class="node store" data-id="files" tabindex="0" role="button" aria-label="Markdown: git + vault. Show details"><rect x="262.5" y="534" width="81.5" height="44" rx="8"/><text class="nt" x="303.25" y="553.0">Markdown</text><text class="ns" x="303.25" y="567.0">git + vault</text></g></svg>
    <div class="cap" id="cap" aria-live="polite"><span>Orange dots are work moving through the system.</span></div>
   </div>
   <div class="panel">
    <div class="box" id="sheet" role="dialog" aria-label="Component details"></div>
    <div class="box">
     <div class="dk">How work moves</div>
     <ol class="flow" id="flow"><li data-step="0">A request lands: a Telegram voice note, a cockpit message, or a scheduled job firing on its own.</li><li data-step="1">The orchestrator triages it and picks the agent that owns it. The router picks the model.</li><li data-step="2">It becomes a job row in Postgres. A durable runner claims it, and agents coordinate over the bus.</li><li data-step="3">An agent does the work, in its own git worktree if it touches code, reading memory and state as it goes.</li><li data-step="4">Anything irreversible or outward-facing stops at the gate until I say yes.</li><li data-step="5">The result ships through the relay with a receipt. Watchdogs keep checking after it lands.</li></ol>
    </div>
   </div>
  </div>
  <p class="fine">The map is drawn by hand from the running system: component names are real, hostnames and credentials are left out. This page is rebuilt from it every 30 minutes, last at __ASOF__; nothing on it calls the system live while you're looking at it.</p>
 </div>
</section>`;

const PROJECTS_HTML = `<section id="projects" data-stage="noon">
 <div class="wrap sec-noon2">
  <div class="kicker">02 · Projects</div>
  <h2>Code you can clone</h2>
  <p class="lede">Pieces I pulled out of the system above so other people can run them. The rest are on <a href="/projects">/projects</a>.</p>
  <div class="cards"><a class="card" href="https://github.com/jddavenportOpen/agent-safety-case-study"><div class="card-top"><h3>agent-safety-case-study</h3><span class="lang">Case study · MIT</span></div><p>What I let my AI agents do in my work and life, what broke, and what I changed after each incident.</p><p class="why"><span>Why it exists</span>Start here. Every guard on this page came out of an incident written up in it.</p><span class="go">github.com/jddavenportOpen/agent-safety-case-study ↗</span></a><a class="card" href="https://github.com/jddavenportOpen/clawdling"><div class="card-top"><h3>clawdling</h3><span class="lang">JavaScript · AGPL-3.0</span></div><p>Run several Claude Code projects at once. When an agent says done, you see the test that ran after its last edit, or a flag that nobody checked.</p><p class="why"><span>Why it exists</span>The hardest part of agent development is organization. I wanted to run a lot of Claude Code sessions at once without getting lost.</p><span class="go">github.com/jddavenportOpen/clawdling ↗</span></a><a class="card" href="https://github.com/jddavenportOpen/ccstitch"><div class="card-top"><h3>ccstitch</h3><span class="lang">Python · stdlib</span></div><p>A local trace viewer for Claude Code. It repairs the orphaned spans from claude-code#99607 and nests claude -p runs under the tool call that started them.</p><p class="why"><span>Why it exists</span>I hit this gap running Claude Code headless.</p><span class="go">github.com/jddavenportOpen/ccstitch ↗</span></a><a class="card" href="https://github.com/jddavenportOpen/claude-code-behavior-specs"><div class="card-top"><h3>claude-code-behavior-specs</h3><span class="lang">Specs + repro scripts</span></div><p>Three Claude Code CLI bugs I hit running agents headless. Each has a repro script and the workaround I shipped.</p><p class="why"><span>Why it exists</span>So the bugs I hit come with a repro anyone can run.</p><span class="go">github.com/jddavenportOpen/claude-code-behavior-specs ↗</span></a><a class="card" href="https://github.com/jddavenportOpen/warden"><div class="card-top"><h3>warden</h3><span class="lang">Python · zero dependencies</span></div><p>Lets an agent fix things on its own only when the fix can be undone and a check proves it worked. Rolls back on failure. 28 offline tests.</p><p class="why"><span>Why it exists</span>Every fix has to come with a working undo, or warden won't run it.</p><span class="go">github.com/jddavenportOpen/warden ↗</span></a><a class="card" href="https://github.com/jddavenportOpen/recruit-copilot"><div class="card-top"><h3>recruit-copilot</h3><span class="lang">Claude Code plugin</span></div><p>A Claude Code plugin for a job search. It tailors a resume for each posting, checks the PDF a machine will read, and never submits.</p><p class="why"><span>Why it exists</span>One bad auto-submit to a company you care about burns your shot there, so it tailors and checks and leaves the submit to you.</p><span class="go">github.com/jddavenportOpen/recruit-copilot ↗</span></a></div>
 </div>
</section>`;

const PROOF_HTML = `<section id="proof" data-stage="golden" aria-labelledby="proof-h">
 <div class="wrap sec-golden">
  <div class="kicker">03 · Proof</div>
  <h2 id="proof-h">Live things you can open</h2>
  <p class="lede">The live map, the teardown, the Foundry and two apps I use myself.</p>
  <ul class="proof"><li><a class="pr" href="https://jddavenport.com/brain"><span class="badge live">Live</span><h3>The live brain</h3><p>Every agent, skill and background job in the running system as a live graph. Names and data hidden; the structure is real.</p><span class="url">jddavenport.com/brain ↗</span></a></li><li><a class="pr" href="https://jddavenport.com/teardown"><span class="badge doc">Teardown</span><h3>How I run my own agent system</h3><p>How it's built, three times it broke, and what I changed after each one.</p><span class="url">jddavenport.com/teardown ↗</span></a><a class="src" href="https://github.com/jddavenportOpen/agent-safety-case-study">Source: agent-safety-case-study ↗</a></li><li><a class="pr" href="https://aifoundry.byu.edu/work"><span class="badge live">BYU AI Foundry</span><h3>12+ projects shipped</h3><p>Shipped through the BYU AI Foundry, which I founded and run.</p><span class="url">aifoundry.byu.edu/work ↗</span></a></li><li><a class="pr" href="https://book.jddavenport.com"><span class="badge app">Live app</span><h3>BookJD</h3><p>A self-hosted booking app, my own Calendly: Next.js, Supabase and Google Calendar availability.</p><span class="url">book.jddavenport.com ↗</span></a><a class="src" href="https://github.com/jddavenportOpen/bookjd">Source: bookjd ↗</a></li><li><a class="pr" href="https://clawdacademy.app"><span class="badge app">Live app</span><h3>Clawdacademy</h3><p>A Claude Code plugin and site that scores habits from your own sessions and coaches your weakest one.</p><span class="url">clawdacademy.app ↗</span></a><a class="src" href="https://github.com/jddavenportOpen/ai-fluency-trainer">Source: ai-fluency-trainer ↗</a></li><li><a class="pr" href="https://jddavenport.com/projects"><span class="badge doc">Projects</span><h3>Everything else</h3><p>My own builds, the Foundry's products and client work, each with a working link.</p><span class="url">jddavenport.com/projects ↗</span></a></li></ul>
 </div>
</section>`;

const CONTACT_HTML = `<section id="contact" data-stage="dusk" aria-labelledby="contact-h">
 <div class="wrap sec-dusk contact">
  <div class="kicker">Talk to me</div>
  <h2 id="contact-h">Hiring for AI product or applied AI?</h2>
  <p class="lede">Pick a time or send a note. The fastest way to see how I work is to ask me to walk you through the system above.</p>
  <div class="ctas">
   <a class="btn p" href="https://book.jddavenport.com">Book time</a>
   <a class="btn o" href="mailto:me@jddavenport.com">me@jddavenport.com</a>
   <a class="btn o" href="/resume.pdf">Resume (PDF)</a>
  </div>
 </div>
</section>`;

export function LegacyHarness({
  agents, domains, ships, asOf,
}: { agents: number; domains: number; ships: number; asOf: string }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const systemHtml = useMemo(
    () => SYSTEM_HTML
      .replaceAll('__AGENTS__', String(agents))
      .replaceAll('__DOMAINS__', String(domains))
      .replaceAll('__SHIPS__', ships.toLocaleString('en-US'))
      .replaceAll('__ASOF__', asOf),
    [agents, domains, ships, asOf],
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;


     var D={"tg": {"k": "Work enters", "t": "Telegram", "b": "My main line into the system. I text or send a voice note, the orchestrator answers, and it can answer in voice too.", "x": "Headless transport with a write-ahead journal, so a message sent during a restart is not lost."}, "cockpit": {"k": "Work enters", "t": "Cockpit", "b": "A private web app plus an iPhone shell: one live chat per agent, a model picker, and fleet and org views.", "x": "Next.js, self-hosted with a Vercel standby, in front of a Python bridge that drives real Claude Code sessions."}, "sched": {"k": "Work enters", "t": "Schedules + watchers", "b": "Most work starts without anyone asking. Background jobs run on a schedule, and watchers wait for a condition (a reply lands, a file appears), fire once, and expire.", "x": "{automations} background jobs registered as macOS LaunchAgents, plus cron. A promise made in chat becomes a machine loop, never a note."}, "orch": {"k": "Route", "t": "Orchestrator", "b": "A Claude Opus seat that triages each request, hands it to the agent that owns it, and verifies the result before it reaches me.", "x": "Tiered authority: human, orchestrator, domain agents, specialists, workers. Delegate down, verify up."}, "models": {"k": "Route", "t": "Model router", "b": "One registry maps every job to a model tier: Opus by default, Sonnet and Haiku for routine volume, GPT and local models for second opinions and offload.", "x": "A new Claude model is adopted automatically, but only after a live probe and a 10-task benchmark pass. A failed check rolls it back."}, "queue": {"k": "Dispatch", "t": "Job queue", "b": "Work is a row in Postgres. Workers claim jobs with row locks, so two workers never pick up the same job.", "x": "Supabase Postgres, claimed with FOR UPDATE SKIP LOCKED."}, "runner": {"k": "Dispatch", "t": "Durable runner", "b": "Runs each job as a durable workflow with retries, a ledger and a killswitch. A crash resumes from the last completed step instead of starting over.", "x": "DBOS workflows on Postgres."}, "bus": {"k": "Dispatch", "t": "Agent bus", "b": "Agents message each other through a durable bus. Every message is written to Postgres before delivery, retried if it fails, and dead-lettered loudly if it cannot land. It never silently returns empty.", "x": "A resident drain daemon, plus a daily round-trip probe that proves the bus still works end to end."}, "domain": {"k": "Work", "t": "Domain agents", "b": "Long-lived agents that each own one area, like recruiting, school, growth or daily operations, with their own state files and reports.", "x": "{agents} agents in total, the same count as the tree above."}, "fleet": {"k": "Work", "t": "Worker fleet", "b": "Parallel Claude Code workers for build and research jobs. Each one gets its own git worktree, so parallel agents cannot overwrite each other's files.", "x": "Headless Claude Code in tmux, reaped automatically after a wall-clock ceiling."}, "experts": {"k": "Work", "t": "Expert agents", "b": "Advisors grounded in curated knowledge bases: course experts, a certification-exam mentor, a case-competition coach. They cite sources instead of answering from memory.", "x": "Retrieval over a vetted KB, with the sources returned alongside every answer."}, "gate": {"k": "Guard", "t": "Ethos gate", "b": "Every tool call passes a PreToolUse gate. Irreversible or outward-facing actions, like a send, a spend or a push to someone else's repo, stop there. By default an email or message to another person waits for my yes on the exact text. I've signed three narrow standing approvals, each with a cap and a kill switch.", "x": "Also a GitHub governor, a credential-scrape guard, and a weekly audit for any agent that holds private data, untrusted input and an outbound channel at the same time."}, "relay": {"k": "Ship", "t": "Relay outbox", "b": "Everything that leaves the system goes through one outbox and gets a receipt. By default an email waits for my yes on the exact text.", "x": "Receipts, held rows and dead-letters are all queryable, so 'did that send?' has an answer."}, "warden": {"k": "Ship", "t": "Warden + watchdogs", "b": "Watchdogs check invariants around the clock. The Warden turns violations into bug tickets, applies fixes that can be undone, and reverts on its own if the health signal does not recover.", "x": "{watchdogs} of the background jobs are watchdogs. The governor is open source as warden. It decides which fixes an agent may make on its own, based on how easy each one is to undo."}, "pg": {"k": "Memory + state", "t": "Postgres", "b": "Queues, the agent bus, tasks, open loops and delivery receipts.", "x": "Supabase, with realtime."}, "vec": {"k": "Memory + state", "t": "Qdrant", "b": "Vector memory for semantic recall across notes, projects, people and past sessions.", "x": "Embeddings from a local model (nomic-embed-text on Ollama)."}, "graph": {"k": "Memory + state", "t": "Kùzu", "b": "Graph memory: people, projects and decisions as linked entities. Recall is vector search plus a one-hop graph expansion.", "x": "Hybrid retrieval, re-ingested nightly."}, "files": {"k": "Memory + state", "t": "Markdown state", "b": "File-based state over chat memory. Every domain and project keeps plain Markdown and YAML in git, plus an Obsidian vault.", "x": "If a session dies, the next one reads the files and picks up where it left off."}}, STEPS=[{"n": ["tg", "cockpit", "sched"], "e": ["c1", "c2", "c3"], "c": "A request lands: a Telegram voice note, a cockpit message, or a scheduled job firing on its own."}, {"n": ["orch", "models"], "e": ["cb"], "c": "The orchestrator triages it and picks the agent that owns it. The router picks the model."}, {"n": ["queue", "runner", "bus", "pg"], "e": ["c4", "c5", "c6", "cq"], "c": "It becomes a job row in Postgres. A durable runner claims it, and agents coordinate over the bus."}, {"n": ["domain", "fleet", "experts", "vec", "graph", "files"], "e": ["c7", "c8", "c9"], "c": "An agent does the work, in its own git worktree if it touches code, reading memory and state as it goes."}, {"n": ["gate"], "e": ["c10", "c11", "c12"], "c": "Outward actions pass the gate. By default a message to another person waits for my yes."}, {"n": ["relay", "warden", "orch"], "e": ["c13"], "c": "The result ships through the relay with a receipt. Watchdogs keep checking after it lands."}], live={"agents": agents, "automations": 336, "watchdogs": 66, "ships": ships};
     var svg=root.querySelector('#sys'), sheet=root.querySelector('#sheet'), cap=root.querySelector('#cap');
     var flow=root.querySelector('#flow'), btn=root.querySelector('#tour');
     var nodes=[].slice.call(svg.querySelectorAll('.node')), edges=[].slice.call(svg.querySelectorAll('.edge'));
     // Taller invisible hit area for each box: 44px at phone widths without moving the drawing.
     nodes.forEach(function(n){var r=n.querySelector('rect'),h=+r.getAttribute('height'),H=Math.max(h,50),hit=r.cloneNode(false);hit.setAttribute('class','hit');hit.setAttribute('y',+r.getAttribute('y')-(H-h)/2);hit.setAttribute('height',H);n.insertBefore(hit,r)});
     var mq=window.matchMedia?matchMedia('(prefers-reduced-motion: reduce)'):null;
     if(mq&&mq.matches&&svg.pauseAnimations)svg.pauseAnimations();
     function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
     function nf(n){return Number(n).toLocaleString('en-US')}
     function fill(t){return t.replace(/\{(\w+)\}/g,function(m,k){return live[k]!=null?nf(live[k]):m})}
     function sel(id){nodes.forEach(function(n){n.classList.toggle('sel',n.getAttribute('data-id')===id)})}
     function closeSheet(){sheet.classList.remove('open');sheet.innerHTML='';sel(null)}
     function show(id){
      var d=D[id];if(!d)return;
      sheet.innerHTML='<button class="x" type="button" aria-label="Close details">×</button><div class="dk">'+esc(d.k)+'</div><h3>'+esc(d.t)+'</h3><p>'+esc(fill(d.b))+'</p><p class="tech">'+esc(fill(d.x))+'</p>';
      sheet.classList.add('open');sel(id);
      sheet.querySelector('.x').addEventListener('click',closeSheet);
      cap.innerHTML='<b>'+esc(d.k.toUpperCase())+'</b><span>'+esc(d.t)+': details open</span>';
     }
     nodes.forEach(function(n){
      n.addEventListener('click',function(){stopTour();show(n.getAttribute('data-id'))});
      n.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();stopTour();show(n.getAttribute('data-id'))}});
     });
     document.addEventListener('keydown',function(e){if(e.key==='Escape')closeSheet()});
     var timer=null,idx=0,items=[].slice.call(flow.querySelectorAll('li'));
     function paint(i){
      var s=STEPS[i];svg.classList.add('touring');
      nodes.forEach(function(n){n.classList.toggle('hl',s.n.indexOf(n.getAttribute('data-id'))>=0)});
      edges.forEach(function(e){e.classList.toggle('hl',s.e.indexOf(e.id.slice(2))>=0)});
      items.forEach(function(li,j){li.classList.toggle('on',j===i)});
      cap.innerHTML='<b>STEP '+(i+1)+'/'+STEPS.length+'</b><span>'+esc(s.c)+'</span>';
     }
     function stopTour(){
      if(timer){clearInterval(timer);timer=null}
      svg.classList.remove('touring');
      nodes.forEach(function(n){n.classList.remove('hl')});edges.forEach(function(e){e.classList.remove('hl')});
      items.forEach(function(li){li.classList.remove('on')});
      btn.textContent='▶︎ Follow one job';btn.setAttribute('aria-pressed','false');
     }
     btn.addEventListener('click',function(){
      if(timer){stopTour();return}
      closeSheet();idx=0;paint(0);btn.textContent='■ Stop';btn.setAttribute('aria-pressed','true');
      timer=setInterval(function(){idx++;if(idx>=STEPS.length){stopTour();cap.innerHTML='<b>DONE</b><span>That is one job, end to end. Tap any box for details.</span>';return}paint(idx)},3200);
     });
     function spark(v){
      var m=Math.max.apply(null,v)||1,h='';
      for(var i=0;i<v.length;i++){var y=Math.max(1.5,26*v[i]/m);h+='<rect x="'+(i*4)+'" y="'+(28-y).toFixed(1)+'" width="3" height="'+y.toFixed(1)+'" rx="1"/>'}
      root.querySelector('#spark').innerHTML=h;
     }
     // No runtime fetch: every count on this page, including the ones above,
     // is baked from the same daily snapshot. A second live source (this used
     // to call /api/metrics here) is exactly how "127" vs "61" and "1,283" vs
     // "1,329" drifted apart the first time — never reintroduce one.
     void spark;

    return () => {
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="legacyShowcase" ref={rootRef}>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@500;600&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap"
        rel="stylesheet"
      />
      <style>{SCOPED_CSS}</style>
      <div className="seam nd" aria-hidden="true" />

      <section className="about" data-stage="dawn" aria-labelledby="about-h">
        <div className="wrap aboutWrap">
          <p className="kicker">Who's running this</p>
          <h2 id="about-h">I'm JD Davenport.</h2>
          <p className="lede">
            Founder &amp; Managing Director of the BYU AI Foundry. I built the system above to run my own work, in
            February 2026, and I run it myself every day. Below: how it's built, the pieces I open-sourced out of
            it, and links to things you can actually open.
          </p>
          <div className="ctas">
            <a className="btn p" href="https://book.jddavenport.com">Book time</a>
            <a className="btn o" href="mailto:me@jddavenport.com">Email</a>
            <a className="btn o" href="https://www.linkedin.com/in/jd-davenport/">LinkedIn</a>
            <a className="btn o" href="https://github.com/jddavenportOpen">GitHub</a>
            <a className="btn o" href="/resume.pdf">Resume (PDF)</a>
          </div>
        </div>
      </section>

      <div dangerouslySetInnerHTML={{ __html: systemHtml }} />
      <div dangerouslySetInnerHTML={{ __html: PROJECTS_HTML }} />
      <div className="seam ng" aria-hidden="true" />
      <div dangerouslySetInnerHTML={{ __html: PROOF_HTML }} />
      <div dangerouslySetInnerHTML={{ __html: CONTACT_HTML }} />
    </div>
  );
}

export default LegacyHarness;
