import {
  ClubEvent,
  CommunityImpact,
  DailyHabitLog,
  DEFAULT_PILLAR_TARGETS,
  HabitPillar,
  HealthPermissions,
  HealthSource,
  LedgerEntryType,
  PillarTargets,
  PointsLedgerEntry,
  Reward,
  RewardCategory,
  RunningClub,
  SponsoredChallengeWithState,
  SubscriptionTier,
  UserProfile,
  Voucher,
  VoucherStatus,
  WeeklyBattle,
} from '@getit/shared';
import { supabase } from '../lib/supabase';

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function throwIfError(err: { message: string; code?: string } | null): void {
  if (err) {
    throw new ApiError(err.code ?? 'SUPABASE_ERROR', err.message);
  }
}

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
    pointsBalance: Number(row.points_balance ?? 0),
    clubId: row.club_id ?? null,
    dailyReminderEnabled: Boolean(row.daily_reminder_enabled ?? false),
    dailyReminderTime: row.daily_reminder_time ?? '19:00',
    createdAt: row.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapHabitLog(row: any): DailyHabitLog {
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

export const api = {
  getProfile: async (userId: string): Promise<UserProfile> => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    throwIfError(error);
    return mapProfile(data);
  },

  completeOnboarding: async (
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('complete_onboarding', {
      p_pillars: selectedPillars,
      p_targets: pillarTargets ?? undefined,
    });
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  getTodayHabits: async (): Promise<{ logs: DailyHabitLog[]; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('get_today_habits');
    throwIfError(error);
    const payload = data as { logs: unknown[]; user: unknown };
    return {
      logs: (payload.logs ?? []).map(mapHabitLog),
      user: mapProfile(payload.user),
    };
  },

  syncHabit: async (body: {
    pillar: 'movement' | 'sleep' | 'screen_time';
    value: number;
    mode?: 'set' | 'increment';
    source?: HealthSource;
  }): Promise<{ log: DailyHabitLog; pointsEarned: number; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('sync_habit', {
      p_pillar: body.pillar,
      p_value: body.value,
      p_mode: body.mode ?? 'set',
      p_source: body.source ?? 'manual',
    });
    throwIfError(error);
    const payload = data as { log: unknown; pointsEarned: number; user: unknown };
    return {
      log: mapHabitLog(payload.log),
      pointsEarned: Number(payload.pointsEarned ?? 0),
      user: mapProfile(payload.user),
    };
  },

  checkinHabit: async (body: {
    pillar: 'nutrition' | 'sleep' | 'screen_time';
    checkedItems?: string[];
    value?: number;
  }): Promise<{ log: DailyHabitLog; pointsEarned: number; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('checkin_habit', {
      p_pillar: body.pillar,
      p_checked_items: body.checkedItems,
      p_value: body.value,
    });
    throwIfError(error);
    const payload = data as { log: unknown; pointsEarned: number; user: unknown };
    return {
      log: mapHabitLog(payload.log),
      pointsEarned: Number(payload.pointsEarned ?? 0),
      user: mapProfile(payload.user),
    };
  },

  updatePillars: async (selectedPillars: HabitPillar[]): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('update_selected_pillars', {
      p_pillars: selectedPillars,
    });
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  updateHabitPreferences: async (
    selectedPillars: HabitPillar[],
    pillarTargets: Partial<PillarTargets>
  ): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('update_habit_preferences', {
      p_pillars: selectedPillars,
      p_targets: pillarTargets,
    });
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  getActiveChallenges: async (): Promise<{ challenges: SponsoredChallengeWithState[] }> => {
    const { data, error } = await supabase.rpc('get_active_challenges');
    throwIfError(error);
    return { challenges: (data ?? []) as unknown as SponsoredChallengeWithState[] };
  },

  joinSponsoredChallenge: async (challengeId: string): Promise<void> => {
    const { error } = await supabase.rpc('join_sponsored_challenge', {
      p_challenge_id: challengeId,
    });
    throwIfError(error);
  },

  claimSponsoredChallenge: async (
    challengeId: string
  ): Promise<{ bonusAwarded: number; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('claim_sponsored_challenge', {
      p_challenge_id: challengeId,
    });
    throwIfError(error);
    const payload = data as { bonusAwarded: number; user: unknown };
    return {
      bonusAwarded: Number(payload.bonusAwarded ?? 0),
      user: mapProfile(payload.user),
    };
  },

  getLedger: async (userId: string): Promise<{ entries: PointsLedgerEntry[] }> => {
    const { data, error } = await supabase
      .from('points_ledger')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
    throwIfError(error);
    return {
      entries: (data ?? []).map((r) => ({
        id: r.id,
        userId: r.user_id,
        delta: r.delta,
        type: r.type as LedgerEntryType,
        referenceId: r.reference_id,
        description: r.description,
        createdAt: r.created_at,
      })),
    };
  },

  useStreakFreeze: async (): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('use_streak_freeze');
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  setSubscription: async (tier: SubscriptionTier): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('set_subscription_tier', { p_tier: tier });
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  getClubs: async (userId: string): Promise<{ clubs: RunningClub[]; events: ClubEvent[] }> => {
    const [clubsRes, eventsRes, rsvpsRes] = await Promise.all([
      supabase.from('running_clubs').select('*').order('weekly_steps', { ascending: false }),
      supabase
        .from('club_events')
        .select('*, running_clubs(name)')
        .order('date_time', { ascending: true }),
      supabase.from('club_event_rsvps').select('event_id').eq('user_id', userId),
    ]);
    throwIfError(clubsRes.error);
    throwIfError(eventsRes.error);
    throwIfError(rsvpsRes.error);

    const rsvpSet = new Set((rsvpsRes.data ?? []).map((r) => r.event_id));
    return {
      clubs: (clubsRes.data ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        city: c.city,
        institution: c.institution,
        description: c.description,
        weeklySteps: c.weekly_steps,
        weeklyPoints: c.weekly_points,
        memberCount: c.member_count,
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      events: (eventsRes.data ?? []).map((e: any) => ({
        id: e.id,
        clubId: e.club_id,
        clubName: e.running_clubs?.name ?? '',
        title: e.title,
        dateTime: e.date_time,
        location: e.location,
        sponsorName: e.sponsor_name,
        rsvpCount: e.rsvp_count,
        userRsvped: rsvpSet.has(e.id),
      })),
    };
  },

  joinClub: async (clubId: string, userId: string): Promise<{ user: UserProfile; clubs: RunningClub[] }> => {
    const { data, error } = await supabase.rpc('join_running_club', { p_club_id: clubId });
    throwIfError(error);
    const { clubs } = await api.getClubs(userId);
    return { user: mapProfile(data), clubs };
  },

  createClub: async (body: {
    name: string;
    city: string;
    institution: string;
    description: string;
  }): Promise<{ club: RunningClub; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('create_running_club', {
      p_name: body.name,
      p_city: body.city,
      p_institution: body.institution,
      p_description: body.description,
    });
    throwIfError(error);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload = data as { club: any; user: any };
    return {
      club: {
        id: payload.club.id,
        name: payload.club.name,
        city: payload.club.city,
        institution: payload.club.institution,
        description: payload.club.description,
        weeklySteps: payload.club.weekly_steps,
        weeklyPoints: payload.club.weekly_points,
        memberCount: payload.club.member_count,
      },
      user: mapProfile(payload.user),
    };
  },

  toggleEventRsvp: async (eventId: string): Promise<{ event: ClubEvent }> => {
    const { data, error } = await supabase.rpc('toggle_event_rsvp', { p_event_id: eventId });
    throwIfError(error);
    return { event: data as unknown as ClubEvent };
  },

  getBattles: async (): Promise<{ battles: WeeklyBattle[] }> => {
    const { data, error } = await supabase
      .from('weekly_battles')
      .select(
        '*, club_a:running_clubs!weekly_battles_club_a_id_fkey(name), club_b:running_clubs!weekly_battles_club_b_id_fkey(name)'
      )
      .order('ends_at', { ascending: false });
    throwIfError(error);
    return {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      battles: (data ?? []).map((b: any) => ({
        id: b.id,
        weekLabel: b.week_label,
        clubAId: b.club_a_id,
        clubBId: b.club_b_id,
        clubAName: b.club_a?.name ?? 'Club A',
        clubBName: b.club_b?.name ?? 'Club B',
        clubAScore: b.club_a_score,
        clubBScore: b.club_b_score,
        endsAt: b.ends_at,
        rewardPoints: b.reward_points,
        status: b.status as 'active' | 'completed',
      })),
    };
  },

  getRewards: async (category?: RewardCategory | 'all'): Promise<{ rewards: Reward[] }> => {
    let query = supabase
      .from('rewards')
      .select('*, partners(name)')
      .eq('active', true)
      .gt('stock_remaining', 0);

    if (category && category !== 'all') {
      query = query.eq('category', category);
    }

    const { data, error } = await query.order('points_cost', { ascending: true });
    throwIfError(error);
    return {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rewards: (data ?? []).map((r: any) => ({
        id: r.id,
        partnerId: r.partner_id,
        partnerName: r.partners?.name ?? 'Partner',
        title: r.title,
        description: r.description,
        category: r.category as RewardCategory,
        pointsCost: r.points_cost,
        discountLabel: r.discount_label,
        expiryHours: r.expiry_hours,
        stockRemaining: r.stock_remaining,
        active: r.active,
        isSponsored: r.is_sponsored,
      })),
    };
  },

  redeemReward: async (
    rewardId: string
  ): Promise<{ voucher: Voucher | null; donated: boolean; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('redeem_reward', { p_reward_id: rewardId });
    throwIfError(error);
    const payload = data as { voucher: Voucher | null; donated: boolean; user: unknown };
    return {
      voucher: payload.voucher,
      donated: Boolean(payload.donated),
      user: mapProfile(payload.user),
    };
  },

  getMyVouchers: async (userId: string): Promise<{ vouchers: Voucher[] }> => {
    const { data, error } = await supabase
      .from('vouchers')
      .select('*, rewards(title, discount_label, category, partners(name))')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    throwIfError(error);
    return {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      vouchers: (data ?? []).map((v: any) => {
        const isExpired = v.status === 'active' && new Date(v.expires_at).getTime() <= Date.now();
        return {
          id: v.id,
          userId: v.user_id,
          rewardId: v.reward_id,
          rewardTitle: v.rewards?.title ?? 'Voucher',
          partnerName: v.rewards?.partners?.name ?? 'Partner',
          discountLabel: v.rewards?.discount_label ?? '',
          category: (v.rewards?.category ?? 'fresh_food') as RewardCategory,
          code: v.code,
          qrPayload: v.qr_payload,
          status: (isExpired ? 'expired' : v.status) as VoucherStatus,
          expiresAt: v.expires_at,
          redeemedAt: v.redeemed_at,
          commissionRecordedEur: Number(v.commission_recorded_eur ?? 0),
          createdAt: v.created_at,
        };
      }),
    };
  },

  getCommunityImpact: async (): Promise<{ impact: CommunityImpact }> => {
    const { data, error } = await supabase.rpc('get_community_impact');
    throwIfError(error);
    return { impact: data as unknown as CommunityImpact };
  },

  exportGdprData: async (): Promise<Record<string, unknown>> => {
    const { data, error } = await supabase.rpc('export_gdpr_data');
    throwIfError(error);
    return (data ?? {}) as Record<string, unknown>;
  },

  updateGdprPermissions: async (
    userId: string,
    permissions: HealthPermissions
  ): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase
      .from('profiles')
      .update({ health_permissions: permissions as unknown as Record<string, boolean> })
      .eq('id', userId)
      .select('*')
      .single();
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  updateReminderSettings: async (
    userId: string,
    enabled: boolean,
    timeHHMM: string
  ): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase
      .from('profiles')
      .update({
        daily_reminder_enabled: enabled,
        daily_reminder_time: timeHHMM,
      })
      .eq('id', userId)
      .select('*')
      .single();
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  deleteAccount: async (): Promise<{ deleted: boolean }> => {
    const { data, error } = await supabase.functions.invoke('gdpr-delete-account');
    throwIfError(error);
    await supabase.auth.signOut();
    return (data ?? { deleted: true }) as { deleted: boolean };
  },
};
