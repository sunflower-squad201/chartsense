import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { encode } from 'uqr';
import { track } from '../analytics/track';
import { useLanguage } from '../language/LanguageContext';
import type { LessonId } from '../catalog';
import { BUSY, LIVE } from '../sarita/controller';
import { SaritaVoice, type Screen } from '../sarita/SaritaVoice';
import { useVoiceController, useVoiceMode } from '../sarita/useSaritaVoice';
import { phone, useIsPhone } from './sarita';

interface Props {
  from: 'home' | 'chat' | 'first-visit' | 'lesson' | 'market';
  /** What the learner is looking at. A phone call cannot see the screen, so we suggest saying it. */
  about?: string;
  look?: 'compact' | 'text' | 'composer';
  /** The call takes over: pause anything that is playing. */
  onCall?(): void;
  onClose?(): void;
  /** A real, local next lesson, not an inferred call result. */
  nextStep?: { label: string; go(): void };
  /** The lesson on screen, told to Sarita as an agent variable (browser voice only). */
  lesson?: LessonId;
}

const SCREEN: Record<Props['from'], Screen> = { home: 'home', chat: 'home', 'first-visit': 'lesson', lesson: 'lesson', market: 'market' };

const wave = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 9v2M6.5 6v8M10 3v14M13.5 6v8M17 9v2" /></svg>;
const handset = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.6 3.2 8.2 7 6.4 8.5a10 10 0 0 0 5.1 5.1L13 11.8l3.8 1.6v2.4a1.6 1.6 0 0 1-1.8 1.6A13.4 13.4 0 0 1 2.6 5a1.6 1.6 0 0 1 1.6-1.8z" /></svg>;

/**
 * Two ways to reach Sarita, labelled apart: "Talk here in the browser" (Sarvam Web SDK, when the server
 * has voice configured, or a labelled preview in development) and "Call on your phone" (when
 * VITE_SARITA_PHONE is set). With neither, nothing is shown and the text instructor stays.
 * Both devices get context and a choice before opening a dialer. The QR carries only the phone number.
 */
export function CallSarita({ from, about, look = 'compact', onCall, onClose, nextStep, lesson }: Props) {
  const { t } = useLanguage();
  const onPhone = useIsPhone();
  const { mode, caps } = useVoiceMode();
  const [open, setOpen] = useState(false);
  const voice = mode === 'live' || mode === 'preview' ? mode : null;
  if (!phone && !voice) return null;
  const label = voice
    ? (look === 'composer' ? 'Talk' : look === 'text' ? 'Or talk to Sarita' : 'Talk to Sarita')
    : (look === 'composer' ? 'Call' : look === 'text' ? 'Or call Sarita' : 'Call Sarita');
  return (
    <>
      <button type="button" className={`call ${look}`} aria-label={t(look === 'composer' ? (voice ? 'Talk to Sarita' : 'Call Sarita') : label)} aria-haspopup="dialog" onClick={() => {
        if (phone) track({ name: 'sarita_call_options_opened', from, how: onPhone ? 'phone' : 'code' });
        onCall?.();
        setOpen(true);
      }}>{voice ? wave : handset}<span>{t(label)}</span></button>
      {open && <CallDialog from={from} about={about} onPhone={onPhone} nextStep={nextStep} lesson={lesson}
        voice={voice} maxSeconds={caps?.limits.max_seconds}
        onClose={() => { setOpen(false); onClose?.(); }} />}
    </>
  );
}

/** Puts the cursor in the text instructor on whichever screen is open. */
const focusTextInstructor = () => setTimeout(() => (document.querySelector<HTMLElement>('#difficulty, #question, #market-question'))?.focus(), 50);

function CallDialog({ from, about, onPhone, nextStep, lesson, voice, maxSeconds, onClose }: Pick<Props, 'from' | 'about' | 'nextStep' | 'lesson'> & {
  onPhone: boolean; voice: 'live' | 'preview' | null; maxSeconds?: number; onClose(): void;
}) {
  const { t } = useLanguage();
  const box = useRef<HTMLDialogElement>(null);
  const title = useId();
  const continueToLesson = useRef(false);
  /** While a voice conversation runs, Esc ends it (and keeps the dialog for the lesson handoff) instead of closing. */
  const endVoice = useRef<(() => void) | null>(null);
  const [talking, setTalking] = useState(false);
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  const close = () => box.current?.close();
  return createPortal(
    <dialog ref={box} className={`call-dialog${voice ? ' voice-dialog' : ''}`} aria-labelledby={title}
      onCancel={(e) => { if (endVoice.current) { e.preventDefault(); endVoice.current(); } }}
      onClose={() => {
        onClose();
        if (continueToLesson.current) nextStep?.go();
      }}
      onClick={(e) => { if (e.target === box.current && !endVoice.current) close(); }}>
      <div className="call-body">
        <header>
          <h2 id={title}>{t(voice ? 'Talk to Sarita' : 'Call Sarita')}</h2>
          <button className="icon" aria-label={t('Close')} onClick={close}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg></button>
        </header>
        {voice && <VoicePart mode={voice} screen={SCREEN[from]} lesson={lesson ?? (from === 'first-visit' ? 'first' : null)} maxSeconds={maxSeconds}
          endRef={endVoice} onTalking={setTalking}
          onOpened={close} onTypeInstead={() => { close(); focusTextInstructor(); }} />}
        {phone && !talking && (voice
          // Open while browser voice is only a preview, so the real option (the phone) is visible at once.
          ? <details className="call-phone" open={voice !== 'live'}><summary>{handset}<span>{t('Call on your phone')}</span></summary><PhoneOption from={from} about={about} onPhone={onPhone} /></details>
          : <>
            <h3 className="call-sub">{t('Call on your phone')}</h3>
            <PhoneOption from={from} about={about} onPhone={onPhone} />
            <div className="call-actions">
              {nextStep ? (
                <button type="button" className="second" onClick={() => { continueToLesson.current = true; close(); }}>
                  {t('Continue with:')} {t(nextStep.label)}
                </button>
              ) : (
                <button type="button" className="second" onClick={close}>{t('Return to ChartSense')}</button>
              )}
            </div>
          </>)}
      </div>
    </dialog>,
    document.body,
  );
}

function VoicePart({ mode, screen, lesson, maxSeconds, endRef, onTalking, onOpened, onTypeInstead }: {
  mode: 'live' | 'preview'; screen: Screen; lesson: LessonId | null; maxSeconds?: number;
  endRef: { current: (() => void) | null }; onTalking(on: boolean): void; onOpened(): void; onTypeInstead(): void;
}) {
  const { controller, state } = useVoiceController(mode, maxSeconds);
  const active = LIVE.includes(state.phase) || BUSY.includes(state.phase);
  useEffect(() => {
    endRef.current = active ? () => void controller.end() : null;
    onTalking(active);
  }, [active, controller, endRef, onTalking]);
  useEffect(() => () => { endRef.current = null; }, [endRef]);
  return <SaritaVoice controller={controller} state={state} preview={mode === 'preview'} screen={screen} lesson={lesson}
    maxSeconds={mode === 'preview' ? Math.min(maxSeconds ?? 480, 75) : maxSeconds ?? 480} onOpened={onOpened} onTypeInstead={onTypeInstead} />;
}

/** The existing phone route: dial on a phone, scan a code elsewhere. Never linked to an account. */
export function PhoneOption({ from, about, onPhone }: Pick<Props, 'from' | 'about'> & { onPhone: boolean }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  useEffect(() => { if (!copied) return; const x = setTimeout(() => setCopied(''), 2500); return () => clearTimeout(x); }, [copied]);
  const code = useMemo(() => {
    const { data, size } = encode(phone!.href, { ecc: 'M', border: 4 });
    return { size, d: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
  }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(phone!.shown); setCopied('yes'); } catch { setCopied('no'); }
  }
  function dial() {
    // The app can observe the attempt, not whether the phone call connected.
    track({ name: 'sarita_phone_dialer_opened', from });
  }
  return (
    <div className="call-phone-body">
      <p>{t(onPhone ? 'Tap to open your phone dialler with Sarita\'s number filled in. Come back here when you are ready.' : "Point your phone's camera at this code, then tap the number that appears.")}</p>
      {/* On a phone the dialler opens with the number already typed: tel: links never place the call by themselves. */}
      {onPhone && <a className="main call-dial" href={phone!.href} onClick={dial}>{handset}{t('Call Sarita')}</a>}
      {/* Always dark on white, whatever the look: cameras need it. */}
      {!onPhone && <svg className="call-code" viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label={t('Code that calls Sarita')} shapeRendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d={code.d} fill="#000" /></svg>}
      {/* The number itself is not shown: the code, Copy number, or (on phones) the Call button. */}
      <div className="call-number">
        <button className="tool" onClick={() => void copy()}>{t(copied === 'yes' ? 'Copied' : 'Copy number')}</button>
      </div>
      <p className="sr-only" role="status">{copied === 'yes' ? t('Copied') : ''}</p>
      {copied === 'no' && <p>{t('Copying is blocked here. Scan the code with your phone instead.')}</p>}
      <p className="call-say">{t('She cannot see your screen, so you could start with:')} <b dir="auto">“{about ?? t('I am new to charts. Can you explain how they work?')}”</b></p>
      <p className="call-note">{t('Sarita is an AI voice guide. Your normal call charges may apply. ChartSense does not automatically link this phone conversation to your lessons.')}</p>
    </div>
  );
}
