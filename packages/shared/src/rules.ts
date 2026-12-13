import {
  AchievementBadge,
  BadgeEvaluationInput,
  HabitPillar,
  Language,
  PillarTargets,
  SubscriptionTier,
  WeeklyHabitDay,
  WeeklyHabitSummary,
} from './types';

export const MIN_AGE_GDPR_EU = 16;
export const MIN_SELECTED_PILLARS = 2;
export const WELCOME_BONUS_POINTS = 150;
export const REFERRAL_BONUS_POINTS = 75;
export const STREAK_MILESTONE_INTERVAL = 7;
export const STREAK_MILESTONE_BONUS = 50;
export const EU_STORAGE_REGION = 'eu-west-1';

export const ALL_PILLARS: HabitPillar[] = [
  'movement',
  'nutrition',
  'sleep',
  'screen_time',
];

export const DEFAULT_PILLAR_TARGETS: PillarTargets = {
  movement: 8000,
  nutrition: 3,
  sleep: 7.5,
  screen_time: 180,
};

export const PILLAR_UNITS: Record<HabitPillar, string> = {
  movement: 'steps',
  nutrition: 'checks',
  sleep: 'hrs',
  screen_time: 'min',
};

export const PILLAR_POINTS: Record<HabitPillar, number> = {
  movement: 50,
  nutrition: 40,
  sleep: 40,
  screen_time: 45,
};

export const NUTRITION_CHALLENGE_ITEMS = [
  { id: 'fresh_fruit', en: '2 portions of fresh fruit or vegetables', de: '2 Portionen frisches Obst oder Gemüse' },
  { id: 'whole_grain', en: 'Whole-grain or freshly prepared meal', de: 'Vollkorn oder frisch zubereitete Mahlzeit' },
  { id: 'hydration', en: '1.5L+ water or unsweetened tea', de: '1,5L+ Wasser oder ungesüßter Tee' },
] as const;

export const TIER_CONFIG: Record<
  SubscriptionTier,
  { label: string; priceEur: number; interval: string; adFree: boolean; monthlyFreezes: number }
> = {
  free: {
    label: 'Free',
    priceEur: 0,
    interval: 'forever',
    adFree: false,
    monthlyFreezes: 1,
  },
  premium_monthly: {
    label: 'Premium Monthly',
    priceEur: 2.99,
    interval: 'month',
    adFree: true,
    monthlyFreezes: 3,
  },
  premium_yearly: {
    label: 'Premium Annual',
    priceEur: 24.99,
    interval: 'year',
    adFree: true,
    monthlyFreezes: 3,
  },
};

export function calculateAgeYears(dateOfBirthIso: string, now: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirthIso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month, day));
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }

  const nowY = now.getUTCFullYear();
  const nowM = now.getUTCMonth();
  const nowD = now.getUTCDate();
  let age = nowY - year;
  if (nowM < month || (nowM === month && nowD < day)) {
    age -= 1;
  }
  return age;
}

export function isAtLeast16(dateOfBirthIso: string, now: Date = new Date()): boolean {
  const age = calculateAgeYears(dateOfBirthIso, now);
  return age !== null && age >= MIN_AGE_GDPR_EU;
}

export function isHabitCompleted(pillar: HabitPillar, currentValue: number, targetValue: number): boolean {
  if (pillar === 'screen_time') {
    // Goal is keeping screen time at or below target minutes
    return currentValue > 0 && currentValue <= targetValue;
  }
  return currentValue >= targetValue;
}

/**
 * Extracts a normalized uppercase voucher code from either plain text or a QR JSON payload.
 */
export function extractVoucherCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { code?: unknown };
      if (typeof parsed?.code === 'string' && parsed.code.trim().length > 0) {
        return parsed.code.trim().toUpperCase();
      }
    } catch {
      // Fall back to plain code normalization
    }
  }
  return trimmed.toUpperCase();
}

/**
 * Formats a Date as YYYY-MM-DD in the user's local timezone.
 */
export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a Date as YYYY-MM-DD in UTC (matches Postgres current_date on EU servers).
 */
export function formatUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Normalizes a referral invite code by trimming, uppercasing, and stripping whitespace.
 */
export function normalizeReferralCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/**
 * Checks whether a normalized referral code matches GETIT-XXXXXX format.
 */
export function isValidReferralCode(raw: string): boolean {
  return /^GETIT-[A-Z0-9]{6}$/.test(normalizeReferralCode(raw));
}

/**
 * Computes aggregate 7-day habit consistency statistics from daily rows.
 */
export function calculateWeeklySummaryStats(days: WeeklyHabitDay[]): WeeklyHabitSummary {
  const activeDays = days.filter((d) => d.completedPillars > 0).length;
  const totalWeeklyPoints = days.reduce((sum, d) => sum + Number(d.pointsEarned || 0), 0);
  const consistencyPct = Math.round((activeDays / Math.max(1, days.length)) * 100);
  return {
    days,
    activeDays,
    totalWeeklyPoints,
    consistencyPct,
  };
}

/**
 * Estimates monthly points, 200-pt vouchers, and illustrative EUR savings for selected pillars.
 */
export function estimateMonthlyHabitRewards(
  pillars: HabitPillar[],
  daysPerWeek: number
): {
  dailyPoints: number;
  monthlyPoints: number;
  estimatedVouchersPerMonth: number;
  estimatedMonthlySavingsEur: number;
} {
  const unique = Array.from(new Set(pillars)).filter((p) => ALL_PILLARS.includes(p));
  const dailyPoints = unique.reduce((sum, p) => sum + PILLAR_POINTS[p], 0);
  const safeDays = Number.isFinite(daysPerWeek) ? daysPerWeek : 0;
  const clampedDays = Math.max(0, Math.min(7, Math.round(safeDays)));
  const monthlyPoints =
    Math.round(dailyPoints * clampedDays * 4.3) +
    (clampedDays === 7 && dailyPoints > 0 ? 4 * STREAK_MILESTONE_BONUS : 0);
  const estimatedVouchersPerMonth = Math.floor(monthlyPoints / 200);
  const estimatedMonthlySavingsEur = Math.round(estimatedVouchersPerMonth * 3.5 * 100) / 100;
  return {
    dailyPoints,
    monthlyPoints,
    estimatedVouchersPerMonth,
    estimatedMonthlySavingsEur,
  };
}

/**
 * Formats remaining battle duration cleanly in EN or DE.
 */
export function formatBattleTimeRemaining(
  endsAtIso: string,
  lang: Language = 'en',
  nowMs: number = Date.now()
): string {
  const endMs = new Date(endsAtIso).getTime();
  if (Number.isNaN(endMs) || endMs <= nowMs) {
    return lang === 'de' ? 'Beendet' : 'Ended';
  }
  const totalMins = Math.floor((endMs - nowMs) / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days >= 1) {
    return lang === 'de' ? `Noch ${days}T ${hours}Std` : `${days}d ${hours}h left`;
  }
  return lang === 'de' ? `Noch ${hours}Std ${mins}Min` : `${hours}h ${mins}m left`;
}

/**
 * Returns a localized morning, afternoon, or evening greeting.
 */
export function getTimeOfDayGreeting(
  lang: Language = 'en',
  hour: number = new Date().getHours()
): string {
  if (hour < 12) return lang === 'de' ? 'Guten Morgen' : 'Good morning';
  if (hour < 18) return lang === 'de' ? 'Guten Tag' : 'Good afternoon';
  return lang === 'de' ? 'Guten Abend' : 'Good evening';
}

/**
 * Parses HH:MM reminder times strictly, preserving midnight hour 00 without falsy-zero bugs.
 */
export function parseReminderTimeHHMM(timeHHMM: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeHHMM ?? '').trim());
  if (!match) {
    return { hour: 19, minute: 0 };
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { hour: 19, minute: 0 };
  }
  return { hour, minute };
}

/**
 * Evaluates the user's 8 deterministic gamification badges based on live account metrics.
 */
export function evaluateUserBadges(input: BadgeEvaluationInput): AchievementBadge[] {
  const bestStreak = Math.max(input.streakCount, input.longestStreak);
  return [
    {
      id: 'first_streak',
      icon: '🔥',
      titleEn: 'First Spark',
      titleDe: 'Erster Funke',
      descEn: 'Complete at least 1 active streak day',
      descDe: 'Schließe mindestens 1 Serien-Tag ab',
      unlocked: bestStreak >= 1,
    },
    {
      id: 'week_warrior',
      icon: '⚡',
      titleEn: '7-Day Warrior',
      titleDe: '7-Tage-Serie',
      descEn: 'Reach a 7-day habit streak',
      descDe: 'Erreiche eine 7-Tage-Serie',
      unlocked: bestStreak >= 7,
    },
    {
      id: 'club_member',
      icon: '🏃',
      titleEn: 'Club Runner',
      titleDe: 'Laufclub-Mitglied',
      descEn: 'Join or found a local running club',
      descDe: 'Tritt einem Laufclub bei oder gründe einen',
      unlocked: Boolean(input.clubId),
    },
    {
      id: 'referrer',
      icon: '🤝',
      titleEn: 'Community Builder',
      titleDe: 'Freunde-Werber',
      descEn: 'Invite at least 1 friend (+75 pts)',
      descDe: 'Lade mindestens 1 Freund ein (+75 Pkt)',
      unlocked: input.referralsCount >= 1,
    },
    {
      id: 'point_collector',
      icon: '🏆',
      titleEn: '500+ Points Club',
      titleDe: '500+ Punkte-Sammler',
      descEn: 'Hold 500 or more points in your wallet',
      descDe: 'Sammle mindestens 500 Punkte im Konto',
      unlocked: input.pointsBalance >= 500,
    },
    {
      id: 'first_redemption',
      icon: '🎁',
      titleEn: 'Reward Claimer',
      titleDe: 'Erste Prämie',
      descEn: 'Redeem a reward or donate points',
      descDe: 'Löse eine Prämie ein oder spende Punkte',
      unlocked: input.redemptionsCount >= 1,
    },
    {
      id: 'weekly_consistency',
      icon: '📅',
      titleEn: '5/7 Weekly Ace',
      titleDe: '5/7 Wochen-Profi',
      descEn: 'Stay active 5+ days in the last 7 days',
      descDe: 'An mind. 5 der letzten 7 Tage aktiv',
      unlocked: input.weeklyActiveDays >= 5,
    },
    {
      id: 'four_pillars',
      icon: '🌟',
      titleEn: 'All-4 Pillars',
      titleDe: 'Alle 4 Bereiche',
      descEn: 'Activate all 4 daily habit pillars',
      descDe: 'Aktiviere alle 4 Gewohnheits-Bereiche',
      unlocked: input.selectedPillarsCount >= 4,
    },
  ];
}

/**
 * Extracts a human-readable error message from standard Error objects and plain PostgREST error payloads.
 */
export function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg;
    }
  }
  if (typeof err === 'string' && err.trim()) {
    return err;
  }
  return fallback;
}
