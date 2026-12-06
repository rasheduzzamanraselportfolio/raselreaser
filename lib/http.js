// Small helpers shared by all API routes: CORS, JSON replies, body parsing, login throttling.
const { getDb } = require('./db');

function applyCors(req, res) {
  const allowed = (process.env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    // X-Owner / X-Access-Key: sent by the reader's cloud library. PUT: used to upload file chunks.
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Owner, X-Access-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'X-TTS-Engine');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

// Returns true if the request was fully handled (preflight).
function preflight(req, res) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}

function send(res, status, body) { res.status(status).json(body); }

function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}

function clientIp(req) {
  return String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || 'unknown').trim();
}

/* Throttle (brute-force protection), stored in Mongo with a TTL index.
   Counted per IP + account name, so one customer's typos (or other people sharing the same mobile-carrier IP)
   cannot lock everybody out. A second, much higher cap per account stops distributed guessing. */
const MAX_FAILS_IP_USER = 8;     // wrong tries per IP for one account / 15 min
const MAX_FAILS_USER = 40;       // wrong tries from all IPs for one account / 15 min
const WINDOW_MS = 15 * 60 * 1000;
let indexReady = false;
const norm = (u) => String(u || '').trim().toLowerCase().slice(0, 200);

async function throttleCollection() {
  const db = await getDb();
  const col = db.collection('login_failures');
  if (!indexReady) {
    await col.createIndex({ at: 1 }, { expireAfterSeconds: WINDOW_MS / 1000 });
    indexReady = true;
  }
  return col;
}
async function isThrottled(req, user) {
  const col = await throttleCollection();
  const u = norm(user), since = new Date(Date.now() - WINDOW_MS);
  if ((await col.countDocuments({ ip: clientIp(req), user: u, at: { $gt: since } })) >= MAX_FAILS_IP_USER) return true;
  return u ? (await col.countDocuments({ user: u, at: { $gt: since } })) >= MAX_FAILS_USER : false;
}
async function recordFailure(req, user) {
  const col = await throttleCollection();
  await col.insertOne({ ip: clientIp(req), user: norm(user), at: new Date() });
}
async function clearFailures(req, user) {
  try { await (await throttleCollection()).deleteMany({ ip: clientIp(req), user: norm(user) }); } catch { }
}

module.exports = { preflight, send, body, isThrottled, recordFailure, clearFailures };
