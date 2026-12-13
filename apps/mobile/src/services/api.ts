import {
  ClubEvent,
  CommunityImpact,
  DailyHabitLog,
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
  WeeklyBattle,
  WeeklyHabitSummary,
} from '@getit/shared';
import { supabase } from '../lib/supabase';
import { mapClub, mapHabitLog, mapProfile, mapVoucher } from './mappers';

export { mapProfile };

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
      clubs: (clubsRes.data ?? []).map(mapClub),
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
      club: mapClub(payload.club),
      user: mapProfile(payload.user),
    };
  },

  toggleEventRsvp: async (eventId: string): Promise<{ event: ClubEvent }> => {
    const { data, error } = await supabase.rpc('toggle_event_rsvp', { p_event_id: eventId });
    throwIfError(error);
    return { event: data as unknown as ClubEvent };
  },

  createClubEvent: async (payload: {
    clubId: string;
    title: string;
    location: string;
    dateTime: string;
    sponsorName?: string;
  }): Promise<{ event: ClubEvent }> => {
    const { data, error } = await supabase.rpc('create_club_event', {
      p_club_id: payload.clubId,
      p_title: payload.title,
      p_location: payload.location,
      p_date_time: payload.dateTime,
      p_sponsor_name: payload.sponsorName,
    });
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
      vouchers: (data ?? []).map((v) => mapVoucher(v)),
    };
  },

  getWeeklySummary: async (): Promise<WeeklyHabitSummary> => {
    const { data, error } = await supabase.rpc('get_weekly_habit_summary');
    throwIfError(error);
    return data as unknown as WeeklyHabitSummary;
  },

  getReferralStats: async (): Promise<{
    referralCode: string;
    referredBy: string | null;
    referralsCount: number;
    bonusPerReferral: number;
  }> => {
    const { data, error } = await supabase.rpc('get_referral_stats');
    throwIfError(error);
    return data as unknown as {
      referralCode: string;
      referredBy: string | null;
      referralsCount: number;
      bonusPerReferral: number;
    };
  },

  applyReferralCode: async (
    code: string
  ): Promise<{ bonusAwarded: number; referrerName: string; user: UserProfile }> => {
    const { data, error } = await supabase.rpc('apply_referral_code', { p_code: code });
    throwIfError(error);
    const payload = data as { bonusAwarded: number; referrerName: string; user: unknown };
    return {
      bonusAwarded: Number(payload.bonusAwarded ?? 75),
      referrerName: payload.referrerName,
      user: mapProfile(payload.user),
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

  updateDisplayName: async (displayName: string): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('update_display_name', {
      p_display_name: displayName,
    });
    throwIfError(error);
    return { user: mapProfile(data) };
  },

  revokeAllHealthConsents: async (): Promise<{ user: UserProfile }> => {
    const { data, error } = await supabase.rpc('revoke_all_health_consents');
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
