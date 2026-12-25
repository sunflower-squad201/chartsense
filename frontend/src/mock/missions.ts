import type { Mission, MissionId, MissionMatch } from '../api/types';
import { ceilingHistory, previews, reversalHistory } from './series';

export const missions: Mission[] = [
  {
    id: 'support-resistance', question: 'The invisible ceiling', topic: 'Support and resistance',
    practice: 'Starts from what a chart is. Watch price stop at the same height again and again, then take over and make the call when it comes back.',
    preview: { candles: ceilingHistory, covered: 15 }, playable: true,
  },
  {
    id: 'role-reversal', question: 'Changing sides', topic: 'When a ceiling becomes a floor',
    practice: 'Starts from what a chart is. Watch price come back to a spot where it used to turn around, then take over and make the call.',
    preview: { candles: reversalHistory, covered: 15 }, playable: true,
  },
  {
    id: 'failed-breakout', question: 'The false breakout', topic: 'Failed breakouts',
    practice: 'Tell a push through a level apart from a move that stays through it.',
    preview: { candles: previews.breakout, covered: 12 }, playable: false,
  },
  {
    id: 'insufficient-evidence', question: 'Too messy to call', topic: 'Insufficient evidence',
    practice: 'Look at a messy chart and practise saying what is missing.',
    preview: { candles: previews.noise, covered: 12 }, playable: false,
  },
  {
    id: 'waiting', question: 'Worth waiting for', topic: 'Learning to wait',
    practice: 'Name the one thing you need to see next, then let candles pass until you see it.',
    preview: { candles: previews.waiting, covered: 12 }, playable: false,
  },
];

const rules: { id: MissionId; words: RegExp; reason: string }[] = [
  { id: 'failed-breakout', words: /break ?out|nakli|dhokha|नकली|broke|fake|trap|false|fooled/i, reason: 'That sounds like breakouts that do not last.' },
  { id: 'role-reversal', words: /revers|wapas|वापस|flip|retest|pull ?back|comes? back|ceiling|floor|old (level|resistance)/i, reason: 'That sounds like price coming back to an old level.' },
  { id: 'waiting', words: /wait|jaldi|intezaar|ruk|जल्दी|इंतज़ार|early|patien|rush|impuls|jump|fomo|late|timing/i, reason: 'That sounds like timing, and knowing what to wait for.' },
  { id: 'insufficient-evidence', words: /confus|uljhan|उलझन|random|noise|mess|overwhelm|too much|sure|doubt|guess|evidence/i, reason: 'That sounds like charts with too much going on.' },
  { id: 'support-resistance', words: /support|kahan|shuru|kaise|कहाँ|शुरू|कैसे|resist|level|line|draw|where|start|look|begin|candle/i, reason: 'That sounds like not knowing what to look for first.' },
];

export function matchMission(text: string): MissionMatch {
  const hit = rules.find((r) => r.words.test(text));
  return hit
    ? { missionId: hit.id, reason: hit.reason }
    : { missionId: 'role-reversal', reason: 'I could not match that to one lesson, so begin here.' };
}
