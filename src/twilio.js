// Small Twilio helpers: webhook signature validation, TwiML building and the
// two REST calls we need (outbound call, SMS). Plain fetch keeps deps small.
import crypto from 'node:crypto';
import { config, twilioConfigured } from './config.js';

export function computeSignature(authToken, url, params = {}) {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

export function validateSignature(authToken, signature, url, params = {}) {
  if (!authToken || !signature) return false;
  const expected = Buffer.from(computeSignature(authToken, url, params));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export function xmlEscape(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function attrs(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}="${xmlEscape(v)}"`).join(' ');
}

export function wsUrl(base) {
  return base.replace(/^http/, 'ws') + '/relay';
}

export function conversationRelayTwiml({ base, welcome, params = {} }) {
  const v = config.voice;
  const relay = attrs({
    url: wsUrl(base),
    welcomeGreeting: welcome,
    welcomeGreetingInterruptible: 'any',
    language: v.en.code,
    interruptible: 'any',
    interruptSensitivity: 'medium',
    dtmfDetection: 'true',
    reportInputDuringAgentSpeech: 'dtmf',
    ignoreBackchannel: 'true',
    turnDetection: 'true',
    hints: 'UPI,OTP,UTR,PhonePe,Google Pay,Paytm,SBI,HDFC,ICICI,Axis,AnyDesk,CBI,FedEx,KYC,1930',
  });
  const lang = (l) => `<Language ${attrs({
    code: l.code, ttsProvider: l.ttsProvider, voice: l.voice,
    transcriptionProvider: l.transcriptionProvider, speechModel: l.speechModel,
  })}/>`;
  const parameters = Object.entries(params)
    .map(([name, value]) => `<Parameter ${attrs({ name, value })}/>`).join('');
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + `<Response><Connect action="${xmlEscape(base + '/connect-action')}">`
    + `<ConversationRelay ${relay}>${lang(v.en)}${lang(v.hi)}${parameters}</ConversationRelay>`
    + '</Connect></Response>';
}

function authHeader() {
  const t = config.twilio;
  const user = t.apiKeySid || t.accountSid;
  const pass = t.apiKeySid ? t.apiKeySecret : t.authToken;
  return 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
}

async function twilioPost(resource, form) {
  if (!twilioConfigured()) throw new Error('Twilio credentials are not configured');
  const url = `https://api.twilio.com/2010-04-01/Accounts/${config.twilio.accountSid}/${resource}.json`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Twilio ${resource} failed (${res.status}): ${body.message || 'unknown error'}`);
  return body;
}

export function sendSms(to, text) {
  return twilioPost('Messages', { To: to, From: config.twilio.phoneNumber, Body: text });
}

export function placeCall(to, base) {
  return twilioPost('Calls', {
    To: to,
    From: config.twilio.phoneNumber,
    Url: base + '/voice?outbound=1',
    TimeLimit: '600',
  });
}
