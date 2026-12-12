import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Express } from 'express';
import { WELCOME_BONUS_POINTS } from '@getit/shared';
import { DbClient } from '../src/db/client';
import { seedDatabase } from '../src/db/seed';
import { createApp } from '../src/app';

describe('getit! API integration tests', () => {
  let db: DbClient;
  let app: Express;

  beforeEach(async () => {
    db = await DbClient.create(':memory:');
    seedDatabase(db);
    app = createApp(db);
  });

  describe('Milestone 2: Auth (16+ Gate), Onboarding & Habits', () => {
    it('rejects registration for users under 16 (GDPR Art. 8)', async () => {
      const underageDob = new Date();
      underageDob.setUTCFullYear(underageDob.getUTCFullYear() - 15);
      const dobIso = underageDob.toISOString().slice(0, 10);

      const res = await request(app).post('/api/auth/register').send({
        email: 'young@school.de',
        password: 'password123',
        displayName: 'Young User',
        dateOfBirth: dobIso,
        gdprConsentAccepted: true,
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('AGE_RESTRICTION_16_PLUS');
    });

    it('registers a 16+ user, enforces >=2 pillars, awards +150 welcome bonus once, and awards habit points idempotently', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        email: 'felix@tum.de',
        password: 'password123',
        displayName: 'Felix K.',
        dateOfBirth: '2008-01-10',
        gdprConsentAccepted: true,
      });
      expect(reg.status).toBe(201);
      const token = reg.body.token as string;

      // Reject fewer than 2 pillars
      const badOnboard = await request(app)
        .put('/api/auth/onboarding')
        .set('Authorization', `Bearer ${token}`)
        .send({ selectedPillars: ['movement'] });
      expect(badOnboard.status).toBe(400);
      expect(badOnboard.body.error).toBe('MIN_TWO_PILLARS_REQUIRED');

      // Accept 2 pillars & award welcome bonus once
      const okOnboard = await request(app)
        .put('/api/auth/onboarding')
        .set('Authorization', `Bearer ${token}`)
        .send({ selectedPillars: ['movement', 'nutrition'] });
      expect(okOnboard.status).toBe(200);
      expect(okOnboard.body.user.pointsBalance).toBe(WELCOME_BONUS_POINTS);

      // Re-running onboarding must not double-grant welcome bonus
      const secondOnboard = await request(app)
        .put('/api/auth/onboarding')
        .set('Authorization', `Bearer ${token}`)
        .send({ selectedPillars: ['movement', 'nutrition', 'sleep'] });
      expect(secondOnboard.status).toBe(200);
      expect(secondOnboard.body.user.pointsBalance).toBe(WELCOME_BONUS_POINTS);

      // Sync 8,500 steps via mock HealthKit -> completes movement (+50 pts)
      const sync1 = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'movement', value: 8500, mode: 'set', source: 'mock_healthkit' });
      expect(sync1.status).toBe(200);
      expect(sync1.body.pointsEarned).toBe(50);
      expect(sync1.body.user.pointsBalance).toBe(WELCOME_BONUS_POINTS + 50);

      // Sync again same day -> no duplicate points
      const sync2 = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'movement', value: 9500, mode: 'set', source: 'mock_healthkit' });
      expect(sync2.status).toBe(200);
      expect(sync2.body.pointsEarned).toBe(0);
      expect(sync2.body.user.pointsBalance).toBe(WELCOME_BONUS_POINTS + 50);

      // Complete Nutrition fresh-food check-in (+40 pts)
      const nut = await request(app)
        .post('/api/habits/checkin')
        .set('Authorization', `Bearer ${token}`)
        .send({
          pillar: 'nutrition',
          checkedItems: ['fresh_fruit', 'whole_grain', 'hydration'],
        });
      expect(nut.status).toBe(200);
      expect(nut.body.pointsEarned).toBe(40);
      expect(nut.body.user.pointsBalance).toBe(WELCOME_BONUS_POINTS + 90);
    });

    it('supports GDPR data export and cascading account erasure', async () => {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: 'laura@getit.de', password: 'getit2026' });
      expect(login.status).toBe(200);
      const token = login.body.token as string;

      const exp = await request(app)
        .get('/api/gdpr/export')
        .set('Authorization', `Bearer ${token}`);
      expect(exp.status).toBe(200);
      expect(exp.body.euStorageRegion).toBe('eu-central-1');
      expect(exp.body.profile.email).toBe('laura@getit.de');

      const del = await request(app)
        .delete('/api/gdpr/account')
        .set('Authorization', `Bearer ${token}`);
      expect(del.status).toBe(200);
      expect(del.body.deleted).toBe(true);

      const meAfter = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(meAfter.status).toBe(401);
    });
  });
});
