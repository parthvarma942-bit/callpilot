'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'callpilot-'));
const { server } = require('../src/server');

let base;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const brief = { name: 'Aarav', service: 'web design', priceRange: 'rupees 15,000 to 40,000' };
const lead = (phone) => ({ name: 'Meera', business: 'Bakery', phone, language: 'en' });

test('serves the app main screen with no keys', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /CallPilot/);
});

test('health check', async () => {
  assert.deepEqual(await (await fetch(base + '/api/health')).json(), { ok: true });
});

test('rejects an invalid lead phone number with a clear message', async () => {
  const res = await post('/api/calls/start', { brief, lead: lead('123'), demo: true });
  assert.equal(res.status, 400);
  assert.match((await res.json()).details.join(' '), /10-digit/);
});

test('refuses a number on the do-not-call list', async () => {
  const res = await post('/api/calls/start', { brief, lead: lead('9999900001'), demo: true });
  assert.equal(res.status, 403);
  assert.match((await res.json()).details[0], /do-not-call/);
});

test('full call over HTTP: start, answer, book, summary saved', async () => {
  const start = await (await post('/api/calls/start', { brief, lead: lead('9876543210'), demo: true })).json();
  assert.match(start.say, /AI assistant/);
  const id = start.sessionId;
  const turn = async (text) => (await post(`/api/calls/${id}/turn`, { text })).json();
  await turn('yes');
  await turn('we need a website for our bakery');
  await turn('yes please');
  await turn('tomorrow at 4 pm');
  const last = await turn('yes that is right');
  assert.equal(last.ended, true);
  assert.equal(last.summary.outcome, 'booked');
  const { calls } = await (await fetch(base + '/api/calls')).json();
  assert.equal(calls[0].sessionId, id);
});

test('"stop calling" adds the number to the suppression list and blocks the next call', async () => {
  const start = await (await post('/api/calls/start', { brief, lead: lead('9811111111'), demo: true })).json();
  const out = await (await post(`/api/calls/${start.sessionId}/turn`, { text: 'please stop calling me' })).json();
  assert.equal(out.summary.outcome, 'do_not_call');
  const again = await post('/api/calls/start', { brief, lead: lead('9811111111'), demo: true });
  assert.equal(again.status, 403);
});

test('outside calling hours the call is refused unless demo mode is on', async () => {
  // Demo off + current time: only assert that the guard exists when the hour is outside 9-21 IST.
  const res = await post('/api/calls/start', { brief, lead: lead('9822222222'), demo: false });
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()));
  assert.equal(res.status, hour >= 9 && hour < 21 ? 200 : 403);
});

test('unknown call id returns a helpful error', async () => {
  const res = await post('/api/calls/nope/turn', { text: 'hi' });
  assert.equal(res.status, 404);
});

test('path traversal is blocked', async () => {
  const res = await fetch(base + '/..%2f..%2fpackage.json');
  assert.notEqual(res.status, 200);
});
