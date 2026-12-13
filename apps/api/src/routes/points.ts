import { Router } from 'express';
import { z } from 'zod';
import { PointsLedgerEntry, TIER_CONFIG } from '@getit/shared';
import { DbClient } from '../db/client';
import {
  AuthenticatedRequest,
  DbUserRow,
  requireAuth,
  serializeUser,
} from '../middleware/auth';

interface DbLedgerRow {
  id: string;
  user_id: string;
  delta: number;
  type: string;
  reference_id: string | null;
  description: string;
  created_at: string;
}

const subscriptionSchema = z.object({
  tier: z.enum(['free', 'premium_monthly', 'premium_yearly']),
});

export function createPointsRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/ledger', auth, (req: AuthenticatedRequest, res) => {
    const rows = db.query<DbLedgerRow>(
      `SELECT * FROM points_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
      [req.userId!]
    );

    const entries: PointsLedgerEntry[] = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      delta: Number(r.delta),
      type: r.type as PointsLedgerEntry['type'],
      referenceId: r.reference_id,
      description: r.description,
      createdAt: r.created_at,
    }));

    res.json({ entries });
  });

  router.post('/streak-freeze', auth, (req: AuthenticatedRequest, res) => {
    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    if (Number(userRow.streak_freezes_remaining) <= 0) {
      res.status(400).json({
        error: 'NO_STREAK_FREEZES',
        message: 'No streak freezes remaining. Upgrade to Premium for 3 monthly freezes.',
      });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    if (userRow.last_completed_date === todayIso || userRow.last_freeze_date === todayIso) {
      res.status(400).json({
        error: 'ALREADY_PROTECTED_TODAY',
        message: 'Today is already completed or protected by a streak freeze.',
      });
      return;
    }

    if (Number(userRow.streak_count) <= 0) {
      res.status(400).json({
        error: 'NO_ACTIVE_STREAK',
        message: 'Complete at least one habit day before using a streak freeze.',
      });
      return;
    }

    if (!userRow.last_completed_date) {
      res.status(400).json({
        error: 'STREAK_ALREADY_BROKEN',
        message: 'A streak freeze can only protect an active streak from yesterday.',
      });
      return;
    }

    const lastMs = new Date(`${userRow.last_completed_date}T00:00:00Z`).getTime();
    const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
    const diffDays = Math.round((todayMs - lastMs) / (24 * 3600 * 1000));
    if (!Number.isFinite(diffDays) || diffDays !== 1) {
      res.status(400).json({
        error: 'STREAK_ALREADY_BROKEN',
        message: 'A streak freeze can only protect an active streak from yesterday.',
      });
      return;
    }

    const monthKey = todayIso.slice(0, 7);
    const usedThisMonth =
      (userRow.freezes_month === monthKey ? Math.max(0, Number(userRow.freezes_used_this_month ?? 0)) : 0) + 1;

    db.run(
      `UPDATE users
       SET streak_freezes_remaining = streak_freezes_remaining - 1,
           last_freeze_date = ?,
           freezes_used_this_month = ?,
           freezes_month = ?
       WHERE id = ?`,
      [todayIso, usedThisMonth, monthKey, req.userId!]
    );

    const updated = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    res.json({ user: serializeUser(updated!) });
  });

  router.put('/subscription', auth, (req: AuthenticatedRequest, res) => {
    const parsed = subscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    const { tier } = parsed.data;
    if (userRow.tier === tier) {
      res.json({ user: serializeUser(userRow) });
      return;
    }

    const cfg = TIER_CONFIG[tier];
    const monthKey = new Date().toISOString().slice(0, 7);
    const usedThisMonth =
      userRow.freezes_month === monthKey ? Math.max(0, Number(userRow.freezes_used_this_month ?? 0)) : 0;
    const nextFreezes = Math.max(0, cfg.monthlyFreezes - usedThisMonth);

    db.run(
      `UPDATE users
       SET tier = ?, ad_free = ?, streak_freezes_remaining = ?, freezes_used_this_month = ?, freezes_month = ?
       WHERE id = ?`,
      [tier, cfg.adFree ? 1 : 0, nextFreezes, usedThisMonth, monthKey, req.userId!]
    );

    const updated = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    res.json({ user: serializeUser(updated!) });
  });

  return router;
}
