# GoldenHour

**A phone line that helps fraud victims through the first, most important minutes.**

When someone in India loses money to a UPI scam, shares an OTP, or gets trapped in a fake "digital arrest" call, what they do in the next hour decides whether the money can be frozen. Most people panic, search for their bank's number (and sometimes find a fake one), or don't know that 1930 exists.

GoldenHour is a voice agent you can call at that moment. It works out what happened, walks you through the containment steps one at a time ("block UPI first, then call 1930, keep the UTR ready…"), writes everything into a case file a human responder can see live, and texts you a summary at the end. It speaks English and Hindi, and you can press 0 at any point to reach a person.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent) with **Twilio Conversation Relay** and **Claude**.

> GoldenHour is an independent helper, not a police, bank or government service. It always points callers to the official channels: the National Cyber Crime Helpline **1930**, **cybercrime.gov.in**, and **112** for emergencies.

---

## What it does on a call

- **Understands the incident.** Covers nine incident types: UPI or bank fraud, OTP/PIN shared, fake police/CBI "digital arrest", screen-sharing apps (AnyDesk etc.), phishing links, hacked accounts, sextortion, lost phone/SIM, and job/investment scams.
- **Checks whether it was a scam.** If the caller isn't sure, the agent runs their description against a list of known Indian fraud patterns and explains the red flags in plain words.
- **Walks through containment step by step.** One step at a time, with confirmation. Callers can say "done" or press **1** (done) or **3** (later).
- **Keeps a live case file.** Category, severity, amount, transaction reference, bank or app, timing and step progress are filled in as the caller talks, so a responder watching the dashboard sees what's going on without listening in.
- **Never touches secrets.** It refuses to take OTPs, PINs or passwords, and redacts any that a caller reads out before they're stored.
- **Switches to Hindi.** Press **2** or just start speaking Hindi. Speech recognition and the voice both switch mid-call.
- **Hands off to a human.** Press **0**, or ask for a person, and the call is transferred to the on-call number. This path doesn't go through the model, so it always works.
- **Texts a summary.** With the caller's OK it sends their case number, their steps, and the official helpline details by SMS.
- **Handles real phone behaviour.** Interruptions (the agent stops and remembers only what the caller actually heard), long silences (it checks in, then ends politely), and model errors (it tells the caller to call 1930 instead of going quiet).

## How it works

```mermaid
flowchart LR
    Caller((Caller)) -- PSTN --> TW[Twilio Voice number]
    TW -- "POST /voice (signed)" --> APP[GoldenHour server]
    APP -- "TwiML: Connect / ConversationRelay" --> TW
    TW <-- "WebSocket /relay: prompt, dtmf, interrupt / text, language, end" --> APP
    APP <-- "streaming + tool calls" --> LLM[Claude]
    APP --> DB[(SQLite case files)]
    APP -- "SSE" --> DASH[Responder dashboard]
    APP -- "REST: SMS, outbound call" --> TW
    TW -- "POST /connect-action (handoff)" --> APP
    APP -- "TwiML Dial" --> HUMAN((On-call responder))
```

1. A call comes in. Twilio fetches `/voice`, which returns `<Connect><ConversationRelay>` with English and Hindi `<Language>` settings, DTMF detection and turn detection switched on.
2. Conversation Relay handles speech-to-text, text-to-speech and barge-in, and talks to `/relay` over a WebSocket. Every message is plain JSON.
3. For each caller turn, the server streams Claude's reply straight back as `text` tokens, so the caller hears the start of the answer while the rest is still being generated.
4. Claude uses eight tools (`record_incident`, `get_playbook`, `mark_step`, `check_scam_signals`, `switch_language`, `send_case_sms`, `transfer_to_human`, `end_call`). Every tool input is validated on the server before it runs.
5. To transfer or hang up, the server sends `end` with `handoffData`. Twilio then calls `/connect-action`, which either dials the responder or ends the call.

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Try it in your browser

**Live demo: https://loopzr.com/goldenhour/**. Use the Simulator tab. That page runs the real call logic (`CallSession`, tools, playbooks, scam checks) entirely in your browser with the offline rule-based brain, so it needs no server, phone or API key. `npm run build:web` builds it as a static `dist-web/` folder you can upload to any web host. Real phone calls need the Node server below.

## Try it in two minutes (no accounts needed)

You need Node.js 22.13 or newer (SQLite is built in, so there's nothing native to compile).

```bash
git clone <this repo> goldenhour && cd goldenhour
npm install
cp .env.example .env          # then set LLM_PROVIDER=demo
npm start
```

Open http://localhost:8080, click **Start call** in the Simulator panel and type what a caller would say, for example *"I shared an OTP and 18,500 rupees went from my SBI account"*. Use the keypad buttons for 1, 2, 3 and 0. The case file and transcript fill in live in the middle column.

The simulator speaks the same WebSocket protocol Twilio uses, so everything except the audio is the real code path. There's also a terminal version:

```bash
npm run sim -- --demo
```

`LLM_PROVIDER=demo` uses a small rule-based stand-in instead of a model, which is handy for testing without an API key. For real conversations, use Claude:

```bash
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```

You can also run fully local through any OpenAI-compatible server with tool calling, such as Ollama: set `LLM_PROVIDER=openai-compat`, `OPENAI_BASE_URL=http://localhost:11434/v1` and `OPENAI_MODEL` to your model.

## Put it on a real phone number

1. **Twilio account.** Sign up at twilio.com, then upgrade it (the hackathon promo code works for this). Trial accounts can't use Conversation Relay.
2. **Allow Conversation Relay.** In the Console, go to *Voice → Settings → Privacy & Security* and accept the Predictive and Generative AI/ML Features Addendum.
3. **Buy a voice-capable number,** and an SMS-capable one if you want the summary texts.
4. **Make the server reachable over https.** Locally:
   ```bash
   ngrok http 8080
   ```
   Then set `PUBLIC_URL` to the https address ngrok prints. You can also deploy it (see below).
5. **Fill in `.env`:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `PUBLIC_URL`, `ANTHROPIC_API_KEY`, and optionally `ESCALATION_NUMBER`, `DASHBOARD_KEY` and `CALL_ME_CODE`.
6. **Point the number at GoldenHour.** Under *Phone Numbers → Active numbers → your number → Voice configuration*, set "A call comes in" to **Webhook**, `https://<PUBLIC_URL>/voice`, **HTTP POST**.
7. `npm start` and call the number.

Every request from Twilio is checked against `X-Twilio-Signature`: the `/voice` and `/connect-action` webhooks, and the WebSocket handshake on `/relay`. Unsigned requests get a 403. `PUBLIC_URL` must be the exact address Twilio uses, or the check will fail.

### Deploy

There's a Dockerfile. On Render, Railway or Fly.io:

```bash
docker build -t goldenhour .
docker run -p 8080:8080 --env-file .env -v goldenhour-data:/app/data goldenhour
```

Use a host that supports long-lived WebSockets and doesn't sleep, otherwise the first ring after an idle period fails. Mount `/app/data` on a persistent volume if you want to keep case history.

### Letting judges try it

- **Dial in:** the number shows at the top of the dashboard.
- **Call me:** set `CALL_ME_CODE` and share it in the testing instructions. The dashboard's *Call me* tab then rings the judge's phone. It's restricted to the country codes in `CALL_ME_ALLOWED_PREFIXES`, limited to one call per number every two minutes, five per IP per hour, and `CALL_ME_DAILY_LIMIT` per day, so the number can't be abused as a call bomber.
- **Dashboard:** if `DASHBOARD_KEY` is set, share `https://<host>/?key=<key>`. Caller numbers are always masked in the dashboard.

## Configuration

All settings are environment variables; [.env.example](.env.example) lists every one with a comment. The main ones:

| Variable | What it does |
|---|---|
| `LLM_PROVIDER` | `anthropic` (default), `openai-compat` or `demo` |
| `ANTHROPIC_MODEL` / `ANTHROPIC_EFFORT` | Defaults to `claude-opus-5-5` at `low` effort, which keeps replies quick on the phone |
| `PUBLIC_URL` | The https URL Twilio uses to reach you. Also used for signature checks |
| `ESCALATION_NUMBER` | Where "talk to a person" goes. If it's empty, the caller is pointed to 1930 instead |
| `EN_*` / `HI_*` | TTS/STT provider, voice and model for each language |
| `SILENCE_NUDGE_MS` | How long to wait in silence before checking in |

## Tests

```bash
npm test
```

There are 16 tests covering:

- Twilio signature checks, compared against the official `twilio` library.
- The TwiML the server returns.
- Every tool, including input validation and redaction.
- The scam-pattern checker.
- The Claude history handling. Turns are append-only, thinking blocks are kept, and tool results go back in a single message.
- Full calls over a real WebSocket: a UPI fraud call from first words to SMS and goodbye, pressing 0 for a person and 2 for Hindi, an interruption mid-reply, a signed versus an unsigned `/relay` handshake, the call-me rate limits, and number masking.

## Project layout

```
src/
  index.js        entry point
  server.js       HTTP routes, WebSocket upgrade, signature checks, call-me
  session.js      one live call: relay protocol, streaming, tools, interrupts, silence, handoff
  tools.js        tool definitions, validation, redaction, SMS text
  playbooks.js    containment steps per incident type
  scamSignals.js  known fraud patterns (English + romanised Hindi)
  prompt.js       system prompt
  store.js        SQLite case files + live event bus
  twilio.js       TwiML, signature validation, REST (SMS, outbound calls)
  llm/            anthropic.js (Claude SDK), openaiCompat.js, demo.js
public/           responder dashboard + simulator (no framework, no build step)
scripts/sim.js    terminal simulator
test/             node:test suites
docs/             architecture notes, Devpost write-up, demo script
```

## Limitations and what's next

- The playbooks are general first-response guidance, not legal advice. They'd need review by a bank or police cyber cell before a real deployment.
- Bank fraud-line numbers aren't built in. The agent tells callers to use the number on the back of their card or in the official app, because fake "customer care" numbers in search results are a common scam.
- Next on the list: more Indian languages (each one is another `<Language>` entry plus a voice to test), a callback queue for when no responder answers, and an export of each case in the format the cybercrime.gov.in complaint form asks for.

## License

MIT, see [LICENSE](LICENSE). Copyright (c) 2026 Sagar Rana.
