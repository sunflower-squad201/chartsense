/** The contract between the frontend and whatever plays the instructor. */

export interface Ohlc { open: number; high: number; low: number; close: number }
/** One trading day. `intraday` holds its 32 fifteen-minute bars, so every timeframe is built from data already uncovered. */
export interface Candle extends Ohlc { index: number; intraday?: Ohlc[] }

export type MissionId = 'support-resistance' | 'role-reversal' | 'failed-breakout' | 'insufficient-evidence' | 'waiting';

export interface Mission {
  id: MissionId;
  /** The mission as a question a beginner could ask out loud. */
  question: string;
  /** The term a trader would use for it. */
  topic: string;
  practice: string;
  preview: { candles: Candle[]; covered: number };
  playable: boolean;
}

export interface MissionMatch {
  missionId: MissionId; reason: string;
  /** Detected from the learner's words. */ language?: string;
  /** A direct answer when the learner asked a question, in their language. */ answer?: string;
}

export type Stance = 'holds' | 'breaks' | 'unsure';
export type Phase = 'mark' | 'decide' | 'see' | 'done';

/** An area the instructor wants the learner to look at, drawn on the chart. Indexes are days. */
export interface Focus { fromIndex: number; toIndex: number; low: number; high: number; label?: string; by?: 'instructor' }
/** A numbered or named pointer on one day, so words like "peak 2" always have something to point to. */
export interface Mark { day: number; label: string; side: 'top' | 'bottom' }

export interface CoachReply { text: string; focus?: Focus; marks?: Mark[]; spotlight?: 'cover' }

/**
 * One beat of a lesson. A lesson is a list of events replayed on the live chart, not a video:
 * uncover up to `shown`, move the instructor's pointer, say `text`.
 */
export interface LessonBeat extends CoachReply {
  /** Name on the timeline. */
  name: string;
  /** Days of history visible once this beat has played. */
  shown: number;
  /** Where the instructor points. Left out, the pointer follows the newest candle. */
  pointAt?: { day: number; price: number };
  /** Stops the lesson and hands over to the learner. */
  ask?: { id: string; label: string }[];
  /** Said first, depending on what was guessed in the step before. */
  afterGuess?: Record<string, string>;
}

export interface Session {
  id: string;
  /** False when there is no level worth drawing: the learner goes straight to their call. */
  line: boolean;
  /** Wording for the three calls, when the usual ones do not fit the lesson. */
  answers?: { id: Stance; label: string }[];
  missionId: MissionId;
  history: Candle[];
  /** Where the default view starts. Earlier days are there to scroll back to. */
  viewFrom: number;
  /** How many days are hidden. Their values are never sent until uncovered. */
  covered: number;
  priceRange: { min: number; max: number };
  /** The guided part, replayed on this mission's own past. */
  lesson: LessonBeat[];
  /** Days visible before the first beat plays. */
  lessonFrom: number;
  /** The first task straight after the lesson, with the pointers still up. */
  guidedOpening: CoachReply;
  /** The first task for someone who skipped it or has been here before. */
  opening: CoachReply;
}

export interface LevelReview extends CoachReply { grounded: boolean }
export interface Uncovered { candle: Candle; remaining: number; checkIn?: CoachReply }
export interface Summary { happened: string; takeaway: string }

export interface TrainerApi {
  listMissions(): Promise<Mission[]>;
  /** `earlier` is the conversation so far on the home screen, oldest first, so follow-ups make sense. */
  matchDifficulty(text: string, earlier?: { question: string; answer: string }[]): Promise<MissionMatch>;
  startSession(missionId: MissionId): Promise<Session>;
  reviewLevel(sessionId: string, price: number): Promise<LevelReview>;
  /** The learner takes a position. `reason` may be empty. */
  commitView(sessionId: string, view: { stance: Stance; reason: string }): Promise<CoachReply>;
  uncoverNext(sessionId: string): Promise<Uncovered>;
  answerCheckIn(sessionId: string, answer: 'same' | 'changed'): Promise<CoachReply>;
  hint(sessionId: string, phase: Phase, step: number): Promise<CoachReply>;
  /** A free question, asked with the lesson paused. */
  ask(sessionId: string, question: string): Promise<CoachReply & { language?: string }>;
  /** Codes the backend can reply in. */
  replyLanguages(): Promise<string[]>;
  /** English to the learner's language, in order. The backend should cache: lesson text repeats for everyone. */
  translate(texts: string[], to: string): Promise<string[]>;
  summarise(sessionId: string): Promise<Summary>;
  /** Same history and same decision, a different continuation. */
  startOtherEnding(sessionId: string): Promise<{ covered: number; opening: CoachReply }>;
}
