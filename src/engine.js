'use strict';
/**
 * CallPilot conversation engine.
 * Pure functions + a small state machine, so everything here is unit-testable
 * without a phone line, a microphone or any API key.
 */

// ---------- text helpers ----------

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim();
}

function hasPhrase(norm, phrases) {
  const padded = ` ${norm} `;
  return phrases.some((p) => padded.includes(` ${p} `));
}

// ---------- language detection (English / Hindi / Hinglish) ----------

const HINGLISH = new Set(
  ('haan han haanji nahi nahin kya aap aapka aapki hai hain tha thi kitna kitne kitni paisa paise abhi baad ' +
    'mujhe mereko chahiye karo karna karte kar bolo batao bataiye bhejo theek thik accha achha bilkul kal aaj ' +
    'subah shaam dopahar baje kaun kaise kab kyun zaroorat jarurat mat band phir ek sahi ji namaste dhanyavaad ' +
    'shukriya kaam aapko hume humein').split(' ')
);
const ENGLISH = new Set(
  ('the is are a an i you we what can please how much not for and my your this that need want would could ' +
    'with have will about from when where who tell me call our has at all am do does of in on it be they just ' +
    'now send details thanks thank go ahead already any some').split(' ')
);

/** Returns 'hi' (Devanagari), 'hn' (Hinglish), 'en', or null when there is not enough evidence. */
function detectLanguage(text) {
  if (/[\u0900-\u097f]/.test(String(text || ''))) return 'hi';
  const tokens = normalize(text).split(' ').filter(Boolean);
  const h = tokens.filter((t) => HINGLISH.has(t)).length;
  const e = tokens.filter((t) => ENGLISH.has(t)).length;
  if (h > 0) return 'hn';
  if (e >= 2) return 'en';
  return null;
}

// ---------- intent classification ----------

const P = {
  dnc: ['stop calling', 'dont call', 'do not call', 'dont call me', 'remove my number', 'remove me', 'take me off',
    'unsubscribe', 'call mat karo', 'phone mat karo', 'call mat kijiye', 'call mat karna', 'dobara call mat',
    'number hata do', 'dnd', 'dnc', 'कॉल मत करो', 'फोन मत करो', 'फ़ोन मत करो'],
  abuse: ['idiot', 'stupid', 'shut up', 'bakwas band', 'pagal', 'bewakoof', 'nonsense'],
  suspicious: ['scam', 'fraud', 'fake', 'spam', 'robot', 'are you a bot', 'real person'],
  notInterested: ['not interested', 'no thanks', 'no thank you', 'nahi chahiye', 'nahin chahiye', 'interest nahi',
    'interested nahi', 'zaroorat nahi', 'jarurat nahi', 'need nahi', 'dont need', 'do not need', 'not required',
    'no need', 'not looking', 'already have', 'नहीं चाहिए', 'ज़रूरत नहीं', 'जरूरत नहीं', 'रुचि नहीं'],
  notNow: ['busy', 'not now', 'later', 'call later', 'baad mein', 'baad me', 'abhi nahi', 'abhi busy', 'time nahi',
    'vyast', 'in a meeting', 'meeting mein', 'driving', 'बाद में', 'अभी नहीं', 'अभी व्यस्त'],
  askPrice: ['price', 'cost', 'rate', 'rates', 'charge', 'charges', 'fees', 'fee', 'budget', 'kitna', 'kitne', 'paisa',
    'paise', 'kimat', 'कितना', 'कितने', 'कीमत', 'पैसे'],
  askTurnaround: ['how long', 'timeline', 'turnaround', 'kitne din', 'delivery', 'kab tak', 'how soon', 'कितने दिन', 'कब तक'],
  askProof: ['experience', 'portfolio', 'proof', 'previous work', 'past work', 'clients', 'pehle ka kaam', 'anubhav', 'अनुभव'],
  askServices: ['what do you do', 'what services', 'services', 'kya karte', 'kya kaam', 'what can you do', 'क्या करते', 'क्या सेवाएं'],
  askWho: ['who are you', 'who is this', 'who is calling', 'kaun', 'kaun bol', 'कौन'],
  interested: ['interested', 'tell me more', 'send details', 'send me details', 'call me back', 'callback', 'call back',
    'sounds good', 'sounds interesting', 'i need', 'i want', 'we need', 'we want', 'looking for', 'chahiye', 'batao',
    'bataiye', 'bhejo', 'interest hai', 'दिलचस्पी है', 'बताइए', 'बताओ', 'चाहिए'],
  yes: ['yes', 'yeah', 'yep', 'sure', 'ok', 'okay', 'haan', 'han', 'ha', 'haanji', 'ji', 'theek hai', 'thik hai',
    'bilkul', 'go ahead', 'please', 'sahi', 'correct', 'right', 'हाँ', 'हां', 'जी', 'ठीक है', 'बिल्कुल', 'सही'],
  no: ['no', 'nope', 'nahi', 'nahin', 'नहीं'],
};

/**
 * @param {string} text what the lead said
 * @param {number} [confidence] speech-recognition confidence, 0..1 (undefined = typed text)
 */
function classifyIntent(text, confidence) {
  const norm = normalize(text);
  // Safety first: an opt-out is honoured even when recognition confidence is low.
  if (hasPhrase(norm, P.dnc) || /(call|phone)\s+(mat|na)\s+kar/.test(norm)) return 'dnc';
  if (!norm || norm.length < 2 || (typeof confidence === 'number' && confidence < 0.6)) return 'unclear';
  if (hasPhrase(norm, P.abuse)) return 'abuse';
  if (hasPhrase(norm, P.suspicious)) return 'suspicious';
  if (hasPhrase(norm, P.notInterested)) return 'not_interested';
  if (hasPhrase(norm, P.notNow)) return 'not_now';
  if (hasPhrase(norm, P.askTurnaround)) return 'ask_turnaround';
  if (hasPhrase(norm, P.askPrice)) return 'ask_price';
  if (hasPhrase(norm, P.askProof)) return 'ask_proof';
  if (hasPhrase(norm, P.askServices)) return 'ask_services';
  if (hasPhrase(norm, P.askWho)) return 'ask_who';
  if (hasPhrase(norm, P.interested)) return 'interested';
  if (hasPhrase(norm, P.yes)) return 'yes';
  if (norm.split(' ').length <= 3 && hasPhrase(norm, P.no)) return 'no';
  return 'statement';
}

// ---------- extraction helpers ----------

function extractCallbackTime(text) {
  const t = String(text || '').toLowerCase();
  const parts = [];
  const day = t.match(/\b(today|tomorrow|tonight|kal|aaj|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week)\b|कल|आज/);
  if (day) parts.push(day[0]);
  const pod = t.match(/\b(morning|afternoon|evening|subah|dopahar|shaam)\b|सुबह|दोपहर|शाम/);
  if (pod) parts.push(pod[0]);
  const clock = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\b|(\d{1,2})\s*बजे/);
  if (clock) parts.push(clock[0].trim());
  return parts.length ? parts.join(' ') : null;
}

/** Returns a 10-digit Indian mobile number, or null. */
function extractPhone(text) {
  let d = String(text || '').replace(/\D/g, '');
  if (d.length >= 12 && d.startsWith('91')) d = d.slice(-10);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

const speakDigits = (phone) => String(phone || '').split('').join(' ');

// ---------- compliance ----------

/** Calls are only allowed between 09:00 and 21:00 IST. */
function isWithinCallingHours(now = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(now)
  );
  return hour >= 9 && hour < 21;
}

function normalizePhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  return d.slice(-10);
}

function isBlocked(phone, dndList = [], suppressionList = []) {
  const p = normalizePhone(phone);
  if (dndList.map(normalizePhone).includes(p)) return 'dnd';
  if (suppressionList.map(normalizePhone).includes(p)) return 'suppressed';
  return null;
}

// ---------- replies (English / Hinglish / Hindi) ----------

const T = {
  opening: {
    en: 'Namaste, I am an AI assistant calling on behalf of {name}, a {service} freelancer. Is this a good time for one minute?',
    hn: 'Namaste, main ek AI assistant hoon aur {name} ki taraf se call kar raha hoon, jo {service} freelancer hain. Kya abhi ek minute baat kar sakte hain?',
    hi: 'नमस्ते, मैं एक AI असिस्टेंट हूँ और {name} की ओर से कॉल कर रहा हूँ, जो {service} फ्रीलांसर हैं। क्या अभी एक मिनट बात कर सकते हैं?',
  },
  askNeed: {
    en: 'Thank you. {name} helps businesses with {service}. What are you currently looking for in this area?',
    hn: 'Dhanyavaad. {name} businesses ki {service} mein madad karte hain. Aap abhi is area mein kya dhoondh rahe hain?',
    hi: 'धन्यवाद। {name} व्यवसायों की {service} में मदद करते हैं। आप अभी इस क्षेत्र में क्या ढूंढ रहे हैं?',
  },
  offerCall: {
    en: 'Got it, thank you. {name} can help with that. Would you like {name} to call you personally to discuss?',
    hn: 'Samajh gaya, shukriya. {name} isme madad kar sakte hain. Kya aap chahenge ki {name} aapko personally call karein?',
    hi: 'समझ गया, धन्यवाद। {name} इसमें मदद कर सकते हैं। क्या आप चाहेंगे कि {name} आपको व्यक्तिगत रूप से कॉल करें?',
  },
  reofferCall: {
    en: 'Would you like {name} to call you personally to discuss?',
    hn: 'Kya aap chahenge ki {name} aapko personally call karein?',
    hi: 'क्या आप चाहेंगे कि {name} आपको व्यक्तिगत रूप से कॉल करें?',
  },
  askTime: {
    en: 'Great. What time suits you for a callback?',
    hn: 'Badhiya. Callback ke liye kaunsa samay theek rahega?',
    hi: 'बढ़िया। कॉलबैक के लिए कौन सा समय ठीक रहेगा?',
  },
  askTimeAgain: {
    en: 'Sorry, which day and time works best? For example, tomorrow at 4 pm.',
    hn: 'Maaf kijiye, kaunsa din aur samay theek rahega? Jaise kal shaam 4 baje.',
    hi: 'माफ़ कीजिए, कौन सा दिन और समय ठीक रहेगा? जैसे कल शाम 4 बजे।',
  },
  confirmNumber: {
    en: 'Perfect, {name} will call you {time}. Is this your number: {digits}?',
    hn: 'Perfect, {name} aapko {time} call karenge. Kya yeh aapka number hai: {digits}?',
    hi: 'बढ़िया, {name} आपको {time} कॉल करेंगे। क्या यह आपका नंबर है: {digits}?',
  },
  askNumber: {
    en: 'No problem. Could you tell me the correct number?',
    hn: 'Koi baat nahi. Kya aap sahi number bata sakte hain?',
    hi: 'कोई बात नहीं। क्या आप सही नंबर बता सकते हैं?',
  },
  numberUpdated: {
    en: 'Thank you, I have noted {digits}. {name} will call you {time}. Have a great day!',
    hn: 'Shukriya, maine {digits} note kar liya hai. {name} aapko {time} call karenge. Aapka din shubh ho!',
    hi: 'धन्यवाद, मैंने {digits} नोट कर लिया है। {name} आपको {time} कॉल करेंगे। आपका दिन शुभ हो!',
  },
  closeBooked: {
    en: 'Wonderful. {name} will call you {time}. Thank you for your time, have a great day!',
    hn: 'Bahut badhiya. {name} aapko {time} call karenge. Aapke samay ke liye shukriya, aapka din shubh ho!',
    hi: 'बहुत बढ़िया। {name} आपको {time} कॉल करेंगे। आपके समय के लिए धन्यवाद, आपका दिन शुभ हो!',
  },
  closeCold: {
    en: 'Understood, thank you for your time. {name} will not call unless you ask. Have a great day!',
    hn: 'Samajh gaya, aapke samay ke liye shukriya. {name} tab tak call nahi karenge jab tak aap na kahein. Aapka din shubh ho!',
    hi: 'समझ गया, आपके समय के लिए धन्यवाद। जब तक आप न कहें, {name} कॉल नहीं करेंगे। आपका दिन शुभ हो!',
  },
  notNow: {
    en: 'No problem at all. When would be a better time for {name} to call you?',
    hn: 'Koi baat nahi. {name} ke liye aapko call karne ka behtar samay kaunsa hoga?',
    hi: 'कोई बात नहीं। {name} के लिए आपको कॉल करने का बेहतर समय कौन सा होगा?',
  },
  dnc: {
    en: 'I am sorry to have disturbed you. I have added your number to our do-not-call list. Goodbye.',
    hn: 'Pareshaan karne ke liye maaf kijiye. Maine aapka number do-not-call list mein daal diya hai. Namaste.',
    hi: 'परेशान करने के लिए क्षमा करें। मैंने आपका नंबर डू-नॉट-कॉल सूची में जोड़ दिया है। नमस्ते।',
  },
  suspicious: {
    en: 'I understand. I am an AI assistant calling for {name}, and I will only take a minute. I will not call again if you prefer. Shall I continue?',
    hn: 'Main samajhta hoon. Main {name} ke liye call karne wala AI assistant hoon aur sirf ek minute lunga. Aap kahenge to dobara call nahi karunga. Kya main jaari rakhoon?',
    hi: 'मैं समझता हूँ। मैं {name} के लिए कॉल करने वाला AI असिस्टेंट हूँ और सिर्फ एक मिनट लूँगा। आप कहें तो दोबारा कॉल नहीं करूँगा। क्या मैं जारी रखूँ?',
  },
  unclear1: {
    en: 'Sorry, I did not catch that. Could you please say it again?',
    hn: 'Maaf kijiye, mujhe samajh nahi aaya. Kya aap dobara bol sakte hain?',
    hi: 'माफ़ कीजिए, मुझे समझ नहीं आया। क्या आप दोबारा बोल सकते हैं?',
  },
  unclear2: {
    en: 'The line seems unclear. Shall I send {name}\'s details on WhatsApp, or call you later?',
    hn: 'Line saaf nahi hai. Kya main {name} ki details WhatsApp par bhejoon, ya baad mein call karoon?',
    hi: 'लाइन साफ़ नहीं है। क्या मैं {name} की जानकारी WhatsApp पर भेजूँ, या बाद में कॉल करूँ?',
  },
  unclearEnd: {
    en: 'I am having trouble hearing you, so I will try again later. Thank you, goodbye.',
    hn: 'Aapki awaaz saaf nahi aa rahi, main baad mein dobara try karunga. Shukriya, namaste.',
    hi: 'आपकी आवाज़ साफ़ नहीं आ रही, मैं बाद में फिर कोशिश करूँगा। धन्यवाद, नमस्ते।',
  },
  silence1: {
    en: 'Hello, are you still there?',
    hn: 'Hello, kya aap line par hain?',
    hi: 'हैलो, क्या आप लाइन पर हैं?',
  },
  silenceEnd: {
    en: 'I cannot hear you, so I will end the call. Thank you, goodbye.',
    hn: 'Aapki awaaz nahi aa rahi, main call band kar raha hoon. Shukriya, namaste.',
    hi: 'आपकी आवाज़ नहीं आ रही, मैं कॉल समाप्त कर रहा हूँ। धन्यवाद, नमस्ते।',
  },
  who: {
    en: 'I am an AI assistant calling on behalf of {name}, a {service} freelancer.',
    hn: 'Main {name} ki taraf se call karne wala AI assistant hoon, jo {service} freelancer hain.',
    hi: 'मैं {name} की ओर से कॉल करने वाला AI असिस्टेंट हूँ, जो {service} फ्रीलांसर हैं।',
  },
  services: {
    en: '{name} provides {services}.',
    hn: '{name} {services} provide karte hain.',
    hi: '{name} {services} प्रदान करते हैं।',
  },
  price: {
    en: '{name}\'s work typically falls around {price}. The exact price depends on your needs, and {name} will confirm that personally.',
    hn: '{name} ka kaam aam taur par {price} ke aaspaas hota hai. Sahi price aapki zaroorat par depend karta hai, aur {name} khud confirm karenge.',
    hi: '{name} का काम आमतौर पर {price} के आसपास होता है। सही कीमत आपकी ज़रूरत पर निर्भर है, और {name} खुद पुष्टि करेंगे।',
  },
  proof: {
    en: '{proof}',
    hn: '{proof}',
    hi: '{proof}',
  },
  turnaround: {
    en: '{name} usually delivers in {turnaround}.',
    hn: '{name} aam taur par {turnaround} mein deliver karte hain.',
    hi: '{name} आमतौर पर {turnaround} में डिलीवर करते हैं।',
  },
  unknown: {
    en: 'I do not have that detail, so {name} will confirm it personally.',
    hn: 'Mere paas yeh detail nahi hai, isliye {name} khud confirm karenge.',
    hi: 'मेरे पास यह जानकारी नहीं है, इसलिए {name} खुद पुष्टि करेंगे।',
  },
};

const LANG_LABEL = { en: 'English', hn: 'Hinglish', hi: 'Hindi' };

function say(key, lang, vars = {}) {
  const tpl = (T[key] && (T[key][lang] || T[key].en)) || '';
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== '' ? vars[k] : ''));
}

// ---------- the call state machine ----------

const OUTCOME_SCORE = { booked: 90, warm: 60, cold: 25, not_interested: 5, do_not_call: 0, unreachable: 10 };

function createSession({ id, brief, lead }) {
  const lang = ['en', 'hn', 'hi'].includes(lead.language) ? lead.language : 'en';
  return {
    id, brief, lead, lang, state: 'opening', ended: false, outcome: null,
    need: '', callbackTime: null, phone: normalizePhone(lead.phone), phoneVerified: false,
    unclearCount: 0, silenceCount: 0, timeAsks: 0, numberAsks: 0, objections: [], turns: [],
  };
}

function vars(s, extra = {}) {
  return {
    name: s.brief.name, service: s.brief.service, services: s.brief.services || s.brief.service,
    price: s.brief.priceRange, proof: s.brief.proof, turnaround: s.brief.turnaround,
    time: s.callbackTime || '', digits: speakDigits(s.phone), ...extra,
  };
}

function ai(s, key, extra) {
  const text = say(key, s.lang, vars(s, extra));
  s.turns.push({ who: 'ai', text, lang: s.lang });
  return text;
}

function finish(s, outcome) {
  s.ended = true;
  s.outcome = outcome;
  s.state = 'ended';
}

/** The first thing the AI says: it always discloses that it is an AI. */
function openCall(s) {
  return ai(s, 'opening');
}

/** Answers a question from the freelancer's brief only. Never invents facts. */
function answerFromBrief(s, intent) {
  const b = s.brief;
  if (intent === 'ask_who') return ai(s, 'who');
  if (intent === 'ask_services') return ai(s, 'services');
  if (intent === 'ask_price') return b.priceRange ? ai(s, 'price') : ai(s, 'unknown');
  if (intent === 'ask_proof') return b.proof ? ai(s, 'proof') : ai(s, 'unknown');
  if (intent === 'ask_turnaround') return b.turnaround ? ai(s, 'turnaround') : ai(s, 'unknown');
  return ai(s, 'unknown');
}

function handleUnclear(s) {
  s.unclearCount += 1;
  if (s.unclearCount === 1) return ai(s, 'unclear1');
  if (s.unclearCount === 2) return ai(s, 'unclear2');
  const text = ai(s, 'unclearEnd');
  finish(s, 'unreachable');
  return text;
}

/**
 * Advance the call by one lead turn.
 * @param {object} s session
 * @param {{text?:string, confidence?:number, event?:string}} input
 * @returns {{say:string, lang:string, ended:boolean, state:string}}
 */
function handleTurn(s, input = {}) {
  if (s.ended) return { say: '', lang: s.lang, ended: true, state: s.state };
  let text;

  if (input.event === 'silence') {
    s.silenceCount += 1;
    if (s.silenceCount === 1) {
      text = ai(s, 'silence1');
    } else {
      text = ai(s, 'silenceEnd');
      finish(s, 'unreachable');
    }
    return result(s, text);
  }

  s.silenceCount = 0;
  const said = String(input.text || '');
  const detected = detectLanguage(said);
  if (detected) s.lang = detected;
  s.turns.push({ who: 'lead', text: said, lang: s.lang });

  let intent = classifyIntent(said, input.confidence);
  // A bare "no" means different things in different states.
  if (intent === 'no') {
    if (s.state === 'opening') intent = 'not_now';
    else if (s.state === 'qualify') intent = 'not_interested';
  }

  if (intent === 'dnc' || intent === 'abuse') {
    text = ai(s, 'dnc');
    s.objections.push(intent === 'dnc' ? 'asked not to be called' : 'hostile reply');
    finish(s, 'do_not_call');
    return result(s, text, true);
  }
  if (intent === 'unclear') return result(s, handleUnclear(s));
  s.unclearCount = 0;
  if (intent === 'suspicious') {
    s.objections.push('suspected a scam');
    return result(s, ai(s, 'suspicious'));
  }

  switch (s.state) {
    case 'opening':
      if (intent === 'not_interested') { s.objections.push('not interested'); text = ai(s, 'closeCold'); finish(s, 'not_interested'); }
      else if (intent === 'not_now') { s.objections.push('busy'); s.state = 'callback'; s.warm = true; text = ai(s, 'notNow'); }
      else if (intent.startsWith('ask_')) { text = answerFromBrief(s, intent); }
      else { s.state = 'need'; text = ai(s, 'askNeed'); }
      break;

    case 'need':
      if (intent === 'not_interested') { s.objections.push('not interested'); text = ai(s, 'closeCold'); finish(s, 'not_interested'); }
      else if (intent === 'not_now') { s.objections.push('busy'); s.state = 'callback'; s.warm = true; text = ai(s, 'notNow'); }
      else if (intent.startsWith('ask_')) { text = answerFromBrief(s, intent); }
      else { s.need = said; s.state = 'qualify'; text = ai(s, 'offerCall'); }
      break;

    case 'qualify':
      if (intent === 'not_interested') { s.objections.push('declined a callback'); text = ai(s, 'closeCold'); finish(s, 'cold'); }
      else if (intent === 'not_now') { s.warm = true; s.state = 'callback'; text = ai(s, 'notNow'); }
      else if (intent.startsWith('ask_')) {
        if (intent === 'ask_price') s.objections.push('asked about price');
        answerFromBrief(s, intent);
        const answer = s.turns.pop().text; // merge the answer and the follow-up into one spoken turn
        text = `${answer} ${ai(s, 'reofferCall')}`;
        s.turns[s.turns.length - 1].text = text;
      }
      else if (intent === 'yes' || intent === 'interested') { s.state = 'callback'; s.hot = true; text = ai(s, 'askTime'); }
      else { s.need = `${s.need} ${said}`.trim(); text = ai(s, 'reofferCall'); }
      break;

    case 'callback': {
      const time = extractCallbackTime(said);
      if (intent === 'not_interested') { s.objections.push('declined a callback'); text = ai(s, 'closeCold'); finish(s, 'cold'); break; }
      if (time) {
        s.callbackTime = time;
        s.state = 'confirm_number';
        text = ai(s, 'confirmNumber');
      } else {
        s.timeAsks += 1;
        if (s.timeAsks >= 2) {
          s.callbackTime = 'as soon as possible';
          s.state = 'confirm_number';
          text = ai(s, 'confirmNumber');
        } else {
          text = ai(s, 'askTimeAgain');
        }
      }
      break;
    }

    case 'confirm_number':
      if (intent === 'no') { s.state = 'fix_number'; text = ai(s, 'askNumber'); }
      else { s.phoneVerified = true; text = ai(s, 'closeBooked'); finish(s, s.hot ? 'booked' : 'warm'); }
      break;

    case 'fix_number': {
      const phone = extractPhone(said);
      s.numberAsks += 1;
      if (phone) {
        s.phone = phone; s.phoneVerified = true;
        text = ai(s, 'numberUpdated');
        finish(s, s.hot ? 'booked' : 'warm');
      } else if (s.numberAsks >= 2) {
        text = ai(s, 'closeBooked');
        finish(s, s.hot ? 'booked' : 'warm');
      } else {
        text = ai(s, 'askNumber');
      }
      break;
    }

    default:
      text = ai(s, 'closeCold');
      finish(s, 'cold');
  }
  return result(s, text, s.ended);
}

function result(s, text, ended) {
  return { say: text, lang: s.lang, ended: Boolean(ended || s.ended), state: s.state };
}

/** Summary shown to the freelancer after the call. */
function summarize(s) {
  const outcome = s.outcome || 'unreachable';
  return {
    sessionId: s.id,
    lead: s.lead,
    outcome,
    interest: { booked: 'hot', warm: 'warm', cold: 'cold', not_interested: 'not interested', do_not_call: 'do not call', unreachable: 'unreachable' }[outcome],
    interestScore: OUTCOME_SCORE[outcome],
    language: LANG_LABEL[s.lang],
    need: s.need || 'Not stated',
    callbackTime: s.callbackTime,
    phone: s.phone,
    phoneVerified: s.phoneVerified,
    objections: [...new Set(s.objections)],
    transcript: s.turns,
  };
}

module.exports = {
  normalize, detectLanguage, classifyIntent, extractCallbackTime, extractPhone, speakDigits,
  isWithinCallingHours, normalizePhone, isBlocked, say, createSession, openCall, handleTurn, summarize,
};
