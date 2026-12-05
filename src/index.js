// Entry point: start the server.
import { config, twilioConfigured } from './config.js';
import { createServer } from './server.js';

const { server } = createServer();
server.listen(config.port, () => {
  console.log(`GoldenHour listening on http://localhost:${config.port}`);
  console.log(`  LLM provider: ${config.llmProvider}${config.llmProvider === 'anthropic' ? ` (${config.anthropicModel})` : ''}`);
  console.log(`  Public URL:   ${config.publicUrl || '(not set - using request host)'}`);
  console.log(`  Twilio:       ${twilioConfigured() ? 'configured' : 'not configured (simulator only)'}`);
  if (config.dashboardKey) console.log(`  Dashboard:    http://localhost:${config.port}/?key=<DASHBOARD_KEY>`);
});
