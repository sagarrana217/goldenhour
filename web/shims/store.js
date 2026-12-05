// Browser stand-in for src/store.js: same API, kept in memory for the page's lifetime.
class Bus {
  constructor() { this.handlers = {}; }
  on(type, fn) { (this.handlers[type] ||= new Set()).add(fn); }
  off(type, fn) { this.handlers[type]?.delete(fn); }
  emit(type, data) { this.handlers[type]?.forEach((fn) => fn(data)); }
}

export const bus = new Bus();

const CASE_FIELDS = ['status', 'language', 'category', 'severity', 'summary', 'amount_inr',
  'transaction_ref', 'bank_or_app', 'incident_time', 'caller_name', 'steps_json',
  'sms_sent', 'outcome', 'scam_check'];

const MONEY = ['upi_bank_fraud', 'otp_or_pin_shared', 'remote_access_app', 'job_or_investment_scam'];

export class Store {
  constructor() {
    this.cases = new Map();
    this.ev = [];
    this.nextEventId = 1;
  }

  newCaseId() {
    const ymd = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(2)), (b) => b.toString(16).padStart(2, '0')).join('');
    return `GH-${ymd}-${hex.toUpperCase()}`;
  }

  createCase({ callSid, caller, channel }) {
    const now = new Date().toISOString();
    const row = {
      id: this.newCaseId(), call_sid: callSid || '', caller: caller || '', channel: channel || 'phone',
      created_at: now, updated_at: now, status: 'open', language: 'en', category: null, severity: null,
      summary: null, amount_inr: null, transaction_ref: null, bank_or_app: null, incident_time: null,
      caller_name: null, steps_json: '[]', sms_sent: 0, outcome: null, scam_check: null,
    };
    this.cases.set(row.id, row);
    const c = this.getCase(row.id);
    bus.emit('case', c);
    return c;
  }

  updateCase(id, patch) {
    const row = this.cases.get(id);
    if (!row) return null;
    const keys = Object.keys(patch).filter((k) => CASE_FIELDS.includes(k) && patch[k] !== undefined);
    if (!keys.length) return this.getCase(id);
    for (const k of keys) row[k] = patch[k];
    row.updated_at = new Date().toISOString();
    const c = this.getCase(id);
    bus.emit('case', c);
    return c;
  }

  getCase(id) {
    const row = this.cases.get(id);
    return row ? { ...row, steps: JSON.parse(row.steps_json || '[]') } : null;
  }

  listCases(limit = 50) {
    return [...this.cases.keys()].map((id) => this.getCase(id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
  }

  addEvent(caseId, kind, text) {
    const ev = { id: this.nextEventId++, case_id: caseId, ts: new Date().toISOString(), kind, text: String(text) };
    this.ev.push(ev);
    bus.emit('event', ev);
    return ev;
  }

  events(caseId) {
    return this.ev.filter((e) => e.case_id === caseId);
  }

  stats() {
    const all = [...this.cases.values()];
    return {
      total: all.length,
      active: all.filter((c) => c.status === 'open' || c.status === 'in_call').length,
      moneyCases: all.filter((c) => MONEY.includes(c.category)).length,
      sms: all.reduce((n, c) => n + (c.sms_sent ? 1 : 0), 0),
    };
  }
}
