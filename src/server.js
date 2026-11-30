'use strict';
/** CallPilot server: zero dependencies, starts with no keys and no .env file. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const engine = require('./engine');
const store = require('./store');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const sessions = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
};

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1e6) { req.destroy(); reject(new Error('too large')); }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('bad json')); }
    });
  });
}

function validateStart(body) {
  const b = body.brief || {};
  const l = body.lead || {};
  const errors = [];
  if (!String(b.name || '').trim()) errors.push('Your name is missing from the brief.');
  if (!String(b.service || '').trim()) errors.push('Add at least one service in the brief.');
  if (!String(l.name || '').trim()) errors.push('Add the lead\'s name.');
  if (!engine.extractPhone(l.phone)) errors.push('Enter a valid 10-digit Indian mobile number for the lead.');
  return errors;
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true });

  if (req.method === 'GET' && url.pathname === '/api/config') {
    return send(res, 200, {
      llm: process.env.LLM_API_KEY ? 'key found, but this prototype uses the built-in rules engine' : 'key not set',
      callingHours: engine.isWithinCallingHours(),
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/calls') return send(res, 200, { calls: store.calls() });

  if (req.method === 'POST' && url.pathname === '/api/calls/start') {
    const body = await readJson(req);
    const errors = validateStart(body);
    if (errors.length) return send(res, 400, { error: 'invalid', details: errors });

    const phone = engine.extractPhone(body.lead.phone);
    const blocked = engine.isBlocked(phone, store.dndList(), store.suppression());
    if (blocked) {
      return send(res, 403, {
        error: 'blocked',
        details: [blocked === 'dnd'
          ? 'This number is on the do-not-call list, so the call was not placed.'
          : 'This person asked not to be called again, so the call was not placed.'],
      });
    }
    if (!body.demo && !engine.isWithinCallingHours()) {
      return send(res, 403, { error: 'calling_hours', details: ['Calls are only placed between 9 am and 9 pm IST.'] });
    }
    const session = engine.createSession({
      id: crypto.randomUUID(),
      brief: body.brief,
      lead: { ...body.lead, phone },
    });
    sessions.set(session.id, session);
    const say = engine.openCall(session);
    return send(res, 200, { sessionId: session.id, say, lang: session.lang });
  }

  const turn = url.pathname.match(/^\/api\/calls\/([\w-]+)\/turn$/);
  if (req.method === 'POST' && turn) {
    const session = sessions.get(turn[1]);
    if (!session) return send(res, 404, { error: 'unknown_call', details: ['This call has expired. Start a new one.'] });
    const body = await readJson(req);
    const out = engine.handleTurn(session, body);
    if (out.ended) {
      const summary = engine.summarize(session);
      if (summary.outcome === 'do_not_call') store.addSuppression(session.phone);
      store.saveCall(summary);
      return send(res, 200, { ...out, summary });
    }
    return send(res, 200, out);
  }

  const end = url.pathname.match(/^\/api\/calls\/([\w-]+)\/end$/);
  if (req.method === 'POST' && end) {
    const session = sessions.get(end[1]);
    if (!session) return send(res, 404, { error: 'unknown_call', details: ['This call has expired.'] });
    if (!session.ended) { session.ended = true; session.outcome = session.outcome || 'unreachable'; }
    const summary = engine.summarize(session);
    store.saveCall(summary);
    return send(res, 200, { summary });
  }

  return send(res, 404, { error: 'not_found' });
}

function serveStatic(req, res, url) {
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'server_error', details: ['Something went wrong. Please try again.'] });
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log(`CallPilot running on http://localhost:${PORT}`));
}

module.exports = { server };
