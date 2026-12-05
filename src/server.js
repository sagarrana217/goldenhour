// HTTP + WebSocket server.
//   POST /voice            TwiML that connects the call to Conversation Relay
//   POST /connect-action   where Twilio lands after the relay session ends
//   WS   /relay            Conversation Relay WebSocket (Twilio only, signed)
//   WS   /sim              text simulator using the same protocol (dashboard key)
//   GET  /                 responder dashboard, /api/* for its data
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { config, twilioConfigured } from './config.js';
import { Store, bus } from './store.js';
import { CallSession } from './session.js';
import { PLAYBOOKS } from './playbooks.js';
import { conversationRelayTwiml, validateSignature, wsUrl, xmlEscape, placeCall } from './twilio.js';

export function maskNumber(n) {
  const s = String(n || '');
  if (s.length < 7) return s ? '••••' : '';
  return s.slice(0, 3) + '•'.repeat(Math.max(0, s.length - 7)) + s.slice(-4);
}

function publicCase(c) {
  if (!c) return c;
  const { caller, ...rest } = c;
  return { ...rest, caller: maskNumber(caller) };
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function baseUrl(req) {
  if (config.publicUrl) return config.publicUrl;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

function parseCookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';')
    .map((p) => p.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const STATIC = { '/app.js': 'text/javascript', '/style.css': 'text/css', '/favicon.svg': 'image/svg+xml' };

export function createServer({ store = new Store(config.dbPath), provider, smsSender, caller = placeCall } = {}) {
  const callMe = { perNumber: new Map(), perIp: new Map(), day: '', count: 0 };

  function authorized(req, url) {
    if (!config.dashboardKey) return true;
    const key = req.headers['x-dashboard-key'] || parseCookies(req).gh_key || url.searchParams.get('key');
    return key === config.dashboardKey;
  }

  function twilioSigned(req, url, params) {
    if (!config.twilio.validateSignatures || !config.twilio.authToken) return true;
    const full = baseUrl(req) + url.pathname + url.search;
    return validateSignature(config.twilio.authToken, req.headers['x-twilio-signature'], full, params);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });

      if (req.method === 'POST' && url.pathname === '/voice') {
        const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
        if (!twilioSigned(req, url, params)) return send(res, 403, 'Forbidden', 'text/plain');
        const welcome = url.searchParams.get('outbound')
          ? `Hello, this is ${config.helplineName} calling you back, the cyber fraud first response line. I'm an AI assistant. For Hindi, press 2. What happened?`
          : `${config.helplineName}, cyber fraud first response. I'm an AI assistant and I'm here to help. For Hindi, press 2. Tell me what happened, and whether any money has left your account.`;
        return send(res, 200, conversationRelayTwiml({ base: baseUrl(req), welcome }), 'text/xml');
      }

      if (req.method === 'POST' && url.pathname === '/connect-action') {
        const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
        if (!twilioSigned(req, url, params)) return send(res, 403, 'Forbidden', 'text/plain');
        let handoff = {};
        try { handoff = JSON.parse(params.HandoffData || '{}'); } catch { /* ignore */ }
        let twiml;
        if (handoff.reasonCode === 'live-agent-handoff' && config.escalationNumber) {
          twiml = `<Response><Dial timeout="25" callerId="${xmlEscape(config.twilio.phoneNumber)}">${xmlEscape(config.escalationNumber)}</Dial>`
            + '<Say>Sorry, no one could pick up. Please call one nine three zero, the National Cyber Crime Helpline. Goodbye.</Say></Response>';
        } else if (handoff.reasonCode === 'live-agent-handoff') {
          twiml = '<Response><Say>Our responders are not available right now. Please call one nine three zero, the National Cyber Crime Helpline, for immediate help. Goodbye.</Say></Response>';
        } else if (!params.HandoffData && params.CallStatus === 'in-progress') {
          twiml = '<Response><Say>Sorry, we had a technical problem. If money has left your account, call one nine three zero now. Goodbye.</Say></Response>';
        } else {
          twiml = '<Response><Hangup/></Response>';
        }
        return send(res, 200, '<?xml version="1.0" encoding="UTF-8"?>' + twiml, 'text/xml');
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        if (config.dashboardKey && url.searchParams.get('key') === config.dashboardKey) {
          res.writeHead(302, {
            'Set-Cookie': `gh_key=${encodeURIComponent(config.dashboardKey)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${baseUrl(req).startsWith('https') ? '; Secure' : ''}`,
            Location: '/',
          });
          return res.end();
        }
        if (!authorized(req, url)) {
          return send(res, 401, '<!doctype html><title>GoldenHour</title><body style="font-family:sans-serif;padding:3rem"><h1>GoldenHour responder console</h1><p>Open this page with the access link from the testing instructions.</p>', 'text/html');
        }
        const html = await readFile(path.join(config.root, 'public', 'index.html'));
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        });
        return res.end(html);
      }

      if (req.method === 'GET' && STATIC[url.pathname]) {
        const file = await readFile(path.join(config.root, 'public', url.pathname.slice(1)));
        res.writeHead(200, { 'Content-Type': STATIC[url.pathname], 'X-Content-Type-Options': 'nosniff' });
        return res.end(file);
      }

      if (url.pathname.startsWith('/api/')) {
        if (!authorized(req, url)) return send(res, 401, { error: 'unauthorized' });

        if (req.method === 'GET' && url.pathname === '/api/info') {
          return send(res, 200, {
            helpline: config.helplineName,
            phoneNumber: config.twilio.phoneNumber || null,
            provider: provider || config.llmProvider,
            simEnabled: config.simEnabled,
            callMeEnabled: Boolean(twilioConfigured() && config.twilio.phoneNumber && config.callMeCode),
          });
        }
        if (req.method === 'GET' && url.pathname === '/api/playbooks') {
          return send(res, 200, Object.fromEntries(Object.entries(PLAYBOOKS).map(([k, v]) => [k, v.steps.map((s) => s.detail)])));
        }
        if (req.method === 'GET' && url.pathname === '/api/cases') {
          return send(res, 200, { cases: store.listCases(100).map(publicCase), stats: store.stats() });
        }
        const m = url.pathname.match(/^\/api\/cases\/(GH-[0-9]{6}-[0-9A-F]{4})$/);
        if (req.method === 'GET' && m) {
          const c = store.getCase(m[1]);
          if (!c) return send(res, 404, { error: 'not found' });
          return send(res, 200, { case: publicCase(c), events: store.events(c.id) });
        }
        if (req.method === 'GET' && url.pathname === '/api/stream') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write('retry: 2000\n\n');
          const onCase = (c) => res.write(`event: case\ndata: ${JSON.stringify(publicCase(c))}\n\n`);
          const onEvent = (e) => res.write(`event: event\ndata: ${JSON.stringify(e)}\n\n`);
          const ping = setInterval(() => res.write(': ping\n\n'), 20000);
          bus.on('case', onCase);
          bus.on('event', onEvent);
          req.on('close', () => { clearInterval(ping); bus.off('case', onCase); bus.off('event', onEvent); });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/call-me') {
          return handleCallMe(req, res);
        }
        return send(res, 404, { error: 'not found' });
      }

      return send(res, 404, 'Not found', 'text/plain');
    } catch (err) {
      console.error('[http]', err);
      if (!res.headersSent) send(res, 500, { error: 'server error' });
    }
  });

  async function handleCallMe(req, res) {
    if (!(twilioConfigured() && config.twilio.phoneNumber && config.callMeCode)) {
      return send(res, 400, { error: 'Outbound calling is not configured on this server.' });
    }
    let body;
    try { body = JSON.parse(await readBody(req, 2048)); } catch { return send(res, 400, { error: 'bad request' }); }
    const to = String(body.to || '').replace(/[\s-]/g, '');
    if (String(body.code || '') !== config.callMeCode) return send(res, 403, { error: 'Wrong access code.' });
    if (!/^\+\d{8,15}$/.test(to)) return send(res, 400, { error: 'Use international format, e.g. +919876543210.' });
    if (!config.callMeAllowedPrefixes.some((p) => to.startsWith(p))) return send(res, 400, { error: 'That country code is not enabled for test calls.' });

    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    if (callMe.day !== today) { callMe.day = today; callMe.count = 0; }
    if (callMe.count >= config.callMeDailyLimit) return send(res, 429, { error: 'Daily test-call limit reached. Please dial the number instead.' });
    if (now - (callMe.perNumber.get(to) || 0) < 120000) return send(res, 429, { error: 'Please wait two minutes before calling this number again.' });
    const ip = req.socket.remoteAddress;
    const ipHits = (callMe.perIp.get(ip) || []).filter((t) => now - t < 3600000);
    if (ipHits.length >= 5) return send(res, 429, { error: 'Too many requests from this address.' });

    callMe.perNumber.set(to, now);
    callMe.perIp.set(ip, [...ipHits, now]);
    callMe.count += 1;
    try {
      const call = await caller(to, baseUrl(req));
      return send(res, 200, { ok: true, sid: call.sid });
    } catch (err) {
      return send(res, 502, { error: err.message });
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://local');
    let channel = null;
    let sessionProvider = provider;
    if (url.pathname === '/relay') {
      if (config.twilio.validateSignatures && config.twilio.authToken) {
        const expectedUrl = wsUrl(baseUrl(req)) + url.search;
        if (!validateSignature(config.twilio.authToken, req.headers['x-twilio-signature'], expectedUrl, {})) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          return socket.destroy();
        }
      }
      channel = 'phone';
    } else if (url.pathname === '/sim' && config.simEnabled && authorized(req, url)) {
      channel = 'sim';
      if (url.searchParams.get('brain') === 'demo') sessionProvider = 'demo';
    }
    if (!channel) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const session = new CallSession({ ws, store, channel, provider: sessionProvider, smsSender });
      ws.on('message', (data) => session.handle(data.toString()));
      ws.on('close', () => session.onClose());
      ws.on('error', () => session.onClose());
    });
  });

  return { server, store, wss };
}
