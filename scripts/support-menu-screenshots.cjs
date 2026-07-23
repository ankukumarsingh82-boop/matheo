/**
 * Capture student/teacher home screens with always-visible call strip.
 */
const { chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const BASE = process.env.APP_URL || 'http://localhost:5173';
const OUT = path.resolve(__dirname, '../assets/support-screenshots');
const STUDENT = { email: 'student1@vedora.local', password: 'password1234' };
const TEACHER = { email: 'teacher@vedora.local', password: 'password1234' };

async function login(page, { email, password }) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"], input[name="password"]').first().fill(password);
  await page.getByRole('button', { name: /sign in|log in|continue/i }).first().click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 30000 });
}

async function waitForCallStrip(page) {
  const strip = page.getByLabel('Call support');
  await strip.waitFor({ state: 'visible', timeout: 15000 });
  await page.getByRole('link', { name: /\+91 8979986263/ }).first().waitFor({ state: 'visible' });
  await page.getByRole('link', { name: /\+91 9341026081/ }).first().waitFor({ state: 'visible' });
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`saved ${file}`);
}

async function captureRole(browser, role, creds) {
  const laptop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });

  for (const [label, context] of [
    ['laptop', laptop],
    ['phone', phone],
  ]) {
    const page = await context.newPage();
    await login(page, creds);
    if (role === 'teacher') {
      await page.goto(`${BASE}/app/teacher`, { waitUntil: 'networkidle' });
    } else {
      await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
    }
    await waitForCallStrip(page);
    await shot(page, `${role}-support-${label}.png`);
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    await captureRole(browser, 'student', STUDENT);
    await captureRole(browser, 'teacher', TEACHER);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
