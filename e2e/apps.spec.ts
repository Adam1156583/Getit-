import { expect, Page, test } from '@playwright/test';

function trackErrors(page: Page): {
  pageErrors: string[];
  consoleErrors: string[];
  failedResponses: Array<{ url: string; status: number }>;
  forbiddenThirdPartyRequests: string[];
} {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedResponses: Array<{ url: string; status: number }> = [];
  const forbiddenThirdPartyRequests: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('request', (req) => {
    const url = req.url();
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager|google-analytics/i.test(url)) {
      forbiddenThirdPartyRequests.push(url);
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedResponses.push({ url: res.url(), status: res.status() });
    }
  });
  return { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests };
}

test.describe('getit! Live End-to-End Browser QA', () => {
  test('1. Landing Page Desktop (5174): i18n, 16+ gate, live waitlist insert & legal modals', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } = trackErrors(page);
    await page.goto('http://localhost:5174', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: /Get your life together\./ })).toBeVisible();
    await expect(page.getByText('And get rewarded.', { exact: true })).toBeVisible();
    await expect(page.getByText('2,480 pts')).toBeVisible();

    const waitlistPill = page.locator(
      'text=/EU Beta Waitlist Now Open|\\d+ students & young adults on the waitlist/'
    );
    await expect(waitlistPill).toBeVisible();

    // Toggle EN -> DE and verify German copy
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Und werd belohnt.', { exact: true })).toBeVisible();
    await expect(page.getByText('Vier Bereiche. Du wählst zwei.')).toBeVisible();
    await expect(page.getByText('Interaktiver Prämien-Rechner')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Für Einzelhandel, Hochschulen & Betriebliche Gesundheit' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'DE', exact: true }).click();

    // Test Interactive Rewards Calculator (default Movement + Nutrition @ 5 days = 1,935 pts -> add Sleep + Screen Time = 3,763 pts)
    await expect(page.getByTestId('calc-monthly-points')).toHaveText('1,935 pts');
    await page.getByRole('button', { name: /Sleep \(\+40 pts\)/ }).click();
    await page.getByRole('button', { name: /Screen Time \(\+45 pts\)/ }).click();
    await expect(page.getByTestId('calc-monthly-points')).toHaveText('3,763 pts');

    // Verify B2B Pilot Inquiry Form blocks submit without unchecked GDPR opt-in (ECJ Planet49)
    await expect(
      page.getByRole('heading', { name: 'Partner with getit! for Retail, Campuses & Employers' })
    ).toBeVisible();
    await page.getByPlaceholder('REWE Regional / TU München / Acme GmbH').fill('TU Munich Pilot');
    await page.getByPlaceholder('partners@company.de').fill('pilot-check@example.com');
    await page.getByRole('button', { name: 'Request B2B Pilot' }).click();
    await expect(page.getByText('Please accept the EU GDPR inquiry consent before submitting.')).toBeVisible();

    // Try waitlist signup WITHOUT checking 16+ -> must show GDPR Art. 8 error
    const uniqueEmail = `e2e-pw-waitlist-${Date.now()}@example.com`;
    const emailInput = page.getByPlaceholder('name@uni-muenchen.de');
    await emailInput.fill(uniqueEmail);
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

    // Test self-service GDPR Art. 7(3) / § 7 UWG waitlist unsubscribe & cleanup
    await page.getByRole('button', { name: /Already registered\? Unsubscribe/ }).click();
    await page.getByPlaceholder('Enter email to erase').fill(uniqueEmail);
    await page.getByRole('button', { name: 'Unsubscribe & Erase' }).click();
    await expect(
      page.getByText(/immediately removed from our EU waitlist/)
    ).toBeVisible({ timeout: 10_000 });

    // Open & close Impressum, Privacy, and Terms modals in EN/DE + Escape key
    await expect(page.getByText(/Double Opt-In \(§ 7 UWG\)/)).toBeVisible();
    await expect(page.getByText(/§ 25 TDDDG/)).toBeVisible();

    await page.getByRole('button', { name: 'Impressum' }).click();
    await expect(page.getByRole('heading', { name: 'Impressum (§ 5 DDG)' })).toBeVisible();
    await expect(page.getByText(/§ 36 VSBG/).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Impressum (§ 5 DDG)' })).not.toBeVisible();

    await page.getByRole('button', { name: 'Privacy (EU GDPR)' }).click();
    await expect(page.getByText(/BayLDA/).first()).toBeVisible();
    await expect(page.getByText(/Art\. 9\(2\)\(a\) GDPR/).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(/BayLDA/).first()).not.toBeVisible();

    await page.getByRole('button', { name: 'Terms & Withdrawal' }).click();
    await expect(page.getByText(/NOT a medical device/).first()).toBeVisible();
    await expect(page.getByText(/§ 355 BGB/).first()).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByRole('button', { name: 'Datenschutz (DSGVO)' }).click();
    await expect(page.getByText(/Supabase EU West/).first()).toBeVisible();
    await expect(page.getByText(/BayLDA/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Schließen' }).click();

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    const hasWaitlist409 =
      wasDuplicate &&
      failedResponses.some((r) => r.status === 409 && r.url.includes('/rest/v1/waitlist_signups'));
    const unexpectedConsoleErrors = hasWaitlist409
      ? consoleErrors.filter((msg) => !msg.includes('status of 409'))
      : consoleErrors;
    expect(unexpectedConsoleErrors).toEqual([]);
    const unexpectedHttpFailures = wasDuplicate
      ? failedResponses.filter((r) => !(r.status === 409 && r.url.includes('/rest/v1/waitlist_signups')))
      : failedResponses;
    expect(unexpectedHttpFailures).toEqual([]);
  });

  test('2. Landing Page Mobile Viewport (390x844): zero horizontal overflow & responsive layout', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);
    await page.goto('http://localhost:5174', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('button', { name: 'Join the Waitlist' })).toBeVisible();
    await expect(page.getByText('Four Pillars. You Pick Two.')).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);

    // Verify § 7 UWG Double Opt-In URL confirmation token handling cleans URL & renders notice
    await page.goto(
      'http://localhost:5174/?confirm_waitlist=00000000-0000-0000-0000-000000000000',
      { waitUntil: 'domcontentloaded' }
    );
    await expect(page.getByTestId('doi-status-banner')).toContainText(
      /invalid or the signup has already been erased/i
    );
    expect(page.url()).not.toContain('confirm_waitlist=');

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('3. Mobile Web App (8081): Welcome EN/DE switch & Forgot Password validation', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'domcontentloaded' });

    await expect(page.getByText('Get your life together. And get rewarded.')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Create Account (16+)')).toBeVisible();

    await page.getByText('EN / DE').click();
    await expect(page.getByText('Get your life together. Und werd belohnt.')).toBeVisible();
    await expect(page.getByText('Impressum • Datenschutz (DSGVO) • AGB & Widerruf')).toBeVisible();
    await page.getByText('DE / EN').click();

    // § 5 DDG 2-click reachability: Legal screen reachable directly from Welcome
    await page.getByText('Impressum • Privacy Policy (GDPR) • Terms & Withdrawal').click();
    await expect(page.getByText(/§ 5 DDG/).first()).toBeVisible();
    await expect(page.getByText(/BayLDA/).first()).toBeVisible();
    await page.getByText('Back', { exact: true }).last().click();

    // Forgot password validation when email is empty
    await page.getByText('Forgot password?').click();
    await expect(page.getByText('Reset Password')).toBeVisible();
    await page.getByText('Send Reset Link').click();
    await expect(page.getByText('Please enter your email address.')).toBeVisible();
    await page.getByText('Back', { exact: true }).last().click();
    await expect(page.getByText('Create Account (16+)')).toBeVisible();

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('4. Mobile Web App (8081): Registration 16+ badge, GDPR consent guard & Legal screen', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'domcontentloaded' });

    await page.getByText('Create Account (16+)').click();
    await expect(page.getByText('16+ Age Verification (EU GDPR Art. 8)')).toBeVisible();

    const dobInput = page.getByPlaceholder('YYYY-MM-DD');
    await dobInput.fill(`${new Date().getFullYear() - 14}-01-01`);
    await expect(page.getByText('< 16')).toBeVisible();
    await expect(page.getByText(/at least 16 years old/i)).toBeVisible();

    await dobInput.fill('2007-05-15');
    await expect(page.getByText('16+ OK')).toBeVisible();

    // Submit without accepting EU GDPR consent -> must display consent error locally
    await page.getByPlaceholder('max@uni-muenchen.de').fill('student@tum.de');
    await page.getByPlaceholder('Min. 6 characters').fill('Secret123!');
    await page.getByText('Create Account (16+)').last().click();
    await expect(page.getByText('Please accept the EU GDPR data processing consent.')).toBeVisible();

    // Check general GDPR consent, but leave Art. 9(2)(a) health consent unchecked -> must block!
    await page.getByText(/I consent to EU-only data processing/).click();
    await page.getByText('Create Account (16+)').last().click();
    await expect(
      page.getByText(/Please grant separate explicit consent for wellness\/health data/)
    ).toBeVisible();

    // Check Art. 9(2)(a) health consent, but leave Terms unchecked -> must block!
    await page.getByText(/Explicit Consent \(Art\. 9\(2\)\(a\) GDPR\)/).click();
    await page.getByText('Create Account (16+)').last().click();
    await expect(page.getByText(/Terms of Use and the Non-Medical Wellness Disclaimer/)).toBeVisible();

    // Open Legal screen
    await page.getByText('Privacy Policy & Impressum (EU GDPR)').click();
    await expect(page.getByText('Impressum', { exact: true })).toBeVisible();
    await expect(page.getByText(/eu-west-1/).first()).toBeVisible();
    await expect(page.getByText(/NOT a medical device/).first()).toBeVisible();

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('5. Mobile Web App (8081): Invalid Sign In surfaces error cleanly without crash', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);
    await page.goto('http://localhost:8081', { waitUntil: 'domcontentloaded' });

    await expect(page.getByText('Welcome back')).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder('Email').fill('nonexistent-qa-check@example.com');
    await page.getByPlaceholder('Password').fill('WrongPass123!');
    await page.getByText('Sign In', { exact: true }).last().click();

    await expect(page.getByText(/Invalid login credentials|invalid/i)).toBeVisible({
      timeout: 10_000,
    });

    expect(forbiddenThirdPartyRequests).toEqual([]);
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
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);

    for (const protectedPath of ['/profile', '/rewards', '/clubs']) {
      await page.goto(`http://localhost:8081${protectedPath}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Get your life together. And get rewarded.')).toBeVisible({
        timeout: 15_000,
      });
    }

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('7. Partner & B2B Portal (5173): AuthGate, EN/DE, 16+ gate & password reset', async ({
    page,
  }) => {
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);
    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' });

    await expect(page.getByText('Partner & B2B')).toBeVisible();
    await expect(page.getByText('Validate QR vouchers, launch live offers.')).toBeVisible();

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Händler & Sponsoren Portal')).toBeVisible();
    await page.getByRole('button', { name: 'DE', exact: true }).click();

    await page.getByRole('button', { name: 'Create Account' }).click();

    // ECJ Planet49 compliance: GDPR & Terms checkboxes MUST start unchecked
    const regCheckboxes = page.locator('form input[type="checkbox"]');
    await expect(regCheckboxes.nth(0)).not.toBeChecked();
    await expect(regCheckboxes.nth(1)).not.toBeChecked();

    await page.getByPlaceholder('Laura M.').fill('QA Partner');
    await page.locator('input[type="date"]').fill(`${new Date().getFullYear() - 14}-01-01`);
    await page.getByPlaceholder('partner@frischemarkt.de').fill('qa-partner@example.com');
    await page.getByPlaceholder('••••••••').fill('TestPass123!');
    await page.getByRole('button', { name: 'Create Partner Account' }).click();
    await expect(page.getByText(/Minimum age 16 required/i)).toBeVisible();

    // Even with 16+ DOB, unchecked GDPR opt-in must be blocked
    await page.locator('input[type="date"]').fill('1995-05-15');
    await page.getByRole('button', { name: 'Create Partner Account' }).click();
    await expect(page.getByText(/Explicit EU GDPR data-processing consent is required/i)).toBeVisible();

    // § 5 DDG Legal modals reachable from Partner AuthGate
    await page.getByRole('button', { name: 'Impressum' }).click();
    await expect(page.getByRole('heading', { name: 'Impressum (§ 5 DDG)' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Privacy (EU GDPR)' }).click();
    await expect(page.getByText(/BayLDA/).first()).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('button', { name: 'Send Reset Link' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Sign In' }).click();
    await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('8. Partner & B2B Portal Mobile Viewport (390x844): zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { pageErrors, consoleErrors, failedResponses, forbiddenThirdPartyRequests } =
      trackErrors(page);
    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('button', { name: 'Sign In', exact: true }).first()).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);

    expect(forbiddenThirdPartyRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
