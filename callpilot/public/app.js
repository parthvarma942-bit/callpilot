'use strict';
/* CallPilot frontend. Plain JavaScript, no build step, no keys.
   Voice uses the browser's own speech APIs (Chrome recommended). Typing always works. */

const $ = (sel) => document.querySelector(sel);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;

const state = { brief: null, lead: null, demo: true, sessionId: null, callLang: 'en', liveMic: false, ended: false };
let recognition = null;
let silenceTimer = null;
let briefStep = 0;

// ---------- small helpers ----------

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function addMsg(box, who, text, label) {
  const m = el('div', `msg ${who}`);
  if (label) m.appendChild(el('small', '', label));
  m.appendChild(document.createTextNode(text));
  box.appendChild(m);
  box.scrollTop = box.scrollHeight;
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'request failed'), { details: data.details || [] });
  return data;
}

function showStep(name) {
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `step-${name}`; });
  document.querySelectorAll('.step').forEach((b) => b.classList.toggle('is-active', b.dataset.step === name));
  if (name === 'result') loadRecent();
}

function refreshStepButtons() {
  document.querySelector('[data-step="lead"]').disabled = !state.brief;
  document.querySelector('[data-step="call"]').disabled = !state.sessionId;
}

document.querySelectorAll('.step').forEach((b) => b.addEventListener('click', () => !b.disabled && showStep(b.dataset.step)));

// ---------- speech: out (text to speech) and in (speech to text) ----------

function speechLocale(lang) { return lang === 'hi' ? 'hi-IN' : 'en-IN'; }

function speak(text, lang, onDone, inCall = false) {
  if (!synth || !text) { if (onDone) onDone(); return; }
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = speechLocale(lang);
  const voice = synth.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase() === u.lang.toLowerCase());
  if (voice) u.voice = voice;
  u.rate = 0.98;
  let done = false;
  const finish = () => { if (!done) { done = true; if (onDone) onDone(); } };
  u.onend = finish;
  u.onerror = finish;
  // Some browsers never fire onend for long text, so never wait forever.
  setTimeout(finish, Math.min(20000, 2500 + text.length * 90));
  if (inCall) setCallState('speaking');
  synth.speak(u);
}

function stopSpeaking() { if (synth) synth.cancel(); }

function listen(lang, onResult, onEnd) {
  if (!SR) return false;
  stopListening();
  recognition = new SR();
  recognition.lang = speechLocale(lang);
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  let got = false;
  recognition.onspeechstart = stopSpeaking; // barge-in: the lead started talking
  recognition.onresult = (e) => {
    got = true;
    const r = e.results[0][0];
    onResult(r.transcript, r.confidence);
  };
  recognition.onerror = () => {};
  recognition.onend = () => { recognition = null; if (onEnd) onEnd(got); };
  try { recognition.start(); } catch { return false; }
  return true;
}

function stopListening() {
  if (recognition) { recognition.onend = null; try { recognition.abort(); } catch { /* already stopped */ } recognition = null; }
}

// ---------- 1. guided brief (voice or text) ----------

const QUESTIONS = [
  { field: 'name', ask: 'What is your name?' },
  { field: 'service', ask: 'What is your main service? For example, web design.' },
  { field: 'services', ask: 'List everything you offer, in one sentence.' },
  { field: 'experience', ask: 'How much experience do you have?' },
  { field: 'priceRange', ask: 'What is your usual price range?' },
  { field: 'turnaround', ask: 'How long does a typical project take?' },
  { field: 'proof', ask: 'Tell me one proof point, like a past client or result.' },
];

function cleanAnswer(field, text) {
  let t = text.trim();
  if (field === 'name') t = t.replace(/^(my name is|i am|i'm|this is|mera naam|main|मेरा नाम)\s+/i, '').replace(/\s+(hai|hoon|है)$/i, '');
  return t.replace(/[.\s]+$/, '');
}

function askNextBrief() {
  const chat = $('#brief-chat');
  if (briefStep >= QUESTIONS.length) {
    const msg = 'Thank you. Check the summary card on the right, fix anything, then confirm.';
    addMsg(chat, 'ai', msg, 'CallPilot');
    speak(msg, 'en');
    return;
  }
  const q = QUESTIONS[briefStep].ask;
  addMsg(chat, 'ai', q, 'CallPilot');
  speak(q, 'en');
}

function answerBrief(text) {
  if (briefStep >= QUESTIONS.length || !text.trim()) return;
  stopSpeaking();
  const q = QUESTIONS[briefStep];
  const value = cleanAnswer(q.field, text);
  addMsg($('#brief-chat'), 'you', text, 'You');
  $('#brief-form').elements[q.field].value = value;
  briefStep += 1;
  askNextBrief();
}

$('#brief-send').addEventListener('click', () => { answerBrief($('#brief-input').value); $('#brief-input').value = ''; });
$('#brief-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#brief-send').click(); });
$('#brief-input').addEventListener('input', stopSpeaking);

$('#brief-mic').addEventListener('click', () => {
  const btn = $('#brief-mic');
  stopSpeaking();
  if (btn.classList.contains('is-on')) { stopListening(); btn.classList.remove('is-on'); return; }
  const ok = listen('en', (text) => answerBrief(text), () => btn.classList.remove('is-on'));
  if (ok) btn.classList.add('is-on');
  else $('#brief-voice-note').textContent = 'Voice input is not available in this browser. Type your answers instead, or open the app in Chrome.';
});

$('#demo-brief').addEventListener('click', () => {
  Object.entries({
    name: 'Aarav Sharma', service: 'web design', services: 'website design, landing pages and logos',
    experience: '4 years', priceRange: 'rupees 15,000 to 40,000', turnaround: '10 days',
    proof: 'I have built websites for 30 small businesses across India.',
  }).forEach(([k, v]) => { $('#brief-form').elements[k].value = v; });
  briefStep = QUESTIONS.length;
});

$('#brief-form').addEventListener('submit', (e) => {
  e.preventDefault();
  state.brief = Object.fromEntries(new FormData(e.target).entries());
  refreshStepButtons();
  showStep('lead');
});

// ---------- 2. lead ----------

$('#demo-lead').addEventListener('click', () => {
  const f = $('#lead-form').elements;
  f.name.value = 'Meera Nair'; f.business.value = 'Meera Bakery'; f.phone.value = '9876543210';
  f.context.value = 'Found on Instagram, has no website yet'; f.language.value = 'hn';
});

$('#lead-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#lead-error').textContent = '';
  const data = Object.fromEntries(new FormData(e.target).entries());
  state.demo = data.demo === 'on';
  state.lead = { name: data.name, business: data.business, phone: data.phone, context: data.context, language: data.language };
  try {
    const out = await api('/api/calls/start', { brief: state.brief, lead: state.lead, demo: state.demo });
    beginCall(out);
  } catch (err) {
    $('#lead-error').textContent = (err.details && err.details.join(' ')) || 'Could not start the call. Please try again.';
  }
});

// ---------- 3. the call ----------

function setCallState(s) {
  const labels = { idle: 'Idle', speaking: 'AI is speaking', listening: 'Listening to the lead', ended: 'Call ended' };
  $('#call-state').dataset.state = s;
  $('#call-state-text').textContent = labels[s] || s;
}

function beginCall(out) {
  state.sessionId = out.sessionId; state.callLang = out.lang; state.ended = false;
  $('#call-chat').replaceChildren();
  $('#call-title').textContent = `Calling ${state.lead.name}`;
  $('#call-sub').textContent = `${state.lead.business || 'No business name'} · ${state.demo ? 'demo mode, you play the lead' : 'live mode'}`;
  $('#call-input').disabled = false; $('#call-send').disabled = false;
  refreshStepButtons();
  showStep('call');
  addMsg($('#call-chat'), 'ai', out.say, 'AI assistant');
  afterAiSpeaks(out.say, out.lang);
}

function afterAiSpeaks(text, lang) {
  speak(text, lang, () => {
    if (state.ended) return;
    setCallState('listening');
    if (state.liveMic) startLiveTurn();
  }, true);
}

function armSilence() {
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => sendTurn({ event: 'silence' }), 6000);
}

function startLiveTurn() {
  armSilence();
  listen(state.callLang, (text, confidence) => {
    clearTimeout(silenceTimer);
    sendTurn({ text, confidence });
  });
}

async function sendTurn(payload) {
  if (state.ended) return;
  clearTimeout(silenceTimer);
  stopSpeaking();
  stopListening();
  const chat = $('#call-chat');
  if (payload.text) addMsg(chat, 'you', payload.text, 'Lead (you)');
  else if (payload.event === 'silence') addMsg(chat, 'system', '(no reply)');
  try {
    const out = await api(`/api/calls/${state.sessionId}/turn`, payload);
    state.callLang = out.lang;
    addMsg(chat, 'ai', out.say, 'AI assistant');
    if (out.ended) {
      state.ended = true;
      setCallState('ended');
      $('#call-input').disabled = true; $('#call-send').disabled = true;
      stopListening();
      speak(out.say, out.lang, () => { showResult(out.summary); showStep('result'); });
    } else {
      afterAiSpeaks(out.say, out.lang);
    }
  } catch (err) {
    addMsg(chat, 'system', (err.details && err.details.join(' ')) || 'Connection problem. Please try again.');
  }
}

$('#call-send').addEventListener('click', () => {
  const v = $('#call-input').value.trim();
  if (!v) return;
  $('#call-input').value = '';
  sendTurn({ text: v });
});
$('#call-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#call-send').click(); });
$('#call-input').addEventListener('input', () => { stopSpeaking(); clearTimeout(silenceTimer); }); // typing = barge-in

$('#call-mic').addEventListener('click', () => {
  const btn = $('#call-mic');
  stopSpeaking();
  if (state.liveMic) { state.liveMic = false; btn.classList.remove('is-on'); stopListening(); clearTimeout(silenceTimer); return; }
  if (!SR) { addMsg($('#call-chat'), 'system', 'Voice input is not available in this browser. Type the lead\'s reply instead, or open the app in Chrome.'); return; }
  state.liveMic = true; btn.classList.add('is-on');
  setCallState('listening');
  startLiveTurn();
});

$('#call-end').addEventListener('click', async () => {
  if (!state.sessionId || state.ended) return;
  state.ended = true; state.liveMic = false;
  clearTimeout(silenceTimer); stopSpeaking(); stopListening();
  $('#call-mic').classList.remove('is-on');
  setCallState('ended');
  try { const out = await api(`/api/calls/${state.sessionId}/end`, {}); showResult(out.summary); showStep('result'); } catch { /* ignore */ }
});

// ---------- 4. result ----------

function showResult(s) {
  const box = $('#result-body');
  box.className = 'result';
  box.replaceChildren();

  const top = el('div', 'result-top');
  const score = el('div', 'score', String(s.interestScore));
  score.dataset.level = s.interest;
  score.setAttribute('aria-label', `Interest score ${s.interestScore} out of 100`);
  const head = el('div');
  head.appendChild(el('h3', '', `${s.interest.charAt(0).toUpperCase()}${s.interest.slice(1)} lead: ${s.lead.name}`));
  head.appendChild(el('p', 'hint', `${s.lead.business || ''} ${s.lead.business ? '· ' : ''}spoke ${s.language}`));
  top.append(score, head);
  box.appendChild(top);

  const dl = el('dl');
  const rows = [
    ['What they need', s.need],
    ['Callback time', s.callbackTime || 'Not booked'],
    ['Number', `${s.phone}${s.phoneVerified ? ' (confirmed on the call)' : ''}`],
    ['Concerns raised', s.objections.length ? s.objections.join(', ') : 'None'],
  ];
  rows.forEach(([k, v]) => { dl.append(el('dt', '', k), el('dd', '', v)); });
  box.appendChild(dl);

  if (s.outcome === 'booked' || s.outcome === 'warm') {
    const t = el('div', 'takeover');
    t.appendChild(el('h3', '', 'Your turn: take over'));
    t.appendChild(el('p', '', `Call ${s.lead.name} ${s.callbackTime || 'soon'}. ${s.lead.context ? `Context: ${s.lead.context}.` : ''}`));
    const a = el('a', '', `Call +91 ${s.phone}`);
    a.href = `tel:+91${s.phone}`;
    t.appendChild(a);
    const copy = el('button', 'btn ghost', 'Copy summary');
    copy.type = 'button'; copy.style.marginLeft = '1rem';
    copy.addEventListener('click', () => {
      const text = `Lead: ${s.lead.name} (${s.lead.business || '-'})\nNeed: ${s.need}\nCallback: ${s.callbackTime}\nNumber: ${s.phone}`;
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    });
    t.appendChild(copy);
    box.appendChild(t);
  }

  box.appendChild(el('h3', '', 'Transcript'));
  const chat = el('div', 'chat');
  s.transcript.forEach((m) => addMsg(chat, m.who === 'ai' ? 'ai' : 'you', m.text, m.who === 'ai' ? 'AI assistant' : 'Lead'));
  box.appendChild(chat);
  loadRecent();
}

async function loadRecent() {
  try {
    const { calls } = await api('/api/calls');
    const box = $('#recent');
    box.replaceChildren();
    if (!calls.length) { box.appendChild(el('p', 'empty', 'Your finished calls will appear here.')); return; }
    calls.slice(0, 8).forEach((c) => {
      const b = el('button');
      b.type = 'button';
      b.append(el('span', '', `${c.lead.name} · ${c.interest}`), el('span', '', `score ${c.interestScore}`));
      b.addEventListener('click', () => { showResult(c); window.scrollTo({ top: 0, behavior: 'smooth' }); });
      box.appendChild(b);
    });
  } catch { /* the list is optional */ }
}

// ---------- start up ----------

(async function init() {
  refreshStepButtons();
  askNextBrief();
  const notes = [];
  notes.push(SR ? 'Voice input: ready' : 'Voice input: not supported here, typing works');
  try {
    const cfg = await api('/api/config');
    notes.push(`AI model key: ${cfg.llm.startsWith('key not set') ? 'not set (built-in rules engine in use)' : 'found'}`);
  } catch { /* offline */ }
  $('#status-line').textContent = notes.join(' · ');
})();
