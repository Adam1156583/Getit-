import { Router } from 'express';
import { z } from 'zod';
import {
  ALL_PILLARS,
  DailyHabitLog,
  HabitPillar,
  HealthSource,
  MIN_SELECTED_PILLARS,
  NUTRITION_CHALLENGE_ITEMS,
  PILLAR_POINTS,
  isHabitCompleted,
} from '@getit/shared';
import { DbClient } from '../db/client';
import {
  AuthenticatedRequest,
  DbUserRow,
  requireAuth,
  serializeUser,
} from '../middleware/auth';
import { awardPoints } from '../services/pointsService';
import { recordDailyCompletion } from '../services/streakService';
import { ensureTodayHabitLogs } from './auth';

interface DbHabitLogRow {
  id: string;
  user_id: string;
  date: string;
  pillar: string;
  target_value: number;
  current_value: number;
  unit: string;
  source: string;
  completed: number;
  points_awarded: number;
  max_steps_credited?: number;
  checked_items_json: string;
  updated_at: string;
}

function serializeLog(row: DbHabitLogRow): DailyHabitLog {
  return {
    id: row.id,
    userId: row.user_id,
    date: row.date,
    pillar: row.pillar as HabitPillar,
    targetValue: Number(row.target_value),
    currentValue: Number(row.current_value),
    unit: row.unit,
    source: row.source as HealthSource,
    completed: row.completed === 1,
    pointsAwarded: Number(row.points_awarded),
    checkedItems: JSON.parse(row.checked_items_json || '[]') as string[],
    updatedAt: row.updated_at,
  };
}

const syncSchema = z.object({
  pillar: z.enum(['movement', 'sleep', 'screen_time']),
  value: z.number().finite().min(0).max(100000),
  mode: z.enum(['set', 'increment']).default('set'),
  source: z
    .enum(['manual', 'mock_healthkit', 'mock_health_connect', 'apple_healthkit', 'google_health_connect'])
    .default('manual'),
});

const checkinSchema = z.object({
  pillar: z.enum(['nutrition', 'sleep', 'screen_time']),
  checkedItems: z.array(z.string()).optional(),
  value: z.number().finite().min(0).max(1440).optional(),
});

const updatePillarsSchema = z.object({
  selectedPillars: z.array(z.enum(['movement', 'nutrition', 'sleep', 'screen_time'])),
});

function incrementClubScore(db: DbClient, clubId: string | null, stepsDelta: number, pointsDelta: number): void {
  const safeSteps = Math.max(0, stepsDelta);
  const safePoints = Math.max(0, pointsDelta);
  if (!clubId || (safeSteps <= 0 && safePoints <= 0)) return;
  db.run(
    `UPDATE running_clubs SET weekly_steps = weekly_steps + ?, weekly_points = weekly_points + ? WHERE id = ?`,
    [safeSteps, safePoints, clubId]
  );

  // Also update active, non-expired weekly battles where this club participates
  const battles = db.query<{ id: string; club_a_id: string; club_b_id: string }>(
    `SELECT id, club_a_id, club_b_id
     FROM weekly_battles
     WHERE status = 'active' AND ends_at > ? AND (club_a_id = ? OR club_b_id = ?)`,
    [new Date().toISOString(), clubId, clubId]
  );
  const scoreBoost = safeSteps + safePoints * 10;
  for (const battle of battles) {
    if (battle.club_a_id === clubId) {
      db.run('UPDATE weekly_battles SET club_a_score = club_a_score + ? WHERE id = ?', [scoreBoost, battle.id]);
    } else {
      db.run('UPDATE weekly_battles SET club_b_score = club_b_score + ? WHERE id = ?', [scoreBoost, battle.id]);
    }
  }
}

export function createHabitsRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/today', auth, (req: AuthenticatedRequest, res) => {
    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    let activeRow = userRow;
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const yesterdayIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString().slice(0, 10);
    if (
      Number(activeRow.streak_count) > 0 &&
      activeRow.last_completed_date !== todayIso &&
      activeRow.last_completed_date !== yesterdayIso &&
      activeRow.last_freeze_date !== todayIso &&
      activeRow.last_freeze_date !== yesterdayIso
    ) {
      db.run('UPDATE users SET streak_count = 0 WHERE id = ?', [activeRow.id]);
      activeRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [activeRow.id]) ?? activeRow;
    }

    const user = serializeUser(activeRow);
    ensureTodayHabitLogs(db, user.id, user.selectedPillars, user.pillarTargets, todayIso);

    const rows = db.query<DbHabitLogRow>(
      `SELECT * FROM daily_habit_logs WHERE user_id = ? AND date = ?`,
      [user.id, todayIso]
    );
    const logs = rows
      .map(serializeLog)
      .filter((l) => user.selectedPillars.includes(l.pillar));

    res.json({ logs, user });
  });

  router.post('/sync', auth, (req: AuthenticatedRequest, res) => {
    const parsed = syncSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const user = serializeUser(userRow);
    const { pillar, value, mode, source } = parsed.data;
    if (!user.healthPermissions[pillar]) {
      res.status(403).json({
        error: 'HEALTH_CONSENT_REQUIRED',
        message: `Please enable ${pillar} consent in Profile (GDPR Art. 9(2)(a)).`,
      });
      return;
    }

    const maxByPillar = pillar === 'movement' ? 100000 : pillar === 'sleep' ? 24 : 1440;
    if (value > maxByPillar) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: `Value exceeds maximum allowed for ${pillar}.`,
      });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    ensureTodayHabitLogs(db, user.id, user.selectedPillars, user.pillarTargets, todayIso);

    const logRow = db.get<DbHabitLogRow>(
      'SELECT * FROM daily_habit_logs WHERE user_id = ? AND date = ? AND pillar = ?',
      [user.id, todayIso, pillar]
    );
    if (!logRow || !user.selectedPillars.includes(pillar)) {
      res.status(400).json({ error: 'PILLAR_NOT_ACTIVE', message: `Pillar ${pillar} is not selected.` });
      return;
    }

    const prevValue = Number(logRow.current_value);
    const prevCredited = Number(logRow.max_steps_credited ?? prevValue);
    const nextValue = Math.min(maxByPillar, Math.max(0, mode === 'increment' ? prevValue + value : value));
    const roundedNext = Math.round(nextValue);
    const stepsDelta = pillar === 'movement' ? Math.max(0, roundedNext - prevCredited) : 0;
    const nextMaxSteps = pillar === 'movement' ? Math.max(prevCredited, roundedNext) : Number(logRow.max_steps_credited ?? 0);
    const nowCompleted = isHabitCompleted(pillar, nextValue, Number(logRow.target_value));
    const alreadyAwarded = Number(logRow.points_awarded) > 0;
    let pointsEarned = 0;
    let streakBonus = 0;

    db.transaction(() => {
      let nextPointsAwarded = Number(logRow.points_awarded);
      if (nowCompleted && !alreadyAwarded) {
        pointsEarned = PILLAR_POINTS[pillar];
        nextPointsAwarded = pointsEarned;
        awardPoints(
          db,
          user.id,
          pointsEarned,
          'habit_completion',
          `${todayIso}:${pillar}`,
          `Daily ${pillar} goal completed`
        );
        const streakRes = recordDailyCompletion(db, user.id, todayIso);
        streakBonus = streakRes.bonusAwarded;
      }

      db.run(
        `UPDATE daily_habit_logs
         SET current_value = ?, source = ?, completed = ?, points_awarded = ?, max_steps_credited = ?, updated_at = ?
         WHERE id = ?`,
        [
          nextValue,
          source,
          nowCompleted || alreadyAwarded ? 1 : 0,
          nextPointsAwarded,
          nextMaxSteps,
          new Date().toISOString(),
          logRow.id,
        ]
      );

      if (pillar === 'movement') {
        incrementClubScore(db, user.clubId, stepsDelta, pointsEarned + streakBonus);
      } else if (pointsEarned + streakBonus > 0) {
        incrementClubScore(db, user.clubId, 0, pointsEarned + streakBonus);
      }
    });

    const updatedLog = db.get<DbHabitLogRow>('SELECT * FROM daily_habit_logs WHERE id = ?', [logRow.id]);
    const updatedUser = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [user.id]);
    res.json({
      log: serializeLog(updatedLog!),
      pointsEarned: pointsEarned + streakBonus,
      user: serializeUser(updatedUser!),
    });
  });

  router.post('/checkin', auth, (req: AuthenticatedRequest, res) => {
    const parsed = checkinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const user = serializeUser(userRow);
    const { pillar, checkedItems, value } = parsed.data;
    if (!user.healthPermissions[pillar]) {
      res.status(403).json({
        error: 'HEALTH_CONSENT_REQUIRED',
        message: `Please enable ${pillar} consent in Profile (GDPR Art. 9(2)(a)).`,
      });
      return;
    }
    if (pillar === 'sleep' && typeof value === 'number' && value > 24) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Sleep hours must be <= 24.' });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    ensureTodayHabitLogs(db, user.id, user.selectedPillars, user.pillarTargets, todayIso);

    const logRow = db.get<DbHabitLogRow>(
      'SELECT * FROM daily_habit_logs WHERE user_id = ? AND date = ? AND pillar = ?',
      [user.id, todayIso, pillar]
    );
    if (!logRow || !user.selectedPillars.includes(pillar)) {
      res.status(400).json({ error: 'PILLAR_NOT_ACTIVE', message: `Pillar ${pillar} is not selected.` });
      return;
    }

    let nextValue = Number(logRow.current_value);
    let nextItems: string[] = JSON.parse(logRow.checked_items_json || '[]');

    if (pillar === 'nutrition') {
      const validIds = new Set<string>(NUTRITION_CHALLENGE_ITEMS.map((i) => i.id));
      nextItems = Array.from(new Set(checkedItems ?? [])).filter((id) => validIds.has(id));
      nextValue = nextItems.length;
    } else if (typeof value === 'number') {
      nextValue = value;
    } else {
      nextValue = Number(logRow.target_value);
    }

    const nowCompleted = isHabitCompleted(pillar, nextValue, Number(logRow.target_value));
    const alreadyAwarded = Number(logRow.points_awarded) > 0;
    let pointsEarned = 0;
    let streakBonus = 0;

    db.transaction(() => {
      let nextPointsAwarded = Number(logRow.points_awarded);
      if (nowCompleted && !alreadyAwarded) {
        pointsEarned = PILLAR_POINTS[pillar];
        nextPointsAwarded = pointsEarned;
        awardPoints(
          db,
          user.id,
          pointsEarned,
          'habit_completion',
          `${todayIso}:${pillar}`,
          `Daily ${pillar} check-in completed`
        );
        const streakRes = recordDailyCompletion(db, user.id, todayIso);
        streakBonus = streakRes.bonusAwarded;
        incrementClubScore(db, user.clubId, 0, pointsEarned + streakBonus);
      }

      db.run(
        `UPDATE daily_habit_logs
         SET current_value = ?, checked_items_json = ?, completed = ?, points_awarded = ?, updated_at = ?
         WHERE id = ?`,
        [
          nextValue,
          JSON.stringify(nextItems),
          nowCompleted || alreadyAwarded ? 1 : 0,
          nextPointsAwarded,
          new Date().toISOString(),
          logRow.id,
        ]
      );
    });

    const updatedLog = db.get<DbHabitLogRow>('SELECT * FROM daily_habit_logs WHERE id = ?', [logRow.id]);
    const updatedUser = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [user.id]);
    res.json({
      log: serializeLog(updatedLog!),
      pointsEarned: pointsEarned + streakBonus,
      user: serializeUser(updatedUser!),
    });
  });

  router.put('/pillars', auth, (req: AuthenticatedRequest, res) => {
    const parsed = updatePillarsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const uniquePillars = Array.from(new Set(parsed.data.selectedPillars)).filter((p) =>
      ALL_PILLARS.includes(p)
    );
    if (uniquePillars.length < MIN_SELECTED_PILLARS) {
      res.status(400).json({
        error: 'MIN_TWO_PILLARS_REQUIRED',
        message: 'At least 2 habit pillars must remain active.',
      });
      return;
    }

    db.run('UPDATE users SET selected_pillars_json = ? WHERE id = ?', [
      JSON.stringify(uniquePillars),
      req.userId!,
    ]);

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    const user = serializeUser(userRow!);
    ensureTodayHabitLogs(
      db,
      user.id,
      user.selectedPillars,
      user.pillarTargets,
      new Date().toISOString().slice(0, 10)
    );

    res.json({ user });
  });

  return router;
}
