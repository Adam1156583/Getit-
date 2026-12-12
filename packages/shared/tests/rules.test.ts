import { describe, expect, it } from 'vitest';
import {
  TRANSLATIONS,
  calculateAgeYears,
  extractVoucherCode,
  formatLocalDateKey,
  isAtLeast16,
  isHabitCompleted,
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

  it('keeps complete EN and DE translation key parity', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const deKeys = Object.keys(TRANSLATIONS.de).sort();
    expect(deKeys).toEqual(enKeys);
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
});
