/**
 * Languages Sarita's voice can be started in. Sarvam Voice Agents list 12 voice languages; the SDK's
 * `initial_language_name` type (SarvamToolLanguageName, @sarvam/voice-agents-sdk 0.0.42) names these 11.
 * Assamese, the 12th, is not in the SDK's types, so it is never sent: Sarita detects it instead.
 * Text lessons cover all 23 languages; voice does not.
 */
export const VOICE_LANGUAGE_NAMES: Record<string, string> = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi', 'od-IN': 'Odia', 'pa-IN': 'Punjabi', 'ta-IN': 'Tamil', 'te-IN': 'Telugu',
};
export const sdkLanguageName = (code: string): string | undefined => VOICE_LANGUAGE_NAMES[code];
export const VOICE_LANGUAGE_NOTICE = 'Voice conversations are available in 12 languages; Sarita may answer in English or Hindi. Text lessons stay in your language.';
