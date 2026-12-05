#!/usr/bin/env node
// Builds dist-web/: a static copy of the responder dashboard that runs the real
// call logic (CallSession, tools, playbooks, scam checks) with the offline demo
// brain entirely in the browser. Upload the folder to any static web host.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-web');
const lib = path.join(out, 'lib');
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(lib, 'llm'), { recursive: true });

const copy = (from, to) => cpSync(path.join(root, from), path.join(out, to));
// Real code, unchanged.
for (const f of ['session.js', 'tools.js', 'playbooks.js', 'scamSignals.js', 'prompt.js']) copy(`src/${f}`, `lib/${f}`);
copy('src/llm/demo.js', 'lib/llm/demo.js');
// Browser stand-ins for the Node-only modules.
copy('web/shims/config.js', 'lib/config.js');
copy('web/shims/store.js', 'lib/store.js');
copy('web/shims/twilio.js', 'lib/twilio.js');
copy('web/shims/llm-index.js', 'lib/llm/index.js');
copy('web/backend.js', 'backend.js');
copy('public/app.js', 'app.js');
copy('public/style.css', 'style.css');
copy('public/favicon.svg', 'favicon.svg');

const banner = `<div class="webdemo-banner">Browser demo: the real call logic runs in your browser with an offline rule-based brain, so there is no phone or AI model here. Live calls use Twilio Conversation Relay and Claude. <a href="https://github.com/sagarrana217/goldenhour">Code on GitHub</a></div>`;
let html = readFileSync(path.join(root, 'public/index.html'), 'utf8')
  .replaceAll('href="/', 'href="./')
  .replaceAll('src="/', 'src="./')
  .replace('<body>', `<body>\n  ${banner}`)
  .replace('<script src="./app.js" type="module"></script>', '<script src="./backend.js" type="module"></script>\n  <script src="./app.js" type="module"></script>')
  .replace('<label class="check"><input type="checkbox" id="sim-demo"> Offline demo brain (no LLM)</label>',
    '<label class="check" hidden><input type="checkbox" id="sim-demo" checked> Offline demo brain (no LLM)</label>');
if (!html.includes('backend.js')) throw new Error('index.html layout changed: could not add backend.js');
writeFileSync(path.join(out, 'index.html'), html);

const css = readFileSync(path.join(out, 'style.css'), 'utf8') +
  '\n.webdemo-banner{background:#f5b72b;color:#0f1f3d;padding:8px 16px;font-size:14px;text-align:center}\n.webdemo-banner a{color:#0f1f3d;font-weight:600}\n';
writeFileSync(path.join(out, 'style.css'), css);

console.log(`Built ${path.relative(root, out)}/`);
