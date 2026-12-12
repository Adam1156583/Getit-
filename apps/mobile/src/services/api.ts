import { Platform } from 'react-native';
import {
  ClubEvent,
  CommunityImpact,
  DailyHabitLog,
  HabitPillar,
  HealthPermissions,
  HealthSource,
  PillarTargets,
  PointsLedgerEntry,
  Reward,
  RewardCategory,
  RunningClub,
  SponsoredChallenge,
  SubscriptionTier,
  UserProfile,
  Voucher,
  WeeklyBattle,
} from '@getit/shared';

function getDefaultBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL;
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000';
  }
  return 'http://localhost:4000';
}

export const API_BASE_URL = getDefaultBaseUrl();

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error ?? 'API_ERROR',
      data.message ?? `Request failed (${res.status})`
    );
  }
  return data as T;
}

export const api = {
  // Auth
  register: (body: {
    email: string;
    password: string;
    displayName: string;
    dateOfBirth: string;
    gdprConsentAccepted: boolean;
    healthPermissions: HealthPermissions;
  }) => request<{ token: string; user: UserProfile }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: (token: string) => request<{ user: UserProfile }>('/api/auth/me', {}, token),

  completeOnboarding: (
    token: string,
    selectedPillars: HabitPillar[],
    pillarTargets?: Partial<PillarTargets>
  ) =>
    request<{ user: UserProfile }>(
      '/api/auth/onboarding',
      { method: 'PUT', body: JSON.stringify({ selectedPillars, pillarTargets }) },
      token
    ),

  // Habits
  getTodayHabits: (token: string) =>
    request<{ logs: DailyHabitLog[]; user: UserProfile }>('/api/habits/today', {}, token),

  syncHabit: (
    token: string,
    body: {
      pillar: 'movement' | 'sleep' | 'screen_time';
      value: number;
      mode?: 'set' | 'increment';
      source?: HealthSource;
    }
  ) =>
    request<{ log: DailyHabitLog; pointsEarned: number; user: UserProfile }>(
      '/api/habits/sync',
      { method: 'POST', body: JSON.stringify(body) },
      token
    ),

  checkinHabit: (
    token: string,
    body: {
      pillar: 'nutrition' | 'sleep' | 'screen_time';
      checkedItems?: string[];
      value?: number;
    }
  ) =>
    request<{ log: DailyHabitLog; pointsEarned: number; user: UserProfile }>(
      '/api/habits/checkin',
      { method: 'POST', body: JSON.stringify(body) },
      token
    ),

  updatePillars: (token: string, selectedPillars: HabitPillar[]) =>
    request<{ user: UserProfile }>(
      '/api/habits/pillars',
      { method: 'PUT', body: JSON.stringify({ selectedPillars }) },
      token
    ),

  // Points & Freemium
  getLedger: (token: string) =>
    request<{ entries: PointsLedgerEntry[] }>('/api/points/ledger', {}, token),

  useStreakFreeze: (token: string) =>
    request<{ user: UserProfile }>('/api/points/streak-freeze', { method: 'POST' }, token),

  setSubscription: (token: string, tier: SubscriptionTier) =>
    request<{ user: UserProfile }>(
      '/api/points/subscription',
      { method: 'PUT', body: JSON.stringify({ tier }) },
      token
    ),

  // Running Clubs & Battles
  getClubs: (token: string) =>
    request<{ clubs: RunningClub[]; events: ClubEvent[] }>('/api/clubs', {}, token),

  joinClub: (token: string, clubId: string) =>
    request<{ user: UserProfile; clubs: RunningClub[] }>(
      `/api/clubs/${clubId}/join`,
      { method: 'POST' },
      token
    ),

  createClub: (
    token: string,
    body: { name: string; city: string; institution: string; description: string }
  ) =>
    request<{ club: RunningClub; user: UserProfile }>(
      '/api/clubs',
      { method: 'POST', body: JSON.stringify(body) },
      token
    ),

  toggleEventRsvp: (token: string, eventId: string) =>
    request<{ event: ClubEvent }>(
      `/api/clubs/events/${eventId}/rsvp`,
      { method: 'POST' },
      token
    ),

  getBattles: (token: string) =>
    request<{ battles: WeeklyBattle[] }>('/api/clubs/battles', {}, token),

  // Rewards & Vouchers
  getRewards: (token: string, category?: RewardCategory | 'all') =>
    request<{ rewards: Reward[] }>(
      category && category !== 'all' ? `/api/rewards?category=${category}` : '/api/rewards',
      {},
      token
    ),

  redeemReward: (token: string, rewardId: string) =>
    request<{ voucher: Voucher | null; donated: boolean; user: UserProfile }>(
      `/api/rewards/${rewardId}/redeem`,
      { method: 'POST' },
      token
    ),

  getMyVouchers: (token: string) =>
    request<{ vouchers: Voucher[] }>('/api/rewards/vouchers', {}, token),

  getCommunityImpact: (token: string) =>
    request<{ impact: CommunityImpact }>('/api/rewards/impact', {}, token),

  // Partner / B2B Portal
  getPartnerDashboard: (token: string) =>
    request<{
      kpis: {
        totalRedemptions: number;
        commissionRevenueEur: number;
        activeOffersCount: number;
        sponsoredChallengesCount: number;
        donatedPointsTotal: number;
        b2bSchoolMonthlyEur: number;
        b2bEmployerMonthlyEur: number;
      };
      partners: Array<{ id: string; name: string; category: string; commissionEurPerRedemption: number }>;
      challenges: SponsoredChallenge[];
      activeSampleVouchers: Array<{ code: string; title: string; partnerName: string; expiresAt: string }>;
    }>('/api/partner/dashboard', {}, token),

  createPartnerOffer: (
    token: string,
    body: {
      partnerId: string;
      title: string;
      description: string;
      category: RewardCategory;
      pointsCost: number;
      discountLabel: string;
      expiryHours: number;
    }
  ) =>
    request<{ reward: Reward }>(
      '/api/partner/offers',
      { method: 'POST', body: JSON.stringify(body) },
      token
    ),

  createSponsoredChallenge: (
    token: string,
    body: {
      partnerId: string;
      title: string;
      pillar: HabitPillar;
      goalDescription: string;
      bonusPoints: number;
      budgetEur: number;
    }
  ) =>
    request<{ challenge: SponsoredChallenge }>(
      '/api/partner/challenges',
      { method: 'POST', body: JSON.stringify(body) },
      token
    ),

  validateVoucherCode: (token: string, code: string) =>
    request<{ valid: boolean; voucher: Voucher; reason?: string }>(
      '/api/partner/vouchers/validate',
      { method: 'POST', body: JSON.stringify({ code }) },
      token
    ),

  markVoucherRedeemed: (token: string, code: string) =>
    request<{ voucher: Voucher; commissionEarnedEur: number }>(
      `/api/partner/vouchers/${encodeURIComponent(code)}/redeem`,
      { method: 'POST' },
      token
    ),

  // GDPR
  exportGdprData: (token: string) =>
    request<Record<string, unknown>>('/api/gdpr/export', {}, token),

  updateGdprPermissions: (token: string, permissions: HealthPermissions) =>
    request<{ user: UserProfile }>(
      '/api/gdpr/permissions',
      { method: 'PUT', body: JSON.stringify(permissions) },
      token
    ),

  deleteAccount: (token: string) =>
    request<{ deleted: boolean }>('/api/gdpr/account', { method: 'DELETE' }, token),
};
