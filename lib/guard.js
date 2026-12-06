const { getDb } = require('./db');
const { verifyToken, bearer } = require('./auth');

// Returns the customer's order document if the token is valid and the account still exists, else null.
async function requireUser(req) {
  const payload = verifyToken(bearer(req));
  if (!payload || payload.role !== 'user' || !payload.sub) return null;
  const db = await getDb();
  const order = await db.collection('orders').findOne({ user: payload.sub }, { projection: { _id: 0, user: 1 } });
  return order ? payload : null;
}

function requireAdmin(req) {
  const payload = verifyToken(bearer(req));
  return payload && payload.role === 'admin' ? payload : null;
}

module.exports = { requireUser, requireAdmin };
