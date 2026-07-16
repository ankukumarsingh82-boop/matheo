import { expect, test } from '@playwright/test';

test.describe('theme preference', () => {
  test('applies a stored dark preference before the app renders', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('vedora.theme', 'dark'));
    await page.goto('/login');

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveClass(/dark/);
  });

  test('explicit light overrides a dark system preference', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => localStorage.setItem('vedora.theme', 'light'));
    await page.goto('/login');

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('system mode reacts without a refresh', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => localStorage.setItem('vedora.theme', 'system'));
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
