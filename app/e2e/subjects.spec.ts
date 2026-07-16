import { expect, test } from '@playwright/test';

const email = process.env.E2E_STUDENT_EMAIL ?? 'ankukumarsingh82@gmail.com';
const password = process.env.E2E_STUDENT_PASSWORD ?? 'password1234';

test.describe('database-driven subjects', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill(email);
    await page.getByPlaceholder('Enter your password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app(?:\/)?$/);
  });

  test('physics and chemistry show coming soon across subject-dependent pages', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/app/subject/physics');
    await expect(page).toHaveURL(/\/app\/subject\/physics$/);
    await expect(page.getByRole('heading', { name: 'Coming soon' })).toBeVisible();
    await expect(page.locator('.subject-coming').getByText('Physics', { exact: true })).toBeVisible();

    const subjectPages = [
      '/app/learn',
      '/app/learn/not-a-real-chapter',
      '/app/solve',
      '/app/helper',
      '/app/corrector',
      '/app/notes',
      '/app/mocks',
      '/app/mocks/generated',
      '/app/mocks/custom-paper',
      '/app/mocks/play/not-a-real-result',
      '/app/mocks/result/not-a-real-result',
      '/app/report',
    ];

    for (const path of subjectPages) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole('heading', { name: 'Coming soon' })).toBeVisible();
      await expect(page.locator('.subject-coming').getByText('Physics', { exact: true })).toBeVisible();
    }

    await page.getByRole('button', { name: 'Switch subject' }).click();
    await page.getByRole('button', { name: /Chemistry/ }).click();
    await expect(page).toHaveURL(/\/app\/subject\/chemistry$/);
    await expect(page.getByRole('heading', { name: 'Coming soon' })).toBeVisible();
  });

  test('mathematics route renders uploaded chapters', async ({ page }) => {
    await page.goto('/app/subject/mathematics');
    await expect(page).toHaveURL(/\/app\/subject\/mathematics$/);
    await expect(page.getByRole('heading', { name: /Mathematics/ })).toBeVisible();
    await expect(page.getByText('Coming soon')).toHaveCount(0);
  });

  test('theme controls switch immediately and persist after reload', async ({ page }) => {
    await page.goto('/app/me/settings');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkSelection = await page.locator('h1').first().evaluate((element) =>
      getComputedStyle(element, '::selection').backgroundColor,
    );

    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    const lightSelection = await page.locator('h1').first().evaluate((element) =>
      getComputedStyle(element, '::selection').backgroundColor,
    );
    expect(lightSelection).not.toBe(darkSelection);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Light', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('dashboard announcements open in a modal', async ({ page }) => {
    await page.getByRole('button', { name: 'Announcements' }).click();
    const dialog = page.getByRole('dialog', { name: 'Announcements' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/No announcements yet|Loading announcements|Class updates/i).first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Close announcements' }).click();
    await expect(dialog).toBeHidden();
  });

  test('shared page scroll area stays full-width and edge-aligned', async ({ page }) => {
    await page.locator('.app-screen').waitFor();
    await page.locator('.app-screen__scroll > .ui-scroll-area__scrollbar--vertical').waitFor();
    const geometry = await page.evaluate(() => {
      const screen = document.querySelector('.app-screen')!.getBoundingClientRect();
      const viewport = document.querySelector('.app-screen__scroll .ui-scroll-area__viewport')!.getBoundingClientRect();
      const scrollbar = document.querySelector('.app-screen__scroll > .ui-scroll-area__scrollbar--vertical')!.getBoundingClientRect();
      const rail = document.querySelector('.stitch-rail, .stitch-classic-rail')?.getBoundingClientRect();
      const content = document.querySelector('.app-screen__content')!.getBoundingClientRect();
      return {
        contentLeft: content.left,
        railRight: rail?.right ?? 0,
        screenRight: screen.right,
        scrollbarRight: scrollbar.right,
        viewportWidth: viewport.width,
        screenWidth: screen.width,
      };
    });

    expect(Math.abs(geometry.scrollbarRight - geometry.screenRight)).toBeLessThanOrEqual(1);
    expect(geometry.viewportWidth).toBeGreaterThanOrEqual(geometry.screenWidth - 1);
    if (geometry.railRight > 0) expect(geometry.contentLeft).toBeGreaterThanOrEqual(geometry.railRight);

    await page.locator('.app-screen__scroll .ui-scroll-area__viewport').evaluate((element) => {
      element.scrollTop = 300;
    });
    await expect.poll(() => page.locator('.app-screen__scroll .ui-scroll-area__viewport').evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  });
});
