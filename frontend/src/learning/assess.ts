/**
 * How a practice attempt is assessed (docs/M2_CONTRACTS.md section 7). The rules look only at what the
 * learner did before anything was uncovered, never at the random ending, so a lucky guess is not
 * "sound" and a well-reasoned call that the market then ignored is not "unsupported".
 *
 * This runs in the browser: it is the learner's own record, not a trusted grade.
 */
import type { Assessment, LessonId } from '../catalog';
import type { Stance } from '../api/types';

export interface AttemptFacts {
  lesson: LessonId;
  stance: Stance;
  /** The line review said the line sits where price turned before (within the lesson's tolerance). Null in lessons without a line. */
  lineGrounded: boolean | null;
  /** The reason the learner typed or said. Only its presence is used; the text never leaves the browser. */
  reason: string;
}

/** A reason counts when it has at least two words or eight letters: "it bounced twice" yes, "ok" no. */
export const statedReason = (reason: string) => {
  const r = reason.trim();
  return r.split(/\s+/u).filter(Boolean).length >= 2 || [...r].length >= 8;
};

export function assess({ lesson, stance, lineGrounded, reason }: AttemptFacts): Assessment {
  const why = statedReason(reason);
  switch (lesson) {
    // The honest answer to a messy chart is "I can't tell" (stance `unsure`). A direction is a guess.
    case 'insufficient-evidence':
      return stance === 'unsure' ? 'sound' : why ? 'partial' : 'unsupported';
    // Naming a confirmation to wait for (either kind of day) is the skill; "act now" (`unsure`) is not.
    case 'waiting':
      if (stance === 'unsure') return 'unsupported';
      return lineGrounded === false ? 'partial' : 'sound';
    // The first chart has no prediction step; it is never assessed this way.
    case 'first':
      return 'partial';
    // Line lessons: a line where price turned before, plus a stated reason.
    default:
      if (stance === 'unsure') return lineGrounded ? 'partial' : 'unsupported';
      if (lineGrounded && why) return 'sound';
      if (lineGrounded || why) return 'partial';
      return 'unsupported';
  }
}
