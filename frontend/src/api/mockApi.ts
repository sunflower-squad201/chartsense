import { looksHindi, toHindi } from '../mock/hindi';
import { matchMission, missions } from '../mock/missions';
import { lessons, type LessonScript } from '../mock/lessons';
import { daysThrough, describeEnding, turnsNear } from '../mock/coach';
import type { CoachReply, Mark, Stance, TrainerApi } from './types';
import type { InstructorContext, LiveServices } from './instructorApi';

/**
 * MOCK INSTRUCTOR. Lessons are data (`src/mock/lessons.ts`); the rules here are deterministic.
 * Pass `live` and free questions, translation and language detection go to Sarvam through the
 * backend, each falling back to the scripted behaviour if it fails. Covered days stay in this
 * module, exactly as the backend must keep them: a day leaves only through `uncoverNext`, and
 * the instructor context is built from uncovered days only.
 */
interface Held {
  script: LessonScript; ending: 'held' | 'gaveWay'; shown: number; endings: number;
  price: number; stance: Stance; committed: boolean; asked: Set<string>;
}

const FALLBACK_LANGUAGES = ['en-IN', 'hi-IN'];

/** Stand-in for the real agent: a few beginner questions, matched by keyword. */
const scriptedAnswers = (marks: Mark[]): { words: RegExp; reply: CoachReply }[] => [
  { words: /हॉलो|खाली|भरी|रंग|khali|bhari|hollow|solid|black|white|colou?r|filled/i, reply: { text: 'Hollow means price ended the day higher than it started. Solid means it ended lower.' } },
  { words: /पतली|patli|wick|thin|tail/i, reply: { text: 'The thin line shows how far price travelled that day. The thick part shows where it started and ended.' } },
  { words: /पट्टी|कैंडल|डंडी|patti|bar\b|candle|what am i looking/i, reply: { text: 'Each bar is one day of price. The further right, the newer. The higher up, the more expensive.' } },
  { words: /रेखा|लाइन|लेवल|rekha|line|level|spot|support|resist|ceiling/i, reply: { text: 'The line marks a price where things turned around before. Traders call it a level. It is worth watching, not a guarantee.', marks } },
  { words: /चोटी|peak|1|2|3|three/i, reply: { text: 'The numbers mark the days Sarita is talking about, so you can find them on the chart.', marks } },
  { words: /छिप|आगे|होगा|aage|hoga|hidden|next|future|happen|up|down|predict/i, reply: { text: 'I will not tell you what is hidden. Look at what price did near this spot before, then make your own call.', marks } },
  { words: /कैसे|मदद|करूँ|kaise|madad|do|click|help|stuck|start|how/i, reply: { text: 'Press play and watch. When it says "Your turn", the chart is yours. You can also pause and draw on it any time.' } },
];
const NO_ANSWER = 'I only know a few answers in this prototype. Try "What is a bar?" or "Why does the line matter?"';

export function createMockApi(latency = 120, live?: LiveServices): TrainerApi {
  const sessions = new Map<string, Held>();
  let n = 0;
  const get = (id: string) => {
    const s = sessions.get(id);
    if (!s) throw new Error('Unknown session');
    return s;
  };
  const reply = <T,>(value: T): Promise<T> => new Promise((ok) => setTimeout(() => ok(value), latency));
  const future = (s: Held) => s.script.endings[s.ending];

  /** Sarvam's guess at the language, else the hand-written Hindi check. */
  const languageOf = async (text: string) => {
    const guess = looksHindi(text) ? 'hi-IN' : 'en-IN';
    if (!live) return guess;
    try { return (await live.detect(text)) ?? guess; } catch { return guess; }
  };

  /** The last 40 days on screen. Covered days are never included: only the uncovered part of the ending. */
  const visibleContext = (s: Held): InstructorContext => {
    const seen = [...s.script.history, ...future(s).slice(0, s.shown)].slice(-40);
    const r2 = (x: number) => Math.round(x * 100) / 100;
    return {
      lesson: s.script.about,
      visible_candles: seen.map((c) => ({ day: c.index, open: r2(c.open), high: r2(c.high), low: r2(c.low), close: r2(c.close) })),
      learner_level: s.price ? r2(s.price) : null,
      learner_stance: s.committed ? s.stance : null,
      days_uncovered_since_call: s.committed ? s.shown : 0,
    };
  };
  const homeContext: InstructorContext = {
    lesson: `Home screen. The learner has not opened a lesson yet. Lessons: ${missions.map((m) => `${m.question} (${m.topic})`).join('; ')}`,
    visible_candles: [], learner_level: null, learner_stance: null, days_uncovered_since_call: 0,
  };

  /** The last two exchanges, trimmed, so a follow-up like "and the wicks?" has something to refer to. */
  const chatContext = (earlier: { question: string; answer: string }[]): InstructorContext => {
    const cut = (x: string, n: number) => (x.length > n ? `${x.slice(0, n - 1)}…` : x);
    const recent = earlier.slice(-2).map((e) => `Learner: ${cut(e.question, 160)} / Sarita: ${cut(e.answer, 260)}`);
    if (!recent.length) return homeContext;
    return { ...homeContext, lesson: cut(`${homeContext.lesson}. Earlier in this chat: ${recent.join(' | ')}`, 1500) };
  };

  return {
    listMissions: () => reply(missions),

    async matchDifficulty(text, earlier = []) {
      const match = matchMission(text);
      if (!live) return reply({ ...match, language: looksHindi(text) ? 'hi-IN' : 'en-IN' });
      const [language, answer] = await Promise.all([
        languageOf(text),
        live.ask(text, chatContext(earlier)).catch((error) => { console.warn('[ChartSense] Sarvam instructor unavailable on the home screen.', error); return undefined; }),
      ]);
      return { ...match, language, answer };
    },

    async replyLanguages() {
      if (!live) return reply(FALLBACK_LANGUAGES);
      try { return await live.languages(); } catch { return FALLBACK_LANGUAGES; }
    },

    async translate(texts, to) {
      if (to === 'en-IN') return texts;
      // Hand-written Hindi wins where it exists: a fluent speaker checked it.
      const known = to === 'hi-IN' ? texts.map(toHindi) : [...texts];
      const todo = texts.filter((x, i) => known[i] === x);
      if (!live || todo.length === 0) return reply(known);
      try {
        const done = await live.translate(todo, to);
        const byText = new Map(todo.map((x, i) => [x, done[i]]));
        return known.map((x, i) => (x === texts[i] ? byText.get(x) ?? x : x));
      } catch (error) {
        console.warn('[ChartSense] Sarvam translation unavailable, showing the untranslated text.', error);
        return known;
      }
    },

    startSession(missionId) {
      const script = lessons[missionId];
      if (!script) return Promise.reject(new Error('That lesson is not built yet.'));
      const id = `mock-${++n}`;
      sessions.set(id, { script, ending: script.firstEnding ?? 'held', shown: 0, endings: 0, price: 0, stance: 'unsure', committed: false, asked: new Set() });
      return reply({
        id, missionId, line: script.line !== false,
        answers: script.answers && (['holds', 'breaks', 'unsure'] as const).map((x) => ({ id: x, label: script.answers![x] })),
        history: script.history, viewFrom: script.viewFrom, covered: script.endings.held.length,
        priceRange: script.priceRange, lesson: script.lesson, lessonFrom: script.lessonFrom,
        guidedOpening: script.guidedOpening, opening: script.opening,
      });
    },

    reviewLevel(id, price) {
      const s = get(id);
      const { history, level, where, marks } = s.script;
      s.price = price;
      const turns = turnsNear(history, price);
      const now = history[history.length - 1].close;
      if (turns.length >= 2 && Math.abs(now - price) < 6) {
        return reply({ grounded: true, text: s.script.accepted ?? (now >= price ? 'Good, that is your line. Price is now coming down to it. What do you think it does next?' : 'Good, that is your line. Price is just below it. What do you think it does next?') });
      }
      const move = price < level ? 'up' : 'down';
      const why = turns.length < 2 && daysThrough(history, price) >= 3 ? 'Price passes straight through your line instead of stopping at it.' : 'Price is not heading back to this spot.';
      return reply({ grounded: false, text: `${why} Try moving it ${move}, ${where}`, marks });
    },

    commitView(id, { stance }) {
      const s = get(id);
      s.stance = stance;
      s.committed = true;
      return reply({ text: 'Your answer is on the chart. Watch the hidden days open.' });
    },

    uncoverNext(id) {
      const s = get(id);
      const all = future(s);
      const candle = all[s.shown];
      if (!candle) return Promise.reject(new Error('Nothing left to uncover'));
      s.shown++;
      const p = s.price;
      const history = s.script.history;
      const above = history[history.length - 1].close >= p;
      const drawn = s.script.line !== false;
      const dipped = above ? candle.low < p - 1 && candle.close >= p : candle.high > p + 1 && candle.close <= p;
      const through = above ? candle.close < p : candle.close > p;
      let checkIn: CoachReply | undefined;
      const focus = { fromIndex: candle.index, toIndex: candle.index, low: candle.low, high: candle.high };
      if (drawn && through && !s.asked.has('close')) {
        s.asked.add('close');
        checkIn = { text: `Price ended this day ${above ? 'below' : 'above'} your line. Do you still think the same?`, focus };
      } else if (drawn && dipped && !s.asked.has('dip')) {
        s.asked.add('dip');
        checkIn = { text: s.script.poked ?? `Price went ${above ? 'below' : 'above'} your line, but came back ${above ? 'above' : 'below'} it by the end of the day. Do you still think the same?`, focus };
      }
      if (s.shown === all.length) s.endings++;
      return reply({ candle, remaining: all.length - s.shown, checkIn });
    },

    answerCheckIn: (_id, answer) =>
      reply({ text: answer === 'same' ? 'Okay. Keep going and see.' : 'Okay, that is on the chart too. Changing your mind for a reason is part of the skill.' }),

    hint(id, phase, step) {
      const list = get(id).script.hints[phase] ?? [{ text: 'Watch where each candle closes, not only how far it reached.' }];
      return reply(list[Math.min(step, list.length - 1)]);
    },

    async ask(id, question) {
      const s = get(id);
      const scripted = { ...(scriptedAnswers(s.script.marks).find((a) => a.words.test(question))?.reply ?? { text: NO_ANSWER }) };
      if (!live) return reply({ ...scripted, language: looksHindi(question) ? 'hi-IN' : 'en-IN' });
      const [language, text] = await Promise.all([
        languageOf(question),
        live.ask(question, visibleContext(s)).catch((error) => { console.warn('[ChartSense] Sarvam instructor unavailable, using the scripted answer.', error); return undefined; }),
      ]);
      return text ? { text, language } : { ...scripted, language };
    },

    summarise(id) {
      const s = get(id);
      return reply({
        happened: s.script.happened?.(future(s), s.price, s.stance) ?? describeEnding(s.script.history, future(s), s.price, s.stance),
        takeaway: s.script.takeaway?.[s.endings > 1 ? 1 : 0] ?? (s.endings > 1
          ? 'Same chart, same prediction, two different endings. Being right once does not prove your reason was good.'
          : 'The chart gave you a reason, not a promise. See how the same chart could have ended another way.'),
      });
    },

    startOtherEnding(id) {
      const s = get(id);
      s.ending = s.ending === 'held' ? 'gaveWay' : 'held';
      s.shown = 0;
      s.asked.clear();
      return reply({ covered: future(s).length, opening: { text: 'Same chart, same prediction, but a different ending. Watch the days open again.' } });
    },
  };
}
