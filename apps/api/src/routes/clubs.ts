import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ClubEvent, RunningClub, WeeklyBattle } from '@getit/shared';
import { DbClient } from '../db/client';
import {
  AuthenticatedRequest,
  DbUserRow,
  requireAuth,
  serializeUser,
} from '../middleware/auth';

interface DbClubRow {
  id: string;
  name: string;
  city: string;
  institution: string;
  description: string;
  weekly_steps: number;
  weekly_points: number;
  member_count: number;
}

interface DbEventRow {
  id: string;
  club_id: string;
  club_name: string;
  title: string;
  date_time: string;
  location: string;
  sponsor_name: string | null;
  rsvp_count: number;
}

interface DbBattleRow {
  id: string;
  week_label: string;
  club_a_id: string;
  club_b_id: string;
  club_a_name: string;
  club_b_name: string;
  club_a_score: number;
  club_b_score: number;
  ends_at: string;
  reward_points: number;
  status: string;
}

function serializeClub(row: DbClubRow): RunningClub {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    institution: row.institution,
    description: row.description,
    weeklySteps: Number(row.weekly_steps),
    weeklyPoints: Number(row.weekly_points),
    memberCount: Number(row.member_count),
  };
}

const createClubSchema = z.object({
  name: z.string().trim().min(3).max(60),
  city: z.string().trim().min(2).max(40),
  institution: z.string().trim().min(2).max(60),
  description: z.string().trim().min(5).max(200),
});

export function createClubsRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);

  function loadClubsAndEvents(userId: string): { clubs: RunningClub[]; events: ClubEvent[] } {
    const clubRows = db.query<DbClubRow>(
      `SELECT * FROM running_clubs ORDER BY weekly_steps DESC`
    );
    const eventRows = db.query<DbEventRow>(
      `SELECT e.*, c.name AS club_name
       FROM club_events e
       JOIN running_clubs c ON c.id = e.club_id
       ORDER BY e.date_time ASC`
    );
    const rsvps = db.query<{ event_id: string }>(
      `SELECT event_id FROM club_event_rsvps WHERE user_id = ?`,
      [userId]
    );
    const rsvpSet = new Set(rsvps.map((r) => r.event_id));

    return {
      clubs: clubRows.map(serializeClub),
      events: eventRows.map((e) => ({
        id: e.id,
        clubId: e.club_id,
        clubName: e.club_name,
        title: e.title,
        dateTime: e.date_time,
        location: e.location,
        sponsorName: e.sponsor_name,
        rsvpCount: Number(e.rsvp_count),
        userRsvped: rsvpSet.has(e.id),
      })),
    };
  }

  router.get('/', auth, (req: AuthenticatedRequest, res) => {
    res.json(loadClubsAndEvents(req.userId!));
  });

  router.post('/:id/join', auth, (req: AuthenticatedRequest, res) => {
    const clubId = String(req.params.id);
    const club = db.get<DbClubRow>('SELECT * FROM running_clubs WHERE id = ?', [clubId]);
    if (!club) {
      res.status(404).json({ error: 'CLUB_NOT_FOUND' });
      return;
    }

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    db.transaction(() => {
      if (userRow.club_id && userRow.club_id !== clubId) {
        db.run(
          `UPDATE running_clubs SET member_count = MAX(0, member_count - 1) WHERE id = ?`,
          [userRow.club_id]
        );
      }
      if (userRow.club_id !== clubId) {
        db.run(`UPDATE running_clubs SET member_count = member_count + 1 WHERE id = ?`, [clubId]);
        db.run(`UPDATE users SET club_id = ? WHERE id = ?`, [clubId, req.userId!]);
      }
    });

    const updatedUser = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    const data = loadClubsAndEvents(req.userId!);
    res.json({ user: serializeUser(updatedUser!), clubs: data.clubs });
  });

  router.post('/', auth, (req: AuthenticatedRequest, res) => {
    const parsed = createClubSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const { name, city, institution, description } = parsed.data;
    const id = `club-${crypto.randomUUID().slice(0, 8)}`;

    db.transaction(() => {
      const prev = db.get<{ club_id: string | null }>('SELECT club_id FROM users WHERE id = ?', [
        req.userId!,
      ]);
      if (prev?.club_id) {
        db.run(
          `UPDATE running_clubs SET member_count = MAX(0, member_count - 1) WHERE id = ?`,
          [prev.club_id]
        );
      }

      db.run(
        `INSERT INTO running_clubs (id, name, city, institution, description, weekly_steps, weekly_points, member_count)
         VALUES (?, ?, ?, ?, ?, 0, 0, 1)`,
        [id, name.trim(), city.trim(), institution.trim(), description.trim()]
      );
      db.run('UPDATE users SET club_id = ? WHERE id = ?', [id, req.userId!]);
    });

    const created = db.get<DbClubRow>('SELECT * FROM running_clubs WHERE id = ?', [id]);
    const updatedUser = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    res.status(201).json({ club: serializeClub(created!), user: serializeUser(updatedUser!) });
  });

  router.post('/events/:id/rsvp', auth, (req: AuthenticatedRequest, res) => {
    const eventId = String(req.params.id);
    const evt = db.get<{ id: string; date_time: string }>(
      'SELECT id, date_time FROM club_events WHERE id = ?',
      [eventId]
    );
    if (!evt) {
      res.status(404).json({ error: 'EVENT_NOT_FOUND' });
      return;
    }
    if (new Date(evt.date_time).getTime() <= Date.now()) {
      res.status(400).json({
        error: 'EVENT_ALREADY_PASSED',
        message: 'Cannot change RSVP for a past event.',
      });
      return;
    }

    const existing = db.get<{ event_id: string }>(
      `SELECT event_id FROM club_event_rsvps WHERE event_id = ? AND user_id = ?`,
      [eventId, req.userId!]
    );

    let userRsvped = false;
    db.transaction(() => {
      if (existing) {
        db.run(`DELETE FROM club_event_rsvps WHERE event_id = ? AND user_id = ?`, [
          eventId,
          req.userId!,
        ]);
        db.run(`UPDATE club_events SET rsvp_count = MAX(0, rsvp_count - 1) WHERE id = ?`, [
          eventId,
        ]);
        userRsvped = false;
      } else {
        db.run(
          `INSERT INTO club_event_rsvps (event_id, user_id, created_at) VALUES (?, ?, ?)`,
          [eventId, req.userId!, new Date().toISOString()]
        );
        db.run(`UPDATE club_events SET rsvp_count = rsvp_count + 1 WHERE id = ?`, [eventId]);
        userRsvped = true;
      }
    });

    const updated = db.get<DbEventRow>(
      `SELECT e.*, c.name AS club_name FROM club_events e JOIN running_clubs c ON c.id = e.club_id WHERE e.id = ?`,
      [eventId]
    );

    res.json({
      event: {
        id: updated!.id,
        clubId: updated!.club_id,
        clubName: updated!.club_name,
        title: updated!.title,
        dateTime: updated!.date_time,
        location: updated!.location,
        sponsorName: updated!.sponsor_name,
        rsvpCount: Number(updated!.rsvp_count),
        userRsvped,
      },
    });
  });

  router.get('/battles', auth, (_req: AuthenticatedRequest, res) => {
    const rows = db.query<DbBattleRow>(
      `SELECT b.*, ca.name AS club_a_name, cb.name AS club_b_name
       FROM weekly_battles b
       JOIN running_clubs ca ON ca.id = b.club_a_id
       JOIN running_clubs cb ON cb.id = b.club_b_id
       ORDER BY b.ends_at DESC`
    );

    const battles: WeeklyBattle[] = rows.map((b) => ({
      id: b.id,
      weekLabel: b.week_label,
      clubAId: b.club_a_id,
      clubBId: b.club_b_id,
      clubAName: b.club_a_name,
      clubBName: b.club_b_name,
      clubAScore: Number(b.club_a_score),
      clubBScore: Number(b.club_b_score),
      endsAt: b.ends_at,
      rewardPoints: Number(b.reward_points),
      status: b.status as 'active' | 'completed',
    }));

    res.json({ battles });
  });

  return router;
}
