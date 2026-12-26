/**
 * Learning-loop analytics events, kept apart from `analytics/track.ts` (owned by Agent 4).
 * FOR AGENT 4: add this union to track.ts's `Event` and to docs/ANALYTICS.md; then `trackLearning`
 * can become a plain `track` call. Props are enums and counts only: no free text, no IDs of people.
 */
import { track } from '../analytics/track';
import type { LessonId } from '../catalog';
import type { SessionSource } from '../learning/sessions';

export type VoiceFailure = 'limit_identity' | 'limit_global' | 'mic_blocked' | 'no_mic' | 'provider' | 'not_configured' | 'unsupported';
export type LearningEvent =
  | { name: 'sarita_voice_started'; screen: 'home' | 'lesson' | 'market'; language_chosen: boolean; preview: boolean }
  | { name: 'sarita_voice_ended'; seconds: number; by: 'learner' | 'agent' | 'time_limit'; reconnected: boolean; preview: boolean }
  | { name: 'sarita_voice_failed'; reason: VoiceFailure; preview: boolean }
  | { name: 'lesson_recommended'; lesson: LessonId | 'none'; confidence: 'low' | 'medium' | 'high'; from: 'voice' | 'preview' }
  | { name: 'recommended_lesson_opened'; lesson: LessonId; how: 'lesson' | 'practice' }
  | { name: 'practice_attempted'; lesson: LessonId; assessment: 'sound' | 'partial' | 'unsupported'; hints_used: number }
  | { name: 'hint_requested'; lesson: LessonId; phase: string }
  | { name: 'progress_saved'; where: 'account' | 'browser' | 'queued'; source?: SessionSource };

export function trackLearning(event: LearningEvent) {
  // Routed through Agent 4's track() so these reach its transport once the names are registered there.
  track(event as unknown as Parameters<typeof track>[0]);
}
