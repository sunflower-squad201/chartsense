import { CONCEPT_NAMES } from '../catalog';
import { useLanguage } from '../language/LanguageContext';
import { readLocalAttempts } from './attempts';
import { estimateAll, evidence, STATUS_NAMES, type ConceptEstimate } from './mastery';

export function localEstimates(): ConceptEstimate[] {
  try { return estimateAll(readLocalAttempts(localStorage)); } catch { return estimateAll([]); }
}

/**
 * The practice estimate, concept by concept, with the evidence behind each line (contract section 7).
 * Always labelled an estimate. Finishing a lesson alone never shows here as mastery.
 */
export function MasteryList({ estimates, where }: { estimates: ConceptEstimate[]; where: 'browser' | 'account' }) {
  const { t } = useLanguage();
  const practised = estimates.filter((e) => e.status !== 'not_started');
  return (
    <section className="mastery" aria-labelledby="mastery-title">
      <h3 id="mastery-title">{t('Practice estimate')}</h3>
      <p className="call-note">{t(where === 'account'
        ? 'An estimate from the answers saved to your account, not a grade. “Shown on two charts” needs sound readings on two different charts with at most one hint each.'
        : 'An estimate from the answers kept in this browser, not a grade. “Shown on two charts” needs sound readings on two different charts with at most one hint each.')}</p>
      {practised.length ? (
        <ul>
          {practised.map((e) => (
            <li key={e.concept} className={`mastery-${e.status}`}>
              <span className="mastery-name">{t(CONCEPT_NAMES[e.concept])}</span>
              <span className="mastery-status">{t(STATUS_NAMES[e.status])}</span>
              <span className="mastery-evidence">{t(evidence(e))}</span>
            </li>
          ))}
        </ul>
      ) : <p className="call-note">{t('No practice answers yet. Make a call in any lesson and it appears here.')}</p>}
    </section>
  );
}
