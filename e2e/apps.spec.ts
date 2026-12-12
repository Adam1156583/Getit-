import { expect, Page, test } from '@playwright/test';

function trackErrors(page: Page): {
  pageErrors: string[];
  consoleErrors: string[];
  failedResponses: Array<{ url: string; status: number }>;
} {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedResponses: Array<{ url: string; status: number }> = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedResponses.push({ url: res.url(), status: res.status() });
    }
  });
  return { pageErrors, consoleErrors, failedResponses };
}

test.describe('getit! Live End-to-End Browser QA', () => {
  test('1. Public Waitlist Landing Page (http://localhost:5174): i18n, 16+ gate, live Supabase insert & legal modals', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:5174', { waitUntil: 'networkidle' });

    await expect(page.getByRole('heading', { name: /Get your life together\./ })).toBeVisible();
    await expect(page.getByText('And get rewarded.', { exact: true })).toBeVisible();
    await expect(page.getByText('2,480 pts')).toBeVisible();

    const waitlistPill = page.locator('text=/\\d+ students & young adults on the waitlist/');
    await expect(waitlistPill).toBeVisible();
    const initialText = (await waitlistPill.textContent()) ?? '';
    const initialCount = Number(initialText.replace(/\D/g, ''));
    expect(initialCount).toBeGreaterThanOrEqual(120);

    // Toggle EN -> DE and verify German copy
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Und werd belohnt.')).toBeVisible();
    await expect(page.getByText('Vier Bereiche. Du wählst zwei.')).toBeVisible();
    await page.getByRole('button', { name: 'DE', exact: true }).click();

    // Try waitlist signup WITHOUT checking 16+ -> must show GDPR Art. 8 error
    const emailInput = page.getByPlaceholder('name@uni-muenchen.de');
    await emailInput.fill('e2e-pw-waitlist@example.com');
    await page.getByRole('button', { name: 'Join the Waitlist' }).click();
    await expect(page.getByText('Please confirm you are at least 16 years old')).toBeVisible();

    // Check both 16+ and EU-GDPR consent checkboxes and submit
    const checkboxes = page.locator('#waitlist input[type="checkbox"]');
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await page.getByRole('button', { name: 'Join the Waitlist' }).click();

    const newBanner = page.getByText('You’re on the waitlist!');
    const alreadyBanner = page.getByText('You’re already registered on our waitlist');
    await expect(newBanner.or(alreadyBanner)).toBeVisible({ timeout: 10_000 });
    const wasDuplicate = await alreadyBanner.isVisible();

    // Open & close Impressum and Privacy modals in EN, test Escape close, and verify DE legal text
    await page.getByRole('button', { name: 'Impressum' }).click();
    await expect(page.getByText(/Munich, Germany/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(/Munich, Germany/)).not.toBeVisible();

    await page.getByRole('button', { name: 'Privacy (EU GDPR)' }).click();
    await expect(page.getByText(/All personal data is processed under EU GDPR/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(/All personal data is processed under EU GDPR/)).not.toBeVisible();

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByRole('button', { name: 'Datenschutz (DSGVO)' }).click();
    await expect(page.getByText(/Supabase EU West/)).toBeVisible();
    await page.getByRole('button', { name: 'Schließen' }).click();

    expect(pageErrors).toEqual([]);
    const unexpectedConsoleErrors = wasDuplicate
      ? consoleErrors.filter((msg) => !msg.includes('status of 409'))
      : consoleErrors;
    expect(unexpectedConsoleErrors).toEqual([]);
    const unexpectedHttpFailures = wasDuplicate
      ? failedResponses.filter((r) => r.status !== 409)
      : failedResponses;
    expect(unexpectedHttpFailures).toEqual([]);
  });

  test('2. Consumer Mobile Web App (http://localhost:8081): Auth screens, 16+ age gate & legal pages', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle' });

    await expect(page.getByText('Get your life together. And get rewarded.')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Create Account (16+)')).toBeVisible();
    await expect(page.getByText('Forgot password?')).toBeVisible();

    // Toggle EN / DE on Welcome
    await page.getByText('EN / DE').click();
    await expect(page.getByText('Get your life together. Und werd belohnt.')).toBeVisible();
    await page.getByText('DE / EN').click();

    // Forgot password screen
    await page.getByText('Forgot password?').click();
    await expect(page.getByText('Reset Password')).toBeVisible();
    await page.getByText('Back', { exact: true }).last().click();

    // Create Account (16+) screen & under-16 check
    await page.getByText('Create Account (16+)').click();
    await expect(page.getByText('16+ Age Verification (EU GDPR Art. 8)')).toBeVisible();

    const dobInput = page.getByPlaceholder('YYYY-MM-DD');
    await dobInput.fill('2012-01-01');
    await expect(page.getByText('< 16')).toBeVisible();
    await expect(page.getByText(/at least 16 years old/i)).toBeVisible();

    // Valid 16+ DOB flips badge to 16+ OK
    await dobInput.fill('2007-05-15');
    await expect(page.getByText('16+ OK')).toBeVisible();

    // Legal page check
    await page.getByText('Privacy Policy & Impressum (EU GDPR)').click();
    await expect(page.getByText('Impressum', { exact: true })).toBeVisible();
    await expect(page.getByText(/eu-west-1/).last()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('3. Partner & B2B Web Portal (http://localhost:5173): AuthGate, EN/DE, 16+ gate & password reset', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });

    await expect(page.getByText('Partner & B2B')).toBeVisible();
    await expect(page.getByText('Validate QR vouchers, launch live offers.')).toBeVisible();

    // Toggle EN -> DE -> EN
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Händler & Sponsoren Portal')).toBeVisible();
    await page.getByRole('button', { name: 'DE', exact: true }).click();

    // Create Account tab & under-16 rejection
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.getByPlaceholder('Laura M.').fill('QA Partner');
    await page.locator('input[type="date"]').fill('2012-01-01');
    await page.getByPlaceholder('partner@frischemarkt.de').fill('qa-partner@example.com');
    await page.getByPlaceholder('••••••••').fill('TestPass123!');
    await page.getByRole('button', { name: 'Create Partner Account' }).click();
    await expect(page.getByText(/Minimum age 16 required/i)).toBeVisible();

    // Forgot password view & clean return via Back to Sign In
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('button', { name: 'Send Reset Link' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Sign In' }).click();
    await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
