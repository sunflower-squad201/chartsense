/**
 * The browser voice session as a small state machine, independent of React so it can be tested with
 * a fake driver. States follow docs/M2_CONTRACTS.md section 8: idle, connecting, listening, thinking,
 * speaking, muted (a flag over the live states), ended, error.
 *
 * Rules:
 * - The microphone is checked before a session is requested, so a blocked mic never spends a session.
 * - A refused guest token is refreshed once. A dropped connection reconnects once, then offers Retry.
 *   A limit (429) is never retried.
 * - The client ends the session at `maxSeconds`; the countdown is visible in the last minute.
 * - Transcript turns stay in memory, here, and nowhere else.
 */
import { classify, VoiceStartError, type DriverEvent, type DriverFactory, type DriverOptions, type VoiceDriver } from './driver';
import type { LearningEvent, VoiceFailure } from './events';
import type { Turn } from './recommend';

export type Phase = 'idle' | 'mic' | 'connecting' | 'reconnecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error';
export type EndedBy = 'learner' | 'agent' | 'time_limit';
export interface VoiceState {
  phase: Phase;
  muted: boolean;
  error?: VoiceFailure;
  retryAfter?: number;
  elapsed: number;
  /** Seconds before the client ends the session; shown when 60 or fewer. */
  secondsLeft: number;
  endedBy?: EndedBy;
  reconnected: boolean;
  /** Increases with every transcript turn, so React re-renders; the turns themselves are read with `turns()`. */
  heard: number;
}
export type Shown = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'ended' | 'error';

export const LIVE: readonly Phase[] = ['listening', 'thinking', 'speaking'];
export const BUSY: readonly Phase[] = ['mic', 'connecting', 'reconnecting'];
export const shown = (s: VoiceState): Shown =>
  s.phase === 'mic' || s.phase === 'reconnecting' ? 'connecting' : s.muted && LIVE.includes(s.phase) ? 'muted' : s.phase;

export interface StartOptions { initialLanguage?: string; agentVariables: DriverOptions['agentVariables']; languageChosen: boolean }
export interface ControllerDeps {
  driver: DriverFactory;
  preview: boolean;
  maxSeconds: number;
  headers(): Promise<Record<string, string>>;
  /** Forget the stored guest token, so the next `headers()` fetches a new one. */
  refreshGuest(): void;
  checkMic(): Promise<void>;
  track(event: LearningEvent): void;
  now?(): number;
}

const MAX_TURNS_HELD = 40;

export class VoiceController {
  private state: VoiceState;
  private listeners = new Set<() => void>();
  private driver: VoiceDriver | null = null;
  private generation = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  private options: StartOptions | null = null;
  private held: Turn[] = [];

  constructor(private deps: ControllerDeps) {
    this.state = { phase: 'idle', muted: false, elapsed: 0, secondsLeft: deps.maxSeconds, reconnected: false, heard: 0 };
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getState = () => this.state;
  /** The conversation so far, in memory only. */
  turns = (): Turn[] => [...this.held];
  forgetTurns() { this.held = []; this.set({ heard: 0 }); }

  private set(patch: Partial<VoiceState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((l) => l()); }
  private now = () => (this.deps.now ?? Date.now)();
  private isActive = () => LIVE.includes(this.state.phase) || BUSY.includes(this.state.phase);

  async start(options: StartOptions) {
    if (this.isActive()) return;
    if (this.state.phase === 'ended' || this.state.phase === 'idle') this.held = [];
    this.options = options;
    this.set({ phase: this.deps.preview ? 'connecting' : 'mic', muted: false, error: undefined, retryAfter: undefined, endedBy: undefined, reconnected: false, elapsed: 0, secondsLeft: this.deps.maxSeconds, heard: this.held.length });
    const gen = ++this.generation;
    if (!this.deps.preview) {
      try { await this.deps.checkMic(); } catch (e) { if (gen === this.generation) this.fail(e instanceof VoiceStartError ? e.kind as VoiceFailure : 'mic_blocked'); return; }
      if (gen !== this.generation) return;
      this.set({ phase: 'connecting' });
    }
    try {
      await this.connect(gen, true);
    } catch (e) {
      if (gen === this.generation) this.fail(classify(e).kind as VoiceFailure, classify(e).retryAfter);
      return;
    }
    if (gen !== this.generation) return;
    this.startedAt = this.now();
    this.timer = setInterval(() => this.tick(), 1000);
    this.deps.track({ name: 'sarita_voice_started', screen: options.agentVariables.chartsense_screen, language_chosen: options.languageChosen, preview: this.deps.preview });
  }

  /** Opens one driver. `allowAuthRetry`: a refused guest token gets one fresh token. */
  private async connect(gen: number, allowAuthRetry: boolean): Promise<void> {
    const options = this.options!;
    const headers = await this.deps.headers().catch(() => { throw new VoiceStartError('provider'); });
    if (gen !== this.generation) return;
    const driver = await this.deps.driver({ headers, initialLanguage: options.initialLanguage, agentVariables: options.agentVariables, onEvent: (e) => { if (gen === this.generation && this.driver === driver) this.onEvent(e); } });
    this.driver = driver;
    try {
      await driver.start();
    } catch (e) {
      this.driver = null;
      const why = classify(e);
      if (why.kind === 'auth' && allowAuthRetry && gen === this.generation) { this.deps.refreshGuest(); return this.connect(gen, false); }
      throw why.kind === 'auth' ? new VoiceStartError('provider') : why;
    }
    if (gen !== this.generation) { void driver.stop(); return; }
    if (!LIVE.includes(this.state.phase)) this.set({ phase: 'listening' });
    if (this.state.muted) driver.mute();
  }

  private onEvent(e: DriverEvent) {
    switch (e.type) {
      case 'listening': case 'thinking': case 'speaking':
        if (LIVE.includes(this.state.phase) || this.state.phase === 'connecting' || this.state.phase === 'reconnecting') this.set({ phase: e.type });
        return;
      case 'transcript':
        this.held = [...this.held, { role: e.role, text: e.text }].slice(-MAX_TURNS_HELD);
        this.set({ heard: this.state.heard + 1 });
        return;
      case 'ended':
        this.finish('agent');
        return;
      case 'dropped':
        void this.reconnect();
    }
  }

  private async reconnect() {
    this.driver = null;
    if (this.state.reconnected) { this.fail('provider'); return; }
    const gen = ++this.generation;
    this.set({ phase: 'reconnecting', reconnected: true });
    try { await this.connect(gen, true); } catch (e) { if (gen === this.generation) this.fail(classify(e).kind as VoiceFailure, classify(e).retryAfter); }
  }

  private tick() {
    const elapsed = Math.floor((this.now() - this.startedAt) / 1000);
    const secondsLeft = Math.max(0, this.deps.maxSeconds - elapsed);
    this.set({ elapsed, secondsLeft });
    if (secondsLeft <= 0) void this.end('time_limit');
  }

  private stopTimer() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  async end(by: EndedBy = 'learner') {
    if (!this.isActive()) return;
    const wasLive = this.timer !== null;
    const driver = this.driver;
    this.generation++;
    this.driver = null;
    if (!wasLive) { this.stopTimer(); this.set({ phase: 'idle', muted: false }); await driver?.stop(); return; }
    this.finish(by);
    await driver?.stop();
  }

  private finish(by: EndedBy) {
    if (this.state.phase === 'ended') return;
    const driver = this.driver;
    this.generation++;
    this.driver = null;
    if (driver) void driver.stop();
    const elapsed = this.timer !== null ? Math.floor((this.now() - this.startedAt) / 1000) : this.state.elapsed;
    this.stopTimer();
    this.set({ phase: 'ended', endedBy: by, muted: false, elapsed });
    this.startedAt = 0;
    this.deps.track({ name: 'sarita_voice_ended', seconds: elapsed, by, reconnected: this.state.reconnected, preview: this.deps.preview });
  }

  private fail(kind: VoiceFailure, retryAfter?: number) {
    const driver = this.driver;
    this.generation++;
    this.driver = null;
    if (driver) void driver.stop();
    this.stopTimer();
    this.startedAt = 0;
    this.set({ phase: 'error', error: kind, retryAfter, muted: false });
    this.deps.track({ name: 'sarita_voice_failed', reason: kind, preview: this.deps.preview });
  }

  toggleMute() {
    if (!LIVE.includes(this.state.phase) || !this.driver) return;
    const muted = !this.state.muted;
    if (muted) this.driver.mute(); else this.driver.unmute();
    this.set({ muted });
  }

  /** Leaving the page or closing the panel: stop without a goodbye. */
  dispose() {
    this.generation++;
    this.stopTimer();
    const driver = this.driver;
    this.driver = null;
    void driver?.stop();
    this.held = [];
  }
}

/** The microphone check, run before any session is requested. */
export async function checkBrowserMic(): Promise<void> {
  if (typeof window === 'undefined' || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') throw new VoiceStartError('unsupported');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch (e) {
    const name = (e as { name?: string })?.name;
    throw new VoiceStartError(name === 'NotAllowedError' || name === 'SecurityError' ? 'mic_blocked' : 'no_mic');
  }
}
