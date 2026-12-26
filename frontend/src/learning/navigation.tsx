import { createContext, useContext } from 'react';
import type { LessonId } from '../catalog';
import type { SessionSource } from './sessions';

/** How a lesson was opened, so the lesson can record where the journey came from. */
export interface OpenHow { source: SessionSource; recommendationId?: string | null; practiseOnly?: boolean }
export interface LearningNav {
  openLesson(id: LessonId, how: OpenHow): void;
  /** The lesson path, in order, with names a learner recognises. */
  lessons: { id: LessonId; name: string; done: boolean }[];
}

const Ctx = createContext<LearningNav | null>(null);
/** Provided once by the app shell; null in isolated screens, where handoff buttons are hidden. */
export const LearningNavProvider = Ctx.Provider;
export const useLearningNav = () => useContext(Ctx);
