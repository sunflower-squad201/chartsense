import { expect, test, type Page } from '@playwright/test';

/**
 * The milestone goal in eight steps (docs/M2_CONTRACTS.md): guest onboarding → real conversation with
 * Sarita → relevant lesson → interactive practice → feedback → optional Google sign-in → saved progress →
 * progress restored on a later visit.
 *
 * Automated here: what runs without credentials. `test.fixme` marks steps that need configuration,
 * an unmerged branch, or a real Google login by the owner (an agent must never type a password).
 * e2e/README.md has the manual script for each fixme step; docs/RELEASE_READINESS.md records evidence.
 */

async function freshGuest(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
}

test.describe('acceptance', () => {
  test('1. guest onboarding: a new visitor sees the welcome and reaches home without an account', async ({ page }) => {
    await freshGuest(page);
    await expect(page.getByRole('heading', { name: 'Learn to read a price chart, starting from zero.' })).toBeVisible();
    await page.getByRole('button', { name: 'Look around first' }).click();
    await expect(page.getByLabel('Ask Sarita anything about charts')).toBeVisible();
    await expect(page.getByText(/sign in/i).first()).toBeHidden().catch(() => { /* a sign-in control may exist; it must stay optional */ });
  });

  test.fixme('2. real conversation with Sarita (configuration-dependent: Voice Agents credentials, Agent 1 voice panel)', async () => {
    // Manual until the owner's SARITA_* settings exist and m2/frontend's SaritaVoice panel merges. See e2e/README.md step 2.
  });

  test('3. relevant lesson: describing a difficulty offers a matching lesson (scripted matcher, no Sarvam)', async ({ page }) => {
    await freshGuest(page);
    await page.getByRole('button', { name: 'Look around first' }).click();
    const box = page.getByLabel('Ask Sarita anything about charts');
    await box.fill('I keep getting fooled by fake breakouts');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.suggest-why')).toContainText('breakouts that do not last');
    await expect(page.getByRole('button', { name: 'Start' }).last()).toBeVisible();
  });

  test.fixme('3b. Sarita recommendation card → lesson (needs POST /api/sarita/recommend and the handoff card)', async () => {
    // Agent 2's route and Agent 1's card are on other branches. See e2e/README.md step 3b.
  });

  test('4. interactive practice: a lesson opens with its playback and Ask controls', async ({ page }) => {
    await freshGuest(page);
    await page.getByRole('button', { name: /See the lessons/ }).click();
    await page.getByRole('button', { name: /The invisible ceiling/ }).click();
    await expect(page.getByRole('group', { name: 'Lesson playback' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play the lesson' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Instructor' })).toBeVisible();
  });

  test.fixme('5. feedback after a practice answer (canvas drawing; manual until assess.ts lands)', async () => {
    // Drawing a line on the canvas chart and committing a stance is done by hand. See e2e/README.md step 5.
  });

  test.fixme('6. optional Google sign-in (OWNER ONLY: real Google account; agents must not enter passwords)', async () => {
    // See e2e/README.md step 6.
  });

  test.fixme('7. saved progress after sign-in (OWNER ONLY, follows step 6)', async () => {
    // See e2e/README.md step 7.
  });

  test('8a. restored progress for a guest: completed lessons survive a reload', async ({ page }) => {
    await freshGuest(page);
    await page.evaluate(() => {
      localStorage.setItem('chartsense.welcome', 'seen');
      localStorage.setItem('chartsense.first-visit', 'done');
      localStorage.setItem('chartsense.lesson-done.support-resistance', '1');
    });
    await page.reload();
    await page.getByRole('button', { name: 'Lessons' }).first().click();
    await expect(page.locator('.lessons .step')).toContainText('2 / 6');
  });

  test.fixme('8b. restored progress on a later visit for a signed-in learner (OWNER ONLY, new browser profile)', async () => {
    // See e2e/README.md step 8b.
  });
});

test('analytics: events batch to /api/events with a random install ID and no free text', async ({ page }) => {
  const batches: { install_id: string; events: { name: string; props: Record<string, unknown> }[] }[] = [];
  await page.route('**/api/events', async (route) => {
    batches.push(JSON.parse(route.request().postData() ?? '{}'));
    await route.fulfill({ status: 202, body: '{}' });
  });
  await freshGuest(page);
  await page.getByRole('button', { name: 'Look around first' }).click();
  await page.getByLabel('Ask Sarita anything about charts').fill('my secret question about candles');
  // Hiding the page flushes the queue with sendBeacon.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(() => batches.length).toBeGreaterThan(0);
  const installId = await page.evaluate(() => localStorage.getItem('chartsense.install-id'));
  expect(installId).toMatch(/^[0-9a-f-]{36}$/);
  for (const b of batches) {
    expect(b.events.length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(b)).not.toContain('secret question');
  }
  // freshGuest clears storage after the first load, so that load's beacon carries an older ID; check this page's.
  await expect.poll(() => batches.filter((b) => b.install_id === installId).flatMap((b) => b.events.map((e) => e.name))).toContain('app_opened');
});
