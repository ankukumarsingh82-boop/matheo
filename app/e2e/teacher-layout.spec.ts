import { expect, test } from '@playwright/test';

const teacher = {
  id: 'teacher-1',
  name: 'Ada Teacher',
  email: 'ada@example.com',
  role: 'TEACHER',
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('mathema.access', 'test-access');
    sessionStorage.setItem('mathema.refresh', 'test-refresh');
  });
  await page.route('**/api/v1/users/me', (route) => route.fulfill({ json: { data: teacher } }));
  await page.route('**/api/v1/onboarding/session', (route) => route.fulfill({ json: { data: null } }));
  await page.route('**/api/v1/teacher/classes', (route) => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/analytics/events', (route) => route.fulfill({ json: { data: { accepted: true } } }));
});

test('desktop workspace starts after the fixed sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app/teacher');
  await expect(page.getByRole('heading', { name: 'Teacher workspace' })).toBeVisible();

  const sidebar = await page.locator('.teacher-sidebar').boundingBox();
  const main = await page.locator('.teacher-main').boundingBox();
  const content = await page.locator('.teacher-content').boundingBox();

  expect(sidebar).toMatchObject({ x: 0, width: 256 });
  expect(main).toMatchObject({ x: 256, width: 1184 });
  expect(content).toMatchObject({ x: 256, width: 1184 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
});

test('mobile workspace uses the viewport and opens its navigation drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/teacher');
  await expect(page.getByRole('heading', { name: 'Teacher workspace' })).toBeVisible();

  const main = await page.locator('.teacher-main').boundingBox();
  const topbar = await page.locator('.teacher-topbar').boundingBox();
  const leading = await page.locator('.teacher-topbar__leading').boundingBox();
  const user = await page.locator('.teacher-user').boundingBox();

  expect(main).toMatchObject({ x: 0, width: 390 });
  expect(topbar?.height).toBeLessThan(80);
  expect(Math.abs(
    ((leading?.y ?? 0) + (leading?.height ?? 0) / 2)
    - ((user?.y ?? 0) + (user?.height ?? 0) / 2),
  )).toBeLessThan(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.locator('.teacher-sidebar')).toHaveClass(/is-open/);
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
});
