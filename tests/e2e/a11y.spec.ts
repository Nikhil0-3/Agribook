import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function loginOwner(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('krishios_lang', 'en');
    window.localStorage.setItem('i18nextLng', 'en');
  });
  await page.goto('/login');
  await page.locator('input[type="tel"]').fill('9800000001');
  for (const d of '1234') {
    await page.getByRole('button', { name: d, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Sign In' }).click();
  const skipBtn = page.getByRole('button', { name: 'Skip for now' });
  await Promise.race([
    skipBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => skipBtn.click()),
    page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 5000 })
  ]);
  await expect(page).toHaveURL(/\/$/);
}

test.describe('axe-core accessibility check on five main screens', () => {
  test('Public landing page has zero critical violations', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    const critical = results.violations.filter((v) => v.impact === 'critical');
    expect(critical).toEqual([]);
  });

  test('Login screen has zero critical violations', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('input[type="tel"]')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    const critical = results.violations.filter((v) => v.impact === 'critical');
    expect(critical).toEqual([]);
  });

  test('Dashboard, Attendance, and Market screens have zero critical violations', async ({
    page
  }) => {
    await loginOwner(page);

    for (const route of ['/', '/attendance', '/market']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).analyze();
      const critical = results.violations.filter((v) => v.impact === 'critical');
      expect(critical, `Critical violations on ${route}`).toEqual([]);
    }
  });
});
