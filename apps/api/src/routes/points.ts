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
    db.run(
      `UPDATE users
       SET streak_freezes_remaining = streak_freezes_remaining - 1,
           last_completed_date = ?
       WHERE id = ?`,
      [todayIso, req.userId!]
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

    const { tier } = parsed.data;
    const cfg = TIER_CONFIG[tier];

    db.run(
      `UPDATE users SET tier = ?, ad_free = ?, streak_freezes_remaining = ? WHERE id = ?`,
      [tier, cfg.adFree ? 1 : 0, cfg.monthlyFreezes, req.userId!]
    );

    const updated = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    res.json({ user: serializeUser(updated!) });
  });

  return router;
}
