import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceController, shown, type ControllerDeps } from './controller';
import { VoiceStartError, type DriverEvent, type DriverFactory, type DriverOptions } from './driver';
import type { LearningEvent } from './events';

/** A driver whose start result and events the test controls. */
function fakeDrivers(results: (() => Promise<void>)[] = []) {
  const made: { options: DriverOptions; emit(e: DriverEvent): void; stop: ReturnType<typeof vi.fn>; mute: ReturnType<typeof vi.fn>; unmute: ReturnType<typeof vi.fn> }[] = [];
  const factory: DriverFactory = async (options) => {
    const start = results.shift() ?? (async () => {});
    const d = { options, emit: options.onEvent, stop: vi.fn(async () => {}), mute: vi.fn(), unmute: vi.fn() };
    made.push(d);
    return { start, stop: d.stop, mute: d.mute, unmute: d.unmute };
  };
  return { factory, made };
}

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const options = { agentVariables: { chartsense_lesson: 'none', chartsense_screen: 'home' as const }, languageChosen: false };

function setup(over: Partial<ControllerDeps> = {}, results?: (() => Promise<void>)[]) {
  const drivers = fakeDrivers(results);
  const events: LearningEvent[] = [];
  let clock = 0;
  const deps: ControllerDeps = {
    driver: drivers.factory, preview: false, maxSeconds: 120,
    headers: vi.fn(async () => ({ 'X-ChartSense-Guest': 'g' })), refreshGuest: vi.fn(), checkMic: vi.fn(async () => {}),
    track: (e) => events.push(e), now: () => clock, ...over,
  };
  const c = new VoiceController(deps);
  return { c, deps, drivers, events, advance: (s: number) => { clock += s * 1000; vi.advanceTimersByTime(s * 1000); } };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('browser voice state machine', () => {
  it('checks the microphone, connects, and follows listening, thinking and speaking', async () => {
    const { c, deps, drivers, events } = setup();
    const p = c.start(options);
    expect(c.getState().phase).toBe('mic');
    await p;
    expect(deps.checkMic).toHaveBeenCalledOnce();
    expect(drivers.made[0].options.headers).toEqual({ 'X-ChartSense-Guest': 'g' });
    expect(shown(c.getState())).toBe('listening');
    drivers.made[0].emit({ type: 'thinking' });
    expect(shown(c.getState())).toBe('thinking');
    drivers.made[0].emit({ type: 'speaking' });
    expect(shown(c.getState())).toBe('speaking');
    expect(events[0]).toMatchObject({ name: 'sarita_voice_started', screen: 'home', preview: false });
  });

  it('sends a language only when one was chosen by hand', async () => {
    const { c, drivers } = setup();
    await c.start({ ...options, initialLanguage: 'ta-IN', languageChosen: true });
    expect(drivers.made[0].options.initialLanguage).toBe('ta-IN');
    await c.end();
    await c.start(options);
    expect(drivers.made[1].options.initialLanguage).toBeUndefined();
  });

  it('never requests a session when the microphone is blocked', async () => {
    const { c, deps, events } = setup({ checkMic: vi.fn(async () => { throw new VoiceStartError('mic_blocked'); }) });
    await c.start(options);
    expect(c.getState()).toMatchObject({ phase: 'error', error: 'mic_blocked' });
    expect(deps.headers).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({ name: 'sarita_voice_failed', reason: 'mic_blocked' });
  });

  it('explains a daily limit and does not retry it', async () => {
    const limit = Object.assign(new Error('Rate limit exceeded. {"code":"voice_limit_identity","retry_after_seconds":3600}'), { name: 'RateLimitError', retryAfter: 3600 });
    const { c, drivers } = setup({}, [async () => { throw limit; }]);
    await c.start(options);
    expect(c.getState()).toMatchObject({ phase: 'error', error: 'limit_identity', retryAfter: 3600 });
    expect(drivers.made).toHaveLength(1);
  });

  it('tells the global limit apart from the per-browser one', async () => {
    const limit = Object.assign(new Error('{"code":"voice_limit_global"}'), { name: 'RateLimitError', statusCode: 429 });
    const { c } = setup({}, [async () => { throw limit; }]);
    await c.start(options);
    expect(c.getState().error).toBe('limit_global');
  });

  it('refreshes a refused guest token once', async () => {
    const refused = Object.assign(new Error('Authentication failed'), { name: 'AuthenticationError', statusCode: 401 });
    const { c, deps, drivers } = setup({}, [async () => { throw refused; }]);
    await c.start(options);
    expect(deps.refreshGuest).toHaveBeenCalledOnce();
    expect(drivers.made).toHaveLength(2);
    expect(c.getState().phase).toBe('listening');
  });

  it('reports a server without voice configuration', async () => {
    const off = Object.assign(new Error('Server error: {"code":"voice_not_configured"}'), { name: 'ServerError', statusCode: 503 });
    const { c } = setup({}, [async () => { throw off; }]);
    await c.start(options);
    expect(c.getState().error).toBe('not_configured');
  });

  it('reconnects once after a dropped connection, then offers retry', async () => {
    const { c, drivers, events } = setup();
    await c.start(options);
    drivers.made[0].emit({ type: 'dropped' });
    expect(c.getState().phase).toBe('reconnecting');
    expect(shown(c.getState())).toBe('connecting');
    await flush();
    expect(c.getState()).toMatchObject({ phase: 'listening', reconnected: true });
    drivers.made[1].emit({ type: 'dropped' });
    await flush();
    expect(c.getState()).toMatchObject({ phase: 'error', error: 'provider' });
    expect(drivers.made).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ name: 'sarita_voice_failed', reason: 'provider' });
  });

  it('ignores events from a driver it has replaced', async () => {
    const { c, drivers } = setup();
    await c.start(options);
    drivers.made[0].emit({ type: 'dropped' });
    await flush();
    drivers.made[0].emit({ type: 'speaking' });
    expect(c.getState().phase).toBe('listening');
  });

  it('mutes and unmutes through the SDK and shows muted', async () => {
    const { c, drivers } = setup();
    await c.start(options);
    c.toggleMute();
    expect(drivers.made[0].mute).toHaveBeenCalledOnce();
    expect(shown(c.getState())).toBe('muted');
    c.toggleMute();
    expect(drivers.made[0].unmute).toHaveBeenCalledOnce();
    expect(shown(c.getState())).toBe('listening');
  });

  it('counts down and ends the session at the limit', async () => {
    const { c, drivers, events, advance } = setup({ maxSeconds: 90 });
    await c.start(options);
    advance(30);
    expect(c.getState().secondsLeft).toBe(60);
    advance(60);
    await flush();
    expect(c.getState()).toMatchObject({ phase: 'ended', endedBy: 'time_limit' });
    expect(drivers.made[0].stop).toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({ name: 'sarita_voice_ended', by: 'time_limit', seconds: 90 });
  });

  it('keeps transcript turns in memory, and a new conversation starts empty', async () => {
    const { c, drivers } = setup();
    await c.start(options);
    drivers.made[0].emit({ type: 'transcript', role: 'learner', text: 'What is a floor?' });
    drivers.made[0].emit({ type: 'transcript', role: 'sarita', text: 'Support.' });
    expect(c.turns()).toEqual([{ role: 'learner', text: 'What is a floor?' }, { role: 'sarita', text: 'Support.' }]);
    drivers.made[0].emit({ type: 'ended' });
    expect(c.getState()).toMatchObject({ phase: 'ended', endedBy: 'agent' });
    expect(c.turns()).toHaveLength(2);
    await c.start(options);
    expect(c.turns()).toHaveLength(0);
  });

  it('ending while connecting returns to idle without a session record', async () => {
    let release!: () => void;
    const { c, events } = setup({}, [() => new Promise<void>((ok) => { release = ok; })]);
    const p = c.start(options);
    await flush();
    expect(c.getState().phase).toBe('connecting');
    await c.end();
    release();
    await p;
    expect(c.getState().phase).toBe('idle');
    expect(events.some((e) => e.name === 'sarita_voice_started')).toBe(false);
  });

  it('the preview skips the microphone and is labelled in analytics', async () => {
    const { c, deps, events } = setup({ preview: true });
    await c.start(options);
    expect(deps.checkMic).not.toHaveBeenCalled();
    expect(events[0]).toMatchObject({ name: 'sarita_voice_started', preview: true });
  });
});
