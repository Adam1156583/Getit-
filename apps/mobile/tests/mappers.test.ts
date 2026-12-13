import { describe, expect, it } from 'vitest';
import { DEFAULT_PILLAR_TARGETS } from '@getit/shared';
import { mapClub, mapHabitLog, mapProfile, mapVoucher } from '../src/services/mappers';

describe('@getit/mobile data mappers', () => {
  it('maps Supabase profile rows with defaults and referral fields', () => {
    const profile = mapProfile({
      id: 'user-1',
      email: 'laura@getit.de',
      display_name: 'Laura',
      date_of_birth: '2006-05-14',
      age_verified_16_plus: true,
      gdpr_consent_at: '2026-12-01T10:00:00Z',
      eu_region: 'eu-west-1',
      health_permissions: { movement: true, nutrition: true, sleep: false, screen_time: true },
      selected_pillars: ['movement', 'sleep'],
      pillar_targets: { movement: 10000 },
      onboarding_completed: true,
      tier: 'premium_monthly',
      ad_free: true,
      streak_count: 5,
      longest_streak: 9,
      streak_freezes_remaining: 3,
      last_completed_date: '2026-12-12',
      last_freeze_date: '2026-12-13',
      points_balance: 450,
      club_id: null,
      referral_code: 'GETIT-AB12CD',
      referred_by: 'user-0',
      consent_version: '2026-12-v1',
      health_data_consent_at: '2026-12-01T10:00:00Z',
      terms_accepted_at: '2026-12-01T10:00:00Z',
      created_at: '2026-12-01T10:00:00Z',
    });

    expect(profile.selectedPillars).toEqual(['movement', 'sleep']);
    expect(profile.pillarTargets).toEqual({
      ...DEFAULT_PILLAR_TARGETS,
      movement: 10000,
    });
    expect(profile.dailyReminderEnabled).toBe(false);
    expect(profile.dailyReminderTime).toBe('19:00');
    expect(profile.referralCode).toBe('GETIT-AB12CD');
    expect(profile.referredBy).toBe('user-0');
    expect(profile.consentVersion).toBe('2026-12-v1');
    expect(profile.healthDataConsentAt).toBe('2026-12-01T10:00:00Z');
    expect(profile.termsAcceptedAt).toBe('2026-12-01T10:00:00Z');
    expect(profile.lastFreezeDate).toBe('2026-12-13');
    expect(profile.adFree).toBe(true);
  });

  it('maps daily habit log rows accurately', () => {
    const log = mapHabitLog({
      id: 'log-1',
      user_id: 'user-1',
      log_date: '2026-12-12',
      pillar: 'nutrition',
      target_value: '3',
      current_value: '2',
      unit: 'checks',
      source: 'manual',
      completed: false,
      points_awarded: 0,
      checked_items: ['fresh_fruit', 'hydration'],
      updated_at: '2026-12-12T14:00:00Z',
    });

    expect(log.targetValue).toBe(3);
    expect(log.currentValue).toBe(2);
    expect(log.checkedItems).toEqual(['fresh_fruit', 'hydration']);
    expect(log.completed).toBe(false);
  });

  it('keeps active voucher active when expiry is in the future', () => {
    const now = new Date('2026-12-12T12:00:00Z').getTime();
    const voucher = mapVoucher(
      {
        id: 'v-1',
        user_id: 'user-1',
        reward_id: 'r-1',
        code: 'GETIT-FRSH-111AAA',
        qr_payload: '{"code":"GETIT-FRSH-111AAA"}',
        status: 'active',
        expires_at: '2026-12-13T12:00:00Z',
        redeemed_at: null,
        commission_recorded_eur: '0',
        created_at: '2026-12-12T10:00:00Z',
        rewards: {
          title: '20% off Produce',
          discount_label: '20% OFF',
          category: 'fresh_food',
          partners: { name: 'FrischeMarkt' },
        },
      },
      now
    );

    expect(voucher.status).toBe('active');
    expect(voucher.partnerName).toBe('FrischeMarkt');
    expect(voucher.discountLabel).toBe('20% OFF');
  });

  it('auto-marks active vouchers as expired once expires_at passes', () => {
    const now = new Date('2026-12-12T12:00:00Z').getTime();
    const voucher = mapVoucher(
      {
        id: 'v-2',
        user_id: 'user-1',
        reward_id: 'r-1',
        code: 'GETIT-FRSH-222BBB',
        qr_payload: '{"code":"GETIT-FRSH-222BBB"}',
        status: 'active',
        expires_at: '2026-12-12T11:59:59Z',
        redeemed_at: null,
        commission_recorded_eur: '0',
        created_at: '2026-12-10T10:00:00Z',
      },
      now
    );

    expect(voucher.status).toBe('expired');
  });

  it('preserves redeemed voucher status regardless of expiry timestamp', () => {
    const now = new Date('2026-12-15T12:00:00Z').getTime();
    const voucher = mapVoucher(
      {
        id: 'v-3',
        user_id: 'user-1',
        reward_id: 'r-1',
        reward_title: 'Free Smoothie',
        partner_name: 'BioBar',
        discount_label: 'FREE',
        category: 'fresh_food',
        code: 'GETIT-FRSH-333CCC',
        qr_payload: '{"code":"GETIT-FRSH-333CCC"}',
        status: 'redeemed',
        expires_at: '2026-12-13T12:00:00Z',
        redeemed_at: '2026-12-12T15:00:00Z',
        commission_recorded_eur: '1.50',
        created_at: '2026-12-12T10:00:00Z',
      },
      now
    );

    expect(voucher.status).toBe('redeemed');
    expect(voucher.commissionRecordedEur).toBe(1.5);
    expect(voucher.partnerName).toBe('BioBar');
  });

  it('maps running club telemetry rows with numeric coercion', () => {
    const club = mapClub({
      id: 'club-1',
      name: 'TUM Runners',
      city: 'Munich',
      institution: 'TU München',
      description: 'Campus evening 5K',
      weekly_steps: '42000',
      weekly_points: '380',
      member_count: '24',
    });

    expect(club.weeklySteps).toBe(42000);
    expect(club.weeklyPoints).toBe(380);
    expect(club.memberCount).toBe(24);
  });
});
