// Browser stand-in for src/config.js used by the static web demo.
export const config = {
  helplineName: 'GoldenHour',
  llmProvider: 'demo',
  twilio: { phoneNumber: '' },
  voice: { en: { code: 'en-IN' }, hi: { code: 'hi-IN' } },
  simEnabled: true,
  silenceNudgeMs: 20000,
};

export function twilioConfigured() {
  return false;
}
