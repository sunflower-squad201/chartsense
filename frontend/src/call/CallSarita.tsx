import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { encode } from 'uqr';
import { track } from '../analytics/track';
import { useLanguage } from '../language/LanguageContext';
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
}

const handset = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.6 3.2 8.2 7 6.4 8.5a10 10 0 0 0 5.1 5.1L13 11.8l3.8 1.6v2.4a1.6 1.6 0 0 1-1.8 1.6A13.4 13.4 0 0 1 2.6 5a1.6 1.6 0 0 1 1.6-1.8z" /></svg>;

/** Both devices get context and a choice before opening a dialer. The QR carries only the phone number. */
export function CallSarita({ from, about, look = 'compact', onCall, onClose, nextStep }: Props) {
  const { t } = useLanguage();
  const onPhone = useIsPhone();
  const [open, setOpen] = useState(false);
  if (!phone) return null;
  const body = <>{handset}<span>{t(look === 'composer' ? 'Call' : look === 'text' ? 'Or call Sarita' : 'Call Sarita')}</span></>;
  return (
    <>
      <button type="button" className={`call ${look}`} aria-label={t(look === 'text' ? 'Or call Sarita' : 'Call Sarita')} aria-haspopup="dialog" onClick={() => {
        track({ name: 'sarita_call_options_opened', from, how: onPhone ? 'phone' : 'code' });
        onCall?.();
        setOpen(true);
      }}>{body}</button>
      {open && <CallDialog from={from} about={about} onPhone={onPhone} nextStep={nextStep}
        onClose={() => { setOpen(false); onClose?.(); }} />}
    </>
  );
}

function CallDialog({ from, about, onPhone, nextStep, onClose }: Pick<Props, 'from' | 'about' | 'nextStep'> & { onPhone: boolean; onClose(): void }) {
  const { t } = useLanguage();
  const box = useRef<HTMLDialogElement>(null);
  const title = useId();
  const continueToLesson = useRef(false);
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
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
  // The browser handles Esc, the focus trap and giving focus back to the button.
  // It lives on the body: inside a header, icon styles would reach the code and make it unreadable.
  return createPortal(
    <dialog ref={box} className="call-dialog" aria-labelledby={title} onClose={() => {
      onClose();
      if (continueToLesson.current) nextStep?.go();
    }}
      onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
      <div className="call-body">
        <header>
          <h2 id={title}>{t('Call Sarita')}</h2>
          <button className="icon" aria-label={t('Close')} onClick={() => box.current?.close()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg></button>
        </header>
        <p>{t(onPhone ? 'Open your phone dialler to speak with Sarita. Come back here when you are ready.' : "Point your phone's camera at this code, then tap the number that appears.")}</p>
        {/* Always dark on white, whatever the look: cameras need it. */}
        {!onPhone && <svg className="call-code" viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label={`${t('Code that calls')} ${phone!.shown}`} shapeRendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d={code.d} fill="#000" /></svg>}
        <div className="call-number">
          <a href={phone!.href} onClick={dial}>{phone!.shown}</a>
          <button className="tool" onClick={() => void copy()}>{t(copied === 'yes' ? 'Copied' : 'Copy number')}</button>
        </div>
        <p className="sr-only" role="status">{copied === 'yes' ? t('Copied') : ''}</p>
        {copied === 'no' && <p>{t('Copying is blocked here. Type the number into your phone.')}</p>}
        <p className="call-say">{t('She cannot see your screen, so you could start with:')} <b dir="auto">“{about ?? t('I am new to charts. Can you explain how they work?')}”</b></p>
        <p className="call-note">{t('Sarita is an AI voice guide. Your normal call charges may apply. ChartSense does not automatically link this phone conversation to your lessons.')}</p>
        <div className="call-actions">
          {onPhone && <a className="main call-dial" href={phone!.href} onClick={dial}>{handset}{t('Open phone dialler')}</a>}
          {nextStep ? (
            <button type="button" className="second" onClick={() => { continueToLesson.current = true; box.current?.close(); }}>
              {t('Continue with:')} {t(nextStep.label)}
            </button>
          ) : (
            <button type="button" className="second" onClick={() => box.current?.close()}>{t('Return to ChartSense')}</button>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
