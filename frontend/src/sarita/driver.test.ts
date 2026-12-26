import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the official SDK: records how ChartSense constructs it and lets the test fire callbacks.
const sdk = vi.hoisted(() => {
  const instances: { options: Record<string, any>; connect: boolean; disconnect: () => void; stop: () => Promise<void> }[] = [];
  class ConversationAgent {
    record: (typeof instances)[number];
    private gone!: () => void;
    private disconnected = new Promise<void>((ok) => { this.gone = ok; });
    constructor(options: Record<string, any>) {
      this.record = { options, connect: true, disconnect: () => this.gone(), stop: vi.fn(async () => {}) };
      instances.push(this.record);
    }
    async start() { if (this.record.options.customHeaders?.fail) throw Object.assign(new Error('Rate limit exceeded. {"code":"voice_limit_identity"}'), { name: 'RateLimitError', retryAfter: 60 }); }
    async waitForConnect() { return this.record.connect; }
    waitForDisconnect() { return this.disconnected; }
    async stop() { await this.record.stop(); }
    mute() {} unmute() {}
  }
  class BrowserAudioInterface {}
  return { instances, module: { ConversationAgent, BrowserAudioInterface, InteractionType: { CALL: 'call', CHAT: 'chat' }, AgentState: { IDLE: 'idle', CONNECTING: 'connecting', CONNECTED: 'connected', LISTENING: 'listening', SPEAKING: 'speaking', ERROR: 'error' } } };
});
vi.mock('@sarvam/voice-agents-sdk/browser', () => sdk.module);

import { classify, sdkDriver, sdkLanguageName } from './driver';

const vars = { chartsense_lesson: 'waiting', chartsense_screen: 'lesson' as const };
beforeEach(() => { sdk.instances.length = 0; });

describe('the official SDK, as ChartSense configures it', () => {
  it('uses the same-origin session route, an empty key and identity headers only', async () => {
    const onEvent = vi.fn();
    const d = await sdkDriver({ headers: { 'X-ChartSense-Guest': 'g', Authorization: 'Bearer t' }, agentVariables: vars, onEvent });
    await d.start();
    const { options } = sdk.instances[0];
    expect(options.apiKey).toBe('');
    expect(options.baseUrl).toBe('/api/sarita/voice/');
    expect(options.customHeaders).toEqual({ 'X-ChartSense-Guest': 'g', Authorization: 'Bearer t' });
    expect(options.config).toMatchObject({ interaction_type: 'call', input_sample_rate: 16000, output_sample_rate: 16000, agent_variables: vars });
    expect(options.config).not.toHaveProperty('initial_language_name');
    expect(options.config).toMatchObject({ user_identifier: 'chartsense-web', user_identifier_type: 'custom' });
    expect(options.config).not.toHaveProperty('initial_bot_message');
    expect(options.config).not.toHaveProperty('initial_state_name');
    expect(options.audioInterface).toBeInstanceOf(sdk.module.BrowserAudioInterface);
  });

  it('passes a hand-picked language by the name the SDK accepts, and omits languages it does not list', async () => {
    await sdkDriver({ headers: {}, agentVariables: vars, initialLanguage: 'hi-IN', onEvent: vi.fn() });
    await sdkDriver({ headers: {}, agentVariables: vars, initialLanguage: 'ur-IN', onEvent: vi.fn() });
    await sdkDriver({ headers: {}, agentVariables: vars, initialLanguage: 'as-IN', onEvent: vi.fn() });
    expect(sdk.instances[0].options.config.initial_language_name).toBe('Hindi');
    expect(sdk.instances[1].options.config).not.toHaveProperty('initial_language_name');
    expect(sdk.instances[2].options.config).not.toHaveProperty('initial_language_name');
    expect(sdkLanguageName('od-IN')).toBe('Odia');
  });

  it('turns SDK callbacks into panel events', async () => {
    const onEvent = vi.fn();
    const d = await sdkDriver({ headers: {}, agentVariables: vars, onEvent });
    await d.start();
    const { options } = sdk.instances[0];
    options.stateCallback('speaking', 'listening');
    await options.eventCallback({ type: 'server.event.user_speech_end' });
    await options.transcriptCallback({ type: 'server.event.transcription', role: 'user', content: ' Hello ' });
    await options.transcriptCallback({ type: 'server.event.transcription', role: 'bot', content: 'Namaste' });
    await options.endCallback();
    expect(onEvent.mock.calls.map((c) => c[0])).toEqual([
      { type: 'speaking' }, { type: 'thinking' },
      { type: 'transcript', role: 'learner', text: 'Hello' }, { type: 'transcript', role: 'sarita', text: 'Namaste' },
      { type: 'ended' },
    ]);
  });

  it('reports a dropped socket, but not one the learner closed', async () => {
    const onEvent = vi.fn();
    const d = await sdkDriver({ headers: {}, agentVariables: vars, onEvent });
    await d.start();
    sdk.instances[0].disconnect();
    await new Promise((ok) => setTimeout(ok));
    expect(onEvent).toHaveBeenCalledWith({ type: 'dropped' });

    const quiet = vi.fn();
    const d2 = await sdkDriver({ headers: {}, agentVariables: vars, onEvent: quiet });
    await d2.start();
    await d2.stop();
    await sdk.instances[1].options.endCallback();
    sdk.instances[1].disconnect();
    await new Promise((ok) => setTimeout(ok));
    expect(quiet).not.toHaveBeenCalled();
  });

  it('fails a start that never connects, and classifies limit errors', async () => {
    const d = await sdkDriver({ headers: {}, agentVariables: vars, onEvent: vi.fn() });
    sdk.instances[0].connect = false;
    await expect(d.start()).rejects.toMatchObject({ kind: 'provider' });
    expect(vi.mocked(sdk.instances[0].stop)).toHaveBeenCalled();
    const limited = await sdkDriver({ headers: { fail: '1' }, agentVariables: vars, onEvent: vi.fn() });
    await expect(limited.start()).rejects.toMatchObject({ kind: 'limit_identity', retryAfter: 60 });
  });

  it('classifies 4.1 error codes', () => {
    expect(classify(Object.assign(new Error('Server error: {"code":"voice_provider_error"}'), { statusCode: 502 })).kind).toBe('provider');
    expect(classify(Object.assign(new Error('Server error: {"code":"voice_not_configured"}'), { statusCode: 503 })).kind).toBe('not_configured');
    expect(classify(new TypeError('Failed to fetch')).kind).toBe('provider');
  });
});
