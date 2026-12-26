/**
 * Languages Sarita's voice can be started in: the 11 configured on the live agent (confirmed with
 * Sarvam, 2026-12-26), which are also the SDK's `initial_language_name` values (SarvamToolLanguageName,
 * @sarvam/voice-agents-sdk 0.0.42). Sarita switches language automatically during a call.
 * Text lessons cover all 23 languages; voice does not.
 */
export const VOICE_LANGUAGE_NAMES: Record<string, string> = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi', 'od-IN': 'Odia', 'pa-IN': 'Punjabi', 'ta-IN': 'Tamil', 'te-IN': 'Telugu',
};
export const sdkLanguageName = (code: string): string | undefined => VOICE_LANGUAGE_NAMES[code];
export const VOICE_LANGUAGE_NOTICE = 'Voice conversations are available in 11 languages; Sarita may answer in English or Hindi. Text lessons stay in your language.';
