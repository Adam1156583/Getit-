import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  ALL_PILLARS,
  DEFAULT_PILLAR_TARGETS,
  EU_STORAGE_REGION,
  HabitPillar,
  MIN_SELECTED_PILLARS,
  NUTRITION_CHALLENGE_ITEMS,
  PILLAR_UNITS,
  WELCOME_BONUS_POINTS,
  isAtLeast16,
} from '@getit/shared';
import { DbClient } from '../db/client';
import { hashPassword, verifyPassword } from '../db/seed';
import {
  AuthenticatedRequest,
  DbUserRow,
  createToken,
  requireAuth,
  serializeUser,
} from '../middleware/auth';
import { awardPoints } from '../services/pointsService';

const registerSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
  displayName: z.string().trim().min(2).max(60),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  gdprConsentAccepted: z.boolean(),
  healthPermissions: z
    .object({
      movement: z.boolean().default(false),
      nutrition: z.boolean().default(false),
      sleep: z.boolean().default(false),
      screen_time: z.boolean().default(false),
    })
    .optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

const onboardingSchema = z.object({
  selectedPillars: z.array(z.enum(['movement', 'nutrition', 'sleep', 'screen_time'])),
  pillarTargets: z
    .object({
      movement: z.number().min(1000).max(50000).optional(),
      nutrition: z.number().int().min(1).max(NUTRITION_CHALLENGE_ITEMS.length).optional(),
      sleep: z.number().min(4).max(12).optional(),
      screen_time: z.number().min(30).max(600).optional(),
    })
    .optional(),
});

export function ensureTodayHabitLogs(
  db: DbClient,
  userId: string,
  pillars: HabitPillar[],
  targets: Record<HabitPillar, number>,
  todayIso: string
): void {
  const nowIso = new Date().toISOString();
  for (const pillar of pillars) {
    const nextTarget = targets[pillar] ?? DEFAULT_PILLAR_TARGETS[pillar];
    const existing = db.get<{ id: string; completed: number }>(
      'SELECT id, completed FROM daily_habit_logs WHERE user_id = ? AND date = ? AND pillar = ?',
      [userId, todayIso, pillar]
    );
    if (!existing) {
      db.run(
        `INSERT INTO daily_habit_logs (id, user_id, date, pillar, target_value, current_value, unit, source, completed, points_awarded, max_steps_credited, checked_items_json, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, 'manual', 0, 0, 0, '[]', ?)`,
        [
          `log-${crypto.randomUUID()}`,
          userId,
          todayIso,
          pillar,
          nextTarget,
          PILLAR_UNITS[pillar],
          nowIso,
        ]
      );
    } else if (existing.completed === 0) {
      db.run(`UPDATE daily_habit_logs SET target_value = ?, updated_at = ? WHERE id = ?`, [
        nextTarget,
        nowIso,
        existing.id,
      ]);
    }
  }
}

export function createAuthRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.post('/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const { email, password, displayName, dateOfBirth, gdprConsentAccepted, healthPermissions } =
      parsed.data;

    if (!isAtLeast16(dateOfBirth)) {
      res.status(400).json({
        error: 'AGE_RESTRICTION_16_PLUS',
        message: 'Under EU GDPR Art. 8, you must be at least 16 years old to register.',
      });
      return;
    }

    if (!gdprConsentAccepted) {
      res.status(400).json({
        error: 'GDPR_CONSENT_REQUIRED',
        message: 'Explicit EU data-processing consent is required.',
      });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (existing) {
      res.status(409).json({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
      return;
    }

    const id = `user-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const perms = healthPermissions ?? {
      movement: false,
      nutrition: false,
      sleep: false,
      screen_time: false,
    };

    db.run(
      `INSERT INTO users (
        id, email, password_hash, display_name, date_of_birth, age_verified_16_plus,
        gdpr_consent_at, eu_region, health_permissions_json, selected_pillars_json,
        pillar_targets_json, onboarding_completed, tier, ad_free, streak_count,
        longest_streak, streak_freezes_remaining, last_completed_date, points_balance, club_id, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 0, 'free', 0, 0, 0, 1, NULL, 0, NULL, ?)`,
      [
        id,
        normalizedEmail,
        hashPassword(password),
        displayName.trim(),
        dateOfBirth,
        now,
        EU_STORAGE_REGION,
        JSON.stringify(perms),
        JSON.stringify(['movement', 'nutrition']),
        JSON.stringify(DEFAULT_PILLAR_TARGETS),
        now,
      ]
    );

    const created = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [id]);
    const token = createToken(id);
    res.status(201).json({ token, user: serializeUser(created!) });
  });

  router.post('/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE email = ?', [normalizedEmail]);
    if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
      res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
      return;
    }

    const token = createToken(userRow.id);
    res.json({ token, user: serializeUser(userRow) });
  });

  router.get('/me', auth, (req: AuthenticatedRequest, res) => {
    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    res.json({ user: serializeUser(userRow) });
  });

  router.put('/onboarding', auth, (req: AuthenticatedRequest, res) => {
    const parsed = onboardingSchema.safeParse(req.body);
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
        message: 'Please select at least 2 of the 4 habit pillars.',
      });
      return;
    }

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    const currentTargets = {
      ...DEFAULT_PILLAR_TARGETS,
      ...(JSON.parse(userRow.pillar_targets_json) as Record<HabitPillar, number>),
      ...(parsed.data.pillarTargets ?? {}),
    };

    const todayIso = new Date().toISOString().slice(0, 10);

    db.transaction(() => {
      db.run(
        `UPDATE users SET selected_pillars_json = ?, pillar_targets_json = ?, onboarding_completed = 1 WHERE id = ?`,
        [JSON.stringify(uniquePillars), JSON.stringify(currentTargets), req.userId!]
      );

      ensureTodayHabitLogs(db, req.userId!, uniquePillars, currentTargets, todayIso);

      // Award welcome bonus idempotently once per user
      const existingWelcome = db.get<{ id: string }>(
        `SELECT id FROM points_ledger WHERE user_id = ? AND type = 'welcome_bonus'`,
        [req.userId!]
      );
      if (!existingWelcome) {
        awardPoints(
          db,
          req.userId!,
          WELCOME_BONUS_POINTS,
          'welcome_bonus',
          null,
          'Welcome & goal setup bonus'
        );
      }
    });

    const updated = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    res.json({ user: serializeUser(updated!) });
  });

  return router;
}
