'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../src/engine');
const utterances = require('./fixtures/utterances.json');
const callbacks = require('./fixtures/callbacks.json');
const phones = require('./fixtures/phones.json');

const brief = {
  name: 'Aarav', service: 'web design', services: 'website design and landing pages',
  priceRange: 'rupees 15,000 to 40,000', proof: 'Aarav built sites for 30 small businesses.', turnaround: '10 days',
};
const lead = { name: 'Meera', business: 'Meera Bakery', phone: '9876543210', language: 'en' };

function newSession() {
  const s = engine.createSession({ id: 't1', brief, lead });
  engine.openCall(s);
  return s;
}
const say = (s, text, extra = {}) => engine.handleTurn(s, { text, ...extra });

// ---------- data-driven: one parameterised test per fixture row ----------

for (const row of utterances) {
  test(`intent: "${row.text}" -> ${row.intent}`, () => {
    assert.equal(engine.classifyIntent(row.text, row.confidence), row.intent);
  });
  if (row.lang !== undefined && row.confidence === undefined) {
    test(`language: "${row.text}" -> ${row.lang}`, () => {
      assert.equal(engine.detectLanguage(row.text), row.lang);
    });
  }
}
for (const row of callbacks) {
  test(`callback time: "${row.text}"`, () => assert.equal(engine.extractCallbackTime(row.text), row.time));
}
for (const row of phones) {
  test(`phone: "${row.text}"`, () => assert.equal(engine.extractPhone(row.text), row.phone));
}

// ---------- compliance ----------

test('calling hours: 9am-9pm IST only', () => {
  assert.equal(engine.isWithinCallingHours(new Date('2026-11-30T04:00:00Z')), true); // 09:30 IST
  assert.equal(engine.isWithinCallingHours(new Date('2026-11-30T15:00:00Z')), true); // 20:30 IST
});
test('calling hours: before 9am and after 9pm are refused', () => {
  assert.equal(engine.isWithinCallingHours(new Date('2026-11-30T02:00:00Z')), false); // 07:30 IST
  assert.equal(engine.isWithinCallingHours(new Date('2026-11-30T15:30:00Z')), false); // 21:00 IST
  assert.equal(engine.isWithinCallingHours(new Date('2026-11-30T16:30:00Z')), false); // 22:00 IST
});
test('DND and suppression lists block calls', () => {
  assert.equal(engine.isBlocked('99999 00001', ['9999900001'], []), 'dnd');
  assert.equal(engine.isBlocked('+91 9876543210', [], ['9876543210']), 'suppressed');
  assert.equal(engine.isBlocked('9876543210', ['9999900001'], []), null);
});

// ---------- conversation flows ----------

test('the very first sentence discloses that it is an AI', () => {
  const s = engine.createSession({ id: 'a', brief, lead });
  assert.match(engine.openCall(s), /AI assistant/);
});

test('happy path: books a callback and confirms the number', () => {
  const s = newSession();
  assert.equal(say(s, 'yes go ahead').state, 'need');
  assert.equal(say(s, 'we need Instagram posts for our bakery').state, 'qualify');
  assert.equal(say(s, 'yes please').state, 'callback');
  const confirm = say(s, 'tomorrow at 4 pm');
  assert.equal(confirm.state, 'confirm_number');
  assert.match(confirm.say, /9 8 7 6 5 4 3 2 1 0/); // repeats the number back digit by digit
  const end = say(s, 'yes that is right');
  assert.equal(end.ended, true);
  const summary = engine.summarize(s);
  assert.equal(summary.outcome, 'booked');
  assert.equal(summary.interestScore, 90);
  assert.equal(summary.callbackTime, 'tomorrow 4 pm');
  assert.equal(summary.phoneVerified, true);
});

test('answers price only from the brief and never invents', () => {
  const s = newSession();
  say(s, 'yes');
  assert.match(say(s, 'how much does it cost?').say, /15,000 to 40,000/);
  const s2 = engine.createSession({ id: 'b', brief: { name: 'Aarav', service: 'web design' }, lead });
  engine.openCall(s2);
  say(s2, 'yes');
  assert.match(say(s2, 'how much does it cost?').say, /Aarav will confirm it personally/);
});

test('replies in the same language the lead uses (Hinglish)', () => {
  const s = newSession();
  const r = say(s, 'haan bolo');
  assert.equal(r.lang, 'hn');
  assert.match(r.say, /Dhanyavaad/);
});

test('switches to Hindi when the lead speaks Hindi', () => {
  const s = newSession();
  const r = say(s, 'हाँ बताइए');
  assert.equal(r.lang, 'hi');
  assert.match(r.say, /धन्यवाद/);
});

test('"busy" leads to a callback request, not a hard close', () => {
  const s = newSession();
  const r = say(s, 'I am busy right now');
  assert.equal(r.state, 'callback');
  say(s, 'evening 6 pm');
  say(s, 'yes');
  assert.equal(engine.summarize(s).outcome, 'warm');
});

test('"stop calling" apologises, ends and marks do-not-call', () => {
  const s = newSession();
  const r = say(s, 'please stop calling me');
  assert.equal(r.ended, true);
  assert.equal(engine.summarize(s).outcome, 'do_not_call');
});

test('not interested ends politely with a low score', () => {
  const s = newSession();
  say(s, 'not interested thanks');
  const summary = engine.summarize(s);
  assert.equal(summary.outcome, 'not_interested');
  assert.ok(summary.interestScore <= 5);
});

test('a bare "no" in the opening means "not a good time"', () => {
  const s = newSession();
  assert.equal(say(s, 'no').state, 'callback');
});

test('suspicion about a scam gets a reassuring answer, call continues', () => {
  const s = newSession();
  const r = say(s, 'is this a scam?');
  assert.equal(r.ended, false);
  assert.match(r.say, /AI assistant/);
});

// ---------- noise, misheard input, silence ----------

test('low confidence: ask again, then offer WhatsApp, then end politely', () => {
  const s = newSession();
  assert.match(say(s, 'mmm kch', { confidence: 0.3 }).say, /Could you please say it again/);
  assert.match(say(s, 'bzzz', { confidence: 0.2 }).say, /WhatsApp/);
  const r = say(s, 'krr', { confidence: 0.1 });
  assert.equal(r.ended, true);
  assert.equal(engine.summarize(s).outcome, 'unreachable');
});

test('a clear reply after a noisy one resets the retry counter', () => {
  const s = newSession();
  say(s, 'mmm', { confidence: 0.2 });
  say(s, 'yes', { confidence: 0.95 });
  assert.equal(s.unclearCount, 0);
});

test('silence: prompts at the first event, ends at the second', () => {
  const s = newSession();
  assert.match(engine.handleTurn(s, { event: 'silence' }).say, /still there/);
  const r = engine.handleTurn(s, { event: 'silence' });
  assert.equal(r.ended, true);
});

test('wrong number is corrected by the lead', () => {
  const s = newSession();
  say(s, 'yes'); say(s, 'need a logo'); say(s, 'yes'); say(s, 'kal 5 baje');
  assert.equal(say(s, 'nahi').state, 'fix_number');
  const r = say(s, 'my number is 9123456789');
  assert.equal(r.ended, true);
  assert.equal(engine.summarize(s).phone, '9123456789');
});

test('an unparseable callback time is asked once more, then defaults to "as soon as possible"', () => {
  const s = newSession();
  say(s, 'yes'); say(s, 'need a logo'); say(s, 'yes');
  assert.equal(say(s, 'whenever').state, 'callback');
  assert.equal(say(s, 'anytime').state, 'confirm_number');
  assert.equal(s.callbackTime, 'as soon as possible');
});
