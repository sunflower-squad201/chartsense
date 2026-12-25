import type { Candle, CoachReply, LessonBeat, Mark, MissionId, Phase } from '../api/types';
import { CEILING_FROM, ceilingEndings, ceilingHistory, RECENT_FROM, reversalEndings, reversalHistory } from './series';

/**
 * Everything one playable lesson needs. The mock instructor reads these; it holds no lesson of its own.
 * `endings` stay inside the mock: a day leaves only through `uncoverNext`.
 */
export interface LessonScript {
  missionId: MissionId;
  /** What the lesson teaches, as told to the Sarvam instructor. */
  about: string;
  history: Candle[];
  endings: Record<'held' | 'gaveWay', Candle[]>;
  viewFrom: number;
  priceRange: { min: number; max: number };
  lesson: LessonBeat[];
  lessonFrom: number;
  guidedOpening: CoachReply;
  opening: CoachReply;
  /** The level a well-placed line sits near. */
  level: number;
  /** Where to move a misplaced line, finishing "Try moving it up/down, …". */
  where: string;
  /** The numbered stops the lesson points at. */
  marks: Mark[];
  hints: Partial<Record<Phase, CoachReply[]>>;
}

/** Numbered pointers on the given days, the three stops each lesson is about. */
const numbered = (days: number[], side: Mark['side']): Mark[] => days.map((day, n) => ({ day, label: String(n + 1), side }));

function roleReversal(): LessonScript {
  const day = (i: number) => RECENT_FROM + i;
  const area = { fromIndex: day(9), toIndex: day(49) };
  const peaks = numbered([13, 29, 45].map(day), 'top');
  const alongTops = { ...area, low: 411, high: 413 };
  const top = (n: number) => ({ day: peaks[n].day, price: reversalHistory[peaks[n].day].high });
  return {
    missionId: 'role-reversal',
    about: 'When a ceiling becomes a floor (role reversal): price returns to a level it used to turn at',
    history: reversalHistory, endings: reversalEndings, viewFrom: RECENT_FROM, priceRange: { min: 394, max: 427 },
    lessonFrom: day(4),
    lesson: [
      { name: 'A price', shown: day(14), marks: peaks, text: 'This is a price. Each bar is one day. Watch it climb to here.' },
      { name: 'Same spot', shown: day(30), marks: peaks, text: 'It drops, then climbs back to almost the same spot.' },
      {
        name: 'Guess', shown: day(46), marks: peaks, text: 'It drops again, and now it is back at that spot. What happens next?',
        ask: [{ id: 'up', label: 'It goes up' }, { id: 'down', label: 'It goes down' }],
      },
      {
        name: 'The clue', shown: day(50), marks: peaks, focus: { ...alongTops, label: 'Price keeps turning back here', by: 'instructor' }, pointAt: top(1),
        afterGuess: { up: 'It went down this time.', down: 'Yes, down.' },
        text: 'Price had already turned back here at 1 and 2. That repeat is the clue.',
      },
      { name: 'Back down', shown: reversalHistory.length, marks: peaks, text: 'Later it pushed past that spot. Now it is falling back towards it. You take over from here.' },
    ],
    guidedOpening: { text: 'Mark that spot. Click along the tops of 1, 2 and 3 to draw a line.', marks: peaks, focus: { ...alongTops, label: 'Click here' } },
    opening: { text: 'Find the spot where price kept climbing to and dropping from. Click there to draw a line.' },
    level: 412, where: 'to the tops of 1, 2 and 3.', marks: peaks,
    hints: {
      mark: [{ text: 'Click anywhere along the tops of 1, 2 and 3.', marks: peaks, focus: { ...alongTops, label: 'Click here' } }],
      decide: [{ text: 'Price stopped here three times on the way up, so buyers may step in and push it up again. Or there may be too few of them, and it falls through.', marks: peaks }],
    },
  };
}

function invisibleCeiling(): LessonScript {
  const day = (i: number) => CEILING_FROM + i;
  const peaks = numbered([13, 27, 41].map(day), 'top');
  const alongTops = { fromIndex: day(9), toIndex: day(49), low: 109.5, high: 110.5 };
  const top = (n: number) => ({ day: peaks[n].day, price: ceilingHistory[peaks[n].day].high });
  return {
    missionId: 'support-resistance',
    about: 'The invisible ceiling (resistance): price keeps stopping at the same height and turning down',
    history: ceilingHistory, endings: ceilingEndings, viewFrom: CEILING_FROM, priceRange: { min: 96, max: 118 },
    lessonFrom: day(4),
    lesson: [
      { name: 'A price', shown: day(14), marks: peaks, pointAt: top(0), text: 'This is a price. Each bar is one day. Watch it climb to here, then turn down.' },
      { name: 'Again', shown: day(28), marks: peaks, pointAt: top(1), text: 'It falls, then climbs back to almost the same height, and turns down again.' },
      {
        name: 'Guess', shown: day(39), marks: peaks, text: 'Now it is climbing towards that height a third time. What happens when it gets there?',
        ask: [{ id: 'through', label: 'It keeps going up' }, { id: 'down', label: 'It turns down' }],
      },
      {
        name: 'The ceiling', shown: day(45), marks: peaks, focus: { ...alongTops, label: 'Price keeps stopping here', by: 'instructor' }, pointAt: top(2),
        afterGuess: { through: 'It turned down this time.', down: 'Yes, it turned down.' },
        text: 'Price stopped at the same height three times. Traders call this resistance: an invisible ceiling.',
      },
      { name: 'Back up', shown: ceilingHistory.length, marks: peaks, text: 'One stop could be luck. Three stops make a height worth watching, but not a promise. Price is climbing to it again. You take over from here.' },
    ],
    guidedOpening: { text: 'Mark the ceiling. Click along the tops of 1, 2 and 3 to draw a line.', marks: peaks, focus: { ...alongTops, label: 'Click here' } },
    opening: { text: 'Find the height where price keeps stopping and turning down. Click there to draw a line.' },
    level: 110, where: 'to the tops of 1, 2 and 3.', marks: peaks,
    hints: {
      mark: [{ text: 'Click anywhere along the tops of 1, 2 and 3.', marks: peaks, focus: { ...alongTops, label: 'Click here' } }],
      decide: [{ text: 'Sellers stopped price at this height three times, so they may do it again. Or buyers may finally push through.', marks: peaks }],
    },
  };
}

export const lessons: Partial<Record<MissionId, LessonScript>> = {
  'role-reversal': roleReversal(),
  'support-resistance': invisibleCeiling(),
};
