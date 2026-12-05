// End-to-end: real HTTP + WebSocket server, demo brain, in-memory database.
process.env.GOLDENHOUR_SKIP_DOTENV = '1';
process.env.TWILIO_AUTH_TOKEN = 'test-token';
process.env.TWILIO_ACCOUNT_SID = 'ACtest';
process.env.TWILIO_PHONE_NUMBER = '+15550001111';
process.env.PUBLIC_URL = 'https://gh.example';
process.env.CALL_ME_CODE = 'judge-code';
process.env.SILENCE_NUDGE_MS = '60000';
delete process.env.DASHBOARD_KEY;

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const { createServer } = await import('../src/server.js');
const { Store } = await import('../src/store.js');
const { computeSignature } = await import('../src/twilio.js');

let srv; let base; let store;
const placed = [];
const texts = [];

before(async () => {
  store = new Store(':memory:');
  srv = createServer({
    store,
    provider: 'demo',
    smsSender: async (to, body) => { texts.push({ to, body }); },
    caller: async (to, b) => { placed.push({ to, b }); return { sid: 'CAfake' }; },
  });
  await new Promise((r) => srv.server.listen(0, r));
  base = `http://127.0.0.1:${srv.server.address().port}`;
});
after(() => srv.server.close());

class Caller {
  constructor(path, headers = {}) {
    this.ws = new WebSocket(base.replace('http', 'ws') + path, { headers });
    this.inbox = [];
    this.waiters = [];
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      this.inbox.push(m);
      this.waiters = this.waiters.filter((w) => !w(m));
    });
  }
  open() { return new Promise((res, rej) => { this.ws.once('open', res); this.ws.once('error', rej); this.ws.once('unexpected-response', (_q, r) => rej(new Error(String(r.statusCode)))); }); }
  send(m) { this.ws.send(JSON.stringify(m)); }
  wait(pred, ms = 3000) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout waiting for message')), ms);
      this.waiters.push((m) => { if (pred(m)) { clearTimeout(t); res(m); return true; } return false; });
    });
  }
  async say(text) {
    const start = this.inbox.length;
    this.send({ type: 'prompt', voicePrompt: text, lang: 'en-IN', last: true });
    await this.wait((m) => m.type === 'text' && m.last);
    return this.inbox.slice(start).filter((m) => m.type === 'text').map((m) => m.token).join('');
  }
  async press(d) {
    const start = this.inbox.length;
    this.send({ type: 'dtmf', digit: d });
    await this.wait((m) => (m.type === 'text' && m.last) || m.type === 'end');
    return this.inbox.slice(start);
  }
}

function signedPost(path, params) {
  const sig = computeSignature('test-token', 'https://gh.example' + path, params);
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': sig },
    body: new URLSearchParams(params),
  });
}

test('/voice rejects unsigned requests and returns Conversation Relay TwiML when signed', async () => {
  const unsigned = await fetch(base + '/voice', { method: 'POST', body: 'CallSid=CA1' });
  assert.equal(unsigned.status, 403);
  const r = await signedPost('/voice', { CallSid: 'CA1', From: '+919000000000' });
  assert.equal(r.status, 200);
  const xml = await r.text();
  assert.match(xml, /<ConversationRelay url="wss:\/\/gh\.example\/relay"/);
});

test('/relay refuses WebSocket connections without a valid Twilio signature', async () => {
  const c = new Caller('/relay');
  await assert.rejects(c.open(), /403/);
  const sig = computeSignature('test-token', 'wss://gh.example/relay', {});
  const ok = new Caller('/relay', { 'X-Twilio-Signature': sig });
  await ok.open();
  ok.ws.close();
});

test('a UPI fraud call runs intake, playbook, SMS and goodbye', async () => {
  const sig = computeSignature('test-token', 'wss://gh.example/relay', {});
  const c = new Caller('/relay', { 'X-Twilio-Signature': sig });
  await c.open();
  c.send({ type: 'setup', callSid: 'CAe2e', from: '+919812345678', to: '+15550001111', direction: 'inbound' });

  const first = await c.say('Someone took 25,000 rupees from my bank account on UPI ten minutes ago');
  assert.match(first, /act fast/i);
  assert.match(first, /Step one/i);

  const [cs] = store.listCases(1);
  assert.equal(cs.category, 'upi_bank_fraud');
  assert.equal(cs.severity, 'critical');
  assert.equal(cs.amount_inr, 25000);
  assert.equal(cs.status, 'in_call');

  for (let i = 0; i < 5; i++) await c.press('1');
  const done = store.getCase(cs.id);
  assert.deepEqual(done.steps, ['done', 'done', 'done', 'done', 'done']);

  const sms = await c.say('yes please');
  assert.match(sms, /Sent/);
  assert.equal(texts.length, 1);
  assert.equal(texts[0].to, '+919812345678');
  assert.match(texts[0].body, new RegExp(cs.id));
  assert.match(texts[0].body, /1930/);

  const endP = c.wait((m) => m.type === 'end', 25000);
  await c.say('no that is all, thank you');
  const end = await endP;
  assert.equal(JSON.parse(end.handoffData).reasonCode, 'completed');
  assert.equal(store.getCase(cs.id).status, 'closed');

  const kinds = new Set(store.events(cs.id).map((e) => e.kind));
  assert.ok(kinds.has('caller') && kinds.has('agent') && kinds.has('tool'));
  c.ws.close();
});

test('pressing 0 always hands off to a human, and 2 switches to Hindi', async () => {
  const c = new Caller('/sim');
  await c.open();
  c.send({ type: 'setup', callSid: 'SIM1', from: 'browser', direction: 'inbound' });
  const msgs = await c.press('2');
  const lang = msgs.find((m) => m.type === 'language') || c.inbox.find((m) => m.type === 'language');
  assert.equal(lang.ttsLanguage, 'hi-IN');
  assert.equal(lang.transcriptionLanguage, 'hi-IN');

  const endP = c.wait((m) => m.type === 'end', 10000);
  c.send({ type: 'dtmf', digit: '0' });
  const end = await endP;
  const h = JSON.parse(end.handoffData);
  assert.equal(h.reasonCode, 'live-agent-handoff');
  assert.equal(store.getCase(h.caseId).status, 'transferred');
  c.ws.close();
});

test('interrupts are recorded and the conversation continues', async () => {
  const c = new Caller('/sim');
  await c.open();
  c.send({ type: 'setup', callSid: 'SIM2', from: 'browser', direction: 'inbound' });
  await c.say('I think I got a scam call, not sure');
  c.send({ type: 'interrupt', utteranceUntilInterrupt: 'That looks like', durationUntilInterruptMs: 300 });
  const reply = await c.say('A man said he was from CBI and my parcel had drugs, video call, digital arrest');
  assert.match(reply, /Step one/);
  const [cs] = store.listCases(1);
  assert.equal(cs.category, 'digital_arrest');
  assert.ok(store.events(cs.id).some((e) => e.text.includes('Caller interrupted')));
  c.ws.close();
});

test('/connect-action dials the escalation number only for handoffs', async () => {
  const r = await signedPost('/connect-action', { CallSid: 'CA1', HandoffData: JSON.stringify({ reasonCode: 'completed' }) });
  assert.match(await r.text(), /<Hangup\/>/);
  const r2 = await signedPost('/connect-action', { CallSid: 'CA1', HandoffData: JSON.stringify({ reasonCode: 'live-agent-handoff' }) });
  assert.match(await r2.text(), /one nine three zero/); // no ESCALATION_NUMBER in tests
});

test('call-me needs the code, a valid number, and is rate limited', async () => {
  const post = (body) => fetch(base + '/api/call-me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ to: '+919812345678', code: 'wrong' })).status, 403);
  assert.equal((await post({ to: '9812345678', code: 'judge-code' })).status, 400);
  assert.equal((await post({ to: '+8612345678901', code: 'judge-code' })).status, 400);
  assert.equal((await post({ to: '+919812345678', code: 'judge-code' })).status, 200);
  assert.equal(placed[0].b, 'https://gh.example');
  assert.equal((await post({ to: '+919812345678', code: 'judge-code' })).status, 429);
});

test('dashboard API masks caller numbers', async () => {
  const { cases } = await (await fetch(base + '/api/cases')).json();
  const phone = cases.find((c) => c.channel === 'phone');
  assert.ok(phone.caller.includes('•'));
  assert.ok(!phone.caller.includes('98123'));
});
