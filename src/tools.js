// Tools the agent can call during a call. Definitions are plain JSON Schema;
// each LLM provider adapts them to its own format. Inputs are validated here
// before anything runs, because the model's tool input is untrusted.
import { CATEGORIES, getPlaybook, OFFICIAL } from './playbooks.js';
import { checkScamSignals } from './scamSignals.js';

const SEVERITIES = ['low', 'medium', 'high', 'critical'];

export const TOOL_DEFS = [
  {
    name: 'record_incident',
    description: 'Create or update the case file for this call. Call it as soon as you know what happened, and again whenever you learn a new fact (amount, transaction ID, bank or app, time). Only include fields you actually heard from the caller. Never record OTPs, PINs, passwords, CVVs or full card numbers.',
    input_schema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATEGORIES, description: 'Best matching incident type.' },
        severity: { type: 'string', enum: SEVERITIES, description: 'critical = money is leaving or just left; high = money at risk or credentials shared; medium = account compromise; low = suspicious contact, no loss.' },
        summary: { type: 'string', description: 'One or two plain sentences on what happened.' },
        amount_inr: { type: 'number', description: 'Money lost in rupees, if any.' },
        transaction_ref: { type: 'string', description: 'UTR / transaction ID if the caller has it.' },
        bank_or_app: { type: 'string', description: 'Bank or payment app involved.' },
        incident_time: { type: 'string', description: 'When it happened, in the caller\'s words (e.g. "20 minutes ago").' },
        caller_name: { type: 'string', description: 'First name only, if offered.' },
      },
      required: ['category', 'summary'],
    },
  },
  {
    name: 'get_playbook',
    description: 'Get the containment steps for an incident category. Walk the caller through them one at a time, in order.',
    input_schema: {
      type: 'object',
      properties: { category: { type: 'string', enum: CATEGORIES } },
      required: ['category'],
    },
  },
  {
    name: 'mark_step',
    description: 'Record the outcome of a playbook step after the caller confirms it (or says they cannot do it now).',
    input_schema: {
      type: 'object',
      properties: {
        step_number: { type: 'integer', minimum: 1, description: '1-based step number from the playbook.' },
        status: { type: 'string', enum: ['done', 'later', 'not_applicable'] },
      },
      required: ['step_number', 'status'],
    },
  },
  {
    name: 'check_scam_signals',
    description: 'Check a description of a call, message or offer against known Indian fraud patterns. Use it when the caller is unsure whether something is a scam.',
    input_schema: {
      type: 'object',
      properties: { description: { type: 'string', description: 'What the caller was told or asked to do, in their words.' } },
      required: ['description'],
    },
  },
  {
    name: 'switch_language',
    description: 'Switch speech recognition and the voice between English and Hindi. Use when the caller speaks Hindi, asks for Hindi, or presses 2.',
    input_schema: {
      type: 'object',
      properties: { language: { type: 'string', enum: ['en', 'hi'] } },
      required: ['language'],
    },
  },
  {
    name: 'send_case_sms',
    description: 'Text the caller their case number, the steps for their incident and the official helpline details. Ask the caller first.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'transfer_to_human',
    description: 'Hand the call to a human responder. Use when the caller asks for a person, is in distress you cannot calm, or reports a threat to safety. Say one short sentence before calling it.',
    input_schema: {
      type: 'object',
      properties: { reason: { type: 'string' } },
      required: ['reason'],
    },
  },
  {
    name: 'end_call',
    description: 'End the call after you have said goodbye.',
    input_schema: {
      type: 'object',
      properties: { outcome: { type: 'string', description: 'One line on how the call ended.' } },
      required: ['outcome'],
    },
  },
];

function validate(def, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'input must be an object';
  const { properties = {}, required = [] } = def.input_schema;
  for (const r of required) if (input[r] === undefined || input[r] === null || input[r] === '') return `missing ${r}`;
  for (const [k, v] of Object.entries(input)) {
    const p = properties[k];
    if (!p) return `unknown field ${k}`;
    if (p.type === 'string' && typeof v !== 'string') return `${k} must be a string`;
    if (p.type === 'number' && typeof v !== 'number') return `${k} must be a number`;
    if (p.type === 'integer' && !Number.isInteger(v)) return `${k} must be an integer`;
    if (p.enum && !p.enum.includes(v)) return `${k} must be one of ${p.enum.join(', ')}`;
    if (typeof v === 'string' && v.length > 600) return `${k} is too long`;
  }
  return null;
}

// Strip anything that looks like a secret before it is stored.
export function redact(s) {
  return String(s ?? '')
    .replace(/\b\d{12,19}\b/g, '[number removed]')
    .replace(/\b(otp|pin|cvv|code)\b(?:\s*(?:is|was|:|-))?\s*\d[\d\s-]{2,9}\d\b/gi, '$1 [removed]')
    .replace(/\b(password|passcode)\s*(?:is|was|:)\s*\S+/gi, '$1 [removed]');
}

function buildSms(c) {
  const pb = getPlaybook(c.category);
  const lines = [
    `GoldenHour case ${c.id}`,
    pb.title,
    ...pb.steps.map((s, i) => `${i + 1}. ${s.detail}`),
    `Official: call ${OFFICIAL.helpline} / ${OFFICIAL.portal}. Emergency ${OFFICIAL.emergency}.`,
    'We will never ask for your OTP, PIN or password.',
  ];
  return lines.join('\n');
}

/**
 * Runs one tool call. `ctx` is supplied by the call session:
 *   { store, caseId, caller, channel, setLanguage(lang), requestEnd({...}), sendSms(to, text) }
 * Returns { content: string, isError?: boolean }.
 */
export async function runTool(name, input, ctx) {
  const def = TOOL_DEFS.find((d) => d.name === name);
  if (!def) return { content: `Unknown tool ${name}`, isError: true };
  const problem = validate(def, input ?? {});
  if (problem) return { content: `Invalid input: ${problem}`, isError: true };
  const { store, caseId } = ctx;

  switch (name) {
    case 'record_incident': {
      const patch = {
        category: input.category,
        severity: input.severity,
        summary: redact(input.summary),
        amount_inr: input.amount_inr,
        transaction_ref: input.transaction_ref ? redact(input.transaction_ref) : undefined,
        bank_or_app: input.bank_or_app,
        incident_time: input.incident_time,
        caller_name: input.caller_name,
      };
      const prev = store.getCase(caseId);
      if (input.category && input.category !== prev.category) {
        patch.steps_json = JSON.stringify(getPlaybook(input.category).steps.map(() => 'pending'));
      }
      const c = store.updateCase(caseId, patch);
      store.addEvent(caseId, 'tool', `Case updated: ${c.category}${c.severity ? ' / ' + c.severity : ''}`);
      return { content: JSON.stringify({ ok: true, case_id: c.id, time_critical: getPlaybook(c.category).timeCritical }) };
    }
    case 'get_playbook': {
      const pb = getPlaybook(input.category);
      const c = store.getCase(caseId);
      if (!c.category) store.updateCase(caseId, { category: input.category });
      if (!c.steps.length || c.category !== input.category) {
        store.updateCase(caseId, { steps_json: JSON.stringify(pb.steps.map(() => 'pending')) });
      }
      store.addEvent(caseId, 'tool', `Playbook loaded: ${pb.title}`);
      return {
        content: JSON.stringify({
          title: pb.title,
          time_critical: pb.timeCritical,
          steps: pb.steps.map((s, i) => ({ step_number: i + 1, say: s.say })),
        }),
      };
    }
    case 'mark_step': {
      const c = store.getCase(caseId);
      const steps = c.steps.length ? c.steps : getPlaybook(c.category).steps.map(() => 'pending');
      if (input.step_number > steps.length) return { content: `There are only ${steps.length} steps`, isError: true };
      steps[input.step_number - 1] = input.status;
      store.updateCase(caseId, { steps_json: JSON.stringify(steps) });
      store.addEvent(caseId, 'tool', `Step ${input.step_number}: ${input.status}`);
      const next = steps.findIndex((s) => s === 'pending');
      return { content: JSON.stringify({ ok: true, next_pending_step: next === -1 ? null : next + 1 }) };
    }
    case 'check_scam_signals': {
      const r = checkScamSignals(input.description);
      store.updateCase(caseId, { scam_check: `${r.risk} (${r.signals.join('; ') || 'none'})` });
      store.addEvent(caseId, 'tool', `Scam check: ${r.risk}`);
      return { content: JSON.stringify(r) };
    }
    case 'switch_language': {
      ctx.setLanguage(input.language);
      store.updateCase(caseId, { language: input.language });
      store.addEvent(caseId, 'tool', `Language switched to ${input.language === 'hi' ? 'Hindi' : 'English'}`);
      return { content: JSON.stringify({ ok: true, now_speak_in: input.language === 'hi' ? 'Hindi (Devanagari script)' : 'English' }) };
    }
    case 'send_case_sms': {
      const c = store.getCase(caseId);
      if (!c.category) return { content: 'Record the incident first so the SMS has the right steps.', isError: true };
      if (c.sms_sent) return { content: JSON.stringify({ ok: true, note: 'Already sent on this call.' }) };
      const body = buildSms(c);
      try {
        const delivered = await ctx.sendSms(ctx.caller, body);
        store.updateCase(caseId, { sms_sent: 1 });
        store.addEvent(caseId, 'tool', delivered ? 'SMS summary sent' : `SMS summary (simulated):\n${body}`);
        return { content: JSON.stringify({ ok: true, case_id: c.id }) };
      } catch (err) {
        store.addEvent(caseId, 'system', `SMS failed: ${err.message}`);
        return { content: 'The text message could not be sent. Read the case number out instead.', isError: true };
      }
    }
    case 'transfer_to_human': {
      store.updateCase(caseId, { status: 'transferred', outcome: `Transferred: ${input.reason}` });
      store.addEvent(caseId, 'tool', `Transfer requested: ${input.reason}`);
      ctx.requestEnd({ reasonCode: 'live-agent-handoff', reason: input.reason, caseId });
      return { content: JSON.stringify({ ok: true, note: 'Transfer will start right after you finish speaking. Do not say anything else.' }) };
    }
    case 'end_call': {
      store.updateCase(caseId, { status: 'closed', outcome: input.outcome });
      store.addEvent(caseId, 'tool', `Call ended: ${input.outcome}`);
      ctx.requestEnd({ reasonCode: 'completed', reason: input.outcome, caseId });
      return { content: JSON.stringify({ ok: true }) };
    }
    default:
      return { content: `Unhandled tool ${name}`, isError: true };
  }
}
