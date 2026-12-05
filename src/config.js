// Central configuration. Everything comes from environment variables so the
// same code runs locally (with a tunnel), in Docker, or on any Node host.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (existsSync(envFile) && !process.env.GOLDENHOUR_SKIP_DOTENV) {
  process.loadEnvFile(envFile);
}

const env = (k, d = '') => (process.env[k] ?? d).trim();
const bool = (k, d) => {
  const v = env(k, d ? 'true' : 'false').toLowerCase();
  return v === 'true' || v === '1' || v === 'yes';
};

export const config = {
  root,
  port: Number(env('PORT', '8080')),
  // Public https base URL Twilio can reach, e.g. https://abc.ngrok.app
  publicUrl: env('PUBLIC_URL').replace(/\/+$/, ''),
  dbPath: env('DB_PATH', path.join(root, 'data', 'goldenhour.db')),

  // LLM
  llmProvider: env('LLM_PROVIDER', 'anthropic'), // anthropic | openai-compat | demo
  anthropicModel: env('ANTHROPIC_MODEL', 'claude-opus-5-5'),
  anthropicEffort: env('ANTHROPIC_EFFORT', 'low'),
  openaiBaseUrl: env('OPENAI_BASE_URL', 'http://localhost:11434/v1'),
  openaiApiKey: env('OPENAI_API_KEY', 'ollama'),
  openaiModel: env('OPENAI_MODEL', 'llama3.1'),

  // Twilio
  twilio: {
    accountSid: env('TWILIO_ACCOUNT_SID'),
    authToken: env('TWILIO_AUTH_TOKEN'),
    apiKeySid: env('TWILIO_API_KEY_SID'),
    apiKeySecret: env('TWILIO_API_KEY_SECRET'),
    phoneNumber: env('TWILIO_PHONE_NUMBER'),
    validateSignatures: bool('VALIDATE_TWILIO_SIGNATURE', true),
  },
  escalationNumber: env('ESCALATION_NUMBER'),
  helplineName: env('HELPLINE_NAME', 'GoldenHour'),

  // Voice settings (Conversation Relay)
  voice: {
    en: {
      code: env('EN_LANG_CODE', 'en-IN'),
      ttsProvider: env('EN_TTS_PROVIDER', 'Google'),
      voice: env('EN_TTS_VOICE', 'en-IN-Chirp3-HD-Aoede'),
      transcriptionProvider: env('EN_STT_PROVIDER', 'Deepgram'),
      speechModel: env('EN_STT_MODEL', 'nova-3-general'),
    },
    hi: {
      code: env('HI_LANG_CODE', 'hi-IN'),
      ttsProvider: env('HI_TTS_PROVIDER', 'Google'),
      voice: env('HI_TTS_VOICE', 'hi-IN-Chirp3-HD-Aoede'),
      transcriptionProvider: env('HI_STT_PROVIDER', 'Deepgram'),
      speechModel: env('HI_STT_MODEL', 'nova-2-general'),
    },
  },

  // Dashboard / judge access
  dashboardKey: env('DASHBOARD_KEY'),
  callMeCode: env('CALL_ME_CODE'),
  callMeAllowedPrefixes: env('CALL_ME_ALLOWED_PREFIXES', '+91,+1,+44')
    .split(',').map((s) => s.trim()).filter(Boolean),
  callMeDailyLimit: Number(env('CALL_ME_DAILY_LIMIT', '40')),
  simEnabled: bool('SIM_ENABLED', true),

  silenceNudgeMs: Number(env('SILENCE_NUDGE_MS', '15000')),
};

export function twilioConfigured() {
  const t = config.twilio;
  return Boolean(t.accountSid && (t.authToken || (t.apiKeySid && t.apiKeySecret)));
}
