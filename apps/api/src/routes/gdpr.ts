import { Router } from 'express';
import { z } from 'zod';
import { DbClient } from '../db/client';
import {
  AuthenticatedRequest,
  DbUserRow,
  requireAuth,
  serializeUser,
} from '../middleware/auth';

const permissionsSchema = z.object({
  movement: z.boolean(),
  nutrition: z.boolean(),
  sleep: z.boolean(),
  screen_time: z.boolean(),
});

export function createGdprRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/export', auth, (req: AuthenticatedRequest, res) => {
    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    const habitLogs = db.query('SELECT * FROM daily_habit_logs WHERE user_id = ?', [req.userId!]);
    const pointsLedger = db.query('SELECT * FROM points_ledger WHERE user_id = ?', [req.userId!]);
    const vouchers = db.query('SELECT * FROM vouchers WHERE user_id = ?', [req.userId!]);
    const clubEventRsvps = db.query('SELECT * FROM club_event_rsvps WHERE user_id = ?', [req.userId!]);

    res.json({
      exportedAt: new Date().toISOString(),
      euStorageRegion: userRow.eu_region,
      gdprArticle: 'Art. 15 & Art. 20 GDPR Data Portability Export',
      profile: serializeUser(userRow),
      habitLogs,
      pointsLedger,
      vouchers,
      clubEventRsvps,
    });
  });

  router.put('/permissions', auth, (req: AuthenticatedRequest, res) => {
    const parsed = permissionsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    db.run('UPDATE users SET health_permissions_json = ? WHERE id = ?', [
      JSON.stringify(parsed.data),
      req.userId!,
    ]);

    const updated = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    res.json({ user: serializeUser(updated!) });
  });

  router.delete('/account', auth, (req: AuthenticatedRequest, res) => {
    db.transaction(() => {
      const user = db.get<{ club_id: string | null }>('SELECT club_id FROM users WHERE id = ?', [
        req.userId!,
      ]);
      if (user?.club_id) {
        db.run(
          `UPDATE running_clubs SET member_count = MAX(0, member_count - 1) WHERE id = ?`,
          [user.club_id]
        );
      }

      const rsvps = db.query<{ event_id: string }>(
        'SELECT event_id FROM club_event_rsvps WHERE user_id = ?',
        [req.userId!]
      );
      for (const rsvp of rsvps) {
        db.run(
          `UPDATE club_events SET rsvp_count = MAX(0, rsvp_count - 1) WHERE id = ?`,
          [rsvp.event_id]
        );
      }

      db.run('DELETE FROM club_event_rsvps WHERE user_id = ?', [req.userId!]);
      db.run('DELETE FROM vouchers WHERE user_id = ?', [req.userId!]);
      db.run('DELETE FROM points_ledger WHERE user_id = ?', [req.userId!]);
      db.run('DELETE FROM daily_habit_logs WHERE user_id = ?', [req.userId!]);
      db.run('DELETE FROM users WHERE id = ?', [req.userId!]);
    });

    res.json({
      deleted: true,
      gdprArticle: 'Art. 17 GDPR Right to Erasure completed',
    });
  });

  return router;
}
