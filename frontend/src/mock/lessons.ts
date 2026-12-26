import type { Candle, CoachReply, LessonBeat, Mark, MissionId, Phase, Stance } from '../api/types';
import { fmt } from './coach';
import {
  BREAKOUT_FROM, breakoutEndings, breakoutHistory, MESSY_FROM, messyEndings, messyHistory, WAITING_FROM, waitingEndings, waitingHistory,
  CEILING_FROM, ceilingEndings, ceilingHistory, RECENT_FROM, reversalEndings, reversalHistory,
} from './series';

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
  /** Everything below is for lessons that depart from "draw a line, will it hold?". */
  line?: false;
  answers?: Record<Stance, string>;
  firstEnding?: 'held' | 'gaveWay';
  /** Said once the line is accepted. */
  accepted?: string;
  /** Said when price pokes through the line but ends the day back on its side. */
  poked?: string;
  happened?(future: Candle[], price: number, stance: Stance): string;
  /** After the first ending, and after both. */
  takeaway?: [string, string];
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
    about: 'The invisible ceiling (resistance): price keeps stopping at the same height and going back down',
    history: ceilingHistory, endings: ceilingEndings, viewFrom: CEILING_FROM, priceRange: { min: 96, max: 118 },
    lessonFrom: day(4),
    lesson: [
      { name: 'A price', shown: day(14), marks: peaks, pointAt: top(0), text: 'This is a price. Each bar is one day. Watch the price climb to here, then fall.' },
      { name: 'Again', shown: day(28), marks: peaks, pointAt: top(1), text: 'It falls, then climbs back to almost the same height, and falls again.' },
      {
        name: 'Guess', shown: day(39), marks: peaks, text: 'Now it is climbing towards that height a third time. What happens when it gets there?',
        ask: [{ id: 'through', label: 'It keeps going up' }, { id: 'down', label: 'It goes back down' }],
      },
      {
        name: 'The ceiling', shown: day(45), marks: peaks, focus: { ...alongTops, label: 'Price keeps stopping here', by: 'instructor' }, pointAt: top(2),
        afterGuess: { through: 'It went back down this time.', down: 'Yes, it went back down.' },
        text: 'Price stopped at the same height three times. Traders call this resistance: an invisible ceiling.',
      },
      { name: 'Back up', shown: ceilingHistory.length, marks: peaks, text: 'One stop could be luck. Three stops make a height worth watching, but not a promise. Price is climbing to it again. You take over from here.' },
    ],
    guidedOpening: { text: 'Mark the ceiling. Click along the tops of 1, 2 and 3 to draw a line.', marks: peaks, focus: { ...alongTops, label: 'Click here' } },
    opening: { text: 'Find the height where price keeps stopping and going back down. Click there to draw a line.' },
    level: 110, where: 'to the tops of 1, 2 and 3.', marks: peaks,
    hints: {
      mark: [{ text: 'Click anywhere along the tops of 1, 2 and 3.', marks: peaks, focus: { ...alongTops, label: 'Click here' } }],
      decide: [{ text: 'Sellers stopped price at this height three times, so they may do it again. Or buyers may finally push through.', marks: peaks }],
    },
  };
}

function falseBreakout(): LessonScript {
  const day = (i: number) => BREAKOUT_FROM + i;
  const stops = numbered([13, 28].map(day), 'top');
  const push: Mark = { day: day(43), label: '3', side: 'top' };
  const marks = [...stops, push];
  const along = { fromIndex: day(9), toIndex: day(56), low: 79.4, high: 80.6 };
  return {
    missionId: 'failed-breakout',
    about: 'The false breakout: price pushes above a height it used to stop at, but does not stay there',
    history: breakoutHistory, endings: breakoutEndings, firstEnding: 'gaveWay', viewFrom: BREAKOUT_FROM, priceRange: { min: 69, max: 90 },
    lessonFrom: day(4),
    lesson: [
      { name: 'Two stops', shown: day(31), marks, text: 'Price climbed to this height twice, at 1 and 2. Both times it went back down.' },
      {
        name: 'It breaks', shown: day(45), marks, pointAt: { day: day(43), price: 82 }, text: 'Now, at 3, it has pushed above that height. What happens next?',
        ask: [{ id: 'stays', label: 'It stays above' }, { id: 'back', label: 'It falls back' }],
      },
      {
        name: 'The trap', shown: day(53), marks, focus: { ...along, label: 'It could not stay above here', by: 'instructor' },
        afterGuess: { stays: 'It fell back this time.', back: 'Yes, it fell back.' }, text: 'Traders call this a false breakout: a push through that does not last.',
      },
      { name: 'The clue', shown: day(53), marks, pointAt: { day: day(44), price: 81.4 }, text: 'One or two days above proves little. Watch where the next days end: above the height, or back under it.' },
      { name: 'Again', shown: breakoutHistory.length, marks, text: 'Price has just pushed above it a second time. You take over from here.' },
    ],
    guidedOpening: { text: 'Mark that height. Click along the tops of 1 and 2 to draw a line.', marks: stops, focus: { ...along, label: 'Click here' } },
    opening: { text: 'Find the height where price stopped twice before it pushed through. Click there to draw a line.' },
    level: 80, where: 'to the tops of 1 and 2.', marks: stops,
    hints: {
      mark: [{ text: 'Click anywhere along the tops of 1 and 2.', marks: stops, focus: { ...along, label: 'Click here' } }],
      decide: [{ text: 'Last time, at 3, price fell back within days. That does not mean it must happen again.', marks }],
    },
    accepted: 'Good, that is your line. Price is just above it again. What do you think happens?',
    answers: { holds: 'It stays above', breaks: 'It falls back under', unsure: 'Not sure' },
    takeaway: [
      'A push through is a question, not an answer. The days after it answer. See how the same push could have ended.',
      'Same push, two endings. That is why people wait to see whether price stays through before trusting it.',
    ],
  };
}

function tooMessy(): LessonScript {
  const day = (i: number) => MESSY_FROM + i;
  const turns = numbered([19, 36].map(day), 'top');
  const start = messyHistory[messyHistory.length - 1].close;
  return {
    missionId: 'insufficient-evidence',
    about: 'Too messy to call: price turns at different heights, so there is no level, and saying "I cannot tell" is a good answer',
    history: messyHistory, endings: messyEndings, viewFrom: MESSY_FROM, priceRange: { min: 43, max: 62 },
    lessonFrom: day(4),
    lesson: [
      { name: 'Look for it', shown: day(23), marks: turns, text: 'Look for a height where price keeps turning, the way you did before.' },
      {
        name: 'Is it there?', shown: day(40), marks: turns, text: 'Do you see one clear height where price keeps turning?',
        ask: [{ id: 'yes', label: 'Yes, I see one' }, { id: 'no', label: 'No, not really' }],
      },
      { name: 'No, really', shown: day(40), marks: turns, afterGuess: { yes: 'It is tempting to find one.', no: 'That is a fair reading.' }, text: 'The turns at 1 and 2 are at different heights, and so are the drops between them. No line fits them well.' },
      { name: 'An answer', shown: messyHistory.length, text: '“I can’t tell from this” is a real answer. You are allowed to skip a chart. You take over from here.' },
    ],
    line: false,
    guidedOpening: { text: 'No line to draw this time. What would you say happens next?' },
    opening: { text: 'This chart has no clear level. What would you say happens next?' },
    level: 0, where: '', marks: turns,
    hints: {},
    answers: { holds: 'It goes up', breaks: 'It goes down', unsure: 'I can’t tell from this' },
    happened(future, _price, stance) {
      const last = future[future.length - 1].close, up = last >= start;
      const closes = [start, ...future.map((c) => c.close)];
      const flips = closes.slice(2).filter((c, i) => (c > closes[i + 1]) !== (closes[i + 1] > closes[i])).length;
      const what = `Price changed direction ${flips} times and ended ${fmt(Math.abs(last - start))} ${up ? 'higher' : 'lower'}.`;
      if (stance === 'unsure') return `You said you could not tell. ${what}`;
      return (stance === 'holds') === up ? `${what} You called it, but nothing on the chart told you so.` : `${what} You called the other way.`;
    },
    takeaway: [
      'A chart does not owe you an answer. Skipping one is a decision too. See how else it could have ended.',
      'The same mess ended higher once and lower once. That is what “not enough to go on” looks like.',
    ],
  };
}

function worthWaiting(): LessonScript {
  const day = (i: number) => WAITING_FROM + i;
  const stops = numbered([13, 29].map(day), 'top');
  const along = { fromIndex: day(9), toIndex: day(44), low: 89.4, high: 90.6 };
  return {
    missionId: 'waiting',
    about: 'Worth waiting for: name the one thing you need to see before acting, then wait until it happens or does not',
    history: waitingHistory, endings: waitingEndings, firstEnding: 'gaveWay', viewFrom: WAITING_FROM, priceRange: { min: 76, max: 98 },
    lessonFrom: day(4),
    lesson: [
      { name: 'Two stops', shown: day(33), marks: stops, text: 'Price stopped at this height twice, at 1 and 2, and went back down.' },
      {
        name: 'The itch', shown: waitingHistory.length, marks: stops, text: 'Now it is climbing back towards it. What would you feel like doing?',
        ask: [{ id: 'jump', label: 'Jump in before it goes' }, { id: 'wait', label: 'Wait for something first' }],
      },
      { name: 'Wait for what?', shown: waitingHistory.length, marks: stops, focus: { ...along, label: 'The height to watch', by: 'instructor' }, afterGuess: { jump: 'That pull is normal.', wait: 'Good. But wait for what?' }, text: 'Waiting only helps if you name one thing you want to see. For example: a day that ends above this height.' },
      { name: 'Your turn', shown: waitingHistory.length, marks: stops, text: 'Going above it for a few hours is not enough. Where the day ends is what counts. You take over from here.' },
    ],
    guidedOpening: { text: 'Mark the height to watch. Click along the tops of 1 and 2 to draw a line.', marks: stops, focus: { ...along, label: 'Click here' } },
    opening: { text: 'Find the height where price stopped twice. Click there to draw a line.' },
    level: 90, where: 'to the tops of 1 and 2.', marks: stops,
    hints: {
      mark: [{ text: 'Click anywhere along the tops of 1 and 2.', marks: stops, focus: { ...along, label: 'Click here' } }],
      decide: [{ text: 'Pick something you will be able to see on the chart, so you know when it has happened.', marks: stops }],
    },
    accepted: 'Good, that is your line. What will you wait to see?',
    answers: { breaks: 'A day that ends above it', holds: 'A day that goes back down from it', unsure: 'Nothing. I would act now' },
    poked: 'Price went above your line, but ended the day back below it. Are you still waiting for the same thing?',
    happened(future, price, stance) {
      const signal = future.findIndex((c) => c.close > price), last = future[future.length - 1].close;
      const pokes = future.slice(0, signal < 0 ? undefined : signal).filter((c) => c.high > price && c.close <= price).length;
      const end = `It finished ${fmt(Math.abs(last - price))} ${last >= price ? 'above' : 'below'} your line.`;
      const first = pokes ? ` Before that, price went above it ${pokes} ${pokes === 1 ? 'time' : 'times'} during the day and fell back.` : '';
      if (stance === 'unsure') return `You did not wait. ${end}`;
      if (stance === 'breaks') return signal < 0 ? `What you waited for never came: no day ended above your line. ${end}` : `What you waited for came on day ${signal + 1}: it ended above your line.${first} ${end}`;
      return signal < 0 ? `It went back down from your line, as you were waiting to see. ${end}` : `It did not turn back for good. On day ${signal + 1} it ended above your line. ${end}`;
    },
    takeaway: [
      'Naming it first kept you from guessing on the days that only looked right. See how the same wait could have ended.',
      'Same wait, two endings. When it never comes, doing nothing is a result too.',
    ],
  };
}

export const lessons: Partial<Record<MissionId, LessonScript>> = {
  'role-reversal': roleReversal(),
  'support-resistance': invisibleCeiling(),
  'failed-breakout': falseBreakout(),
  'insufficient-evidence': tooMessy(),
  waiting: worthWaiting(),
};
