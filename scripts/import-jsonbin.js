#!/usr/bin/env node
/*
 * One-time migration: jsonbin.io backup  ->  MongoDB Atlas.
 *
 *   node scripts/import-jsonbin.js <orders-backup.json> [links.json]
 *
 * - orders-backup.json : the JSON you downloaded from jsonbin (array of orders, or { record: [...] }).
 *                        Plain-text passwords are hashed; the plain text is NOT stored.
 * - links.json         : optional { "l01": "https://drive.google.com/...", ... } for the protected links.
 *
 * Needs MONGODB_URI (and optionally MONGODB_DB) in the environment or in a local .env file.
 * Safe to run more than once (it upserts).
 */
const fs = require('fs');
const path = require('path');

// tiny .env loader (no extra dependency)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const { getDb } = require('../lib/db');
const { hashPassword, isHashed } = require('../lib/auth');

async function main() {
  const [ordersFile, linksFile] = process.argv.slice(2);
  if (!ordersFile) {
    console.error('Usage: node scripts/import-jsonbin.js <orders-backup.json> [links.json]');
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(ordersFile, 'utf8'));
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.record) ? raw.record : null;
  if (!list) throw new Error('Could not find an array of orders in ' + ordersFile);

  const db = await getDb();
  const orders = db.collection('orders');
  await orders.createIndex({ user: 1 }, { unique: true });
  await orders.createIndex({ id: 1 }, { unique: true });

  let imported = 0, skipped = 0;
  for (const o of list) {
    if (!o || typeof o.user !== 'string' || !o.user) { skipped++; console.warn('skipped (no user):', JSON.stringify(o)); continue; }
    let passHash = o.passHash;
    if (!passHash) {
      if (typeof o.pass !== 'string' || !o.pass) { skipped++; console.warn('skipped (no password):', o.user); continue; }
      passHash = isHashed(o.pass) ? o.pass : await hashPassword(o.pass);
    }
    const doc = {
      id: Number(o.id) || Date.now() * 1000 + imported,
      name: String(o.name ?? ''),
      trx: String(o.trx ?? ''),
      method: String(o.method ?? ''),
      amount: Number(o.amount) || 0,
      user: o.user,
      passHash,
      date: o.date ?? '',
      createdAt: o.createdAt ? new Date(o.createdAt) : new Date(Number(o.id) || Date.now()),
    };
    try {
      await orders.updateOne({ user: doc.user }, { $set: doc }, { upsert: true });
      imported++;
    } catch (e) {
      skipped++; console.warn('skipped (' + e.message + '):', o.user);
    }
  }
  console.log(`Orders: ${imported} imported, ${skipped} skipped, ${await orders.countDocuments()} total in database.`);

  if (linksFile) {
    const links = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
    const col = db.collection('links');
    let n = 0;
    for (const [key, url] of Object.entries(links)) {
      await col.updateOne({ _id: key }, { $set: { url } }, { upsert: true });
      n++;
    }
    console.log(`Links: ${n} imported.`);
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
