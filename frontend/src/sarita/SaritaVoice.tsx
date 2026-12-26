import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../language/LanguageContext';
import type { LessonId } from '../catalog';
import { BUSY, LIVE, shown, type VoiceController, type VoiceState } from './controller';
import { sdkLanguageName, VOICE_LANGUAGE_NOTICE } from './voiceLanguages';
import type { VoiceFailure } from './events';
import { Handoff } from './Handoff';

export type Screen = 'home' | 'lesson' | 'market';

const STATUS: Record<ReturnType<typeof shown>, string> = {
  idle: 'Ready when you are',
  connecting: 'Connecting to Sarita…',
  listening: 'Listening. Speak whenever you like.',
  thinking: 'Sarita is thinking…',
  speaking: 'Sarita is speaking. You can interrupt her.',
  muted: 'Muted. Sarita cannot hear you.',
  ended: 'Conversation ended',
  error: 'Voice stopped',
};

const PROBLEM: Record<VoiceFailure, string> = {
  limit_identity: 'You have used today’s voice conversations. Keep learning with the text instructor, or talk again tomorrow.',
  limit_global: 'Sarita has had a busy day and voice is paused until tomorrow. The text instructor is ready now.',
  mic_blocked: 'The microphone is blocked. Click the lock or microphone icon in the address bar, allow the microphone for this site, then try again. On a Mac, also check System Settings → Privacy & Security → Microphone.',
  no_mic: 'No working microphone was found. Plug one in or close other apps using it, then try again.',
  provider: 'Sarita could not be reached. Try again, or type your question instead.',
  not_configured: 'Browser voice is not set up yet. The text instructor works now.',
  unsupported: 'This browser cannot hold a voice conversation. Try a recent Chrome, Edge or Safari, or type instead.',
};
const RETRYABLE: VoiceFailure[] = ['mic_blocked', 'no_mic', 'provider'];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const mic = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.2" y="2" width="5.6" height="9.6" rx="2.8" /><path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" /></svg>;
const micOff = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.8 8.4V4.8a2.8 2.8 0 0 0-5.4-1M7.2 7.6v1.2a2.8 2.8 0 0 0 4.3 2.4M4 9.5a6 6 0 0 0 9.6 4.8M16 9.5a6 6 0 0 1-.4 2.1M10 15.5V18M3 3l14 14" /></svg>;

/**
 * "Talk here in the browser": Sarita through Sarvam's Web SDK. Interruptions (barge-in) are handled
 * by the SDK and the agent; this panel shows state, offers mute and end, and hands over to a lesson.
 */
export function SaritaVoice({ controller, state, preview, screen, lesson, maxSeconds, onOpened, onTypeInstead }: {
  controller: VoiceController; state: VoiceState; preview: boolean; screen: Screen; lesson: LessonId | null; maxSeconds: number;
  onOpened(): void; onTypeInstead(): void;
}) {
  const { t, language, chosen } = useLanguage();
  const [words, setWords] = useState(false);
  const [announce, setAnnounce] = useState('');
  const endButton = useRef<HTMLButtonElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const status = shown(state);
  const live = LIVE.includes(state.phase);
  const busy = BUSY.includes(state.phase);
  const sdkName = chosen ? sdkLanguageName(language.code) : undefined;

  // Focus follows the conversation: End while it runs, Try again after a failure.
  const was = useRef(state.phase);
  useEffect(() => {
    const before = was.current;
    was.current = state.phase;
    if (before === 'mic' || before === 'connecting' || before === 'reconnecting') { if (LIVE.includes(state.phase)) endButton.current?.focus(); }
    if (state.phase === 'error' && before !== 'error') startButton.current?.focus();
  }, [state.phase]);
  // Spoken warnings at one minute and ten seconds; the visible countdown is not announced every second.
  useEffect(() => {
    if (!live) return;
    if (state.secondsLeft === 60) setAnnounce(t('One minute left in this conversation.'));
    if (state.secondsLeft === 10) setAnnounce(t('Ten seconds left.'));
  }, [state.secondsLeft, live, t]);

  function start() {
    void controller.start({
      initialLanguage: chosen ? language.code : undefined,
      languageChosen: chosen,
      agentVariables: { chartsense_lesson: lesson ?? 'none', chartsense_screen: screen },
    });
  }

  const turns = controller.turns();
  return (
    <section className={`voice voice-${status}`} aria-labelledby="voice-title">
      <div className="voice-head">
        <h3 id="voice-title">{t('Talk here in the browser')}</h3>
        {preview && <span className="voice-badge">{t('Voice preview (not connected)')}</span>}
      </div>

      <div className="voice-status">
        <span className="voice-orb" aria-hidden="true" />
        <p role="status" aria-live="polite">{t(status === 'connecting' && state.phase === 'reconnecting' ? 'Connection lost. Reconnecting once…' : status === 'connecting' && state.phase === 'mic' ? 'Waiting for microphone permission…' : STATUS[status])}</p>
        {live && state.secondsLeft <= 60 && <span className="voice-timer" role="timer" aria-label={t('Time left')}>{clock(state.secondsLeft)}</span>}
      </div>
      <p className="sr-only" aria-live="assertive">{announce}</p>

      {(state.phase === 'idle') && <>
        <p className="call-note">{t(preview
          ? 'This preview plays a short scripted conversation so the screens can be checked. It does not use your microphone and is not Sarita.'
          : 'Sarita listens and answers out loud, and you can interrupt her. Your browser will ask to use the microphone.')}</p>
        <p className="call-note">{t(maxSeconds < 120 ? `Up to ${maxSeconds} seconds.` : `Up to ${Math.round(maxSeconds / 60)} minutes.`)} {t(sdkName ? `Sarita will start in ${language.name}.` : chosen ? VOICE_LANGUAGE_NOTICE : 'Sarita will detect your language.')}</p>
      </>}

      {state.phase === 'error' && state.error && <p className="voice-problem" dir="auto">{t(PROBLEM[state.error])}</p>}
      {state.phase === 'ended' && state.endedBy === 'time_limit' && <p className="call-note">{t('This conversation reached its time limit.')}</p>}

      <div className="voice-controls">
        {live || busy ? <>
          <button type="button" className="second voice-mute" aria-pressed={state.muted} disabled={!live} onClick={() => controller.toggleMute()}>
            {state.muted ? micOff : mic}<span>{t(state.muted ? 'Unmute' : 'Mute')}</span>
          </button>
          <button ref={endButton} type="button" className="main voice-end" onClick={() => void controller.end()}>{t(busy ? 'Cancel' : 'End conversation')}</button>
        </> : state.phase === 'error' && state.error && !RETRYABLE.includes(state.error) ? (
          <button ref={startButton} type="button" className="main" onClick={onTypeInstead}>{t('Type to Sarita instead')}</button>
        ) : (
          <button ref={startButton} type="button" className={`${state.phase === 'ended' ? 'second' : 'main'} voice-start`} onClick={start}>{mic}<span>{t(state.phase === 'error' ? 'Try again' : state.phase === 'ended' ? 'Talk again' : 'Start talking')}</span></button>
        )}
        {state.phase === 'error' && state.error && RETRYABLE.includes(state.error) && <button type="button" className="tool" onClick={onTypeInstead}>{t('Type instead')}</button>}
      </div>

      {(live || turns.length > 0) && state.phase !== 'ended' && (
        <button type="button" className="tool voice-words" aria-pressed={words} aria-controls="voice-transcript" onClick={() => setWords(!words)}>{t(words ? 'Hide the words' : 'Show the words')}</button>
      )}
      {words && state.phase !== 'ended' && (
        <ol id="voice-transcript" className="voice-transcript" aria-label={t('What was said')}>
          {turns.length ? turns.map((x, i) => <li key={i} className={x.role} dir="auto"><b>{x.role === 'learner' ? t('You') : 'Sarita'}</b> {x.text}</li>) : <li className="call-note">{t('Words appear here as you talk.')}</li>}
        </ol>
      )}

      {(state.phase === 'ended' || (state.phase === 'error' && turns.some((x) => x.role === 'learner'))) && <Handoff turns={controller.turns} preview={preview} lessonContext={lesson} onOpened={onOpened} onTypeInstead={onTypeInstead} autoFocus={state.phase === 'ended'} />}
    </section>
  );
}
