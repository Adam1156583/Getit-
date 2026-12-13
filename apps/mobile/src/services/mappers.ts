import {
  DailyHabitLog,
  DEFAULT_PILLAR_TARGETS,
  HabitPillar,
  HealthPermissions,
  HealthSource,
  PillarTargets,
  RewardCategory,
  RunningClub,
  SubscriptionTier,
  UserProfile,
  Voucher,
  VoucherStatus,
} from '@getit/shared';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapProfile(row: any): UserProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    dateOfBirth: row.date_of_birth,
    ageVerified16Plus: Boolean(row.age_verified_16_plus),
    gdprConsentAt: row.gdpr_consent_at,
    euRegion: row.eu_region,
    healthPermissions: row.health_permissions as HealthPermissions,
    selectedPillars: (row.selected_pillars ?? ['movement', 'nutrition']) as HabitPillar[],
    pillarTargets: {
      ...DEFAULT_PILLAR_TARGETS,
      ...(row.pillar_targets as Partial<PillarTargets>),
    },
    onboardingCompleted: Boolean(row.onboarding_completed),
    tier: row.tier as SubscriptionTier,
    adFree: Boolean(row.ad_free),
    streakCount: Number(row.streak_count ?? 0),
    longestStreak: Number(row.longest_streak ?? 0),
    streakFreezesRemaining: Number(row.streak_freezes_remaining ?? 0),
    lastCompletedDate: row.last_completed_date ?? null,
    lastFreezeDate: row.last_freeze_date ?? null,
    pointsBalance: Number(row.points_balance ?? 0),
    clubId: row.club_id ?? null,
    dailyReminderEnabled: Boolean(row.daily_reminder_enabled ?? false),
    dailyReminderTime: row.daily_reminder_time ?? '19:00',
    referralCode: row.referral_code ?? null,
    referredBy: row.referred_by ?? null,
    consentVersion: row.consent_version ?? null,
    healthDataConsentAt: row.health_data_consent_at ?? null,
    termsAcceptedAt: row.terms_accepted_at ?? null,
    createdAt: row.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapHabitLog(row: any): DailyHabitLog {
  return {
    id: row.id,
    userId: row.user_id,
    date: row.log_date,
    pillar: row.pillar as HabitPillar,
    targetValue: Number(row.target_value),
    currentValue: Number(row.current_value),
    unit: row.unit,
    source: row.source as HealthSource,
    completed: Boolean(row.completed),
    pointsAwarded: Number(row.points_awarded ?? 0),
    checkedItems: (row.checked_items ?? []) as string[],
    updatedAt: row.updated_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapVoucher(row: any, nowMs: number = Date.now()): Voucher {
  const expiresAtMs = new Date(row.expires_at).getTime();
  const isExpired =
    row.status === 'active' && !Number.isNaN(expiresAtMs) && expiresAtMs <= nowMs;
  return {
    id: row.id,
    userId: row.user_id,
    rewardId: row.reward_id,
    rewardTitle: row.rewards?.title ?? row.reward_title ?? 'Voucher',
    partnerName: row.rewards?.partners?.name ?? row.partner_name ?? 'Partner',
    discountLabel: row.rewards?.discount_label ?? row.discount_label ?? '',
    category: (row.rewards?.category ?? row.category ?? 'fresh_food') as RewardCategory,
    code: row.code,
    qrPayload: row.qr_payload,
    status: (isExpired ? 'expired' : row.status) as VoucherStatus,
    expiresAt: row.expires_at,
    redeemedAt: row.redeemed_at ?? null,
    commissionRecordedEur: Number(row.commission_recorded_eur ?? 0),
    createdAt: row.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapClub(row: any): RunningClub {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    institution: row.institution,
    description: row.description,
    weeklySteps: Number(row.weekly_steps ?? 0),
    weeklyPoints: Number(row.weekly_points ?? 0),
    memberCount: Number(row.member_count ?? 0),
  };
}
