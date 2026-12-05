# GoldenHour architecture

## Call flow

```mermaid
sequenceDiagram
    participant C as Caller
    participant T as Twilio (Conversation Relay)
    participant S as GoldenHour server
    participant L as Claude
    participant D as Dashboard

    C->>T: dials the number
    T->>S: POST /voice (X-Twilio-Signature)
    S-->>T: <Connect><ConversationRelay> + en-IN / hi-IN languages
    T->>S: WebSocket /relay (signed handshake)
    T->>S: setup {callSid, from}
    S->>D: new case (SSE)
    T-->>C: welcome greeting
    C->>T: speaks
    T->>S: prompt {voicePrompt, last:true}
    S->>L: messages.stream (tools, effort low)
    L-->>S: text deltas
    S-->>T: text {token} ... (streamed)
    T-->>C: speech
    L-->>S: tool_use record_incident / get_playbook
    S->>S: validate + run tool, update case
    S->>D: case + transcript (SSE)
    S->>L: tool_result
    L-->>S: "Step one ..."
    S-->>T: text ... {last:true}
    C->>T: presses 1
    T->>S: dtmf {digit:"1"}
    Note over S,L: loop until all steps done
    S->>L: send_case_sms → Twilio Messages API
    S-->>T: end {handoffData}
    T->>S: POST /connect-action
    S-->>T: <Hangup/> or <Dial> responder
```

## Pieces

| File | Responsibility |
|---|---|
| `server.js` | HTTP routes, WebSocket upgrade, Twilio signature checks on webhooks and on the relay handshake, dashboard API, SSE stream, rate-limited outbound "call me". |
| `session.js` | One call. Parses relay messages, serialises turns so they never overlap, streams model text out as tokens, runs tools, handles interrupts, DTMF, silence and the end of the call. |
| `llm/anthropic.js` | Claude via `@anthropic-ai/sdk`: streaming, tools with eager input streaming, server-side refusal fallbacks, a cached system prompt. |
| `llm/openaiCompat.js` | The same interface for OpenAI-style servers (Ollama, vLLM), so it can run fully local. |
| `llm/demo.js` | A deterministic rule-based stand-in used for offline demos and the end-to-end tests. |
| `tools.js` | Tool schemas, server-side validation, secret redaction, SMS text. |
| `playbooks.js` / `scamSignals.js` | Domain knowledge kept as data, so a responder team can review and change it without touching the prompt. |
| `store.js` | SQLite (`node:sqlite`) case files and transcript events, plus an event bus for the live dashboard. |

## Design decisions

**Conversation Relay over Media Streams.** The value of this line is in what it says and does, not in audio processing. Conversation Relay handles speech recognition, voices, barge-in, turn detection and language switching. That leaves the server to deal only in text, which keeps latency low and the code small.

**Stream tokens straight through.** Text deltas from Claude are forwarded as `text` messages the moment they arrive (after stripping symbols that would sound odd read aloud). Claude runs at `effort: low`, because short spoken turns don't need deep reasoning and the caller hears the reply sooner.

**Tools for facts, the model for conversation.** The containment steps, the scam patterns and the SMS text come from code. The model decides when to use them and how to talk the caller through them, but it can't invent a step or a helpline number. Every tool input is validated against its schema on the server before it runs.

**Two exits that never touch the model.** Pressing 0 transfers to a human. A long silence leads to a check-in and then a polite goodbye. Neither depends on the LLM responding.

**Interruptions are recorded, never rewritten.** If the caller cuts in while the model is still generating, the turn is aborted and only what the caller actually heard (`utteranceUntilInterrupt`) is stored as the assistant message. If the reply had already finished, a note goes in front of the next user turn. Earlier messages are never edited, which keeps the conversation valid for models that check their own history.

**Privacy.** OTPs, PINs, passwords and long card or account numbers are redacted before anything is stored. The dashboard masks caller numbers. The system prompt tells the agent never to ask for credentials.

**Abuse resistance.** Twilio signatures are checked on every webhook and on the WebSocket handshake. The outbound "call me" trigger needs an access code, accepts only allowed country codes, and is limited per number, per IP and per day.

## Scaling notes

- Each call is one WebSocket and one in-memory `CallSession`; the server holds no other state across calls. To run several instances, use a load balancer that supports WebSockets, and move the store to Postgres and the event bus to Redis pub/sub. Both are small, contained changes in `store.js`.
- If there are several responders, the escalation number can point to a Twilio Studio flow or a TaskRouter queue.
