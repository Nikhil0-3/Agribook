import { expect, test, type Page } from '@playwright/test';

async function switchToEnglish(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('krishios_lang', 'en');
    window.localStorage.setItem('i18nextLng', 'en');
  });
}

async function loginWithPin(page: Page, phone: string, pin = '1234') {
  await page.goto('/login');
  await page.locator('input[type="tel"]').fill(phone);
  for (const digit of pin) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Sign In' }).click();
  const skipBtn = page.getByRole('button', { name: 'Skip for now' });
  await Promise.race([
    skipBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => skipBtn.click()),
    page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 5000 })
  ]);
  await expect(page).not.toHaveURL(/\/login$/);
}

test.describe('Modal & Sheet focus stability', () => {
  test('Add Farm Team Member dialog keeps focus in phone field while typing', async ({ page }) => {
    await switchToEnglish(page);
    await loginWithPin(page, '9800000001', '1234');

    await page.goto('/settings?tab=account');
    await page.getByRole('button', { name: 'Add team member' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const nameInput = dialog.getByRole('textbox', { name: 'Full Name' });
    const phoneInput = dialog.getByRole('textbox', { name: 'Phone Number' });

    await nameInput.click();
    await page.keyboard.type('Ramesh');
    await expect(nameInput).toHaveValue('Ramesh');

    await phoneInput.click();
    for (const ch of ['9', '8', '7', '6']) {
      await page.keyboard.type(ch);
      await expect(phoneInput).toBeFocused();
    }

    await expect(phoneInput).toHaveValue('9876');
    await expect(nameInput).toHaveValue('Ramesh');
    if (process.env.FOCUS_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.FOCUS_SCREENSHOT_PATH, fullPage: false });
    }
  });

  test('ExpenseEntrySheet keeps focus in description field while typing', async ({ page }) => {
    await switchToEnglish(page);
    await loginWithPin(page, '9800000001', '1234');

    await page.getByRole('button', { name: 'Add expense' }).first().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const amountInput = dialog.locator('#expense-amount-input');
    const descInput = dialog.getByRole('textbox', { name: 'Description / Note' });

    await amountInput.click();
    await page.keyboard.type('500');
    await expect(amountInput).toHaveValue('500');

    await descInput.click();
    for (const ch of ['u', 'r', 'e', 'a']) {
      await page.keyboard.type(ch);
      await expect(descInput).toBeFocused();
    }

    await expect(descInput).toHaveValue('urea');
    await expect(amountInput).toHaveValue('500');
  });
});
