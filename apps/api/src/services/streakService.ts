import { STREAK_MILESTONE_BONUS, STREAK_MILESTONE_INTERVAL } from '@getit/shared';
import { DbClient } from '../db/client';
import { awardPoints } from './pointsService';

function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const d1 = new Date(`${earlierIso}T00:00:00Z`).getTime();
  const d2 = new Date(`${laterIso}T00:00:00Z`).getTime();
  return Math.round((d2 - d1) / (24 * 3600 * 1000));
}

export function recordDailyCompletion(
  db: DbClient,
  userId: string,
  dateIso: string
): { streakCount: number; bonusAwarded: number } {
  const user = db.get<{
    streak_count: number;
    longest_streak: number;
    last_completed_date: string | null;
    last_freeze_date: string | null;
  }>(
    'SELECT streak_count, longest_streak, last_completed_date, last_freeze_date FROM users WHERE id = ?',
    [userId]
  );

  if (!user) {
    return { streakCount: 0, bonusAwarded: 0 };
  }

  if (user.last_completed_date === dateIso) {
    return { streakCount: Number(user.streak_count), bonusAwarded: 0 };
  }

  let nextStreak = 1;
  const freezeYesterday =
    Boolean(user.last_freeze_date) &&
    daysBetweenIso(user.last_freeze_date!, dateIso) === 1 &&
    Number(user.streak_count) > 0;
  if (freezeYesterday) {
    nextStreak = Number(user.streak_count) + 1;
  } else if (user.last_completed_date) {
    const diff = daysBetweenIso(user.last_completed_date, dateIso);
    if (diff === 1) {
      nextStreak = Number(user.streak_count) + 1;
    } else if (diff === 0) {
      nextStreak = Number(user.streak_count);
    }
  }

  const nextLongest = Math.max(Number(user.longest_streak), nextStreak);
  db.run(
    `UPDATE users SET streak_count = ?, longest_streak = ?, last_completed_date = ? WHERE id = ?`,
    [nextStreak, nextLongest, dateIso, userId]
  );

  let bonusAwarded = 0;
  if (nextStreak > 0 && nextStreak % STREAK_MILESTONE_INTERVAL === 0) {
    bonusAwarded = STREAK_MILESTONE_BONUS;
    awardPoints(
      db,
      userId,
      bonusAwarded,
      'streak_bonus',
      `streak-${nextStreak}`,
      `${nextStreak}-day streak milestone bonus`
    );
  }

  return { streakCount: nextStreak, bonusAwarded };
}
