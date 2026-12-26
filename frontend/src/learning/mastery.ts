/**
 * The mastery estimate (docs/M2_CONTRACTS.md section 7). A pure function of the learner's attempts,
 * shown with its evidence and always called an estimate. Completing a lesson is not an input, so it
 * can never raise a concept above "practising".
 */
import { CONCEPT_IDS, isConceptId, type Assessment, type ConceptId } from '../catalog';

export type MasteryStatus = 'not_started' | 'practising' | 'developing' | 'demonstrated';
export interface AttemptRecord {
  scenario_id: string;
  concept_ids: ConceptId[];
  assessment: Assessment;
  hints_used: number;
  /** ISO time; orders attempts so "most recent" means the same thing everywhere. */
  at: string;
}
export interface ConceptEstimate {
  concept: ConceptId;
  status: MasteryStatus;
  attempts: number;
  /** Different charts read soundly with at most one hint. */
  soundScenarios: number;
  /** Hints used across those sound readings. */
  hints: number;
}

export function estimate(concept: ConceptId, all: readonly AttemptRecord[]): ConceptEstimate {
  const mine = all.filter((a) => a.concept_ids.includes(concept)).sort((a, b) => a.at.localeCompare(b.at));
  const sound = mine.filter((a) => a.assessment === 'sound');
  const fair = new Map<string, number>();
  for (const a of sound) if (a.hints_used <= 1) fair.set(a.scenario_id, Math.min(fair.get(a.scenario_id) ?? Infinity, a.hints_used));
  const hints = [...fair.values()].reduce((n, h) => n + h, 0);
  const latest = mine[mine.length - 1];
  const status: MasteryStatus = !mine.length ? 'not_started'
    : fair.size >= 2 && latest.assessment !== 'unsupported' ? 'demonstrated'
    : sound.length ? 'developing'
    : 'practising';
  return { concept, status, attempts: mine.length, soundScenarios: fair.size, hints };
}

export const estimateAll = (attempts: readonly AttemptRecord[]) => CONCEPT_IDS.map((c) => estimate(c, attempts));

export const STATUS_NAMES: Record<MasteryStatus, string> = {
  not_started: 'Not started',
  practising: 'Practising',
  developing: 'Developing',
  demonstrated: 'Shown on two charts',
};

/** The evidence, in words, so the learner can see why the estimate says what it says. */
export function evidence(e: ConceptEstimate): string {
  if (!e.attempts) return 'No practice yet.';
  const tries = `${e.attempts} ${e.attempts === 1 ? 'attempt' : 'attempts'}`;
  if (!e.soundScenarios) return e.status === 'developing' ? `${tries}, read soundly with extra hints.` : `${tries}, none read soundly yet.`;
  const charts = e.soundScenarios === 1 ? '1 chart read soundly' : `${e.soundScenarios} different charts read soundly`;
  return `${charts}, ${e.hints} ${e.hints === 1 ? 'hint' : 'hints'} used (${tries}).`;
}

/** Server rows (GET /api/me/data `mastery`), validated. Unknown concepts or statuses are dropped, never trusted. */
export function readServerMastery(data: unknown): ConceptEstimate[] | null {
  if (!data || typeof data !== 'object' || !('mastery' in data) || !Array.isArray((data as { mastery: unknown }).mastery)) return null;
  const out: ConceptEstimate[] = [];
  for (const row of (data as { mastery: unknown[] }).mastery) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const concept = r.concept_id ?? r.concept;
    const status = r.status;
    if (!isConceptId(concept) || typeof status !== 'string' || !(status in STATUS_NAMES)) continue;
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
    out.push({ concept, status: status as MasteryStatus, attempts: n(r.attempts), soundScenarios: n(r.sound_scenarios), hints: n(r.hints_used) });
  }
  return out;
}
