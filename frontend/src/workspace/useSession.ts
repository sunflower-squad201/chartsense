import { rememberVoice, voiceOn } from '../voice/narrator';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Candle, type CoachReply, type MissionId, type Phase, type Session, type Stance, type Summary } from '../api';
import type { ChartPoint, Drawing, PinnedNote, Tool } from '../chart/MarketChart';
import { daily, isWeekly, type Timeframe } from '../chart/timeframes';
import { LESSON_CONCEPTS, type LessonId } from '../catalog';
import { assess } from '../learning/assess';
import { accessToken } from '../learning/account';
import { newAttempt, recordAttempt, type SaveState } from '../learning/attempts';
import { trackLearning } from '../sarita/events';

/** The three answers, worded for the side price is coming from. */
export const answersFor = (above: boolean): { id: Stance; label: string }[] => [
  { id: 'holds', label: above ? 'Bounces up' : 'Turns back down' },
  { id: 'breaks', label: above ? 'Falls through' : 'Breaks through' },
  { id: 'unsure', label: 'Not sure' },
];
/** Per lesson: having seen one must not skip the teaching in the next. */
const SEEN = (id: MissionId) => `chartsense.lesson-seen.${id}`;
export const lessonSeen = (id: MissionId) => { try { return localStorage.getItem(SEEN(id)) === '1'; } catch { return false; } };
const markSeen = (id: MissionId) => { try { localStorage.setItem(SEEN(id), '1'); } catch { /* private window: it simply shows again */ } };
/** "Practise on my own" from a recommendation: open straight at the learner's turn. */
export const skipLessonIntro = (id: LessonId) => { if (id !== 'first') markSeen(id); };
const DONE = (id: MissionId) => `chartsense.lesson-done.${id}`;
export const lessonDone = (id: MissionId) => { try { return localStorage.getItem(DONE(id)) === '1'; } catch { return false; } };
const markDone = (id: MissionId) => { try { localStorage.setItem(DONE(id), '1'); } catch { /* offered again */ } };
export type DrawTool = 'hline' | 'trend' | 'zone';
export interface LogEntry { who: 'you' | 'instructor'; text: string }

/** All mission state and rules of progression. Knows nothing about layout. */
export function useSession(missionId: MissionId, onLanguage: (code?: string) => void, learningSession?: () => string | null) {
  const [session, setSession] = useState<Session | null>(null);
  const [failed, setFailed] = useState('');
  const [phase, setPhase] = useState<Phase>('mark');
  const [say, setSay] = useState<CoachReply & { quiet?: boolean }>({ text: '' });
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState(false);

  const [timeframe, setTimeframe] = useState<Timeframe>(daily);
  const [days, setDays] = useState<Candle[]>([]);
  const [cursor, setCursor] = useState(0);
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null);
  const [level, setLevelRaw] = useState<number | null>(null);
  const [doubted, setDoubted] = useState(false);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [pending, setPending] = useState<ChartPoint | null>(null);
  const [stance, setStance] = useState<Stance | null>(null);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState<PinnedNote[]>([]);
  const [checkIn, setCheckIn] = useState(false);
  const [hints, setHints] = useState(0);
  /** Every hint in this run of the lesson, for the attempt record (`hints` restarts per phase). */
  const hintsTotal = useRef(0);
  /** What the line review said about the learner's line: grounded, or kept anyway. Null until reviewed. */
  const grounded = useRef<boolean | null>(null);
  const [saved, setSaved] = useState<SaveState | null>(null);
  /** Position in the lesson, or null once the learner has taken over. */
  const [beatAt, setBeatAt] = useState<number | null>(null);
  /** Bumped to bring the chart back to the default view when words refer to what is in it. */
  const [viewKey, setViewKey] = useState(0);
  const [lessonShown, setLessonShown] = useState(0);
  const [guess, setGuess] = useState('');
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  /** Lines are read aloud, so each beat waits long enough to be heard. */
  const [aloud, setAloudNow] = useState(voiceOn);
  const setAloud = useCallback((on: boolean) => { rememberVoice(on); setAloudNow(on); }, []);
  const [asking, setAsking] = useState(false);
  const [answered, setAnswered] = useState<CoachReply | null>(null);
  const [endings, setEndings] = useState<Summary[]>([]);
  const inFlight = useRef(false);
  /** Hidden days are opening by themselves. The ref is what the loop reads, the state is for the button. */
  const [running, setRunning] = useState(false);
  const going = useRef(false);
  const pace = useRef(speed);
  pace.current = speed;
  const stop = () => { going.current = false; setRunning(false); };
  useEffect(() => () => { going.current = false; }, []);

  const start = session?.history.length ?? 0;
  const total = session ? start + session.covered : 0;
  const above = session && level !== null ? session.history[start - 1].close >= level : true;
  const answers = session?.answers ?? answersFor(above);
  const home = () => { setTimeframe(daily); setViewKey((k) => k + 1); };

  /** Plays the lesson from the start of a beat. */
  const playFrom = (n: number) => {
    if (!session) return;
    home(); setDrawTool(null); setPending(null); setAsking(false); setAnswered(null);
    setLessonShown(n ? session.lesson[n - 1].shown : session.lessonFrom);
    setBeatAt(n);
    setPlaying(true);
  };
  const takeOver = () => {
    markSeen(missionId);
    setBeatAt(null); setPlaying(false);
    if (session && (phase === 'mark' || (!session.line && phase === 'decide')) && level === null) speak(session.guidedOpening);
  };
  const makeGuess = (id: string) => { setGuess(id); setBeatAt((n) => (n ?? 0) + 1); setPlaying(true); };
  const togglePlay = () => { setAsking(false); setAnswered(null); setDrawTool(null); setPending(null); setPlaying(!playing); };
  const openAsk = () => { setPlaying(false); setAnswered(null); setAsking(true); };
  const closeAsk = () => { setAsking(false); setAnswered(null); };
  const ask = (question: string) => run(async () => {
    if (!session || !question.trim()) return;
    setPlaying(false); setAsking(true);
    said(question.trim());
    const r = await api.ask(session.id, question.trim());
    onLanguage(r.language);
    setLog((l) => [...l, { who: 'instructor', text: r.text }]);
    setAnswered(r);
  });

  const speak = useCallback((r: CoachReply) => {
    setSay(r);
    setLog((l) => [...l, { who: 'instructor', text: r.text }]);
  }, []);
  const said = (text: string) => setLog((l) => [...l, { who: 'you', text }]);

  /** One request at a time, one place for failures. */
  const run = async (job: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed('');
    try { await job(); } catch { setFailed('The instructor did not answer. Your work is still here, so try that again.'); }
    finally { inFlight.current = false; setBusy(false); }
  };

  const load = useCallback(() => {
    let current = true;
    setFailed('');
    api.startSession(missionId).then((s) => {
      if (!current) return;
      setSession(s); setDays(s.history); setCursor(s.history.length); setTimeframe(daily);
      setPhase(s.line ? 'mark' : 'decide'); setDrawTool(null); setLevelRaw(null); setDoubted(false); setDrawings([]); setPending(null);
      setStance(null); setReason(''); setNotes([]); setCheckIn(false); setHints(0); setEndings([]); setLog([]);
      hintsTotal.current = 0; grounded.current = null; setSaved(null);
      speak(s.opening);
      setAsking(false); setAnswered(null);
      if (!lessonSeen(missionId)) { setLessonShown(s.lessonFrom); setBeatAt(0); setPlaying(true); } else { setBeatAt(null); setPlaying(false); }
    }).catch(() => current && setFailed('This mission could not be loaded.'));
    return () => { current = false; };
  }, [missionId, speak]);
  useEffect(load, [load]);

  const beat = beatAt !== null && session ? session.lesson[beatAt] : null;
  const settling = beat !== null && lessonShown !== beat.shown;
  const spoken = beat ? [beat.afterGuess?.[guess], beat.text].filter(Boolean).join(' ') : '';

  // Playback: uncover day by day, leave time to read, move on. A beat that asks something waits.
  useEffect(() => {
    if (!beat || !playing) return;
    if (settling) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || lessonShown > beat.shown) { setLessonShown(beat.shown); return; }
      const t = setTimeout(() => setLessonShown(lessonShown + 1), beat.shown - lessonShown > 6 || beatAt! < 3 ? 150 / speed : 420 / speed);
      return () => clearTimeout(t);
    }
    if (beat.ask) return;
    const t = setTimeout(() => (beatAt! + 1 < session!.lesson.length ? setBeatAt(beatAt! + 1) : takeOver()), aloud ? 2200 + spoken.length * 80 : (1400 + spoken.length * 42) / speed);
    return () => clearTimeout(t);
  });

  const setLevel = (price: number) => {
    if (!session || phase !== 'mark') return;
    setLevelRaw(Math.round(price * 10) / 10);
    setDoubted(false);
  };

  const keepLevel = (insist = false) => run(async () => {
    if (!session || level === null) return;
    const r = await api.reviewLevel(session.id, level);
    said(`Line at ${level.toFixed(1)}`);
    if (!r.grounded && !insist) { speak(r); setDoubted(true); return; }
    grounded.current = r.grounded;
    speak(r.grounded ? r : { text: 'Okay, your line stays. What do you think price does next?' });
    setPhase('decide');
    setHints(0);
  });

  const commit = () => run(async () => {
    if (!session || !stance) return;
    const label = answers.find((s) => s.id === stance)!.label;
    const r = await api.commitView(session.id, { stance, reason: reason.trim() });
    said(reason.trim() ? `${label}. ${reason.trim()}` : label);
    void saveAttempt(stance, reason);
    setNotes([{ afterDay: start, title: label, words: reason.trim() }]);
    setCursor(start);
    speak(r);
    setPhase('see');
    autoplay.current = true;
  });

  /**
   * One step is one day, or the rest of the week on a weekly chart. With `keepGoing`, days open by
   * themselves until there is something to decide, the learner pauses, or the days run out.
   */
  const uncover = (keepGoing = false) => run(async () => {
    if (!session) return;
    going.current = keepGoing;
    setRunning(keepGoing);
    let more = true;
    while (more) {
      const r = await api.uncoverNext(session.id);
      const count = r.candle.index + 1;
      setDays((d) => [...d, r.candle]);
      setCursor(count);
      setCheckIn(!!r.checkIn);
      if (r.checkIn) speak(r.checkIn);
      else {
        const gap = r.candle.close - (level ?? 0);
        if (level === null) setSay({ quiet: true, text: r.candle.close >= r.candle.open ? 'That day ended higher than it started.' : 'That day ended lower than it started.' });
        else setSay({ quiet: true, text: `Price ended ${isWeekly(timeframe) ? 'the week' : 'the day'} ${Math.abs(gap).toFixed(1)} ${gap >= 0 ? 'above' : 'below'} your line.` });
      }
      if (r.remaining === 0) {
        const s = await api.summarise(session.id);
        setEndings((e) => [...e, s]);
        setCheckIn(false);
        stop();
        speak({ text: s.takeaway });
        setPhase('done');
        markDone(missionId);
        return;
      }
      more = !r.checkIn && ((isWeekly(timeframe) && count % 5 !== 0) || going.current);
      if (more && going.current) { await new Promise((ok) => setTimeout(ok, 420 / pace.current)); more = going.current; }
    }
    stop();
  });
  /** After a prediction the days start by themselves: the learner already pressed the button that says so. */
  const autoplay = useRef(false);
  useEffect(() => {
    if (phase !== 'see' || busy || !autoplay.current) return;
    autoplay.current = false;
    const t = setTimeout(() => void uncover(true), 900);
    return () => clearTimeout(t);
  });
  const playOn = () => { if (going.current) stop(); else if (cursor < days.length) setCursor(days.length); else void uncover(true); };

  /** Moves the cover. Backwards is always free; forwards past the frontier needs a view first. */
  const moveTo = (n: number) => {
    if (n <= days.length) { setCursor(Math.max(12, n)); return; }
    if (phase === 'see') void uncover();
  };
  const stride = isWeekly(timeframe) ? 5 : 1;
  const next = () => (cursor < days.length ? setCursor(Math.min(days.length, (Math.floor(cursor / stride) + 1) * stride)) : void uncover());
  const back = () => moveTo((Math.ceil(cursor / stride) - 1) * stride);

  const answer = (a: 'same' | 'changed') => run(async () => {
    if (!session) return;
    const r = await api.answerCheckIn(session.id, a);
    said(a === 'same' ? 'Still think so' : 'Changed my mind');
    setCheckIn(false);
    if (a === 'changed') setNotes((n) => [n[0], { afterDay: days.length, title: 'Changed my mind', words: '' }]);
    speak(r);
    autoplay.current = true;
  });

  const hint = () => run(async () => {
    if (!session) return;
    home();
    speak(await api.hint(session.id, phase, hints));
    setHints((h) => h + 1);
    hintsTotal.current++;
    trackLearning({ name: 'hint_requested', lesson: missionId, phase });
  });

  /**
   * The learner's call is one practice attempt: assessed from what they did before anything was
   * uncovered (learning/assess.ts), kept in this browser, and saved to their account when signed in.
   * The reason text is used only to see that one was given; it is never stored or sent.
   */
  const saveAttempt = async (chosen: Stance, why: string) => {
    const assessment = assess({ lesson: missionId, stance: chosen, lineGrounded: session?.line ? grounded.current : null, reason: why });
    const body = newAttempt({ lesson: missionId, stance: chosen, hints: hintsTotal.current, concepts: LESSON_CONCEPTS[missionId], assessment, sessionId: learningSession?.() });
    trackLearning({ name: 'practice_attempted', lesson: missionId, assessment, hints_used: body.hints_used });
    try {
      const where = await recordAttempt(body, missionId, { store: localStorage, token: await accessToken() });
      setSaved(where);
      trackLearning({ name: 'progress_saved', where });
    } catch { setSaved('browser'); }
  };

  const otherEnding = () => run(async () => {
    if (!session) return;
    const r = await api.startOtherEnding(session.id);
    setDays(session.history); setCursor(start); setNotes((n) => n.slice(0, 1)); setCheckIn(false);
    setPhase('see');
    speak(r.opening);
    autoplay.current = true;
  });

  /** Drawn in one press, drag and release. */
  const drawShape = (a: ChartPoint, b: ChartPoint) => {
    if (drawTool !== 'trend' && drawTool !== 'zone') return;
    setDrawings((d) => [...d, { id: Date.now(), kind: drawTool, a, b }]);
    setPending(null);
    setDrawTool(null);
  };
  // Escape puts the drawing tool down.
  useEffect(() => {
    if (!drawTool) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPending(null); setDrawTool(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawTool]);
  const point = (pt: ChartPoint) => {
    if (drawTool === 'hline') { setDrawings((d) => [...d, { id: Date.now(), kind: 'hline', a: pt, b: pt }]); setDrawTool(null); return; }
    if (!pending) { setPending(pt); return; }
    setDrawings((d) => [...d, { id: Date.now(), kind: drawTool ?? 'trend', a: pending, b: pt }]);
    setPending(null);
    setDrawTool(null);
  };
  const undo = () => { if (pending) { setPending(null); setDrawTool(null); } else setDrawings((d) => d.slice(0, -1)); };

  const tool: Tool = drawTool ?? (beatAt === null && phase === 'mark' ? 'level' : 'look');
  return {
    session, failed, phase, log, answers, above, viewKey, beat, beatAt, settling, playing, speed, setSpeed, aloud, setAloud, togglePlay, playFrom, takeOver, makeGuess, asking, answered, openAsk, closeAsk, ask,
    pointer: beat ? (settling || !beat.pointAt ? 'latest' as const : beat.pointAt) : null,
    say: (answered ?? (beat ? { ...beat, text: settling && beat.afterGuess ? 'Let\'s see…' : spoken } : say)) as CoachReply & { quiet?: boolean }, busy, total, start, days: useMemo(() => days.slice(0, beat ? lessonShown : cursor), [days, beat, lessonShown, cursor]), revealed: days.length, cursor,
    timeframe, setTimeframe, tool, drawTool, setDrawTool: (t: DrawTool | null) => { setPlaying(false); setDrawTool(t); setPending(null); },
    level, setLevel, doubted, keepLevel, drawings, pending, point, undo, canUndo: !!pending || drawings.length > 0,
    stance, setStance, reason, setReason, commit, notes, saved, checkIn, answer, next, back, playOn, running, drawShape, moveTo, hint, hints, endings, otherEnding, restart: load,
  };
}
export type SessionState = ReturnType<typeof useSession>;
