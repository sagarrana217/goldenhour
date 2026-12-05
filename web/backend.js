// Static web demo: runs the real CallSession, tools, playbooks and demo brain
// inside the browser, and answers the dashboard's /api, SSE and /sim WebSocket
// calls locally. No server, no AI model, no phone: real calls need the Node
// server with Twilio Conversation Relay and Claude.
import { Store, bus } from './lib/store.js';
import { CallSession } from './lib/session.js';
import { PLAYBOOKS } from './lib/playbooks.js';

const store = new Store();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const realFetch = window.fetch.bind(window);

window.fetch = async (input, opts) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return realFetch(input, opts);
  const p = url.pathname;
  if (p === '/api/info') return json({ helpline: 'GoldenHour', phoneNumber: null, provider: 'demo', simEnabled: true, callMeEnabled: false });
  if (p === '/api/playbooks') return json(Object.fromEntries(Object.entries(PLAYBOOKS).map(([k, v]) => [k, v.steps.map((s) => s.detail)])));
  if (p === '/api/cases') return json({ cases: store.listCases(100), stats: store.stats() });
  const m = p.match(/^\/api\/cases\/(GH-[0-9]{6}-[0-9A-F]{4})$/);
  if (m) {
    const c = store.getCase(m[1]);
    return c ? json({ case: c, events: store.events(c.id) }) : json({ error: 'not found' }, 404);
  }
  if (p === '/api/call-me') return json({ error: 'Outbound calls need the hosted server with Twilio.' }, 400);
  return json({ error: 'not found' }, 404);
};

class LocalEventSource {
  constructor() {
    this.listeners = {};
    this.onCase = (c) => this.dispatch('case', c);
    this.onEvent = (e) => this.dispatch('event', e);
    bus.on('case', this.onCase);
    bus.on('event', this.onEvent);
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, data) {
    const ev = { data: JSON.stringify(data) };
    setTimeout(() => (this.listeners[type] || []).forEach((fn) => fn(ev)), 0);
  }
  close() { bus.off('case', this.onCase); bus.off('event', this.onEvent); }
}
window.EventSource = LocalEventSource;

class LocalSimSocket {
  constructor() {
    this.readyState = 0;
    const server = {
      readyState: 1,
      send: (raw) => setTimeout(() => { if (this.readyState === 1) this.onmessage?.({ data: raw }); }, 0),
    };
    this.server = server;
    this.session = new CallSession({ ws: server, store, channel: 'sim', provider: 'demo', logger: console });
    setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 50);
  }
  send(raw) {
    if (this.readyState === 1) this.session.handle(raw);
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.server.readyState = 3;
    this.session.onClose();
    setTimeout(() => this.onclose?.({ code: 1000 }), 0);
  }
}
LocalSimSocket.OPEN = 1;
window.WebSocket = LocalSimSocket;
