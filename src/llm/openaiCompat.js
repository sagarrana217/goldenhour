// Any OpenAI-compatible chat endpoint with tool calling (Ollama, vLLM, LM
// Studio, OpenAI itself). Handy for running the whole line on a local model.
import { config } from '../config.js';

export class OpenAICompatConversation {
  constructor({ system, tools }) {
    this.messages = [{ role: 'system', content: system }];
    this.tools = tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));
  }

  addUser(text) {
    const last = this.messages.at(-1);
    if (last.role === 'user') last.content += `\n${text}`;
    else this.messages.push({ role: 'user', content: text });
  }

  addAssistantText(text) {
    if (text) this.messages.push({ role: 'assistant', content: text });
  }

  addToolResults(results) {
    for (const r of results) {
      this.messages.push({ role: 'tool', tool_call_id: r.id, content: r.isError ? `ERROR: ${r.content}` : r.content });
    }
  }

  async run({ signal, onText }) {
    const res = await fetch(`${config.openaiBaseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.openaiApiKey}` },
      body: JSON.stringify({ model: config.openaiModel, messages: this.messages, tools: this.tools, stream: true }),
    });
    if (!res.ok) throw new Error(`LLM request failed: ${res.status} ${await res.text()}`);

    let text = '';
    const calls = [];
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        let json;
        try { json = JSON.parse(data); } catch { continue; }
        const delta = json.choices?.[0]?.delta || {};
        if (delta.content) { text += delta.content; onText(delta.content); }
        for (const tc of delta.tool_calls || []) {
          const i = tc.index ?? calls.length;
          calls[i] ||= { id: tc.id || `call_${i}_${Date.now()}`, name: '', args: '' };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].name += tc.function.name;
          if (tc.function?.arguments) calls[i].args += tc.function.arguments;
        }
      }
    }

    const toolCalls = calls.filter(Boolean).map((c) => {
      let input = {};
      try { input = c.args ? JSON.parse(c.args) : {}; } catch { input = null; }
      return { id: c.id, name: c.name, input };
    });
    this.messages.push({
      role: 'assistant',
      content: text || null,
      ...(toolCalls.length ? {
        tool_calls: toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })),
      } : {}),
    });
    return { toolCalls, stopReason: toolCalls.length ? 'tool_use' : 'end_turn' };
  }
}
