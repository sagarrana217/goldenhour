process.env.GOLDENHOUR_SKIP_DOTENV = '1';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { computeSignature, validateSignature, conversationRelayTwiml } = await import('../src/twilio.js');
const { checkScamSignals } = await import('../src/scamSignals.js');
const { runTool, redact, TOOL_DEFS } = await import('../src/tools.js');
const { Store } = await import('../src/store.js');
const { PLAYBOOKS, CATEGORIES } = await import('../src/playbooks.js');
const { speakable, estimateSpeechMs } = await import('../src/session.js');
const { AnthropicConversation } = await import('../src/llm/anthropic.js');

test('Twilio signature matches the documented example', () => {
  // Expected value cross-checked against twilio-node's getExpectedTwilioSignature.
  const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
  const params = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };
  const sig = computeSignature('12345', url, params);
  assert.equal(sig, '0/KCTR6DLpKmkAf8muzZqo1nDgQ=');
  assert.ok(validateSignature('12345', sig, url, params));
  assert.ok(!validateSignature('12345', sig, url, { ...params, Digits: '9' }));
  assert.ok(!validateSignature('12345', undefined, url, params));
});

test('TwiML connects Conversation Relay with both languages and escapes input', () => {
  const xml = conversationRelayTwiml({ base: 'https://gh.example', welcome: 'Hi & <welcome>' });
  assert.match(xml, /<Connect action="https:\/\/gh\.example\/connect-action">/);
  assert.match(xml, /url="wss:\/\/gh\.example\/relay"/);
  assert.match(xml, /welcomeGreeting="Hi &amp; &lt;welcome&gt;"/);
  assert.match(xml, /<Language code="en-IN"/);
  assert.match(xml, /<Language code="hi-IN"/);
  assert.match(xml, /dtmfDetection="true"/);
});

test('scam signals flag a digital arrest script', () => {
  const r = checkScamSignals('A CBI officer said my FedEx parcel had drugs, kept me on a video call and told me not to tell anyone, then asked me to transfer money to an RBI safe account');
  assert.equal(r.risk, 'very likely a scam');
  assert.ok(r.signals.length >= 4);
  assert.equal(checkScamSignals('my friend called to say hi').risk, 'no known pattern matched');
});

test('redact removes secrets and long card numbers', () => {
  assert.equal(redact('my otp is 482913 and card 4111111111111111'), 'my otp [removed] and card [number removed]');
});

test('every playbook has short spoken steps and SMS details', () => {
  for (const c of CATEGORIES) {
    assert.ok(PLAYBOOKS[c].steps.length >= 3, c);
    for (const s of PLAYBOOKS[c].steps) {
      assert.ok(s.say.length < 240, `${c} step too long to say`);
      assert.ok(!/https?:|\//.test(s.say), `${c} step has a URL`);
      assert.ok(s.detail.length > 5);
    }
  }
});

test('tools validate input and update the case', async () => {
  const store = new Store(':memory:');
  const c = store.createCase({ callSid: 'CA1', caller: '+919999999999', channel: 'phone' });
  let ended = null;
  const ctx = { store, caseId: c.id, caller: '+919999999999', setLanguage() {}, requestEnd: (h) => { ended = h; }, sendSms: async () => false };

  const bad = await runTool('record_incident', { category: 'nope', summary: 'x' }, ctx);
  assert.equal(bad.isError, true);
  const extra = await runTool('record_incident', { category: 'other', summary: 'x', password: 'y' }, ctx);
  assert.equal(extra.isError, true);

  await runTool('record_incident', { category: 'upi_bank_fraud', severity: 'critical', summary: 'Lost money, otp is 1234', amount_inr: 25000 }, ctx);
  let cur = store.getCase(c.id);
  assert.equal(cur.category, 'upi_bank_fraud');
  assert.equal(cur.amount_inr, 25000);
  assert.doesNotMatch(cur.summary, /1234/);
  assert.equal(cur.steps.length, PLAYBOOKS.upi_bank_fraud.steps.length);

  const pb = JSON.parse((await runTool('get_playbook', { category: 'upi_bank_fraud' }, ctx)).content);
  assert.equal(pb.time_critical, true);
  const m = JSON.parse((await runTool('mark_step', { step_number: 1, status: 'done' }, ctx)).content);
  assert.equal(m.next_pending_step, 2);
  assert.equal((await runTool('mark_step', { step_number: 99, status: 'done' }, ctx)).isError, true);

  const sms = await runTool('send_case_sms', {}, ctx);
  assert.ok(!sms.isError);
  assert.equal(store.getCase(c.id).sms_sent, 1);

  await runTool('transfer_to_human', { reason: 'asked' }, ctx);
  assert.equal(ended.reasonCode, 'live-agent-handoff');
  assert.equal(store.getCase(c.id).status, 'transferred');
  assert.ok(TOOL_DEFS.every((d) => d.input_schema.type === 'object'));
});

test('speech helpers', () => {
  assert.equal(speakable('**Call** #1930 now'), 'Call 1930 now');
  assert.ok(estimateSpeechMs('one two three') >= 1500);
});

test('Anthropic conversation keeps history valid and append-only', async () => {
  const calls = [];
  const replies = [
    { stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: 'Let me note that.' }, { type: 'tool_use', id: 'tu1', name: 'get_playbook', input: { category: 'other' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Step one.' }] },
  ];
  const client = {
    beta: {
      messages: {
        stream(params) {
          calls.push(structuredClone(params));
          const msg = replies.shift();
          const handlers = {};
          return {
            on(ev, fn) { handlers[ev] = fn; return this; },
            async finalMessage() {
              for (const b of msg.content) if (b.type === 'text') handlers.text?.(b.text);
              return msg;
            },
          };
        },
      },
    },
  };
  const conv = new AnthropicConversation({ system: 'sys', tools: TOOL_DEFS, client });
  conv.addUser('hello');
  let spoken = '';
  const r1 = await conv.run({ onText: (t) => { spoken += t; } });
  assert.equal(r1.toolCalls[0].name, 'get_playbook');
  conv.addToolResults([{ id: 'tu1', content: '{}' }]);
  const r2 = await conv.run({ onText: (t) => { spoken += t; } });
  assert.equal(r2.toolCalls.length, 0);
  assert.equal(spoken, 'Let me note that.Step one.');

  const p = calls[1];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(p.fallbacks, 'default');
  assert.ok(p.tools.every((t) => t.eager_input_streaming === true));
  // assistant turn stored exactly as returned, thinking block included
  assert.equal(p.messages[1].content[0].type, 'thinking');
  assert.equal(p.messages[2].content[0].type, 'tool_result');

  // a user turn after an aborted (unanswered) user turn merges instead of breaking alternation
  conv.addUser('first');
  conv.addUser('second');
  const last = conv.messages.at(-1);
  assert.equal(last.role, 'user');
  assert.equal(last.content.length, 2);
});
