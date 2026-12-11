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

test.describe.serial('AgriBook 5-flow E2E suite', () => {
  test('1. Owner logs in with phone + PIN', async ({ page }) => {
    await switchToEnglish(page);
    await loginWithPin(page, '9800000001', '1234');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Farm Dashboard' })).toBeVisible();
    await expect(page.getByText(/Shivaji Patil/i)).toBeVisible();
  });

  test('2. Owner records an expense on active cycle', async ({ page }) => {
    await switchToEnglish(page);
    await loginWithPin(page, '9800000001', '1234');

    // Open Add expense from Dashboard Quick actions
    await page.getByRole('button', { name: 'Add expense' }).first().click();

    // Enter Rs 500 via custom keypad
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '5', exact: true }).click();
    await dialog.getByRole('button', { name: '0', exact: true }).click();
    await dialog.getByRole('button', { name: '0', exact: true }).click();

    // Select a category button inside sheet and save
    await dialog.getByRole('button', { name: /Seeds/i }).first().click();
    await dialog.getByRole('button', { name: /Save Expense/i }).click();

    await expect(page.getByText(/Expense recorded|Saved/i).first()).toBeVisible();
  });

  test('3. Owner records a sale (allowed during active PHI with warning)', async ({ page }) => {
    await switchToEnglish(page);
    await loginWithPin(page, '9800000001', '1234');

    await page.goto('/crops');
    await page.getByText(/Tomato/i).first().click();
    await page.getByRole('tab', { name: /Sales/i }).click();
    await page.getByRole('button', { name: /Record Sale/i }).first().click();

    // Fill quantity & rate inside Sale sheet
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Buyer / Trader Name' }).fill('Pune E2E Mandi');
    await dialog.getByRole('spinbutton', { name: 'Quantity' }).fill('100');
    await dialog.getByRole('textbox', { name: 'Rate per Unit' }).fill('30');
    await dialog.getByRole('button', { name: /Save Sale/i }).click();

    await expect(page.getByText(/Sale recorded/i).first()).toBeVisible();
    await expect(page.getByText('Pune E2E Mandi')).toBeVisible();
  });

  test('4. Owner marks worker attendance (auto-approved)', async ({ page }) => {
    await switchToEnglish(page);
    await loginWithPin(page, '9800000001', '1234');

    await page.goto('/attendance');
    await expect(page.getByText(/Ganesh Shinde/i).first()).toBeVisible();

    // Pick unset cell "—" on 1280x800 Attendance grid
    const unsetCell = page.locator('table button', { hasText: '—' }).first();
    await unsetCell.click();

    const saveBtn = page.getByRole('button', { name: /Save & Approve|Save Attendance/i }).first();
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    await expect(page.getByText(/saved, approved/i).first()).toBeVisible();
    await expect(page.locator('table button', { hasText: /^P$/ }).first()).toBeDisabled();
  });

  test('5. Owner proposes settlement and partner attests with WebAuthn biometric assertion', async ({
    browser
  }) => {
    // Part A: Partner registers a WebAuthn virtual authenticator credential first
    const partnerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const partnerPage = await partnerContext.newPage();
    await switchToEnglish(partnerPage);

    const cdp = await partnerContext.newCDPSession(partnerPage);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true
      }
    });

    await loginWithPin(partnerPage, '9800000002', '1234');
    await partnerPage.goto('/partner/profile');
    await partnerPage.getByRole('button', { name: /Unlock with fingerprint/i }).click();
    await expect(partnerPage.getByText(/Registered on this device|Fingerprint unlock is active/i).first()).toBeVisible();

    // Part B: Owner records settlement on Tomato cycle
    const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const ownerPage = await ownerContext.newPage();
    await switchToEnglish(ownerPage);
    await loginWithPin(ownerPage, '9800000001', '1234');

    await ownerPage.goto('/crops');
    await ownerPage.getByText(/Tomato/i).first().click();
    await ownerPage.getByRole('tab', { name: /Ledger/i }).click();
    await ownerPage.getByRole('button', { name: /Settle Account/i }).click();

    const settleDialog = ownerPage.getByRole('dialog');
    const amountConfirmInput = settleDialog.locator('input[inputmode="numeric"]').last();
    const expectedRupees = await amountConfirmInput.getAttribute('placeholder');
    await amountConfirmInput.fill(expectedRupees ?? '96000');
    await settleDialog.getByRole('button', { name: /Confirm & Close Partnership|Record Partial Settlement/i }).click();
    await expect(ownerPage.getByText(/Awaiting partner confirmation|Settlement/i).first()).toBeVisible();
    await ownerContext.close();

    // Part C: Partner attests settlement via WebAuthn assertion
    await partnerPage.goto('/partner/statement');
    await partnerPage.getByRole('button', { name: /Confirm settlement with fingerprint/i }).click();
    await expect(partnerPage.getByText(/Attested by both parties/i).first()).toBeVisible();
    await partnerContext.close();
  });
});
