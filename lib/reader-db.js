// Shared helpers for the reader's cloud-library API (api/files, chunk, sync, text).
// It lives in lib/ (not api/) so Vercel does not expose it as a route.
//
// It re-uses the website's own MongoDB connection (lib/db.js) and its customer login (lib/guard.js):
// only a logged-in customer can use the cloud library, and deleting an order locks that customer out here too.
const crypto = require('crypto');
const { getDb } = require('./db');
const { requireUser } = require('./guard');
const { preflight } = require('./http');

const CFG = {
  ttlHours: Math.max(0, +process.env.FILE_TTL_HOURS || 0),           // 0 (default) = keep files until the customer deletes them; >0 = delete this long after the last open
  maxFileMB: +process.env.MAX_FILE_MB || 100,                         // per-file limit
  capMB: +process.env.MAX_TOTAL_MB || 400,                            // whole-library limit (Atlas free tier = 512 MB)
  textTtlHours: Math.max(0, +process.env.TEXT_TTL_HOURS || 0),       // 0 (default) = keep extracted text forever (it is tiny)
  textCapMB: +process.env.MAX_TEXT_MB || 60,                          // whole text store limit
  chunk: 3 * 1024 * 1024                                              // 3 MB: stays under Vercel's 4.5 MB body limit
};

let indexesReady = false;
async function db() {
  const d = await getDb();
  const files = d.collection('files'), chunks = d.collection('chunks'), texts = d.collection('texts'), sync = d.collection('sync');
  if (!indexesReady) {        // TTL indexes: MongoDB itself deletes expired files and their chunks
    await Promise.all([
      files.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
      chunks.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
      chunks.createIndex({ fid: 1, n: 1 }, { unique: true }),
      files.createIndex({ owner: 1 }),
      texts.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
      texts.createIndex({ owner: 1, doc: 1, p: 1 }, { unique: true }),
      sync.createIndex({ owner: 1, k: 1 }, { unique: true })
    ]);
    indexesReady = true;
  }
  return { files, chunks, texts, sync };
}

function send(res, status, obj) { res.status(status).setHeader('Cache-Control', 'no-store').json(obj); }

/** Optional second lock (env ACCESS_KEY). Returns true if the request may continue. */
function accessKeyOk(req, res) {
  const need = (process.env.ACCESS_KEY || '').trim();
  if (need && String(req.headers['x-access-key'] || '').trim() !== need) { send(res, 401, { error: 'Access key required', needKey: true }); return false; }
  return true;
}

/** Checks, in order: the customer's login token, the optional ACCESS_KEY, and the per-library code.
    Returns the library owner code, or sends the error reply and returns null. */
async function auth(req, res) {
  const user = await requireUser(req);
  if (!user) { send(res, 401, { error: 'Please log in again', login: true }); return null; }
  if (!accessKeyOk(req, res)) return null;
  const owner = String(req.headers['x-owner'] || '');
  if (!/^[\w-]{16,64}$/.test(owner)) { send(res, 400, { error: 'Missing library code' }); return null; }
  return owner;
}

async function readBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts);
}
/** a book key ("local:name:size", a Drive id …) → short stable id */
const textKey = k => { k = String(k || ''); return k && k.length < 2000 ? crypto.createHash('sha1').update(k).digest('hex') : ''; };
const expiry = h => new Date(Date.now() + h * 3600e3);

/** wraps a handler: CORS / preflight, and one place that turns errors into clean JSON replies */
const handle = fn => async (req, res) => {
  if (preflight(req, res)) return;
  try { await fn(req, res); }
  catch (e) {
    console.error(e);
    if (res.headersSent) return;
    const notConfigured = /MONGODB_URI is not set|JWT_SECRET must be set/.test(String(e && e.message));
    send(res, notConfigured ? 503 : (e.status || 500), { error: notConfigured ? 'Cloud library is not configured on the server yet' : 'Server error' });
  }
};

module.exports = { CFG, db, auth, accessKeyOk, send, readBody, expiry, handle, textKey };
