import { looksHindi, toHindi } from '../mock/hindi';
import { matchMission, missions } from '../mock/missions';
import { RECENT_FROM, reversalEndings, reversalHistory } from '../mock/series';
import { daysThrough, describeEnding, turnsNear } from '../mock/coach';
import type { Candle, CoachReply, Mark, Phase, LessonBeat, Stance, TrainerApi } from './types';
import type { AskInstructor, InstructorContext } from './instructorApi';

/**
 * MOCK INSTRUCTOR. Deterministic rules, no model behind them, except for free questions:
 * pass `askInstructor` and `ask` goes to Sarvam through the backend, falling back to the
 * scripted answers if it fails. It keeps the covered days to itself, exactly as the backend
 * must: a day leaves this module only through `uncoverNext`, and the instructor context is
 * built from uncovered days only.
 */
interface Held {
  history: Candle[]; ending: 'held' | 'gaveWay'; shown: number; endings: number;
  price: number; stance: Stance; committed: boolean; asked: Set<string>;
}

export function createMockApi(latency = 120, askInstructor?: AskInstructor): TrainerApi {
  const sessions = new Map<string, Held>();
  let n = 0;
  const get = (id: string) => {
    const s = sessions.get(id);
    if (!s) throw new Error('Unknown session');
    return s;
  };
  const reply = <T,>(value: T): Promise<T> => new Promise((ok) => setTimeout(() => ok(value), latency));
  const future = (s: Held) => reversalEndings[s.ending];
  const day = (i: number) => RECENT_FROM + i;
  const area = { fromIndex: day(9), toIndex: day(49) };
  const peaks: Mark[] = [13, 29, 45].map((i, n) => ({ day: day(i), label: String(n + 1), side: 'top' }));
  const alongTops = { ...area, low: 411, high: 413 };
  const top = (n: number) => ({ day: peaks[n].day, price: reversalHistory[peaks[n].day].high });

  const lesson: LessonBeat[] = [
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
  ];

  /** Stand-in for the real agent: a few beginner questions, matched by keyword. */
  const answers: { words: RegExp; reply: CoachReply }[] = [
    { words: /हॉलो|खाली|भरी|रंग|khali|bhari|hollow|solid|black|white|colou?r|filled/i, reply: { text: 'Hollow means price ended the day higher than it started. Solid means it ended lower.' } },
    { words: /पतली|patli|wick|thin|tail/i, reply: { text: 'The thin line shows how far price travelled that day. The thick part shows where it started and ended.' } },
    { words: /पट्टी|कैंडल|डंडी|patti|bar\b|candle|what am i looking/i, reply: { text: 'Each bar is one day of price. The further right, the newer. The higher up, the more expensive.' } },
    { words: /रेखा|लाइन|लेवल|rekha|line|level|spot|support|resist/i, reply: { text: 'The line marks a price where things turned around before. Traders call it a level. It is worth watching, not a guarantee.', marks: peaks } },
    { words: /चोटी|peak|1|2|3|three/i, reply: { text: 'These are the three times price climbed to almost the same spot and turned back.', marks: peaks } },
    { words: /छिप|आगे|होगा|aage|hoga|hidden|next|future|happen|up|down|predict/i, reply: { text: 'I will not tell you what is hidden. Look at what price did near this spot before, then make your own call.', marks: peaks } },
    { words: /कैसे|मदद|करूँ|kaise|madad|do|click|help|stuck|start|how/i, reply: { text: 'Press play and watch. When it says "Your turn", the chart is yours. You can also pause and draw on it any time.' } },
  ];

  /** The last 40 days on screen. Covered days are never included: only the uncovered part of the ending. */
  const visibleContext = (s: Held): InstructorContext => {
    const seen = [...s.history, ...future(s).slice(0, s.shown)].slice(-40);
    const r2 = (x: number) => Math.round(x * 100) / 100;
    return {
      lesson: 'When a ceiling becomes a floor (role reversal): price returns to a level it used to turn at',
      visible_candles: seen.map((c) => ({ day: c.index, open: r2(c.open), high: r2(c.high), low: r2(c.low), close: r2(c.close) })),
      learner_level: s.price ? r2(s.price) : null,
      learner_stance: s.committed ? s.stance : null,
      days_uncovered_since_call: s.committed ? s.shown : 0,
    };
  };

  const hints: Partial<Record<Phase, CoachReply[]>> = {
    mark: [{ text: 'Click anywhere along the tops of 1, 2 and 3.', marks: peaks, focus: { ...alongTops, label: 'Click here' } }],
    decide: [{ text: 'Price stopped here three times on the way up, so buyers may step in and push it up again. Or there may be too few of them, and it falls through.', marks: peaks }],
  };

  return {
    listMissions: () => reply(missions),
    matchDifficulty: (text) => reply({ ...matchMission(text), language: looksHindi(text) ? 'hi-IN' : 'en-IN' }),
    replyLanguages: () => reply(['en-IN', 'hi-IN']),
    translate: (texts, to) => reply(to === 'hi-IN' ? texts.map(toHindi) : texts),

    startSession(missionId) {
      if (missionId !== 'role-reversal') return Promise.reject(new Error('Only the role reversal mission is playable in this concept.'));
      const id = `mock-${++n}`;
      sessions.set(id, { history: reversalHistory, ending: 'held', shown: 0, endings: 0, price: 0, stance: 'unsure', committed: false, asked: new Set() });
      return reply({
        id, missionId, history: reversalHistory, viewFrom: RECENT_FROM, covered: reversalEndings.held.length,
        priceRange: { min: 394, max: 427 },
        lesson, lessonFrom: day(4),
        guidedOpening: { text: 'Mark that spot. Click along the tops of 1, 2 and 3 to draw a line.', marks: peaks, focus: { ...alongTops, label: 'Click here' } },
        opening: { text: 'Find the spot where price kept climbing to and dropping from. Click there to draw a line.' },
      });
    },

    reviewLevel(id, price) {
      const s = get(id);
      s.price = price;
      const turns = turnsNear(s.history, price);
      const now = s.history[s.history.length - 1].close;
      if (turns.length >= 2 && Math.abs(now - price) < 6) {
        return reply({ grounded: true, text: now >= price ? 'Good, that is your line. Price is now coming down to it. What do you think it does next?' : 'Good, that is your line. Price is just below it. What do you think it does next?' });
      }
      const move = price < 412 ? 'up' : 'down';
      const why = turns.length < 2 && daysThrough(s.history, price) >= 3 ? 'Price passes straight through your line instead of stopping at it.' : 'Price is not heading back to this spot.';
      return reply({ grounded: false, text: `${why} Try moving it ${move}, to the tops of 1, 2 and 3.`, marks: peaks });
    },

    commitView(id, { stance }) {
      const s = get(id);
      s.stance = stance;
      s.committed = true;
      return reply({ text: 'Your prediction is on the chart. Now uncover the hidden days, one at a time.' });
    },

    uncoverNext(id) {
      const s = get(id);
      const all = future(s);
      const candle = all[s.shown];
      if (!candle) return Promise.reject(new Error('Nothing left to uncover'));
      s.shown++;
      const p = s.price;
      const above = s.history[s.history.length - 1].close >= p;
      const dipped = above ? candle.low < p - 1 && candle.close >= p : candle.high > p + 1 && candle.close <= p;
      const through = above ? candle.close < p : candle.close > p;
      let checkIn: CoachReply | undefined;
      const focus = { fromIndex: candle.index, toIndex: candle.index, low: candle.low, high: candle.high };
      if (through && !s.asked.has('close')) {
        s.asked.add('close');
        checkIn = { text: `Price ended this day ${above ? 'below' : 'above'} your line. Do you still think the same?`, focus };
      } else if (dipped && !s.asked.has('dip')) {
        s.asked.add('dip');
        checkIn = { text: `Price went ${above ? 'below' : 'above'} your line, but came back ${above ? 'above' : 'below'} it by the end of the day. Do you still think the same?`, focus };
      }
      if (s.shown === all.length) s.endings++;
      return reply({ candle, remaining: all.length - s.shown, checkIn });
    },

    answerCheckIn: (_id, answer) =>
      reply({ text: answer === 'same' ? 'Okay. Keep going and see.' : 'Okay, that is on the chart too. Changing your mind for a reason is part of the skill.' }),

    hint(_id, phase, step) {
      const list = hints[phase] ?? [{ text: 'Watch where each candle closes, not only how far it reached.' }];
      return reply(list[Math.min(step, list.length - 1)]);
    },

    async ask(id, question) {
      const language = looksHindi(question) ? 'hi-IN' : 'en-IN';
      const scripted = () => reply({
        ...(answers.find((a) => a.words.test(question))?.reply ?? { text: 'I only know a few answers in this prototype. Try "What is a bar?" or "Why does the line matter?"' }),
        language,
      });
      if (!askInstructor) return scripted();
      try {
        return { text: await askInstructor(question, visibleContext(get(id))), language };
      } catch (error) {
        console.warn('[ChartSense] Sarvam instructor unavailable, using the scripted answer.', error);
        return scripted();
      }
    },

    summarise(id) {
      const s = get(id);
      return reply({
        happened: describeEnding(s.history, future(s), s.price, s.stance),
        takeaway: s.endings > 1
          ? 'Same chart, same prediction, two different endings. Being right once does not prove your reason was good.'
          : 'The chart gave you a reason, not a promise. See how the same chart could have ended another way.',
      });
    },

    startOtherEnding(id) {
      const s = get(id);
      s.ending = s.ending === 'held' ? 'gaveWay' : 'held';
      s.shown = 0;
      s.asked.clear();
      return reply({ covered: future(s).length, opening: { text: 'Same chart, same prediction, but a different ending. Uncover the days again.' } });
    },
  };
}
