// Responder console: live case list + transcript over SSE, a text simulator
// that speaks the Conversation Relay protocol, and the "call me" trigger.
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const CATEGORY_TITLES = {
  upi_bank_fraud: 'Money lost via UPI / bank',
  otp_or_pin_shared: 'OTP / PIN shared',
  digital_arrest: '"Digital arrest" scam call',
  remote_access_app: 'Screen-sharing app installed',
  phishing_click: 'Phishing link clicked',
  account_takeover: 'Account hacked',
  sextortion: 'Sextortion threat',
  lost_phone_sim: 'Lost phone / SIM',
  job_or_investment_scam: 'Job / investment scam',
  other: 'Other',
};
const STEP_LABEL = { pending: 'pending', done: 'done', later: 'later', not_applicable: 'n/a' };

const state = { cases: new Map(), selected: null, playbooks: {} };

function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}

/* ---------- case list ---------- */
function renderList() {
  const list = $('#case-list');
  list.replaceChildren();
  const cases = [...state.cases.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  $('#no-cases').hidden = cases.length > 0;
  for (const c of cases) {
    const li = el('li', c.id === state.selected ? 'sel' : '');
    const top = el('div', 'id');
    if (c.status === 'in_call') top.append(el('span', 'live-dot'));
    top.append(c.id);
    const meta = el('div', 'meta');
    meta.append(el('span', '', CATEGORY_TITLES[c.category] || 'Listening…'));
    meta.append(el('span', '', fmtTime(c.created_at)));
    li.append(top, meta);
    if (c.severity) { const b = el('span', `badge ${c.severity}`, c.severity); li.append(b); }
    li.onclick = () => select(c.id);
    list.append(li);
  }
}

function updateStats(stats) {
  $('#st-total').textContent = stats.total;
  $('#st-active').textContent = stats.active;
  $('#st-money').textContent = stats.moneyCases;
  $('#st-sms').textContent = stats.sms;
}

async function refreshStats() {
  const { stats } = await api('/api/cases');
  updateStats(stats);
}

/* ---------- case detail ---------- */
async function select(id) {
  state.selected = id;
  renderList();
  const { case: c, events } = await api(`/api/cases/${id}`);
  state.cases.set(c.id, c);
  renderDetail(c);
  const t = $('#d-transcript');
  t.replaceChildren();
  events.forEach(addEvent);
}

function renderDetail(c) {
  $('#empty-detail').hidden = true;
  $('#detail').hidden = false;
  $('#d-title').textContent = CATEGORY_TITLES[c.category] || 'Call in progress';
  $('#d-sub').textContent = `${c.id} · ${c.channel === 'sim' ? 'simulator' : 'phone ' + (c.caller || '')} · ${c.status.replace('_', ' ')}${c.outcome ? ' · ' + c.outcome : ''}`;
  const sev = $('#d-sev');
  sev.className = `badge ${c.severity || ''}`;
  sev.textContent = c.severity || 'triage';

  const facts = $('#d-facts');
  facts.replaceChildren();
  const add = (k, v) => {
    if (v === null || v === undefined || v === '') return;
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    facts.append(d);
  };
  add('Summary', c.summary);
  add('Amount', c.amount_inr ? `₹${Number(c.amount_inr).toLocaleString('en-IN')}` : '');
  add('Transaction ref', c.transaction_ref);
  add('Bank / app', c.bank_or_app);
  add('When', c.incident_time);
  add('Caller', c.caller_name);
  add('Language', c.language === 'hi' ? 'Hindi' : 'English');
  add('Scam check', c.scam_check);
  add('SMS summary', c.sms_sent ? 'sent' : '');

  const steps = $('#d-steps');
  steps.replaceChildren();
  const titles = state.playbooks[c.category] || [];
  (c.steps || []).forEach((s, i) => {
    const li = el('li', s);
    li.append(el('span', '', titles[i] || `Step ${i + 1}`), el('span', 'st', STEP_LABEL[s] || s));
    steps.append(li);
  });
  if (!(c.steps || []).length) steps.append(el('li', 'muted', 'Waiting for the agent to identify the incident.'));
}

function addEvent(e) {
  const t = $('#d-transcript');
  const m = el('div', `msg ${e.kind}`);
  m.append(el('span', 't', fmtTime(e.ts)));
  m.append(document.createTextNode(e.text));
  t.append(m);
  t.scrollTop = t.scrollHeight;
}

/* ---------- live updates ---------- */
function connectStream() {
  const es = new EventSource('/api/stream');
  es.addEventListener('case', (ev) => {
    const c = JSON.parse(ev.data);
    state.cases.set(c.id, c);
    renderList();
    if (c.id === state.selected) renderDetail(c);
    refreshStats().catch(() => {});
    if (!state.selected && c.status === 'in_call') select(c.id);
  });
  es.addEventListener('event', (ev) => {
    const e = JSON.parse(ev.data);
    if (e.case_id === state.selected) addEvent(e);
  });
}

/* ---------- simulator ---------- */
let ws = null;
let agentBubble = null;
let lastAgentText = '';
const simButtons = () => [$('#sim-input'), $('#sim-send'), $('#sim-mic'), $('#sim-interrupt'), $('#sim-stop'), ...document.querySelectorAll('[data-dtmf]')];

function simLine(kind, text) {
  const m = el('div', `msg ${kind}`, text);
  $('#sim-log').append(m);
  $('#sim-log').scrollTop = 1e9;
  return m;
}

function speak(text) {
  if (!$('#sim-tts').checked || !('speechSynthesis' in window) || !text.trim()) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = /[ऀ-ॿ]/.test(text) ? 'hi-IN' : 'en-IN';
  speechSynthesis.speak(u);
}

function startSim() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const q = $('#sim-demo').checked ? '?brain=demo' : '';
  ws = new WebSocket(`${proto}://${location.host}/sim${q}`);
  $('#sim-log').replaceChildren();
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'setup', sessionId: 'sim', callSid: `SIM${Date.now()}`, from: 'browser', to: 'goldenhour', direction: 'inbound' }));
    simButtons().forEach((b) => { b.disabled = false; });
    $('#sim-start').disabled = true;
    simLine('system', 'Connected. (Welcome greeting would play here.)');
    $('#sim-input').focus();
  };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'text') {
      if (!agentBubble) { agentBubble = simLine('agent', ''); lastAgentText = ''; }
      agentBubble.textContent += m.token;
      lastAgentText += m.token;
      $('#sim-log').scrollTop = 1e9;
      if (m.last) { speak(lastAgentText); agentBubble = null; }
    } else if (m.type === 'language') {
      simLine('system', `Voice switched to ${m.ttsLanguage}`);
    } else if (m.type === 'end') {
      const h = JSON.parse(m.handoffData || '{}');
      simLine('system', h.reasonCode === 'live-agent-handoff' ? 'Call handed to a human responder.' : 'Call ended by agent.');
      ws.close();
    }
  };
  ws.onclose = () => {
    simButtons().forEach((b) => { b.disabled = true; });
    $('#sim-start').disabled = false;
    agentBubble = null;
  };
}

function simSend(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

$('#sim-start').onclick = startSim;
$('#sim-stop').onclick = () => ws && ws.close();
$('#sim-form').onsubmit = (e) => {
  e.preventDefault();
  const v = $('#sim-input').value.trim();
  if (!v) return;
  if (agentBubble) {
    simSend({ type: 'interrupt', utteranceUntilInterrupt: agentBubble.textContent, durationUntilInterruptMs: 500 });
    agentBubble = null;
  }
  speechSynthesis?.cancel?.();
  simLine('caller', v);
  simSend({ type: 'prompt', voicePrompt: v, lang: 'en-IN', last: true });
  $('#sim-input').value = '';
};
document.querySelectorAll('[data-dtmf]').forEach((b) => {
  b.onclick = () => { simLine('caller', `[pressed ${b.dataset.dtmf}]`); simSend({ type: 'dtmf', digit: b.dataset.dtmf }); };
});
$('#sim-interrupt').onclick = () => {
  const heard = agentBubble ? agentBubble.textContent : '';
  simSend({ type: 'interrupt', utteranceUntilInterrupt: heard, durationUntilInterruptMs: 400 });
  speechSynthesis?.cancel?.();
  simLine('system', 'Interrupted');
  agentBubble = null;
};

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$('#sim-mic').onclick = () => {
  if (!SR) { simLine('system', 'Speech recognition is not available in this browser.'); return; }
  const r = new SR();
  r.lang = 'en-IN';
  r.onresult = (e) => { $('#sim-input').value = e.results[0][0].transcript; $('#sim-form').requestSubmit(); };
  r.start();
};

/* ---------- tabs + call me ---------- */
document.querySelectorAll('.tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $('#tab-sim').hidden = t.dataset.tab !== 'sim';
    $('#tab-callme').hidden = t.dataset.tab !== 'callme';
  };
});

$('#callme-form').onsubmit = async (e) => {
  e.preventDefault();
  const s = $('#cm-status');
  s.className = 'small';
  s.textContent = 'Placing call…';
  try {
    await api('/api/call-me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: $('#cm-to').value, code: $('#cm-code').value }),
    });
    s.className = 'small ok';
    s.textContent = 'Ringing your phone now. Pick up and tell GoldenHour what happened.';
  } catch (err) {
    s.className = 'small err';
    s.textContent = err.message;
  }
};

/* ---------- boot ---------- */
(async function boot() {
  const info = await api('/api/info');
  if (info.phoneNumber) { $('#dial').hidden = false; $('#dial-number').textContent = info.phoneNumber; }
  if (!info.callMeEnabled) { $('#callme-form').hidden = true; $('#cm-disabled').hidden = false; }
  if (!info.simEnabled) $('#tab-sim').replaceChildren(el('p', 'muted', 'The simulator is disabled on this server.'));
  if (info.provider === 'demo') $('#sim-demo').checked = true;
  state.playbooks = await api('/api/playbooks');
  const { cases, stats } = await api('/api/cases');
  cases.forEach((c) => state.cases.set(c.id, c));
  updateStats(stats);
  renderList();
  connectStream();
})();
