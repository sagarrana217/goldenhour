// Case file storage on SQLite (built into Node 22+, no native modules needed).
// Every change is also broadcast so the responder dashboard updates live.
import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const bus = new EventEmitter();
bus.setMaxListeners(100);

const CASE_FIELDS = ['status', 'language', 'category', 'severity', 'summary', 'amount_inr',
  'transaction_ref', 'bank_or_app', 'incident_time', 'caller_name', 'steps_json',
  'sms_sent', 'outcome', 'scam_check'];

export class Store {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS cases (
        id TEXT PRIMARY KEY,
        call_sid TEXT, caller TEXT, channel TEXT,
        created_at TEXT, updated_at TEXT,
        status TEXT DEFAULT 'open', language TEXT DEFAULT 'en',
        category TEXT, severity TEXT, summary TEXT, amount_inr REAL,
        transaction_ref TEXT, bank_or_app TEXT, incident_time TEXT, caller_name TEXT,
        steps_json TEXT DEFAULT '[]', sms_sent INTEGER DEFAULT 0, outcome TEXT, scam_check TEXT
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        case_id TEXT, ts TEXT, kind TEXT, text TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_events_case ON events(case_id, id);
    `);
  }

  newCaseId() {
    const d = new Date();
    const ymd = d.toISOString().slice(2, 10).replace(/-/g, '');
    return `GH-${ymd}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  }

  createCase({ callSid, caller, channel }) {
    const id = this.newCaseId();
    const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO cases (id, call_sid, caller, channel, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, callSid || '', caller || '', channel || 'phone', now, now);
    const c = this.getCase(id);
    bus.emit('case', c);
    return c;
  }

  updateCase(id, patch) {
    const keys = Object.keys(patch).filter((k) => CASE_FIELDS.includes(k) && patch[k] !== undefined);
    if (!keys.length) return this.getCase(id);
    const sql = `UPDATE cases SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`;
    this.db.prepare(sql).run(...keys.map((k) => patch[k]), new Date().toISOString(), id);
    const c = this.getCase(id);
    bus.emit('case', c);
    return c;
  }

  getCase(id) {
    const row = this.db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
    return row ? { ...row, steps: JSON.parse(row.steps_json || '[]') } : null;
  }

  listCases(limit = 50) {
    return this.db.prepare('SELECT * FROM cases ORDER BY created_at DESC LIMIT ?').all(limit)
      .map((r) => ({ ...r, steps: JSON.parse(r.steps_json || '[]') }));
  }

  addEvent(caseId, kind, text) {
    const ts = new Date().toISOString();
    const info = this.db.prepare('INSERT INTO events (case_id, ts, kind, text) VALUES (?, ?, ?, ?)')
      .run(caseId, ts, kind, String(text));
    const ev = { id: Number(info.lastInsertRowid), case_id: caseId, ts, kind, text: String(text) };
    bus.emit('event', ev);
    return ev;
  }

  events(caseId) {
    return this.db.prepare('SELECT * FROM events WHERE case_id = ? ORDER BY id').all(caseId);
  }

  stats() {
    const row = this.db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN status = 'open' OR status = 'in_call' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN category IN ('upi_bank_fraud','otp_or_pin_shared','remote_access_app','job_or_investment_scam') THEN 1 ELSE 0 END) AS money_cases,
      SUM(sms_sent) AS sms
      FROM cases`).get();
    return { total: row.total || 0, active: row.active || 0, moneyCases: row.money_cases || 0, sms: row.sms || 0 };
  }
}
