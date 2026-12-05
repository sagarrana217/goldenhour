#!/usr/bin/env node
// Terminal simulator for the Conversation Relay WebSocket. Pretends to be
// Twilio: sends setup, then each line you type as a caller prompt.
//
//   node scripts/sim.js            interactive, uses the server's LLM
//   node scripts/sim.js --demo     use the offline demo brain
//   echo "..." | node scripts/sim.js --demo     scripted (waits for each reply)
//
// Commands: /1 /2 /3 /0 send a key press, /i interrupts, /q hangs up.
import WebSocket from 'ws';
import readline from 'node:readline';
import '../src/config.js';

const args = process.argv.slice(2);
const demo = args.includes('--demo');
const urlArg = args.find((a) => a.startsWith('--url='));
const base = urlArg ? urlArg.slice(6) : `ws://localhost:${process.env.PORT || 8080}`;
const key = process.env.DASHBOARD_KEY ? `key=${encodeURIComponent(process.env.DASHBOARD_KEY)}` : '';
const query = [demo ? 'brain=demo' : '', key].filter(Boolean).join('&');
const ws = new WebSocket(`${base}/sim${query ? '?' + query : ''}`);

const interactive = process.stdin.isTTY;
const queue = [];
let waiting = false;
let speaking = '';

function sendLine(line) {
  const t = line.trim();
  if (!t) return;
  if (t === '/q') { ws.close(); return; }
  if (t === '/i') { ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: speaking, durationUntilInterruptMs: 300 })); return; }
  const k = t.match(/^\/([0-9*#])$/);
  if (k) {
    console.log(`\x1b[36mcaller> [pressed ${k[1]}]\x1b[0m`);
    ws.send(JSON.stringify({ type: 'dtmf', digit: k[1] }));
  } else {
    console.log(`\x1b[36mcaller> ${t}\x1b[0m`);
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: t, lang: 'en-IN', last: true }));
  }
  waiting = true;
}

function next() {
  if (!interactive && !waiting && queue.length) sendLine(queue.shift());
}

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'setup', sessionId: 'cli', callSid: `CLI${Date.now()}`, from: 'terminal', to: 'goldenhour', direction: 'inbound' }));
  console.log('Connected. Type what the caller says.');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (l) => (interactive ? sendLine(l) : (queue.push(l), next())));
});

ws.on('message', (data) => {
  const m = JSON.parse(data.toString());
  if (m.type === 'text') {
    if (!speaking) process.stdout.write('\x1b[33magent> ');
    process.stdout.write(m.token);
    speaking += m.token;
    if (m.last) {
      process.stdout.write('\x1b[0m\n');
      speaking = '';
      waiting = false;
      setTimeout(next, 50);
    }
  } else if (m.type === 'language') {
    console.log(`\x1b[90m[voice -> ${m.ttsLanguage}]\x1b[0m`);
  } else if (m.type === 'end') {
    console.log(`\x1b[90m[end ${m.handoffData}]\x1b[0m`);
    ws.close();
  }
});

ws.on('close', () => process.exit(0));
ws.on('error', (e) => { console.error('Connection failed:', e.message); process.exit(1); });
