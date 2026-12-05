// Browser stand-in for src/llm/index.js: the static demo only has the offline demo brain.
import { DemoConversation } from './demo.js';

export function createConversation({ system, tools }) {
  return new DemoConversation({ system, tools });
}
