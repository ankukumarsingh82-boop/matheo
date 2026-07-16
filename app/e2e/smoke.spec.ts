import { test, expect } from '@playwright/test';

/**
 * Smoke test — 공개 랜딩과 온보딩 진입.
 *
 * 비-인증 흐름만 검사 (계정 자동생성 없이 안전하게 돌아감).
 * 실제 로그인 후 흐름은 별도 spec 에서 fixture 로 분리.
 */

test.describe('Vedora — public smoke', () => {
  test('opens the role-first onboarding flow from the landing page', async ({ page }) => {
    await page.goto('/');
    const landing = page.frameLocator('iframe[title="Vedora"]');

    await expect(landing.getByRole('heading', {
      name: 'A learning app that remembers what each student is weak at.',
    })).toBeVisible();
    await landing.getByRole('link', { name: 'Open Vedora' }).first().click();

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole('button', { name: /I am a student/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /I am a teacher/ })).toBeVisible();
    await expect(page.getByText('Parent', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: /I am a teacher/ }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: 'Create your teacher account', level: 1 })).toBeVisible();
  });

  test('backend health is reachable from frontend origin', async ({ request }) => {
    const apiBase = process.env.E2E_API_BASE ?? 'http://localhost:4000/api/v1';
    const res = await request.get(`${apiBase}/health/ready`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('data.status', 'ready');
  });
});
