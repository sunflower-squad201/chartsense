import { createHttpApi } from './httpApi';
import { createMockApi } from './mockApi';
import type { TrainerApi } from './types';

const baseUrl = import.meta.env.VITE_LESSON_API_BASE_URL as string | undefined;

/** The only place that decides between mock and real. Components import `api`. */
export const api: TrainerApi = baseUrl ? createHttpApi(baseUrl) : createMockApi();
export const usesMockLessons = !baseUrl;
export * from './types';
