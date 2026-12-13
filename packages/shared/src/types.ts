export type Language = 'en' | 'de';

export type HabitPillar = 'movement' | 'nutrition' | 'sleep' | 'screen_time';

export type HealthSource =
  | 'manual'
  | 'mock_healthkit'
  | 'mock_health_connect'
  | 'apple_healthkit'
  | 'google_health_connect';

export type SubscriptionTier = 'free' | 'premium_monthly' | 'premium_yearly';

export type LedgerEntryType =
  | 'welcome_bonus'
  | 'habit_completion'
  | 'streak_bonus'
  | 'battle_reward'
  | 'referral_bonus'
  | 'voucher_redemption'
  | 'charity_donation';

export type PartnerCategory =
  | 'supermarket'
  | 'drugstore'
  | 'sports_wellness'
  | 'charity'
  | 'b2b_sponsor';

export type RewardCategory =
  | 'fresh_food'
  | 'drugstore'
  | 'sports_wellness'
  | 'donation';

export type VoucherStatus = 'active' | 'redeemed' | 'expired';

export interface HealthPermissions {
  movement: boolean;
  nutrition: boolean;
  sleep: boolean;
  screen_time: boolean;
}

export interface PillarTargets {
  movement: number; // steps per day
  nutrition: number; // fresh-food check-ins per day
  sleep: number; // hours per night
  screen_time: number; // max minutes per day
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  dateOfBirth: string;
  ageVerified16Plus: boolean;
  gdprConsentAt: string;
  euRegion: string;
  healthPermissions: HealthPermissions;
  selectedPillars: HabitPillar[];
  pillarTargets: PillarTargets;
  onboardingCompleted: boolean;
  tier: SubscriptionTier;
  adFree: boolean;
  streakCount: number;
  longestStreak: number;
  streakFreezesRemaining: number;
  lastCompletedDate: string | null;
  lastFreezeDate?: string | null;
  pointsBalance: number;
  clubId: string | null;
  dailyReminderEnabled?: boolean;
  dailyReminderTime?: string;
  referralCode?: string | null;
  referredBy?: string | null;
  referralsCount?: number;
  consentVersion?: string | null;
  healthDataConsentAt?: string | null;
  termsAcceptedAt?: string | null;
  createdAt: string;
}

export interface WeeklyHabitDay {
  date: string;
  completedPillars: number;
  totalPillars: number;
  pointsEarned: number;
  steps: number;
}

export interface WeeklyHabitSummary {
  days: WeeklyHabitDay[];
  activeDays: number;
  totalWeeklyPoints: number;
  consistencyPct: number;
}

export interface DailyHabitLog {
  id: string;
  userId: string;
  date: string;
  pillar: HabitPillar;
  targetValue: number;
  currentValue: number;
  unit: string;
  source: HealthSource;
  completed: boolean;
  pointsAwarded: number;
  checkedItems?: string[];
  updatedAt: string;
}

export interface PointsLedgerEntry {
  id: string;
  userId: string;
  delta: number;
  type: LedgerEntryType;
  referenceId: string | null;
  description: string;
  createdAt: string;
}

export interface RunningClub {
  id: string;
  name: string;
  city: string;
  institution: string;
  description: string;
  weeklySteps: number;
  weeklyPoints: number;
  memberCount: number;
}

export interface ClubEvent {
  id: string;
  clubId: string;
  clubName?: string;
  title: string;
  dateTime: string;
  location: string;
  sponsorName: string | null;
  rsvpCount: number;
  userRsvped?: boolean;
}

export interface WeeklyBattle {
  id: string;
  weekLabel: string;
  clubAId: string;
  clubBId: string;
  clubAName: string;
  clubBName: string;
  clubAScore: number;
  clubBScore: number;
  endsAt: string;
  rewardPoints: number;
  status: 'active' | 'completed';
}

export interface Partner {
  id: string;
  name: string;
  category: PartnerCategory;
  commissionEurPerRedemption: number;
  b2bLicenseType: 'none' | 'school' | 'employer' | 'insurer';
}

export interface Reward {
  id: string;
  partnerId: string;
  partnerName: string;
  title: string;
  description: string;
  category: RewardCategory;
  pointsCost: number;
  discountLabel: string;
  expiryHours: number;
  stockRemaining: number;
  active: boolean;
  isSponsored: boolean;
}

export interface Voucher {
  id: string;
  userId: string | null;
  rewardId: string;
  rewardTitle: string;
  partnerName: string;
  discountLabel: string;
  category: RewardCategory;
  code: string;
  qrPayload: string;
  status: VoucherStatus;
  expiresAt: string;
  redeemedAt: string | null;
  commissionRecordedEur: number;
  createdAt: string;
}

export interface SponsoredChallenge {
  id: string;
  partnerId: string;
  partnerName: string;
  title: string;
  pillar: HabitPillar;
  goalDescription: string;
  bonusPoints: number;
  budgetEur: number;
  participantsCount: number;
  active: boolean;
}

export interface SponsoredChallengeWithState extends SponsoredChallenge {
  joined: boolean;
  completed: boolean;
  eligibleToClaim: boolean;
}

export interface CommunityImpact {
  freshFoodVouchersRedeemed: number;
  totalPointsDonated: number;
  estimatedCharityEur: number;
  activeParticipants: number;
}

export interface AchievementBadge {
  id: string;
  icon: string;
  titleEn: string;
  titleDe: string;
  descEn: string;
  descDe: string;
  unlocked: boolean;
}

export interface BadgeEvaluationInput {
  streakCount: number;
  longestStreak: number;
  pointsBalance: number;
  clubId: string | null;
  referralsCount: number;
  selectedPillarsCount: number;
  redemptionsCount: number;
  weeklyActiveDays: number;
}
