# Demo video script (target 2:45, hard limit under 3:00)

Setup before recording: the dashboard open full screen on the laptop, your phone on speaker next to the mic, and the case list cleared (use a fresh `DB_PATH`). Record the screen and the phone audio together. No background music unless it's royalty-free and you have the licence.

| Time | On screen | Audio / what to say |
|---|---|---|
| 0:00–0:12 | Phone dialling the number; dashboard shows a new case with a red live dot | *(no narration)* Agent greeting plays. You: "Hi, someone called saying they were from SBI, I gave them the OTP and eighteen thousand rupees just went from my account." |
| 0:12–0:30 | The case card fills in: **OTP / PIN shared · CRITICAL · ₹18,000**; the steps checklist appears | Agent: sorry, time matters, step one, block the card through the official fraud line… You: "Okay, done." (Or press 1.) The first step turns green. |
| 0:30–0:45 | Step 2 ticks; transcript scrolls | **Interrupt** the agent halfway through step 2: "Wait, where do I find the bank's number?" It stops, answers (back of the card or the official app, never a web search), then carries on. |
| 0:45–1:00 | Narration over the dashboard | "That's GoldenHour, a phone line for the first hour after a cyber fraud, when the money can still be frozen. It's built on Twilio Conversation Relay and Claude." |
| 1:00–1:20 | Finish the steps quickly (press 1 a few times), accept the SMS | Agent offers the text; you say yes. Show the SMS arriving on the phone with the case number and 1930. |
| 1:20–1:45 | New call (or the simulator). Press **2** | The agent switches to Hindi mid-call. Say a line in Hindi, e.g. "Mujhe CBI se call aaya, bole digital arrest hai." Agent answers in Hindi: you are not under arrest, hang up, don't pay. |
| 1:45–1:55 | Press **0** | "Connecting you to a responder." The call transfers to the on-call phone (show it ringing). Caption: *0 always reaches a person, even if the AI is down.* |
| 1:55–2:30 | Architecture diagram from the README, then a quick scroll through `session.js` and `tools.js` | "Twilio does the speech, the voices, the barge-in and the language switch. My server streams Claude's reply back token by token, so the caller hears it right away. Claude has eight tools: it fills in the case file, pulls the containment steps, checks scam patterns, texts the summary and hands off to a human. The steps and helpline numbers come from code, so the AI can't make one up. Every webhook and the WebSocket handshake are checked against Twilio's signature, and OTPs are redacted before anything is stored." |
| 2:30–2:45 | Dashboard with three or four finished cases | "Nine incident types, English and Hindi, a live case file for responders. Call it, or use the simulator on the dashboard. Thanks for watching." End card: GoldenHour, the number, the repo link. |

## Lines to have ready (so there's no dead air)

- UPI: "Someone called saying they were from SBI, I gave them the OTP and eighteen thousand rupees just went."
- Digital arrest: "A man said he's from CBI, my FedEx parcel had drugs, and I have to stay on video call."
- Not sure: "I got a message that my electricity will be cut tonight unless I call this number, is that real?"
- Hindi: "मुझे CBI से कॉल आया, बोले डिजिटल अरेस्ट है, पैसे भेजो।"

## Recording checklist

- [ ] `.env` uses the production model (`ANTHROPIC_MODEL`) and real Twilio credentials
- [ ] `ESCALATION_NUMBER` points to a second phone you can show ringing
- [ ] Dashboard opened with the key link, browser zoom at 110% so text is readable
- [ ] Phone notifications muted except SMS
- [ ] Do one full dry run, then reset `DB_PATH` before the real take
- [ ] Upload to YouTube as **Public**; check the description has no third-party logos or music credits missing
