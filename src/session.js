// One live call. Speaks the Conversation Relay WebSocket protocol:
//   in:  setup, prompt, dtmf, interrupt, error
//   out: text (streamed tokens), language, end
// The same class serves real Twilio calls and the browser/CLI simulator.
import { config, twilioConfigured } from './config.js';
import { createConversation } from './llm/index.js';
import { systemPrompt, callContext } from './prompt.js';
import { TOOL_DEFS, runTool, redact } from './tools.js';
import { sendSms as twilioSendSms } from './twilio.js';

const MAX_TOOL_ROUNDS = 6;

// Anything that would sound odd when read aloud.
export function speakable(t) {
  return t.replace(/[*#`~|]/g, '').replace(/^\s*[-•]\s+/gm, '');
}

export function estimateSpeechMs(text) {
  const words = String(text).trim().split(/\s+/).filter(Boolean).length;
  return Math.min(20000, Math.max(1500, words * 380 + 800));
}

export class CallSession {
  constructor({ ws, store, channel = 'phone', provider, smsSender, logger = console }) {
    this.ws = ws;
    this.store = store;
    this.channel = channel;
    this.provider = provider;
    this.smsSender = smsSender;
    this.log = logger;
    this.case = null;
    this.conv = null;
    this.chain = Promise.resolve();
    this.current = null;       // AbortController of the running turn
    this.turnText = '';        // text streamed so far in the running turn
    this.lastSpoken = '';
    this.interruptNote = '';
    this.pendingEnd = null;
    this.ended = false;
    this.silenceTimer = null;
    this.endTimer = null;
    this.nudges = 0;
    this.firstTurn = true;
    this.language = 'en';
  }

  send(msg) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  sendText(token, last = false) {
    this.send({ type: 'text', token, last });
  }

  async handle(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case 'setup': return this.onSetup(msg);
      case 'prompt': return this.onPrompt(msg);
      case 'dtmf': return this.onDtmf(msg);
      case 'interrupt': return this.onInterrupt(msg);
      case 'error':
        if (this.case) this.store.addEvent(this.case.id, 'system', `Relay error: ${msg.description}`);
        this.log.warn?.('[relay error]', msg.description);
        return;
      default:
        return;
    }
  }

  onSetup(msg) {
    if (this.case) return; // reconnect: keep the existing case
    this.callSid = msg.callSid;
    this.caller = msg.from || '';
    this.direction = String(msg.direction || '').startsWith('outbound') ? 'outbound' : 'inbound';
    this.case = this.store.createCase({ callSid: msg.callSid, caller: this.caller, channel: this.channel });
    this.store.updateCase(this.case.id, { status: 'in_call' });
    this.store.addEvent(this.case.id, 'system', `${this.channel === 'sim' ? 'Simulated' : 'Phone'} call connected (${this.direction})`);
    this.conv = createConversation({ system: systemPrompt(), tools: TOOL_DEFS, provider: this.provider });
  }

  onPrompt(msg) {
    if (!this.case || msg.last === false) return;
    const text = String(msg.voicePrompt || '').trim();
    if (!text) return;
    this.clearSilence();
    this.store.addEvent(this.case.id, 'caller', redact(text));
    this.enqueue(text);
  }

  onDtmf(msg) {
    if (!this.case) return;
    const d = String(msg.digit || '');
    this.clearSilence();
    this.store.addEvent(this.case.id, 'caller', `[pressed ${d}]`);
    if (d === '0') {
      // Deterministic escape hatch: never depends on the model.
      this.abortCurrent();
      this.chain = this.chain.then(() => this.transferNow('Caller pressed 0'));
      return;
    }
    if (d === '2' && this.language !== 'hi') this.setLanguage('hi');
    this.enqueue(`[caller pressed ${d}]`);
  }

  onInterrupt(msg) {
    if (!this.case) return;
    const heard = String(msg.utteranceUntilInterrupt || '');
    this.clearSilence();
    if (this.current && !this.current.signal.aborted) {
      this.heardBeforeAbort = heard;
      this.abortCurrent();
    } else {
      this.interruptNote = `[The caller interrupted you. They only heard: "${heard}"]`;
    }
    this.store.addEvent(this.case.id, 'system', `Caller interrupted after: "${heard}"`);
  }

  abortCurrent() {
    if (this.current && !this.current.signal.aborted) this.current.abort();
  }

  enqueue(text) {
    this.abortCurrent();
    this.chain = this.chain.then(() => this.respond(text)).catch((err) => this.log.error?.('[turn]', err));
    return this.chain;
  }

  setLanguage(lang) {
    if (lang === this.language) return;
    this.language = lang;
    const code = config.voice[lang].code;
    this.send({ type: 'language', ttsLanguage: code, transcriptionLanguage: code });
  }

  async sendSms(to, body) {
    if (this.channel === 'sim' || !twilioConfigured() || !/^\+\d{8,15}$/.test(to || '')) return false;
    await (this.smsSender || twilioSendSms)(to, body);
    return true;
  }

  toolCtx() {
    return {
      store: this.store,
      caseId: this.case.id,
      caller: this.caller,
      channel: this.channel,
      setLanguage: (l) => this.setLanguage(l),
      requestEnd: (h) => { this.pendingEnd = h; },
      sendSms: (to, body) => this.sendSms(to, body),
    };
  }

  async respond(userText) {
    if (this.ended) return;
    const ac = new AbortController();
    this.current = ac;
    this.heardBeforeAbort = null;

    let prefix = '';
    if (this.firstTurn) {
      prefix = callContext({ caseId: this.case.id, channel: this.channel, direction: this.direction }) + '\n';
      this.firstTurn = false;
    }
    if (this.interruptNote) { prefix += this.interruptNote + '\n'; this.interruptNote = ''; }
    this.conv.addUser(prefix + userText);

    let spokenAll = '';
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        this.turnText = '';
        const res = await this.conv.run({
          signal: ac.signal,
          onText: (t) => {
            if (ac.signal.aborted) return;
            let s = speakable(t);
            if (!s) return;
            // Separate text from consecutive model rounds (before/after a tool call).
            if (!this.turnText && spokenAll && !/^\s/.test(s)) s = ' ' + s;
            this.turnText += s;
            this.sendText(s, false);
          },
        });
        if (this.turnText.trim()) {
          spokenAll += (spokenAll ? ' ' : '') + this.turnText.trim();
          this.store.addEvent(this.case.id, 'agent', this.turnText.trim());
        }
        if (!res.toolCalls.length) {
          if (res.retry) continue;
          break;
        }
        const results = [];
        for (const call of res.toolCalls) {
          const out = await runTool(call.name, call.input, this.toolCtx())
            .catch((err) => ({ content: `Tool failed: ${err.message}`, isError: true }));
          results.push({ id: call.id, ...out });
        }
        this.conv.addToolResults(results);
        if (ac.signal.aborted || this.pendingEnd) break;
      }
    } catch (err) {
      if (ac.signal.aborted) {
        // Record only what the caller actually heard, as a new message.
        this.conv.addAssistantText(this.heardBeforeAbort ?? this.turnText);
        return;
      }
      this.log.error?.('[llm]', err.message);
      this.store.addEvent(this.case.id, 'system', `Model error: ${err.message}`);
      const sorry = 'Sorry, I am having trouble on my side. If money has left your account, please call one nine three zero right now.';
      this.sendText(sorry, false);
      spokenAll += ' ' + sorry;
      this.conv.addAssistantText(sorry);
    } finally {
      if (this.current === ac) this.current = null;
    }

    if (ac.signal.aborted) return;
    this.sendText('', true);
    this.lastSpoken = spokenAll;
    if (this.pendingEnd) this.scheduleEnd(estimateSpeechMs(spokenAll));
    else this.armSilence(estimateSpeechMs(spokenAll));
  }

  async transferNow(reason) {
    if (this.ended) return;
    const line = this.language === 'hi'
      ? 'ठीक है, मैं आपको अभी एक व्यक्ति से जोड़ रही हूँ।'
      : 'Okay, connecting you to a responder now.';
    this.sendText(line, true);
    this.store.addEvent(this.case.id, 'agent', line);
    await runTool('transfer_to_human', { reason }, this.toolCtx());
    this.scheduleEnd(estimateSpeechMs(line));
  }

  scheduleEnd(afterMs) {
    clearTimeout(this.endTimer);
    this.clearSilence();
    this.endTimer = setTimeout(() => this.endNow(), afterMs);
  }

  endNow() {
    if (this.ended) return;
    this.ended = true;
    const handoff = this.pendingEnd || { reasonCode: 'completed', caseId: this.case?.id };
    this.send({ type: 'end', handoffData: JSON.stringify(handoff) });
  }

  armSilence(speechMs) {
    this.clearSilence();
    this.silenceTimer = setTimeout(() => this.onSilence(), speechMs + config.silenceNudgeMs);
  }

  clearSilence() {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
    this.nudges = 0;
  }

  onSilence() {
    if (this.ended || !this.case) return;
    this.nudges += 1;
    const hi = this.language === 'hi';
    if (this.nudges === 1) {
      const t = hi ? 'क्या आप लाइन पर हैं? आराम से, कोई जल्दी नहीं।' : 'Are you still there? Take your time. You can press 1 when a step is done.';
      this.sendText(t, true);
      this.store.addEvent(this.case.id, 'agent', t);
      const n = this.nudges;
      this.silenceTimer = setTimeout(() => { this.nudges = n; this.onSilence(); }, estimateSpeechMs(t) + config.silenceNudgeMs);
      return;
    }
    const bye = hi
      ? 'मैं अभी कॉल खत्म कर रही हूँ। अगर पैसे गए हैं तो तुरंत 1930 पर कॉल करें। ध्यान रखिए।'
      : 'I will end the call now. If money has left your account, call one nine three zero right away. Take care.';
    this.sendText(bye, true);
    this.store.addEvent(this.case.id, 'agent', bye);
    this.store.updateCase(this.case.id, { status: 'closed', outcome: 'No response from caller' });
    this.pendingEnd = { reasonCode: 'silence', caseId: this.case.id };
    this.scheduleEnd(estimateSpeechMs(bye));
  }

  onClose() {
    this.abortCurrent();
    clearTimeout(this.silenceTimer);
    clearTimeout(this.endTimer);
    if (!this.case) return;
    const c = this.store.getCase(this.case.id);
    if (c && (c.status === 'in_call' || c.status === 'open')) {
      this.store.updateCase(c.id, { status: 'closed', outcome: c.outcome || 'Caller hung up' });
    }
    this.store.addEvent(this.case.id, 'system', 'Call disconnected');
  }
}
