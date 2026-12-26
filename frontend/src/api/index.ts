import { createHttpApi } from './httpApi';
import { createLiveServices } from './instructorApi';
import { createMockApi } from './mockApi';
import type { TrainerApi } from './types';

const baseUrl = import.meta.env.VITE_LESSON_API_BASE_URL as string | undefined;
/** Questions, translation and language detection go to Sarvam through FastAPI unless VITE_SARVAM_INSTRUCTOR=off. */
export const usesLiveInstructor = import.meta.env.VITE_SARVAM_INSTRUCTOR !== 'off';
const live = usesLiveInstructor ? createLiveServices(import.meta.env.VITE_API_BASE_URL) : undefined;

/** The only place that decides between mock and real. Components import `api`. */
export const api: TrainerApi = baseUrl ? createHttpApi(baseUrl) : createMockApi(120, live);
/** Sarvam Saaras speech to text, when the backend is connected. Otherwise the browser's own recogniser. */
export const transcribe = live?.transcribe;
/** Sarita's voice (Sarvam Bulbul), when the backend is connected. */
export const speak = live?.speak;
/** The Sarvam instructor, for questions outside a lesson such as the market workspace. */
export const askInstructor = live?.ask;
export const usesMockLessons = !baseUrl;
export * from './types';
