# CallPilot

**A voice-first AI that makes the first sales call for Indian freelancers.**

Many freelancers in India find good leads on Instagram, WhatsApp or through referrals, then never call them because picking up the phone feels awkward. CallPilot handles that first conversation. The freelancer briefs the AI once, by voice or by text. The AI then calls the lead, says clearly that it is an AI, finds out what the lead needs, answers basic questions, and checks whether they are interested. Interested leads come back to the freelancer as a summary plus a "Take over" button.

Built for the Scaler HackOS x Wispr Flow hackathon, Round 2.

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open <http://localhost:3000>. It starts with no `.env` file and no secret keys.

Without Docker: `npm start` (Node 20+, zero dependencies, nothing to install).

## The one core flow (try this in 2 minutes)

1. **Brief.** Press *Speak* (or type) and answer the questions, or press *Use demo brief*. Confirm the summary card.
2. **Lead.** Press *Use demo lead*, then *Start the call*. Demo mode is on, so **you play the lead**.
3. **Call.** The AI speaks first and says it is an AI assistant. Reply by voice (*Speak as the lead*) or by typing. Try:
   - `haan bolo` (Hinglish, the AI switches to Hinglish)
   - `kitna paisa lagega` (answers only from your brief)
   - `I'm busy right now` (offers a callback)
   - `stop calling me` (apologises, ends, blocks the number)
4. **Result.** Interest score, need, callback time, confirmed number, concerns, transcript, and a *Take over* button.

Voice uses the browser's built-in speech APIs. **Chrome is recommended.** If voice is unavailable, typing works everywhere.

## What it handles

| Situation | What the AI does |
|---|---|
| First sentence of every call | Says it is an AI assistant and who it calls for |
| Lead speaks English, Hinglish or Hindi | Detects language on every turn and replies in the same one |
| Lead asks about price, services, timeline, proof | Answers only from the freelancer's brief. If unknown: "[Name] will confirm that personally." |
| Low recognition confidence (noise, accent) | Asks to repeat once, then offers WhatsApp or a later call, then ends politely |
| Silence | Prompts after 6 seconds, ends after the second silence |
| Speaking or typing over the AI | Stops the AI mid-sentence (barge-in) |
| "Stop calling", abuse | Apologises, ends, adds the number to the suppression list |
| "Is this a scam?" | Reassures and asks to continue |
| Wrong number at confirmation | Asks for the right one and reads it back |

## Compliance built in

AI disclosure on every call, a do-not-call check before dialling (sample list in `config/dnd-sample.json`; production would query the official NDNC registry), calling only between 9 am and 9 pm IST (skipped in demo mode only), and a persistent suppression list.

## Structure

```
src/engine.js      conversation state machine, language + intent detection, compliance rules (pure functions)
src/server.js      HTTP API + static files (no dependencies)
src/store.js       JSON-file storage (calls, suppression list)
public/            the web app: guided brief, call screen, result screen
tests/             unit tests, data-driven fixtures, HTTP integration tests
```

## Tests (written first, TDD)

```bash
npm test
```

133 tests. The data-driven fixtures in `tests/fixtures/` hold 49 realistic utterances (English, Hindi, Hinglish, noisy, misheard), callback times and phone formats; one parameterised test runs every row. Other tests cover full call flows, compliance rules and the HTTP API.

## What is real and what is simulated

- **Real:** the conversation engine, language detection, compliance checks, storage, the voice briefing and the voice conversation in the browser.
- **Simulated for this round:** the phone call. In demo mode the person using the app plays the lead through the browser's microphone. Production would place real calls through an Indian telephony provider behind the same engine.
- **Rules, not an LLM:** the prototype uses a rules engine so it works with no keys. `LLM_API_KEY` is reserved for the production adapter. If it is not set, the app says so and keeps working.

## Limits

Language detection uses word lists, so it is best on common phrases. Browser speech recognition quality varies by device and accent. These are the first things the finale build will replace with Indic-language speech models.
