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
  test('1. Landing Page Desktop (5174): i18n, 16+ gate, live waitlist insert & legal modals', async ({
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

    // Open & close Impressum, Privacy, and Terms modals in EN/DE + Escape key
    await page.getByRole('button', { name: 'Impressum' }).click();
    await expect(page.getByText(/Munich, Germany/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(/Munich, Germany/)).not.toBeVisible();

    await page.getByRole('button', { name: 'Privacy (EU GDPR)' }).click();
    await expect(page.getByText(/All personal data is processed under EU GDPR/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(/All personal data is processed under EU GDPR/)).not.toBeVisible();

    await page.getByRole('button', { name: 'Terms' }).click();
    await expect(page.getByText(/The core getit! app and waitlist registration/)).toBeVisible();
    await page.keyboard.press('Escape');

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

  test('2. Landing Page Mobile Viewport (390x844): zero horizontal overflow & responsive layout', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:5174', { waitUntil: 'networkidle' });

    await expect(page.getByRole('button', { name: 'Join the Waitlist' })).toBeVisible();
    await expect(page.getByText('Four Pillars. You Pick Two.')).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('3. Mobile Web App (8081): Welcome EN/DE switch & Forgot Password validation', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle' });

    await expect(page.getByText('Get your life together. And get rewarded.')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Create Account (16+)')).toBeVisible();

    await page.getByText('EN / DE').click();
    await expect(page.getByText('Get your life together. Und werd belohnt.')).toBeVisible();
    await page.getByText('DE / EN').click();

    // Forgot password validation when email is empty
    await page.getByText('Forgot password?').click();
    await expect(page.getByText('Reset Password')).toBeVisible();
    await page.getByText('Send Reset Link').click();
    await expect(page.getByText('Please enter your email address.')).toBeVisible();
    await page.getByText('Back', { exact: true }).last().click();
    await expect(page.getByText('Create Account (16+)')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('4. Mobile Web App (8081): Registration 16+ badge, GDPR consent guard & Legal screen', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle' });

    await page.getByText('Create Account (16+)').click();
    await expect(page.getByText('16+ Age Verification (EU GDPR Art. 8)')).toBeVisible();

    const dobInput = page.getByPlaceholder('YYYY-MM-DD');
    await dobInput.fill('2012-01-01');
    await expect(page.getByText('< 16')).toBeVisible();
    await expect(page.getByText(/at least 16 years old/i)).toBeVisible();

    await dobInput.fill('2007-05-15');
    await expect(page.getByText('16+ OK')).toBeVisible();

    // Submit without accepting EU GDPR consent -> must display consent error locally
    await page.getByPlaceholder('max@uni-muenchen.de').fill('student@tum.de');
    await page.getByPlaceholder('Min. 6 characters').fill('Secret123!');
    await page.getByText('Create Account (16+)').last().click();
    await expect(page.getByText('Please accept the EU GDPR data processing consent.')).toBeVisible();

    // Open Legal screen
    await page.getByText('Privacy Policy & Impressum (EU GDPR)').click();
    await expect(page.getByText('Impressum', { exact: true })).toBeVisible();
    await expect(page.getByText(/eu-west-1/).last()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('5. Mobile Web App (8081): Invalid Sign In surfaces error cleanly without crash', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle' });

    await expect(page.getByText('Welcome back')).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder('Email').fill('nonexistent-qa-check@example.com');
    await page.getByPlaceholder('Password').fill('WrongPass123!');
    await page.getByText('Sign In', { exact: true }).last().click();

    await expect(page.getByText(/Invalid login credentials|invalid/i)).toBeVisible({
      timeout: 10_000,
    });

    expect(pageErrors).toEqual([]);
    const unexpectedConsoleErrors = consoleErrors.filter(
      (msg) => !msg.includes('status of 400')
    );
    expect(unexpectedConsoleErrors).toEqual([]);
    const unexpectedHttpFailures = failedResponses.filter(
      (r) => !(r.status === 400 && r.url.includes('/auth/v1/token'))
    );
    expect(unexpectedHttpFailures).toEqual([]);
  });

  test('6. Mobile Web App (8081): Unauthenticated access to protected routes redirects to Welcome', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);

    for (const protectedPath of ['/profile', '/rewards', '/clubs']) {
      await page.goto(`http://localhost:8081${protectedPath}`, { waitUntil: 'networkidle' });
      await expect(page.getByText('Get your life together. And get rewarded.')).toBeVisible({
        timeout: 15_000,
      });
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('7. Partner & B2B Portal (5173): AuthGate, EN/DE, 16+ gate & password reset', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });

    await expect(page.getByText('Partner & B2B')).toBeVisible();
    await expect(page.getByText('Validate QR vouchers, launch live offers.')).toBeVisible();

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Händler & Sponsoren Portal')).toBeVisible();
    await page.getByRole('button', { name: 'DE', exact: true }).click();

    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.getByPlaceholder('Laura M.').fill('QA Partner');
    await page.locator('input[type="date"]').fill('2012-01-01');
    await page.getByPlaceholder('partner@frischemarkt.de').fill('qa-partner@example.com');
    await page.getByPlaceholder('••••••••').fill('TestPass123!');
    await page.getByRole('button', { name: 'Create Partner Account' }).click();
    await expect(page.getByText(/Minimum age 16 required/i)).toBeVisible();

    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('button', { name: 'Send Reset Link' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Sign In' }).click();
    await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('8. Partner & B2B Portal Mobile Viewport (390x844): zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { pageErrors, consoleErrors, failedResponses } = trackErrors(page);
    await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });

    await expect(page.getByRole('button', { name: 'Sign In', exact: true }).first()).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
