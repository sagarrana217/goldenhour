// Claude via the official Anthropic SDK. Streams text straight to the caller
// and returns any tool calls for the session to run.
//
// History is append-only: assistant turns are stored exactly as the API
// returned them (thinking blocks included), and interruptions are recorded as
// new messages instead of editing old ones.
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

function supportsFallbacks(model) {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

export class AnthropicConversation {
  constructor({ system, tools, client }) {
    this.client = client || new Anthropic();
    this.model = config.anthropicModel;
    this.system = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
    this.tools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.input_schema,
      eager_input_streaming: true,
    }));
    this.messages = [];
  }

  #lastIsUser() {
    const last = this.messages.at(-1);
    return last && last.role === 'user';
  }

  addUser(text) {
    if (this.#lastIsUser()) {
      const last = this.messages.at(-1);
      if (typeof last.content === 'string') last.content = [{ type: 'text', text: last.content }];
      last.content.push({ type: 'text', text });
    } else {
      this.messages.push({ role: 'user', content: text });
    }
  }

  addAssistantText(text) {
    if (!text) return;
    this.messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
  }

  addToolResults(results) {
    // All results for one assistant turn go in a single user message.
    this.messages.push({
      role: 'user',
      content: results.map((r) => ({
        type: 'tool_result',
        tool_use_id: r.id,
        content: r.content,
        ...(r.isError ? { is_error: true } : {}),
      })),
    });
  }

  async run({ signal, onText }) {
    const params = {
      model: this.model,
      max_tokens: 16000,
      system: this.system,
      tools: this.tools,
      messages: this.messages,
      output_config: { effort: config.anthropicEffort },
    };
    if (supportsFallbacks(this.model) && process.env.ANTHROPIC_FALLBACKS !== 'off') {
      params.betas = [FALLBACK_BETA];
      params.fallbacks = 'default';
    }
    const stream = this.client.beta.messages.stream(params, { signal });
    stream.on('text', (delta) => onText(delta));
    const message = await stream.finalMessage();

    if (message.stop_reason === 'refusal') {
      // Never run tools from a refused turn; keep the conversation valid.
      this.addAssistantText('(declined)');
      return { toolCalls: [], stopReason: 'refusal' };
    }
    this.messages.push({ role: 'assistant', content: message.content });
    const toolCalls = message.content
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, input: b.input }));
    if (message.stop_reason === 'max_tokens' && toolCalls.length) {
      // Truncated tool input: answer each call with an error instead of running it.
      this.addToolResults(toolCalls.map((t) => ({ id: t.id, content: 'Tool input was cut off. Try again with a shorter input.', isError: true })));
      return { toolCalls: [], stopReason: 'max_tokens', retry: true };
    }
    return { toolCalls, stopReason: message.stop_reason };
  }
}
