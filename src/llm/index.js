import { config } from '../config.js';
import { AnthropicConversation } from './anthropic.js';
import { OpenAICompatConversation } from './openaiCompat.js';
import { DemoConversation } from './demo.js';

export function createConversation({ system, tools, provider = config.llmProvider }) {
  switch (provider) {
    case 'anthropic': return new AnthropicConversation({ system, tools });
    case 'openai-compat': return new OpenAICompatConversation({ system, tools });
    case 'demo': return new DemoConversation({ system, tools });
    default: throw new Error(`Unknown LLM_PROVIDER "${provider}"`);
  }
}
