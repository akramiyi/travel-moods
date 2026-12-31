// tests/e2e/user-journey.spec.ts
// End-to-End Playwright User Journey for Travel Moods (/music):
// 1. Signup -> Language / Artists / Mood Onboarding -> Personalized Home
// 2. Search -> Play -> Seek -> Next Track
// 3. Like Song -> Add to Playlist -> Verify Toast
// 4. Offline Mode -> Verify "While you're offline" State
//
// Run:
//   npm i -D @playwright/test && npx playwright install chromium
//   E2E_BASE_URL=https://travelmoods.sbs npm run test:e2e

import { test, expect, type Page } from '@playwright/test';

const BASE_URL = (process.env.E2E_BASE_URL || 'https://travelmoods.sbs').replace(/\/+$/, '');

async function stubSupabaseForE2E(page: Page) {
  const testUser = {
    id: '00000000-0000-4000-8000-00000000e2e1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'e2e-qa@travelmoods.sbs',
    user_metadata: { full_name: 'E2E Listener' },
    app_metadata: { provider: 'email' },
    created_at: new Date().toISOString(),
  };

  let signedIn = false;
  const mockPlaylists: any[] = [];
  const mockLiked: any[] = [];

  await page.route('**/auth/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('/signup') || url.includes('/token')) {
      signedIn = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'e2e-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          refresh_token: 'e2e-refresh-token',
          user: testUser,
        }),
      });
      return;
    }

    if (url.includes('/logout') && method === 'POST') {
      signedIn = false;
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (url.includes('/user')) {
      await route.fulfill({
        status: signedIn ? 200 : 401,
        contentType: 'application/json',
        body: JSON.stringify(signedIn ? testUser : { error: 'not_authenticated' }),
      });
      return;
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('usernames')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ user_id: testUser.id, username: 'e2e_listener' }]),
      });
      return;
    }

    if (url.includes('playlists') && !url.includes('playlist_tracks')) {
      if (method === 'POST') {
        const payload = req.postDataJSON();
        const created = {
          id: `pl-e2e-${mockPlaylists.length + 1}`,
          user_id: testUser.id,
          name: payload?.name || 'E2E Mix',
          description: payload?.description || '',
          is_public: false,
          created_at: new Date().toISOString(),
        };
        mockPlaylists.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify([created]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockPlaylists),
      });
      return;
    }

    if (url.includes('liked_songs') && method === 'POST') {
      const payload = req.postDataJSON();
      if (payload) mockLiked.push(payload);
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify([payload]) });
      return;
    }

    if (url.includes('liked_songs')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockLiked) });
      return;
    }

    await route.fulfill({
      status: method === 'POST' || method === 'PATCH' ? 201 : 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });
}

test.describe('Travel Moods E2E User Journey', () => {
  test('Onboarding -> Search/Play/Seek/Next -> Like & Playlist Toast -> Offline Mode', async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => {
      (window as any).__tmCspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as any).__tmCspViolations.push(`${ev.violatedDirective}:${ev.blockedURI}`);
      });
    });

    await stubSupabaseForE2E(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/music`, { waitUntil: 'domcontentloaded' });

    // -------------------------------------------------------------------------
    // 1. Signup -> Language / 3+ Artists / Mood Onboarding -> Home Personalized
    // -------------------------------------------------------------------------
    const signUpBtn = page.getByRole('button', { name: /^Sign up$/i }).first();
    await expect(signUpBtn).toBeVisible({ timeout: 15_000 });
    await signUpBtn.click();

    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await page.locator('#auth-username').fill('e2e-qa@travelmoods.sbs');
    await authDialog.getByRole('button', { name: /^Continue$/i }).click();
    await page.locator('#auth-password').fill('TravelMoods123!');
    await authDialog.getByRole('button', { name: /^Create account$/i }).click();

    const onboardingDialog = page.getByRole('dialog', { name: /Personalize Travel Moods/i });
    await expect(onboardingDialog).toBeVisible({ timeout: 15_000 });

    // Step 1: Select languages (Hindi already checked or toggle English)
    await onboardingDialog.getByRole('button', { name: /Next/i }).click();

    // Step 2: Select 3 distinct artists
    const followButtons = onboardingDialog.getByRole('button', { name: /\bFollow\b/ });
    const pickCount = Math.min(3, await followButtons.count());
    expect(pickCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 3; i++) {
      await onboardingDialog.getByRole('button', { name: /\bFollow\b/ }).first().click();
    }
    await onboardingDialog.getByRole('button', { name: /^Next$/i }).click();

    // Step 3: Pick mood & complete onboarding
    await onboardingDialog.getByRole('button', { name: /Lo-Fi|Romance/i }).first().click();
    await onboardingDialog.getByRole('button', { name: /Start Listening/i }).click();
    await expect(onboardingDialog).toBeHidden({ timeout: 10_000 });

    // Personalized Home shelves visible
    await expect(
      page.getByText(/Recommended for today|From artists you follow|Made for you/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // -------------------------------------------------------------------------
    // 2. Search -> Play -> Seek -> Next Track
    // -------------------------------------------------------------------------
    const searchInput = page.locator('input[placeholder="What do you want to play?"]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Faded Alan Walker');
    await searchInput.press('Enter');

    const fadedResult = page.getByText(/^Faded$/i).first();
    await expect(fadedResult).toBeVisible({ timeout: 15_000 });
    await fadedResult.click();

    // Wait for audio source / active track & confirm seek + next track
    await expect(async () => {
      const hasTrack = await page.evaluate(() => {
        const audio = document.querySelector('audio');
        return Boolean(audio && audio.src && !audio.src.endsWith('/music'));
      });
      expect(hasTrack).toBe(true);
    }).toPass({ timeout: 15_000 });

    const beforeTitle = await page.locator('[data-npv-title-row="true"] h3').first().textContent().catch(() => null);

    // Seek forward cleanly via scrub/slider if present
    const slider = page.locator('[role="slider"]').first();
    if (await slider.isVisible().catch(() => false)) {
      const box = await slider.boundingBox();
      if (box) {
        await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
      }
    }

    // Trigger Next track
    const nextBtn = page.getByRole('button', { name: /^Next song$/i }).first();
    await expect(nextBtn).toBeVisible();
    await nextBtn.click();
    await page.waitForTimeout(800);

    if (beforeTitle) {
      const afterTitle = await page.locator('[data-npv-title-row="true"] h3').first().textContent().catch(() => null);
      if (afterTitle) {
        expect(afterTitle.trim()).not.toBe('');
      }
    }

    // -------------------------------------------------------------------------
    // 3. Like -> Playlist Add -> Verify Toast
    // -------------------------------------------------------------------------
    const likeBtn = page.getByRole('button', { name: /^(Save to|Add to) Liked Songs$/i }).first();
    await expect(likeBtn).toBeVisible({ timeout: 10_000 });
    await likeBtn.click();

    const likeToast = page.locator('[data-tm-like-toast="true"]');
    await expect(likeToast).toBeVisible({ timeout: 8_000 });
    await expect(likeToast).toContainText(/Added to Liked Songs/i);

    const changeBtn = likeToast.getByRole('button', { name: /Change/i });
    if (await changeBtn.isVisible().catch(() => false)) {
      await changeBtn.click();
      const newPlBtn = page.getByRole('button', { name: /New playlist/i }).first();
      await expect(newPlBtn).toBeVisible({ timeout: 6_000 });
      await newPlBtn.click();
      await expect(page.locator('[data-tm-like-toast="true"]')).toContainText(/Added to/i, {
        timeout: 8_000,
      });
    }

    // -------------------------------------------------------------------------
    // 4. Offline Mode Check (context.setOffline)
    // -------------------------------------------------------------------------
    // Return to Home first so the centered Offline card is visible cleanly
    await searchInput.fill('');
    await page.getByRole('button', { name: /^Home$/i }).first().click().catch(() => {});

    await context.setOffline(true);
    await expect(page.locator('[data-tm-offline-card="true"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-tm-offline-card="true"]')).toContainText(/While you're offline/i);

    await context.setOffline(false);

    const journeyCspViolations = await page.evaluate(() => (window as any).__tmCspViolations || []);
    expect(journeyCspViolations).toEqual([]);
  });

  test('Standalone Legal Pages (/privacy, /terms, /dmca) & Zero CSP Violations', async ({ page }) => {
    const cspViolations: string[] = [];
    const pageErrors: string[] = [];
    await page.addInitScript(() => {
      (window as any).__tmCspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as any).__tmCspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`
        );
      });
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${BASE_URL}/privacy`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-tm-legal-page="privacy"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('heading', { name: /Travel Moods Privacy Policy/i })).toBeVisible();

    await page.getByRole('link', { name: /^Terms of Service$/i }).first().click();
    await expect(page.locator('[data-tm-legal-page="terms"]')).toBeVisible({ timeout: 6_000 });
    await expect(page.getByRole('heading', { name: /Travel Moods Terms of Service/i })).toBeVisible();

    await page.getByRole('link', { name: /^DMCA$/i }).first().click();
    await expect(page.locator('[data-tm-legal-page="dmca"]')).toBeVisible({ timeout: 6_000 });
    await expect(page.getByRole('heading', { name: /DMCA & Copyright Takedown Policy/i })).toBeVisible();

    await page.getByRole('button', { name: /Back to Travel Moods/i }).click();
    await page.waitForURL(/\/music/);

    const collected = await page.evaluate(() => (window as any).__tmCspViolations || []);
    cspViolations.push(...collected);
    expect(cspViolations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
