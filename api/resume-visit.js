// POST /api/resume-visit?c=<code>
//
// Notes that someone opened the site from a coded resume link. The link itself, /r/<code>, is a plain redirect in
// vercel.json and never touches this function, so a failure here can never reach the reader. The script in index.html
// calls this once the page has been looked at.
//
// Stored: the code, the time, the country, the network's number, the kind of device, and a mark that is the same for
// one address for one UTC day. Never the address, never the browser string. Rows go after 90 days (each write clears
// them). The answer is always 204: nobody waits for it. Table: tools/resume-visits/table.sql.
//
// Env (Vercel, production; the newsletter form already uses both): SUPABASE_NEWSLETTER_URL, SUPABASE_NEWSLETTER_SERVICE_KEY

const crypto = require('crypto');

const KEEP_DAYS = 90;
const TIMEOUT_MS = 5000;

function device(ua) {
  const s = String(ua || '');
  if (/bot|crawl|spider|preview|scan|headless|lighthouse/i.test(s)) return 'bot';
  if (/iphone|ipad|android|mobile/i.test(s)) return 'phone';
  return /mozilla/i.test(s) ? 'computer' : 'other';
}

function mark(ip, key, now) {
  return crypto.createHmac('sha256', key).update(`resume-visit:${now.toISOString().slice(0, 10)}:${ip}`).digest('hex').slice(0, 10);
}

async function table(base, key, method, query, row) {
  const r = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/resume_visits${query}`, {
    method,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: row && JSON.stringify(row),
  });
  if (!r.ok) throw new Error(`${method} answered ${r.status}`);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.statusCode = 405;
    return res.end();
  }
  res.statusCode = 204;
  const code = new URL(req.url, 'https://jddavenport.com').searchParams.get('c') || '';
  const base = process.env.SUPABASE_NEWSLETTER_URL;
  const key = process.env.SUPABASE_NEWSLETTER_SERVICE_KEY;
  if (!/^[a-z2-7]{8}$/.test(code) || !base || !key) return res.end();
  const now = new Date();
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  try {
    await table(base, key, 'POST', '', {
      code,
      country: req.headers['x-vercel-ip-country'] || null,
      network: Number(req.headers['x-vercel-ip-as-number']) || null,
      device: device(req.headers['user-agent']),
      visitor: ip ? mark(ip, key, now) : null,
    });
    await table(base, key, 'DELETE', `?at=lt.${encodeURIComponent(new Date(now - KEEP_DAYS * 86400000).toISOString())}`);
  } catch (e) {
    console.error('resume-visit:', e.message); // the reader on JD's Mac sends a test visit and notices it missing
  }
  return res.end();
};
module.exports._internal = { device, mark };
