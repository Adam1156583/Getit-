import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_PILLARS,
  EU_STORAGE_REGION,
  LEGAL_DOCUMENTS,
  LEGAL_POLICY_VERSION,
  NUTRITION_CHALLENGE_ITEMS,
  PILLAR_LABELS,
  REFERRAL_BONUS_POINTS,
  REWARD_CATEGORY_LABELS,
  TIER_CONFIG,
  TRANSLATIONS,
  calculateAgeYears,
  calculateWeeklySummaryStats,
  estimateMonthlyHabitRewards,
  evaluateUserBadges,
  extractVoucherCode,
  formatBattleTimeRemaining,
  formatLocalDateKey,
  formatUtcDateKey,
  getErrorMessage,
  getTimeOfDayGreeting,
  isAtLeast16,
  isHabitCompleted,
  isValidReferralCode,
  normalizeReferralCode,
  parseReminderTimeHHMM,
  t,
} from '../src';

describe('@getit/shared domain rules', () => {
  it('enforces EU GDPR Art. 8 minimum age of 16 accurately', () => {
    const refDate = new Date('2026-12-12T12:00:00Z');
    expect(calculateAgeYears('2010-12-12', refDate)).toBe(16);
    expect(isAtLeast16('2010-12-12', refDate)).toBe(true);
    expect(isAtLeast16('2010-12-13', refDate)).toBe(false);
    expect(isAtLeast16('2011-01-01', refDate)).toBe(false);
    expect(isAtLeast16('invalid-date', refDate)).toBe(false);
    expect(isAtLeast16('2008-02-30', refDate)).toBe(false);
  });

  it('handles leap-year birthdays, future dates, and whitespace in age calculations', () => {
    const refDate = new Date('2026-12-12T12:00:00Z');
    expect(isAtLeast16('  2008-02-29  ', refDate)).toBe(true);
    expect(calculateAgeYears('2008-02-29', refDate)).toBe(18);
    expect(isAtLeast16('2010-02-29', refDate)).toBe(false); // 2010 is not a leap year
    expect(calculateAgeYears('2030-01-01', refDate)).toBe(-4);
    expect(isAtLeast16('2030-01-01', refDate)).toBe(false);
  });

  it('evaluates completion thresholds across all 4 habit pillars', () => {
    expect(isHabitCompleted('movement', 7999, 8000)).toBe(false);
    expect(isHabitCompleted('movement', 8000, 8000)).toBe(true);

    expect(isHabitCompleted('nutrition', 2, 3)).toBe(false);
    expect(isHabitCompleted('nutrition', 3, 3)).toBe(true);

    expect(isHabitCompleted('sleep', 7, 7.5)).toBe(false);
    expect(isHabitCompleted('sleep', 7.5, 7.5)).toBe(true);

    // Screen time is an inverse upper cap (> 0 and <= target)
    expect(isHabitCompleted('screen_time', 0, 180)).toBe(false);
    expect(isHabitCompleted('screen_time', 180, 180)).toBe(true);
    expect(isHabitCompleted('screen_time', 181, 180)).toBe(false);
  });

  it('keeps complete EN and DE translation key parity and non-empty values', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const deKeys = Object.keys(TRANSLATIONS.de).sort();
    expect(deKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(t('en', key as keyof typeof TRANSLATIONS.en).trim().length).toBeGreaterThan(0);
      expect(t('de', key as keyof typeof TRANSLATIONS.en).trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps EN and DE parity across pillar labels, reward categories, and nutrition items', () => {
    for (const pillar of ALL_PILLARS) {
      expect(PILLAR_LABELS.en[pillar].title.length).toBeGreaterThan(0);
      expect(PILLAR_LABELS.de[pillar].title.length).toBeGreaterThan(0);
      expect(PILLAR_LABELS.en[pillar].subtitle.length).toBeGreaterThan(0);
      expect(PILLAR_LABELS.de[pillar].subtitle.length).toBeGreaterThan(0);
    }
    const enCats = Object.keys(REWARD_CATEGORY_LABELS.en).sort();
    const deCats = Object.keys(REWARD_CATEGORY_LABELS.de).sort();
    expect(deCats).toEqual(enCats);
    expect(NUTRITION_CHALLENGE_ITEMS).toHaveLength(3);
    for (const item of NUTRITION_CHALLENGE_ITEMS) {
      expect(item.en.length).toBeGreaterThan(0);
      expect(item.de.length).toBeGreaterThan(0);
    }
  });

  it('enforces subscription tier pricing and freeze invariants', () => {
    expect(TIER_CONFIG.free.priceEur).toBe(0);
    expect(TIER_CONFIG.free.adFree).toBe(false);
    expect(TIER_CONFIG.free.monthlyFreezes).toBe(1);

    expect(TIER_CONFIG.premium_monthly.adFree).toBe(true);
    expect(TIER_CONFIG.premium_monthly.monthlyFreezes).toBe(3);

    expect(TIER_CONFIG.premium_yearly.adFree).toBe(true);
    expect(TIER_CONFIG.premium_yearly.monthlyFreezes).toBe(3);
    const annualizedMonthly = TIER_CONFIG.premium_monthly.priceEur * 12;
    expect(TIER_CONFIG.premium_yearly.priceEur).toBeLessThan(annualizedMonthly * 0.75);
  });

  it('normalizes voucher codes from plain strings and QR JSON payloads', () => {
    expect(extractVoucherCode('  getit-frsh-abc123  ')).toBe('GETIT-FRSH-ABC123');
    expect(extractVoucherCode('{"code":"getit-biom-789xyz","v":1}')).toBe('GETIT-BIOM-789XYZ');
    expect(extractVoucherCode('{"partner":"Biomarkt"}')).toBe('{"PARTNER":"BIOMARKT"}');
    expect(extractVoucherCode('{bad-json')).toBe('{BAD-JSON');
    expect(extractVoucherCode('   ')).toBe('');
  });

  it('formats local date keys with zero-padded month and day', () => {
    expect(formatLocalDateKey(new Date(2026, 0, 5, 23, 55, 0))).toBe('2026-01-05');
    expect(formatLocalDateKey(new Date(2026, 11, 12, 0, 15, 0))).toBe('2026-12-12');
  });

  it('formats UTC date keys matching server current_date across midnight boundaries', () => {
    expect(formatUtcDateKey(new Date('2026-12-12T23:30:00Z'))).toBe('2026-12-12');
    expect(formatUtcDateKey(new Date('2026-12-13T00:15:00Z'))).toBe('2026-12-13');
    expect(formatUtcDateKey(new Date('2026-01-05T00:00:00Z'))).toBe('2026-01-05');
  });

  it('normalizes and validates GETIT-XXXXXX referral codes', () => {
    expect(REFERRAL_BONUS_POINTS).toBe(75);
    expect(normalizeReferralCode('  getit - a1b2c3  ')).toBe('GETIT-A1B2C3');
    expect(isValidReferralCode('getit-ab12cd')).toBe(true);
    expect(isValidReferralCode('GETIT-9Z8Y7X')).toBe(true);
    expect(isValidReferralCode('GETIT-123')).toBe(false);
    expect(isValidReferralCode('PROMO-AB12CD')).toBe(false);
    expect(isValidReferralCode('')).toBe(false);
  });

  it('computes 7-day weekly consistency summary across empty, partial, and full weeks', () => {
    expect(calculateWeeklySummaryStats([])).toEqual({
      days: [],
      activeDays: 0,
      totalWeeklyPoints: 0,
      consistencyPct: 0,
    });

    const partialDays = [
      { date: '2026-12-06', completedPillars: 0, totalPillars: 2, pointsEarned: 0, steps: 2100 },
      { date: '2026-12-07', completedPillars: 2, totalPillars: 2, pointsEarned: 90, steps: 8500 },
      { date: '2026-12-08', completedPillars: 1, totalPillars: 2, pointsEarned: 50, steps: 8100 },
      { date: '2026-12-09', completedPillars: 0, totalPillars: 2, pointsEarned: 0, steps: 0 },
      { date: '2026-12-10', completedPillars: 2, totalPillars: 2, pointsEarned: 90, steps: 9200 },
      { date: '2026-12-11', completedPillars: 0, totalPillars: 2, pointsEarned: 0, steps: 1200 },
      { date: '2026-12-12', completedPillars: 2, totalPillars: 2, pointsEarned: 90, steps: 8420 },
    ];
    const partial = calculateWeeklySummaryStats(partialDays);
    expect(partial.activeDays).toBe(4);
    expect(partial.totalWeeklyPoints).toBe(320);
    expect(partial.consistencyPct).toBe(57);

    const fullDays = partialDays.map((d) => ({ ...d, completedPillars: 2, pointsEarned: 90 }));
    const full = calculateWeeklySummaryStats(fullDays);
    expect(full.activeDays).toBe(7);
    expect(full.totalWeeklyPoints).toBe(630);
    expect(full.consistencyPct).toBe(100);
  });

  it('includes mandatory German & EU legal disclosures in both EN and DE', () => {
    expect(LEGAL_POLICY_VERSION).toMatch(/^\d{4}-\d{2}-v\d+$/);

    for (const lang of ['en', 'de'] as const) {
      const bundle = LEGAL_DOCUMENTS[lang];
      const impressumText = bundle.impressum.map((s) => `${s.title} ${s.body}`).join(' ');
      const privacyText = bundle.privacy.map((s) => `${s.title} ${s.body}`).join(' ');
      const termsText = bundle.terms.map((s) => `${s.title} ${s.body}`).join(' ');
      const withdrawalText = bundle.withdrawal.map((s) => `${s.title} ${s.body}`).join(' ');
      const b2bText = bundle.b2b.map((s) => `${s.title} ${s.body}`).join(' ');

      expect(impressumText).toContain('§ 5 DDG');
      expect(impressumText).toContain('§ 36 VSBG');
      expect(impressumText).not.toContain('ec.europa.eu/consumers/odr');

      expect(privacyText).toContain('BayLDA');
      expect(privacyText).toContain('TDDDG');
      expect(privacyText).toContain('Art. 9(2)(a)');
      expect(privacyText).toContain('eu-west-1');
      expect(privacyText).toContain('16');
      expect(privacyText).toContain('Resend');

      expect(termsText).toContain('MDR');
      expect(termsText).toContain('ZAG');
      expect(termsText).toContain('312k BGB');
      expect(termsText).toMatch(/VAT|MwSt\./);

      expect(withdrawalText).toContain('14');
      expect(withdrawalText).toContain('355 BGB');
      expect(b2bText).toMatch(/AVV|DPA/);
    }
  });

  it('enforces iOS Privacy Manifest, read-only HealthKit, zero remote Google Fonts, and Art. 32 HTTP headers', () => {
    const repoRoot = path.resolve(__dirname, '../../..');

    for (const htmlRel of ['apps/landing/index.html', 'apps/partner-web/index.html']) {
      const html = fs.readFileSync(path.join(repoRoot, htmlRel), 'utf8');
      expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager/i);
    }

    const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/mobile/app.json'), 'utf8'));
    expect(appJson.expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(appJson.expo.ios.infoPlist.NSHealthShareUsageDescription).toContain('GDPR Art. 9(2)(a)');
    expect(appJson.expo.ios.infoPlist.NSHealthUpdateUsageDescription).toBeUndefined();
    expect(appJson.expo.ios.privacyManifests.NSPrivacyTracking).toBe(false);
    expect(appJson.expo.ios.privacyManifests.NSPrivacyTrackingDomains).toEqual([]);

    for (const vercelRel of ['apps/landing/vercel.json', 'apps/partner-web/vercel.json']) {
      const vercelCfg = JSON.parse(fs.readFileSync(path.join(repoRoot, vercelRel), 'utf8'));
      const headerKeys = vercelCfg.headers[0].headers.map((h: { key: string }) => h.key);
      expect(headerKeys).toContain('Strict-Transport-Security');
      expect(headerKeys).toContain('Permissions-Policy');
    }
  });

  it('estimates monthly habit points, 200-pt vouchers, and savings accurately', () => {
    // Movement (50) + Nutrition (40) = 90 pts/day, 5 days/wk -> Math.round(90 * 5 * 4.3) = 1935 pts
    const twoPillars5Days = estimateMonthlyHabitRewards(['movement', 'nutrition'], 5);
    expect(twoPillars5Days).toEqual({
      dailyPoints: 90,
      monthlyPoints: 1935,
      estimatedVouchersPerMonth: 9,
      estimatedMonthlySavingsEur: 31.5,
    });

    // All 4 pillars (175 pts/day), 7 days/wk -> Math.round(175 * 7 * 4.3) + 4*50 = 5268 + 200 = 5468 pts
    const allFour7Days = estimateMonthlyHabitRewards(
      ['movement', 'nutrition', 'sleep', 'screen_time'],
      7
    );
    expect(allFour7Days).toEqual({
      dailyPoints: 175,
      monthlyPoints: 5468,
      estimatedVouchersPerMonth: 27,
      estimatedMonthlySavingsEur: 94.5,
    });

    // Clamps days and de-duplicates pillars
    expect(estimateMonthlyHabitRewards(['movement', 'movement'], -2)).toEqual({
      dailyPoints: 50,
      monthlyPoints: 0,
      estimatedVouchersPerMonth: 0,
      estimatedMonthlySavingsEur: 0,
    });
  });

  it('formats battle countdowns and localized greetings properly', () => {
    const now = new Date('2026-12-13T10:00:00Z').getTime();
    expect(formatBattleTimeRemaining('2026-12-13T09:59:00Z', 'en', now)).toBe('Ended');
    expect(formatBattleTimeRemaining('2026-12-13T09:59:00Z', 'de', now)).toBe('Beendet');
    expect(formatBattleTimeRemaining('2026-12-15T15:00:00Z', 'en', now)).toBe('2d 5h left');
    expect(formatBattleTimeRemaining('2026-12-15T15:00:00Z', 'de', now)).toBe('Noch 2T 5Std');
    expect(formatBattleTimeRemaining('2026-12-13T14:30:00Z', 'en', now)).toBe('4h 30m left');
    expect(formatBattleTimeRemaining('2026-12-13T14:30:00Z', 'de', now)).toBe('Noch 4Std 30Min');

    expect(getTimeOfDayGreeting('en', 8)).toBe('Good morning');
    expect(getTimeOfDayGreeting('de', 8)).toBe('Guten Morgen');
    expect(getTimeOfDayGreeting('en', 14)).toBe('Good afternoon');
    expect(getTimeOfDayGreeting('de', 14)).toBe('Guten Tag');
    expect(getTimeOfDayGreeting('en', 20)).toBe('Good evening');
    expect(getTimeOfDayGreeting('de', 20)).toBe('Guten Abend');
  });

  it('parses HH:MM reminder times cleanly including midnight 00:xx without falsy-zero bugs', () => {
    expect(parseReminderTimeHHMM('00:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseReminderTimeHHMM('00:30')).toEqual({ hour: 0, minute: 30 });
    expect(parseReminderTimeHHMM('08:05')).toEqual({ hour: 8, minute: 5 });
    expect(parseReminderTimeHHMM('23:59')).toEqual({ hour: 23, minute: 59 });
    expect(parseReminderTimeHHMM('99:99')).toEqual({ hour: 19, minute: 0 });
    expect(parseReminderTimeHHMM('invalid')).toEqual({ hour: 19, minute: 0 });
  });

  it('evaluates all 8 achievement badges accurately across zero, partial, and full progress', () => {
    const emptyBadges = evaluateUserBadges({
      streakCount: 0,
      longestStreak: 0,
      pointsBalance: 150,
      clubId: null,
      referralsCount: 0,
      selectedPillarsCount: 2,
      redemptionsCount: 0,
      weeklyActiveDays: 0,
    });
    expect(emptyBadges).toHaveLength(8);
    expect(emptyBadges.filter((b) => b.unlocked)).toHaveLength(0);

    const partialBadges = evaluateUserBadges({
      streakCount: 2,
      longestStreak: 7,
      pointsBalance: 300,
      clubId: 'club-1',
      referralsCount: 0,
      selectedPillarsCount: 2,
      redemptionsCount: 1,
      weeklyActiveDays: 4,
    });
    expect(partialBadges.filter((b) => b.unlocked).map((b) => b.id)).toEqual([
      'first_streak',
      'week_warrior',
      'club_member',
      'first_redemption',
    ]);

    const fullBadges = evaluateUserBadges({
      streakCount: 10,
      longestStreak: 14,
      pointsBalance: 750,
      clubId: 'club-1',
      referralsCount: 3,
      selectedPillarsCount: 4,
      redemptionsCount: 2,
      weeklyActiveDays: 6,
    });
    expect(fullBadges.every((b) => b.unlocked)).toBe(true);
    for (const badge of fullBadges) {
      expect(badge.id.length).toBeGreaterThan(0);
      expect(badge.icon.length).toBeGreaterThan(0);
      expect(badge.titleEn.length).toBeGreaterThan(0);
      expect(badge.titleDe.length).toBeGreaterThan(0);
      expect(badge.descEn.length).toBeGreaterThan(0);
      expect(badge.descDe.length).toBeGreaterThan(0);
    }
    expect(EU_STORAGE_REGION).toBe('eu-west-1');

    expect(estimateMonthlyHabitRewards(['movement'], Number.NaN)).toEqual({
      dailyPoints: 50,
      monthlyPoints: 0,
      estimatedVouchersPerMonth: 0,
      estimatedMonthlySavingsEur: 0,
    });

    expect(getErrorMessage(new Error('boom'), 'fallback')).toBe('boom');
    expect(getErrorMessage({ message: 'VOUCHER_NOT_FOUND', code: 'P0001' }, 'fallback')).toBe(
      'VOUCHER_NOT_FOUND'
    );
    expect(getErrorMessage({ code: '123' }, 'fallback')).toBe('fallback');
  });

  it('includes native HealthKit and Health Connect values in HealthSource', () => {
    const validSources: Array<import('../src/types').HealthSource> = [
      'manual',
      'mock_healthkit',
      'mock_health_connect',
      'apple_healthkit',
      'google_health_connect',
    ];
    expect(validSources).toHaveLength(5);
  });
});
