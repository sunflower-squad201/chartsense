/**
 * The one place that touches Sarvam's official Web SDK (@sarvam/voice-agents-sdk/browser).
 * It is imported lazily, on the first "Start talking", so guests who never use voice never download it.
 *
 * The SDK asks `${baseUrl}orgs/{org}/workspaces/{ws}/apps/{app}/url` for a signed WebSocket URL.
 * Our baseUrl is ChartSense's own route (docs/M2_CONTRACTS.md 4.1), which ignores the path and query
 * and uses the server's configuration, so the org/workspace/app values below are placeholders and
 * the API key is empty. The SDK does not validate them: they only appear in that URL path (the
 * interaction_start message it sends over the socket carries agent variables and language only).
 */
import type { VoiceFailure } from './events';
import { apiRoot } from '../learning/account';

export type DriverEvent =
  | { type: 'listening' } | { type: 'thinking' } | { type: 'speaking' }
  | { type: 'transcript'; role: 'learner' | 'sarita'; text: string }
  /** Sarita ended the conversation. */
  | { type: 'ended' }
  /** The connection was lost without either side ending it. */
  | { type: 'dropped' };

export interface DriverOptions {
  headers: Record<string, string>;
  /** Only when the learner picked a language by hand. Otherwise Sarita detects it. */
  initialLanguage?: string;
  agentVariables: { chartsense_lesson: string; chartsense_screen: 'home' | 'lesson' | 'market' };
  onEvent(event: DriverEvent): void;
}
export interface VoiceDriver { start(): Promise<void>; stop(): Promise<void>; mute(): void; unmute(): void }
export type DriverFactory = (options: DriverOptions) => Promise<VoiceDriver>;

/** A start failure the UI can explain. `auth` means the guest token was refused: refresh it once. */
export class VoiceStartError extends Error {
  constructor(readonly kind: VoiceFailure | 'auth', readonly retryAfter?: number) { super(kind); }
}

/** Maps SDK errors (RateLimitError, AuthenticationError, ServerError …) and our 4.1 error codes to one kind. */
export function classify(error: unknown): VoiceStartError {
  if (error instanceof VoiceStartError) return error;
  const e = (error ?? {}) as { name?: string; message?: string; statusCode?: number; retryAfter?: number; code?: string };
  const text = `${e.message ?? ''}`;
  if (e.name === 'RateLimitError' || e.statusCode === 429 || e.code === 'RATE_LIMIT_ERROR') return new VoiceStartError(text.includes('voice_limit_global') ? 'limit_global' : 'limit_identity', e.retryAfter);
  if (e.name === 'AuthenticationError' || e.statusCode === 401) return new VoiceStartError('auth');
  if (text.includes('voice_not_configured') || (e.statusCode === 503 && !text.includes('voice_provider_error'))) return new VoiceStartError('not_configured');
  return new VoiceStartError('provider');
}

/** The 11 language names the SDK's `initial_language_name` accepts (SarvamToolLanguageName). */
const SDK_LANGUAGE: Record<string, string> = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi', 'od-IN': 'Odia', 'pa-IN': 'Punjabi', 'ta-IN': 'Tamil', 'te-IN': 'Telugu',
};
export const sdkLanguageName = (code: string): string | undefined => SDK_LANGUAGE[code];

const CONNECT_TIMEOUT_S = 15;

export const sdkDriver: DriverFactory = async ({ headers, initialLanguage, agentVariables, onEvent }) => {
  const sdk = await import('@sarvam/voice-agents-sdk/browser');
  let stopping = false, endedByAgent = false, failed: (() => void) | null = null;
  const language = initialLanguage ? sdkLanguageName(initialLanguage) : undefined;
  const agent = new sdk.ConversationAgent({
    apiKey: '',
    baseUrl: `${apiRoot()}/api/sarita/voice/`,
    platform: 'browser',
    customHeaders: headers,
    audioInterface: new sdk.BrowserAudioInterface(),
    config: {
      org_id: 'server', workspace_id: 'server', app_id: 'server',
      user_identifier: 'chartsense-browser', user_identifier_type: 'custom',
      interaction_type: sdk.InteractionType.CALL, input_sample_rate: 16000, output_sample_rate: 16000,
      agent_variables: agentVariables,
      ...(language ? { initial_language_name: language as never } : {}),
    },
    stateCallback: (state) => {
      if (state === sdk.AgentState.LISTENING) onEvent({ type: 'listening' });
      else if (state === sdk.AgentState.SPEAKING) onEvent({ type: 'speaking' });
      else if (state === sdk.AgentState.ERROR) failed?.();
    },
    eventCallback: async (event) => {
      if (event.type === 'server.event.user_speech_end') onEvent({ type: 'thinking' });
    },
    transcriptCallback: async (msg) => {
      const text = typeof msg.content === 'string' ? msg.content.trim() : '';
      if (text) onEvent({ type: 'transcript', role: msg.role === 'user' ? 'learner' : 'sarita', text });
    },
    endCallback: async () => {
      if (stopping || endedByAgent) return;
      endedByAgent = true;
      onEvent({ type: 'ended' });
    },
  });
  return {
    async start() {
      try { await agent.start(); } catch (e) { throw classify(e); }
      const error = new Promise<false>((ok) => { failed = () => ok(false); });
      const connected = await Promise.race([agent.waitForConnect(CONNECT_TIMEOUT_S), error]);
      failed = null;
      if (!connected) { stopping = true; await agent.stop().catch(() => {}); throw new VoiceStartError('provider'); }
      void agent.waitForDisconnect().then(() => { if (!stopping && !endedByAgent) onEvent({ type: 'dropped' }); });
    },
    async stop() { stopping = true; await agent.stop().catch(() => {}); },
    mute: () => agent.mute(),
    unmute: () => agent.unmute(),
  };
};
