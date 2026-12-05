// A small rule-based "brain" with the same interface as the real LLMs. It lets
// the whole system (relay protocol, tools, dashboard, SMS) run offline with no
// API key, and it makes the end-to-end tests deterministic. It is not meant to
// be clever; real calls use Claude.
import { checkScamSignals } from '../scamSignals.js';

const KEYWORDS = [
  ['digital_arrest', /(digital arrest|cbi|customs|police.*video|parcel|courier|fedex|arrest)/i],
  ['remote_access_app', /(anydesk|teamviewer|quick ?support|screen ?shar|remote app)/i],
  ['otp_or_pin_shared', /(otp|pin|password).{0,30}(gave|shared|told|bata)|(gave|shared|told).{0,30}(otp|pin|password)/i],
  ['upi_bank_fraud', /(upi|debited|money (went|gone|deducted)|paise kat|transferred|lost.{0,20}(rs|rupees|money)|₹|\brs\b|rupees|bank account)/i],
  ['sextortion', /(nude|private (photo|video)|leak|blackmail)/i],
  ['account_takeover', /(hacked|instagram|facebook|whatsapp|gmail).{0,30}(hack|taken|lost access|password changed)|account.{0,10}hacked/i],
  ['job_or_investment_scam', /(task|part[- ]time|job|investment|trading|telegram)/i],
  ['lost_phone_sim', /(lost|stolen).{0,20}(phone|mobile)|sim (stopped|not working)/i],
  ['phishing_click', /(clicked|link|website|sms link)/i],
];

const YES = /\b(yes|yeah|yep|done|ok(ay)?|sure|did it|haan|ha|kar diya|ho gaya|please)\b|\[caller pressed 1\]/i;
const LATER = /\b(later|can'?t|cannot|not now|baad mein)\b|\[caller pressed 3\]/i;
const NO = /\b(no|nope|nahi|not needed)\b/i;
const HUMAN = /(human|person|real (person|agent)|officer|insaan)|\[caller pressed 0\]/i;
const HINDI = /(hindi|हिंदी|हिन्दी)|\[caller pressed 2\]/i;
const BYE = /\b(bye|thank you|thanks|that'?s all|dhanyavaad|shukriya)\b/i;

export class DemoConversation {
  constructor() {
    this.phase = 'intake';
    this.category = null;
    this.steps = [];
    this.step = 0;
    this.lastUser = '';
    this.pendingResults = null;
    this.n = 0;
  }

  addUser(text) {
    // Strip bracketed system notes but keep key-press notes.
    this.lastUser = text.replace(/\[(?!caller pressed)[^\]]*\]/g, '').trim();
  }

  addAssistantText() {}

  addToolResults(results) {
    this.pendingResults = results;
    for (const r of results) {
      try {
        const j = JSON.parse(r.content);
        if (Array.isArray(j.steps)) this.steps = j.steps;
      } catch { /* not JSON */ }
    }
  }

  #call(name, input) {
    this.n += 1;
    return { id: `demo_${this.n}`, name, input };
  }

  async #say(onText, text) {
    // Stream word by word so the relay sees real token streaming.
    for (const w of text.split(/(?<= )/)) {
      onText(w);
      await new Promise((r) => setTimeout(r, 2));
    }
  }

  async run({ onText }) {
    const u = this.lastUser;

    if (this.pendingResults) {
      const results = this.pendingResults;
      this.pendingResults = null;
      return this.#afterTools(results, onText);
    }
    this.lastUser = '';

    if (HUMAN.test(u)) {
      await this.#say(onText, 'Of course. I am connecting you to a responder now.');
      return { toolCalls: [this.#call('transfer_to_human', { reason: 'Caller asked for a person' })] };
    }
    if (HINDI.test(u) && this.phase !== 'switched') {
      this.phase = this.category ? this.phase : 'intake';
      this.switched = true;
      return { toolCalls: [this.#call('switch_language', { language: 'hi' })] };
    }

    switch (this.phase) {
      case 'intake': {
        const found = KEYWORDS.find(([, re]) => re.test(u));
        if (!found) {
          if (/scam|fraud|suspicious|not sure|real\?/i.test(u)) {
            this.scamText = u;
            return { toolCalls: [this.#call('check_scam_signals', { description: u })] };
          }
          await this.#say(onText, 'I am here to help. Tell me briefly what happened, and whether any money has left your account.');
          return { toolCalls: [] };
        }
        this.category = found[0];
        const amount = Number((u.match(/(\d[\d,]{2,})/) || [])[1]?.replace(/,/g, '')) || undefined;
        const severity = ['upi_bank_fraud', 'otp_or_pin_shared', 'remote_access_app'].includes(this.category) ? 'critical' : 'high';
        await this.#say(onText, 'I am sorry this happened. Let us act fast, the first hour matters.');
        return {
          toolCalls: [
            this.#call('record_incident', { category: this.category, severity, summary: u.slice(0, 300), ...(amount ? { amount_inr: amount } : {}) }),
            this.#call('get_playbook', { category: this.category }),
          ],
        };
      }
      case 'steps': {
        const status = LATER.test(u) ? 'later' : YES.test(u) ? 'done' : null;
        if (!status) {
          await this.#say(onText, `${this.steps[this.step]?.say || ''} Tell me when it is done, or press 1.`);
          return { toolCalls: [] };
        }
        return { toolCalls: [this.#call('mark_step', { step_number: this.step + 1, status })] };
      }
      case 'offer_sms': {
        if (NO.test(u)) {
          this.phase = 'closing';
          await this.#say(onText, 'No problem. Would you like to speak to a person, or is that everything?');
          return { toolCalls: [] };
        }
        return { toolCalls: [this.#call('send_case_sms', {})] };
      }
      case 'closing':
      default: {
        if (BYE.test(u) || NO.test(u) || YES.test(u)) {
          await this.#say(onText, 'Please take care. Remember, one nine three zero if anything else happens. Goodbye.');
          return { toolCalls: [this.#call('end_call', { outcome: 'Caller finished the steps' })] };
        }
        await this.#say(onText, 'Is there anything else I can help with?');
        return { toolCalls: [] };
      }
    }
  }

  async #afterTools(results, onText) {
    const first = (() => { try { return JSON.parse(results[0].content); } catch { return {}; } })();
    if (first.now_speak_in) {
      await this.#say(onText, first.now_speak_in.startsWith('Hindi')
        ? 'ठीक है, अब हम हिंदी में बात करेंगे। बताइए, क्या हुआ?'
        : 'Okay, we will continue in English.');
      return { toolCalls: [] };
    }
    if (first.risk) {
      const r = checkScamSignals(this.scamText);
      await this.#say(onText, `That looks like ${first.risk}. ${r.signals[0] ? 'The main warning sign is: ' + r.signals[0] + '.' : ''} Did you pay anything or share any codes?`);
      return { toolCalls: [] };
    }
    if (this.steps.length && this.phase === 'intake') {
      this.phase = 'steps';
      this.step = 0;
      await this.#say(onText, `Step one. ${this.steps[0].say} Tell me when it is done, or press 1.`);
      return { toolCalls: [] };
    }
    if ('next_pending_step' in first) {
      this.step += 1;
      if (this.step < this.steps.length) {
        await this.#say(onText, `Good. Next. ${this.steps[this.step].say}`);
        return { toolCalls: [] };
      }
      this.phase = 'offer_sms';
      await this.#say(onText, 'That is every step. Shall I text you your case number and these steps?');
      return { toolCalls: [] };
    }
    if (first.case_id && this.phase === 'offer_sms') {
      this.phase = 'closing';
      await this.#say(onText, 'Sent. Would you like to speak to a person, or is that everything?');
      return { toolCalls: [] };
    }
    if (first.note || first.ok) return { toolCalls: [] };
    await this.#say(onText, 'Sorry, something went wrong on my side. Could you say that again?');
    return { toolCalls: [] };
  }
}
