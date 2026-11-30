'use strict';
/** Tiny JSON-file store. No database server, no keys: the app starts anywhere. */
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const DND_FILE = path.join(__dirname, '..', 'config', 'dnd-sample.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { calls: [], suppression: [] };
  }
}

function save(db) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (err) {
    // A read-only disk must never stop the demo from running.
    console.warn('Could not save data:', err.message);
  }
}

function dndList() {
  try {
    return JSON.parse(fs.readFileSync(DND_FILE, 'utf8')).numbers || [];
  } catch {
    return [];
  }
}

module.exports = {
  dndList,
  suppression: () => load().suppression,
  addSuppression(phone) {
    const db = load();
    if (!db.suppression.includes(phone)) db.suppression.push(phone);
    save(db);
  },
  saveCall(summary) {
    const db = load();
    db.calls = db.calls.filter((c) => c.sessionId !== summary.sessionId);
    db.calls.unshift({ ...summary, savedAt: new Date().toISOString() });
    db.calls = db.calls.slice(0, 50);
    save(db);
  },
  calls: () => load().calls,
};
