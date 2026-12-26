import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../language/LanguageContext';
import { useLearningNav } from '../learning/navigation';
import { saveRecommendationDecision } from '../learning/sessions';
import type { LessonId } from '../catalog';
import { trackLearning } from './events';
import { DISCLOSURE, previewRecommendation, requestRecommendation, type Recommendation, type Turn } from './recommend';
import { skipLessonIntro } from '../workspace/useSession';
import { voiceHeaders } from './session';

type Step = { at: 'offer' } | { at: 'asking' } | { at: 'card'; rec: Recommendation } | { at: 'none' } | { at: 'failed' } | { at: 'dismissed' };

/** Waits briefly for the server to return a recommendation ID; navigation never waits longer. */
const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((ok) => setTimeout(() => ok(fallback), ms))]);

/**
 * After a conversation: disclose, then (only on request) send the last turns for a lesson suggestion.
 * The turns come from memory and are not stored by this component.
 */
export function Handoff({ turns, preview, lessonContext, onOpened, onTypeInstead, autoFocus }: {
  turns(): Turn[]; preview: boolean; lessonContext: LessonId | null; onOpened(): void; onTypeInstead(): void; autoFocus?: boolean;
}) {
  const { t, language, chosen } = useLanguage();
  const nav = useLearningNav();
  const [step, setStep] = useState<Step>({ at: 'offer' });
  const first = useRef<HTMLButtonElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (autoFocus) first.current?.focus(); }, [autoFocus]);
  useEffect(() => { if (step.at === 'card' || step.at === 'none') result.current?.focus(); }, [step.at]);

  async function find() {
    const said = turns();
    if (!said.some((x) => x.role === 'learner')) { setStep({ at: 'none' }); return; }
    setStep({ at: 'asking' });
    try {
      const rec = preview ? previewRecommendation(said) : await requestRecommendation(said, chosen ? language.code : null, lessonContext, await voiceHeaders(localStorage));
      trackLearning({ name: 'lesson_recommended', lesson: rec.recommended_lesson ?? 'none', confidence: rec.confidence, from: preview ? 'preview' : 'voice' });
      setStep(rec.recommended_lesson ? { at: 'card', rec } : { at: 'none' });
    } catch { setStep({ at: 'failed' }); }
  }

  async function open(rec: Recommendation, how: 'lesson' | 'practice') {
    const id = rec.recommended_lesson!;
    const recommendationId = preview ? null : await withTimeout(saveRecommendationDecision(rec, true), 2000, null);
    trackLearning({ name: 'recommended_lesson_opened', lesson: id, how });
    if (how === 'practice') skipLessonIntro(id);
    onOpened();
    nav?.openLesson(id, { source: 'sarita_voice', recommendationId, practiseOnly: how === 'practice' });
  }

  function notNow(rec: Recommendation) {
    if (!preview) void saveRecommendationDecision(rec, false);
    setStep({ at: 'dismissed' });
  }

  const name = (id: LessonId) => nav?.lessons.find((l) => l.id === id)?.name ?? id;
  switch (step.at) {
    case 'offer': case 'asking': return (
      <div className="handoff">
        <button ref={first} type="button" className="main" disabled={step.at === 'asking'} aria-describedby="handoff-note" onClick={() => void find()}>
          {t(step.at === 'asking' ? 'Finding a lesson…' : 'Find me a lesson')}
        </button>
        <p id="handoff-note" className="call-note">{t(preview ? 'Preview: the suggestion is made in this browser from keywords. Nothing is sent.' : DISCLOSURE)}</p>
        <button type="button" className="tool" onClick={onTypeInstead}>{t('Type to Sarita instead')}</button>
      </div>
    );
    case 'card': {
      const id = step.rec.recommended_lesson!;
      return (
        <article className="handoff-card" aria-labelledby="handoff-title">
          {preview && <p className="voice-badge">{t('Preview suggestion, not from Sarvam')}</p>}
          <p className="handoff-kicker">{t('Suggested lesson')}</p>
          <h3 id="handoff-title" tabIndex={-1} ref={result}>{t(name(id))}</h3>
          {step.rec.reason && <p className="handoff-why" dir="auto">{t(step.rec.reason)}</p>}
          <div className="handoff-actions">
            <button type="button" className="main" onClick={() => void open(step.rec, 'lesson')}>{t('Start lesson')}</button>
            {id !== 'first' && <button type="button" className="second" onClick={() => void open(step.rec, 'practice')}>{t('Practise on my own')}</button>}
            <button type="button" className="tool" onClick={() => notNow(step.rec)}>{t('Not now')}</button>
          </div>
        </article>
      );
    }
    case 'none': case 'failed': return (
      <div className="handoff">
        <h3 tabIndex={-1} ref={result} className="handoff-none">{t(step.at === 'failed' ? 'A lesson could not be suggested just now.' : 'Tell Sarita a bit more, or pick a lesson.')}</h3>
        {nav && <ul className="handoff-list">
          {nav.lessons.map((l) => (
            <li key={l.id}><button type="button" className="tool" onClick={() => { onOpened(); nav.openLesson(l.id, { source: 'lesson_list' }); }}>
              {t(l.name)}{l.done && <span className="handoff-done"> · {t('Done')}</span>}
            </button></li>
          ))}
        </ul>}
      </div>
    );
    case 'dismissed': return <p className="call-note" role="status">{t('No problem. Sarita and the lessons are here when you want them.')}</p>;
  }
}
