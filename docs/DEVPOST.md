# Devpost submission draft: GoldenHour

**Track:** Track 1: The Voice AI Agent
**Tagline (short):** A phone line that walks fraud victims through the first hour, when it matters most.
**Built with:** twilio, conversation-relay, claude, anthropic, node.js, websockets, sqlite, javascript

---

## Inspiration

<!-- Sagar: swap in one or two real (anonymised) examples from your own work here. Judges respond to specifics. -->
I work in cyber security in India, and the messages I like least start with "I think I've been scammed". It's usually the same handful of stories: an OTP given to someone pretending to be from the bank, hours spent on a fake "CBI" video call, AnyDesk installed because a caller said the KYC had expired.

By the time people reach someone who can help, the hour that mattered has often gone. Money that could have been frozen has moved through a few accounts. Most people don't know about 1930, the national cyber crime helpline. Some search for their bank's customer care number and land on a fake one. Almost everyone panics and does things in the wrong order.

What they need in that moment isn't a website or a chatbot. It's someone calm on the phone saying "okay, first block your UPI, here's how, tell me when it's done". So I built that.

## What it does

GoldenHour is a phone number you call right after something goes wrong.

- It asks what happened and whether money has left your account. If it has, it tells you time matters and keeps things fast.
- It sorts the call into one of nine incident types: UPI or bank fraud, OTP shared, fake "digital arrest" calls, screen-sharing apps, phishing links, hacked accounts, sextortion, lost phone or SIM, and job or investment scams.
- If you're not sure it was a scam, it checks what you were told against common Indian fraud patterns and tells you which red flags it heard.
- It walks you through the containment steps one at a time and waits for you. You can say "done" or press 1, or press 3 to come back to a step later.
- While you talk, it fills in a case file: category, severity, amount, transaction reference, bank or app, and timing. A human responder can watch it update live on a dashboard.
- It won't take your OTP, PIN or password. If you start reading one out, it stops you, and anything that slips through is redacted before it's saved.
- Press 2, or just start speaking Hindi, and the speech recognition and voice switch to Hindi mid-call.
- Press 0 at any point to be transferred to a person. That path doesn't depend on the AI at all.
- At the end, it offers to text you your case number, your steps and the official helpline details.

It always says it's an AI and that it isn't the police or your bank, and it points you to 1930, cybercrime.gov.in and 112.

## How I built it

The phone side is **Twilio Conversation Relay**. When a call comes in, my server returns TwiML that connects the call to a WebSocket. It declares two languages (en-IN and hi-IN) and switches on DTMF and turn detection. Conversation Relay handles speech-to-text, the voices, barge-in and language switching, so my server only deals in text.

The server is plain Node.js with the `ws` package. For each caller turn it streams **Claude**'s reply back as `text` tokens as soon as they arrive, so the caller hears the start of a sentence while the rest is still being written. Claude has eight tools:

- `record_incident`, `get_playbook`, `mark_step`: run the case file and the steps.
- `check_scam_signals`: checks a description against known fraud patterns.
- `switch_language`: sends Conversation Relay's `language` message.
- `send_case_sms`: sends the summary through Twilio's Messages API.
- `transfer_to_human` and `end_call`: end the relay session with `handoffData`. Twilio then hits my `<Connect action>` URL, which either dials the on-call responder or hangs up.

The containment steps and scam patterns are data in the code, not something the model makes up, so a bank or police cyber cell could review and edit them. Case files are stored in SQLite (built into Node now). The dashboard is a single page with no framework that updates over server-sent events.

For judging, there's a text simulator in the dashboard that speaks exactly the same WebSocket protocol as Twilio. There's also a "call me" button that rings your phone, protected by an access code and rate limits.

## Challenges I ran into

- **Interruptions.** On a real call people talk over the agent all the time, especially when they're stressed. I abort the model stream the moment Conversation Relay reports an interrupt, and store only what the caller actually heard (`utteranceUntilInterrupt`). The model's memory then matches the conversation, rather than holding a paragraph the caller never heard.
- **Not making the AI the single point of failure.** Pressing 0 transfers you even if the model is slow or down. Silence gets a check-in and then a polite goodbye. A model error makes the agent tell the caller to call 1930, never go quiet.
- **Sounding right on the phone.** Text that reads well sounds wrong out loud. I had to rewrite the steps so numbers are spoken digit by digit and websites are said as "cybercrime dot gov dot in". I also strip symbols before anything reaches text-to-speech.
- **Security of the line itself.** A public number that can place outbound calls is an easy target for abuse. Every webhook and the WebSocket handshake are checked against Twilio's signature. The "call me" trigger is limited per number, per IP, per day and by country code.

## Accomplishments that I'm proud of

- A call can go from "someone took my money" to blocked UPI, a 1930 call made, evidence saved, and a case number in the caller's SMS inbox, without the caller ever needing to know what to do next.
- The Hindi switch happens mid-call, without restarting anything.
- The end-to-end tests drive full calls over a real WebSocket: intake, every step, SMS, goodbye, transfer, language switch and interruption.

## What I learned

Streaming matters more than model speed. Sending the first few words while the rest is still generating made the agent feel responsive.

The other lesson is about where the facts live. Keeping them in tools and leaving the conversation to the model gave a better result than putting everything in the prompt: the agent sounds natural, but it can't make up a helpline number.

## What's next for GoldenHour

- More Indian languages, starting with the ones my colleagues' families actually speak.
- A callback queue for when no responder picks up.
- Exporting a case in the format the cybercrime.gov.in complaint form asks for, so filing takes two minutes instead of twenty.
- Getting the playbooks reviewed by a bank fraud team and a police cyber cell before anyone relies on it for real.

---

## Testing instructions (fill in before submitting)

- **Call the line:** +__________ (English; press 2 for Hindi, 0 for a person)
- **Or get a call:** open https://__________/?key=__________, choose *Call me*, enter your number in international format and the access code `__________`.
- **No phone handy?** On the same dashboard, use the *Simulator* tab. It runs the same agent over the same WebSocket protocol Twilio uses.
- Things to try: "Someone called from my bank, I gave the OTP and 18,000 rupees went", "A CBI officer says my parcel had drugs and I'm under digital arrest", or "I'm not sure if this was a scam…". Interrupt it mid-sentence. Press 0.
- Repository: https://github.com/sagarrana217/goldenhour (MIT)
- Demo video: https://youtu.be/__________
