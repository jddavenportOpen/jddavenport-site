// node --test api/test-resume-visit.js
// Mocked fetch only: nothing here reaches Supabase. .vercelignore keeps this file out of the deploy.
// Covers the whole path of a coded resume link: the redirects in vercel.json, the script in index.html, the log.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const handler = require('./resume-visit.js');

const ROOT = path.join(__dirname, '..');
const CODE = 'k3q7abcz';
const ENV = { SUPABASE_NEWSLETTER_URL: 'https://example.supabase.co', SUPABASE_NEWSLETTER_SERVICE_KEY: 'service-key-test' };
const IP = '203.0.113.9';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';

async function call(url, { method = 'POST', env = ENV, fetchImpl, headers = {} } = {}) {
  const saved = { ...process.env };
  for (const k of Object.keys(ENV)) delete process.env[k];
  Object.assign(process.env, env);
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (u, init) => { calls.push({ u, init }); return fetchImpl ? fetchImpl(u, init) : { ok: true }; };
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ''; } };
  try {
    await handler({ method, url, headers: {
      'x-forwarded-for': `${IP}, 10.0.0.1`, 'x-vercel-ip-country': 'US', 'x-vercel-ip-as-number': '7922', 'user-agent': IPHONE, ...headers } }, res);
  } finally {
    global.fetch = realFetch;
    for (const k of Object.keys(ENV)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  return { res, calls, row: calls[0] && calls[0].init.method === 'POST' ? JSON.parse(calls[0].init.body) : null };
}

// ---- the log ----
test('one visit writes one row: a code, a country, a network number, a kind of device, a one-day mark', async () => {
  const { res, calls, row } = await call(`/api/resume-visit?c=${CODE}`);
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(calls[0].u, 'https://example.supabase.co/rest/v1/resume_visits');
  assert.deepEqual(Object.keys(row).sort(), ['code', 'country', 'device', 'network', 'visitor']);
  assert.equal(row.code, CODE); assert.equal(row.country, 'US'); assert.equal(row.network, 7922); assert.equal(row.device, 'phone');
  assert.match(row.visitor, /^[0-9a-f]{10}$/);
});

test('the address and the browser string are never written', async () => {
  const { calls } = await call(`/api/resume-visit?c=${CODE}`);
  const all = JSON.stringify(calls.map((c) => [c.u, c.init.body]));
  assert.ok(!all.includes(IP)); assert.ok(!all.includes('Mozilla')); assert.ok(!all.includes('iPhone'));
});

test('the visitor mark is the same all day and different the next day', () => {
  const { mark } = handler._internal;
  const d = (s) => new Date(s);
  assert.equal(mark(IP, 'k', d('2026-12-24T00:01:00Z')), mark(IP, 'k', d('2026-12-24T23:59:00Z')));
  assert.notEqual(mark(IP, 'k', d('2026-12-24T23:59:00Z')), mark(IP, 'k', d('2026-12-25T00:01:00Z')));
  assert.notEqual(mark(IP, 'k', d('2026-12-24T12:00:00Z')), mark('203.0.113.10', 'k', d('2026-12-24T12:00:00Z')));
});

test('rows older than 90 days go with every write', async () => {
  const { calls } = await call(`/api/resume-visit?c=${CODE}`);
  const del = calls.find((c) => c.init.method === 'DELETE');
  const cut = new Date(decodeURIComponent(del.u.match(/^https:\/\/example\.supabase\.co\/rest\/v1\/resume_visits\?at=lt\.(.+)$/)[1]));
  assert.ok(Math.abs(Date.now() - cut - 90 * 86400000) < 60000);
});

test('anything that is not a code writes nothing', async () => {
  for (const u of ['/api/resume-visit', '/api/resume-visit?c=', '/api/resume-visit?c=K3Q7ABCZ', '/api/resume-visit?c=k3q7abc1', `/api/resume-visit?c=${CODE}x`]) {
    const { res, calls } = await call(u);
    assert.equal(res.statusCode, 204); assert.equal(calls.length, 0, u);
  }
  const { res, calls } = await call(`/api/resume-visit?c=${CODE}`, { method: 'GET' });
  assert.equal(res.statusCode, 405); assert.equal(calls.length, 0);
});

test('a dead database, a refused write or a missing key still answers 204', async () => {
  for (const opt of [{ fetchImpl: () => { throw new Error('down'); } }, { fetchImpl: () => ({ ok: false, status: 500 }) }, { env: {} }]) {
    assert.equal((await call(`/api/resume-visit?c=${CODE}`, opt)).res.statusCode, 204);
  }
});

test('the kind of device is a class, never the string', () => {
  const { device } = handler._internal;
  assert.equal(device(IPHONE), 'phone');
  assert.equal(device('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36'), 'computer');
  assert.equal(device('Mozilla/5.0 (compatible; Googlebot/2.1)'), 'bot');
  assert.equal(device('Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0'), 'bot');
  assert.equal(device('railgun-visits/1'), 'other'); assert.equal(device(undefined), 'other');
});

// ---- the link itself: no function, only a redirect the edge answers ----
// Read the way Vercel's compiler reads it (checked 2026-12-24 against @vercel/routing-utils: a `:name*` pattern does
// NOT match a trailing slash, so /r/<code>/ was a 404 until it got its own line). Shapes: `:name(regex)`, `:name`.
function edge(url) {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  for (const r of cfg.redirects) {
    assert.ok(!r.source.startsWith('/r/') || !r.source.includes('*') || r.source.endsWith('(.*)'), r.source);
    const names = [];
    const rx = r.source.replace(/:(\w+)(?:\(((?:[^()]|\([^)]*\))+)\))?\*?/g, (m, name, pat) => {
      names.push(name);
      return `(${pat || '[^/]+?'})`;
    });
    const m = new RegExp(`^${rx}$`).exec(url);
    if (m) return { to: names.reduce((d, n, i) => d.replace(`:${n}`, m[i + 1] || ''), r.destination), permanent: r.permanent };
  }
  return null;
}

test('a coded link goes to the front page with its code', () => {
  assert.deepEqual(edge(`/r/${CODE}`), { to: `/?r=${CODE}`, permanent: false });
  assert.deepEqual(edge(`/r/${CODE}/`), { to: `/?r=${CODE}`, permanent: false });
});

test('a mangled code still lands on the front page', () => {
  for (const u of ['/r', '/r/', `/r/${CODE}.`, '/r/K3Q7ABCZ', '/r/abc', `/r/${CODE}/x/y`, '/r/%20']) {
    assert.deepEqual(edge(u), { to: '/', permanent: false }, u);
  }
});

test('other pages are not caught by it', () => {
  for (const u of ['/', '/robots.txt', '/research', '/resume.pdf', '/work']) assert.equal(edge(u), null, u);
  assert.equal(edge('/resume').to, '/resume.pdf');
});

// ---- the script on the front page ----
function page(search, { visible = true, beacon = () => true } = {}) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const src = /<script id="resume-link">([\s\S]*?)<\/script>/.exec(html)[1];
  const on = {}; const sent = []; const state = { url: null, tick: null, visible };
  const loc = new URL('https://jddavenport.com/' + search);
  vm.runInNewContext(src, {
    URL, location: loc,
    history: { replaceState: (a, b, u) => { state.url = String(u); } },
    navigator: { sendBeacon: (u) => { sent.push(u); return beacon(u); } },
    document: { get visibilityState() { return state.visible ? 'visible' : 'hidden'; } },
    addEventListener: (k, f) => { on[k] = f; }, removeEventListener: (k) => { delete on[k]; },
    setInterval: (f) => { state.tick = f; return 1; }, clearInterval: () => { state.tick = null; },
  });
  return { on, sent, state, wait: (s) => { for (let i = 0; i < s && state.tick; i++) state.tick(); } };
}

test('no code on the address: the script does nothing', () => {
  const p = page('?utm=x');
  assert.equal(p.state.url, null); assert.equal(p.state.tick, null); assert.deepEqual(p.on, {});
});

test('the code leaves the address bar and the rest stays', () => {
  assert.equal(page(`?r=${CODE}`).state.url, '/');
  assert.equal(page(`?a=1&r=${CODE}#work`).state.url, '/?a=1#work');
});

test('five seconds on screen is one visit, once', () => {
  const p = page(`?r=${CODE}`);
  p.wait(4); assert.equal(p.sent.length, 0);
  p.wait(30); assert.deepEqual(p.sent, [`/api/resume-visit?c=${CODE}`]);
});

test('a tab nobody looks at is not a visit, until they look', () => {
  const p = page(`?r=${CODE}`, { visible: false });
  p.wait(60); assert.equal(p.sent.length, 0);
  p.state.visible = true; p.wait(5); assert.equal(p.sent.length, 1);
});

test('a real scroll or touch counts at once, and only once', () => {
  const p = page(`?r=${CODE}`);
  p.on.wheel(); assert.equal(p.sent.length, 1);
  assert.deepEqual(p.on, {}); p.wait(10); assert.equal(p.sent.length, 1);
});

test('a browser that refuses the beacon does not break the page', () => {
  const p = page(`?r=${CODE}`, { beacon: () => { throw new Error('blocked'); } });
  assert.doesNotThrow(() => p.wait(10));
});

test('the privacy page says it', () => {
  const t = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(t, /resume/i); assert.match(t, /90 days/);
});
