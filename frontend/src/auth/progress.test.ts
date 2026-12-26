import { describe, expect, it, vi } from 'vitest';
import { readAuthConfig } from './client';
import { getCloudProgress, progressBody, readCloudCompleted, readCompletedLessons, restoreCompletedLessons } from './progress';

describe('optional account', () => {
  it('accepts only an HTTPS URL and a publishable key', () => {
    expect(readAuthConfig('https://project.supabase.co', 'sb_publishable_example')).toEqual({ url: 'https://project.supabase.co', key: 'sb_publishable_example' });
    for (const key of ['sb_secret_example', 'eyJexample', '', undefined]) expect(readAuthConfig('https://project.supabase.co', key)).toBeNull();
    expect(readAuthConfig('http://project.supabase.co', 'sb_publishable_example')).toBeNull();
    expect(readAuthConfig('https://project.supabase.co/anything', 'sb_publishable_example')).toBeNull();
  });
  it('reads only completed lesson flags', () => {
    const data = new Map([['chartsense.first-visit', 'done'], ['chartsense.lesson-done.role-reversal', '1'], ['chartsense.chats', 'private conversation']]);
    const getItem = vi.fn((key: string) => data.get(key) ?? null);
    expect(readCompletedLessons({getItem})).toEqual(['first', 'role-reversal']);
    expect(getItem).not.toHaveBeenCalledWith('chartsense.chats');
  });
  it('restores additively and ignores unknown or incomplete account rows', () => {
    const data = new Map([['chartsense.lesson-done.role-reversal', '1']]);
    const ids = readCloudCompleted({ lesson_progress: [
      { lesson_id: 'first', completed_at: '2026-12-26T10:00:00Z' },
      { lesson_id: 'support-resistance', completed_at: null },
      { lesson_id: 'unknown', completed_at: '2026-12-26T10:00:00Z' },
    ] });
    expect(ids).toEqual(['first']);
    expect(restoreCompletedLessons({getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value)}, ids)).toBe(1);
    expect(readCompletedLessons({getItem: (key) => data.get(key) ?? null})).toEqual(['first', 'role-reversal']);
  });
  it('sends completion flags only and requires a token', async () => {
    expect(progressBody(['first', 'first'])).toEqual({lesson_progress: [{lesson_id:'first', completed:true}]});
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ lesson_progress: [] }), {status: 200}));
    await expect(getCloudProgress('', ['first'], fetcher)).rejects.toThrow('Sign in');
    expect(fetcher).not.toHaveBeenCalled();
    await getCloudProgress('example-token', ['first'], fetcher);
    expect(fetcher).toHaveBeenCalledWith('/api/me/data', expect.objectContaining({
      method: 'PUT', redirect: 'error',
      headers: expect.objectContaining({ Authorization: 'Bearer example-token' }),
      body: JSON.stringify({ lesson_progress: [{ lesson_id: 'first', completed: true }] }),
    }));
  });
});
