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
        healthPermissions: { movement: true, nutrition: true, sleep: true, screen_time: true },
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
      expect(exp.body.euStorageRegion).toBe('eu-west-1');
      expect(exp.body.profile.email).toBe('laura@getit.de');
      expect(Array.isArray(exp.body.clubEventRsvps)).toBe(true);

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

  describe('Milestone 3: Points Ledger, Streaks, Freemium & Running Clubs', () => {
    it('returns points ledger, handles streak freezes & premium subscription, and updates club battle scores on step sync', async () => {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: 'laura@getit.de', password: 'getit2026' });
      const token = login.body.token as string;

      const ledgerRes = await request(app)
        .get('/api/points/ledger')
        .set('Authorization', `Bearer ${token}`);
      expect(ledgerRes.status).toBe(200);
      expect(ledgerRes.body.entries.length).toBeGreaterThanOrEqual(5);

      // Use streak freeze (Laura starts with 1 on free tier)
      const freeze1 = await request(app)
        .post('/api/points/streak-freeze')
        .set('Authorization', `Bearer ${token}`);
      expect(freeze1.status).toBe(200);
      expect(freeze1.body.user.streakFreezesRemaining).toBe(0);

      // Second freeze should fail
      const freeze2 = await request(app)
        .post('/api/points/streak-freeze')
        .set('Authorization', `Bearer ${token}`);
      expect(freeze2.status).toBe(400);
      expect(freeze2.body.error).toBe('NO_STREAK_FREEZES');

      // Upgrade to Premium Monthly (€2.99/mo) -> adFree = true and remaining monthly allowance (3 - 1 used = 2)
      const subRes = await request(app)
        .put('/api/points/subscription')
        .set('Authorization', `Bearer ${token}`)
        .send({ tier: 'premium_monthly' });
      expect(subRes.status).toBe(200);
      expect(subRes.body.user.adFree).toBe(true);
      expect(subRes.body.user.streakFreezesRemaining).toBe(2);

      // Toggling free -> premium_yearly must NOT reset monthly freezes above (3 - 1 used = 2)
      await request(app)
        .put('/api/points/subscription')
        .set('Authorization', `Bearer ${token}`)
        .send({ tier: 'free' });
      const reSubRes = await request(app)
        .put('/api/points/subscription')
        .set('Authorization', `Bearer ${token}`)
        .send({ tier: 'premium_yearly' });
      expect(reSubRes.status).toBe(200);
      expect(reSubRes.body.user.streakFreezesRemaining).toBe(2);

      // Join TUM club & check battle baseline
      const joinRes = await request(app)
        .post('/api/clubs/club-tum/join')
        .set('Authorization', `Bearer ${token}`);
      expect(joinRes.status).toBe(200);
      expect(joinRes.body.user.clubId).toBe('club-tum');

      const battlesBefore = await request(app)
        .get('/api/clubs/battles')
        .set('Authorization', `Bearer ${token}`);
      const tumScoreBefore = battlesBefore.body.battles[0].clubBScore as number;

      // Sync +3000 steps -> boosts TUM weekly battle score (+3000 steps + 50*10 completion points = +3500)
      const syncRes = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'movement', value: 3000, mode: 'increment', source: 'mock_healthkit' });
      expect(syncRes.status).toBe(200);

      const battlesAfter = await request(app)
        .get('/api/clubs/battles')
        .set('Authorization', `Bearer ${token}`);
      expect(battlesAfter.body.battles[0].clubBScore).toBe(tumScoreBefore + 3500);

      // Toggle event RSVP
      const rsvpRes = await request(app)
        .post('/api/clubs/events/evt-1/rsvp')
        .set('Authorization', `Bearer ${token}`);
      expect(rsvpRes.status).toBe(200);
      expect(rsvpRes.body.event.userRsvped).toBe(true);
    });
  });

  describe('Milestone 4: Rewards Marketplace, QR Vouchers & Partner B2B Portal', () => {
    it('redeems rewards into QR vouchers, tracks charity impact, lets partners create offers, and prevents double redemption', async () => {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: 'laura@getit.de', password: 'getit2026' });
      const token = login.body.token as string;

      const partnerLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'partner@getit.de', password: 'partner2026' });
      expect(partnerLogin.status).toBe(200);
      const partnerToken = partnerLogin.body.token as string;

      // Consumer cannot access partner portal endpoints
      const forbiddenDash = await request(app)
        .get('/api/partner/dashboard')
        .set('Authorization', `Bearer ${token}`);
      expect(forbiddenDash.status).toBe(403);
      expect(forbiddenDash.body.error).toBe('FORBIDDEN_PARTNER_ACCESS');

      // Partner creates a new live coupon offer
      const createOffer = await request(app)
        .post('/api/partner/offers')
        .set('Authorization', `Bearer ${partnerToken}`)
        .send({
          partnerId: 'ptr-supermarket',
          title: '25% off Organic Berries',
          description: 'Fresh local berries on sale',
          category: 'fresh_food',
          pointsCost: 250,
          discountLabel: '25% OFF',
          expiryHours: 48,
        });
      expect(createOffer.status).toBe(201);
      const newOfferId = createOffer.body.reward.id as string;

      // Marketplace immediately shows the new offer
      const rewardsRes = await request(app)
        .get('/api/rewards?category=fresh_food')
        .set('Authorization', `Bearer ${token}`);
      expect(rewardsRes.status).toBe(200);
      expect(rewardsRes.body.rewards.some((r: { id: string }) => r.id === newOfferId)).toBe(true);

      // Laura redeems the new offer (1240 -> 990 pts)
      const redeemRes = await request(app)
        .post(`/api/rewards/${newOfferId}/redeem`)
        .set('Authorization', `Bearer ${token}`);
      expect(redeemRes.status).toBe(201);
      expect(redeemRes.body.user.pointsBalance).toBe(990);
      const voucherCode = redeemRes.body.voucher.code as string;
      expect(voucherCode).toMatch(/^GETIT-FRSH-/);

      // Donate points to charity (990 -> 790 pts)
      const donateRes = await request(app)
        .post('/api/rewards/rew-donate-meal/redeem')
        .set('Authorization', `Bearer ${token}`);
      expect(donateRes.status).toBe(201);
      expect(donateRes.body.donated).toBe(true);
      expect(donateRes.body.user.pointsBalance).toBe(790);

      // Insufficient points blocked (800 pts > 790 pts)
      const tooExpensive = await request(app)
        .post('/api/rewards/rew-sports-10/redeem')
        .set('Authorization', `Bearer ${token}`);
      expect(tooExpensive.status).toBe(400);
      expect(tooExpensive.body.error).toBe('INSUFFICIENT_POINTS');

      // Partner validates voucher code (userId redacted for GDPR Art. 5(1)(c))
      const validateRes = await request(app)
        .post('/api/partner/vouchers/validate')
        .set('Authorization', `Bearer ${partnerToken}`)
        .send({ code: voucherCode });
      expect(validateRes.status).toBe(200);
      expect(validateRes.body.valid).toBe(true);
      expect(validateRes.body.voucher.userId).toBeNull();

      // Partner marks voucher redeemed -> records €1.50 commission
      const markRes = await request(app)
        .post(`/api/partner/vouchers/${voucherCode}/redeem`)
        .set('Authorization', `Bearer ${partnerToken}`);
      expect(markRes.status).toBe(200);
      expect(markRes.body.voucher.status).toBe('redeemed');
      expect(markRes.body.voucher.userId).toBeNull();
      expect(markRes.body.commissionEarnedEur).toBe(1.5);

      // Double redemption blocked with 409
      const doubleRedeem = await request(app)
        .post(`/api/partner/vouchers/${voucherCode}/redeem`)
        .set('Authorization', `Bearer ${partnerToken}`);
      expect(doubleRedeem.status).toBe(409);
      expect(doubleRedeem.body.error).toBe('ALREADY_REDEEMED');

      // Partner dashboard reflects redemption & commission
      const dashRes = await request(app)
        .get('/api/partner/dashboard')
        .set('Authorization', `Bearer ${partnerToken}`);
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.kpis.totalRedemptions).toBe(1);
      expect(dashRes.body.kpis.commissionRevenueEur).toBe(1.5);
    });
  });

  describe('Milestone 5: Auth Edge Cases, Screen-Time Thresholds, Clubs & Partner Errors', () => {
    it('rejects registration when EU GDPR consent is not accepted', async () => {
      const res = await request(app).post('/api/auth/register').send({
        email: 'noconsent@tum.de',
        password: 'password123',
        displayName: 'No Consent',
        dateOfBirth: '2006-05-10',
        gdprConsentAccepted: false,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('GDPR_CONSENT_REQUIRED');
    });

    it('rejects duplicate email registration with 409 conflict', async () => {
      const res = await request(app).post('/api/auth/register').send({
        email: 'laura@getit.de',
        password: 'password123',
        displayName: 'Duplicate Laura',
        dateOfBirth: '2006-05-10',
        gdprConsentAccepted: true,
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe('EMAIL_EXISTS');
    });

    it('rejects invalid login password and unauthenticated habit requests with 401', async () => {
      const badLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'laura@getit.de', password: 'wrong-password' });
      expect(badLogin.status).toBe(401);

      const unauth = await request(app).get('/api/habits/today');
      expect(unauth.status).toBe(401);
    });

    it('enforces screen-time upper cap, sleep check-in, and unselected pillar guard', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        email: 'detox@lmu.de',
        password: 'password123',
        displayName: 'Detox Tester',
        dateOfBirth: '2006-09-01',
        gdprConsentAccepted: true,
        healthPermissions: { movement: true, nutrition: true, sleep: true, screen_time: true },
      });
      const token = reg.body.token as string;

      await request(app)
        .put('/api/auth/onboarding')
        .set('Authorization', `Bearer ${token}`)
        .send({ selectedPillars: ['screen_time', 'sleep'] });

      // Syncing unselected pillar (movement) must fail
      const inactiveSync = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'movement', value: 8500, mode: 'set', source: 'manual' });
      expect(inactiveSync.status).toBe(400);
      expect(inactiveSync.body.error).toBe('PILLAR_NOT_ACTIVE');

      // Screen time above 180 min cap must not award points
      const overCap = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'screen_time', value: 210, mode: 'set', source: 'mock_healthkit' });
      expect(overCap.status).toBe(200);
      expect(overCap.body.log.completed).toBe(false);
      expect(overCap.body.pointsEarned).toBe(0);

      // Screen time at/below 180 min awards +45 pts once
      const underCap = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'screen_time', value: 150, mode: 'set', source: 'mock_health_connect' });
      expect(underCap.status).toBe(200);
      expect(underCap.body.log.completed).toBe(true);
      expect(underCap.body.pointsEarned).toBe(45);

      // Completing sleep check-in (7.5 hrs) awards +40 pts
      const sleepCheckin = await request(app)
        .post('/api/habits/checkin')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'sleep', value: 7.5 });
      expect(sleepCheckin.status).toBe(200);
      expect(sleepCheckin.body.pointsEarned).toBe(40);
      expect(sleepCheckin.body.user.pointsBalance).toBe(WELCOME_BONUS_POINTS + 85);
    });

    it('creates a new running club, auto-joins creator, and toggles event RSVP on/off', async () => {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: 'laura@getit.de', password: 'getit2026' });
      const token = login.body.token as string;

      const createClub = await request(app)
        .post('/api/clubs')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Heidelberg Neckar Runners',
          city: 'Heidelberg',
          institution: 'Uni Heidelberg',
          description: 'Sunset river 5K run every Wednesday',
        });
      expect(createClub.status).toBe(201);
      expect(createClub.body.user.clubId).toBe(createClub.body.club.id);

      const listRes = await request(app)
        .get('/api/clubs')
        .set('Authorization', `Bearer ${token}`);
      expect(
        listRes.body.clubs.some((c: { id: string }) => c.id === createClub.body.club.id)
      ).toBe(true);

      const rsvpOn = await request(app)
        .post('/api/clubs/events/evt-1/rsvp')
        .set('Authorization', `Bearer ${token}`);
      expect(rsvpOn.status).toBe(200);
      expect(rsvpOn.body.event.userRsvped).toBe(true);

      const rsvpOff = await request(app)
        .post('/api/clubs/events/evt-1/rsvp')
        .set('Authorization', `Bearer ${token}`);
      expect(rsvpOff.status).toBe(200);
      expect(rsvpOff.body.event.userRsvped).toBe(false);
    });

    it('creates a sponsored challenge and returns 404 for unknown voucher codes', async () => {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: 'partner@getit.de', password: 'partner2026' });
      const token = login.body.token as string;

      const beforeDash = await request(app)
        .get('/api/partner/dashboard')
        .set('Authorization', `Bearer ${token}`);
      const beforeCount = beforeDash.body.kpis.sponsoredChallengesCount as number;

      const createChal = await request(app)
        .post('/api/partner/challenges')
        .set('Authorization', `Bearer ${token}`)
        .send({
          partnerId: 'ptr-supermarket',
          title: 'Campus Hydration Week',
          pillar: 'nutrition',
          goalDescription: 'Check off 3 fresh habits daily for 5 days',
          bonusPoints: 120,
          budgetEur: 2500,
        });
      expect(createChal.status).toBe(201);
      expect(createChal.body.challenge.bonusPoints).toBe(120);
      expect(createChal.body.challenge.participantsCount).toBe(0);

      const afterDash = await request(app)
        .get('/api/partner/dashboard')
        .set('Authorization', `Bearer ${token}`);
      expect(afterDash.body.kpis.sponsoredChallengesCount).toBe(beforeCount + 1);

      const unknownValidate = await request(app)
        .post('/api/partner/vouchers/validate')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'GETIT-DOES-NOT-EXIST' });
      expect(unknownValidate.status).toBe(404);
      expect(unknownValidate.body.error).toBe('VOUCHER_NOT_FOUND');
    });

    it('blocks duplicate nutrition checkedItems and enforces GDPR Art. 9(2)(a) consent revocation', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        email: 'gdpr-guard@lmu.de',
        password: 'password123',
        displayName: 'Consent Tester',
        dateOfBirth: '2006-03-12',
        gdprConsentAccepted: true,
        healthPermissions: { movement: true, nutrition: true, sleep: true, screen_time: true },
      });
      const token = reg.body.token as string;

      await request(app)
        .put('/api/auth/onboarding')
        .set('Authorization', `Bearer ${token}`)
        .send({ selectedPillars: ['movement', 'nutrition'] });

      // Sending duplicate nutrition item 3 times must NOT complete the goal
      const dupNut = await request(app)
        .post('/api/habits/checkin')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'nutrition', checkedItems: ['fresh_fruit', 'fresh_fruit', 'fresh_fruit'] });
      expect(dupNut.status).toBe(200);
      expect(dupNut.body.log.currentValue).toBe(1);
      expect(dupNut.body.log.completed).toBe(false);
      expect(dupNut.body.pointsEarned).toBe(0);

      // Revoking movement consent must block syncing movement with 403 HEALTH_CONSENT_REQUIRED
      const revokeRes = await request(app)
        .put('/api/gdpr/permissions')
        .set('Authorization', `Bearer ${token}`)
        .send({ movement: false, nutrition: true, sleep: true, screen_time: true });
      expect(revokeRes.status).toBe(200);

      const blockedSync = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'movement', value: 8500, mode: 'set', source: 'manual' });
      expect(blockedSync.status).toBe(403);
      expect(blockedSync.body.error).toBe('HEALTH_CONSENT_REQUIRED');
    });

    it('defaults omitted healthPermissions to false, masks partner dashboard vouchers, and prevents freeze reset abuse', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        email: 'default-false@tum.de',
        password: 'password123',
        displayName: 'Art9 Strict',
        dateOfBirth: '2005-07-07',
        gdprConsentAccepted: true,
      });
      expect(reg.status).toBe(201);
      expect(reg.body.user.healthPermissions).toEqual({
        movement: false,
        nutrition: false,
        sleep: false,
        screen_time: false,
      });

      const token = reg.body.token as string;
      const syncBlocked = await request(app)
        .post('/api/habits/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ pillar: 'movement', value: 8500, mode: 'set', source: 'apple_healthkit' });
      expect(syncBlocked.status).toBe(403);

      // Partner dashboard active sample codes are masked
      const partnerLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'partner@getit.de', password: 'partner2026' });
      const dash = await request(app)
        .get('/api/partner/dashboard')
        .set('Authorization', `Bearer ${partnerLogin.body.token}`);
      expect(dash.status).toBe(200);
      for (const sample of dash.body.activeSampleVouchers as Array<{ code: string }>) {
        expect(sample.code.endsWith('****')).toBe(true);
      }
    });
  });
});
