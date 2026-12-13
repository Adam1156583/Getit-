import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { SponsoredChallenge, extractVoucherCode } from '@getit/shared';
import { DbClient } from '../db/client';
import { AuthenticatedRequest, requireAuth, requirePartnerRole } from '../middleware/auth';
import {
  DbVoucherJoinedRow,
  refreshExpiredVouchers,
  serializeVoucher,
} from '../services/voucherService';

const createOfferSchema = z.object({
  partnerId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(80),
  description: z.string().trim().min(5).max(200),
  category: z.enum(['fresh_food', 'drugstore', 'sports_wellness', 'donation']),
  pointsCost: z.number().int().min(50).max(5000),
  discountLabel: z.string().trim().min(2).max(24),
  expiryHours: z.number().int().min(1).max(720).default(48),
});

const createChallengeSchema = z.object({
  partnerId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(80),
  pillar: z.enum(['movement', 'nutrition', 'sleep', 'screen_time']),
  goalDescription: z.string().trim().min(5).max(200),
  bonusPoints: z.number().int().min(10).max(1000),
  budgetEur: z.number().min(100).max(50000),
});

const validateCodeSchema = z.object({
  code: z.string().trim().min(1),
});

export function createPartnerRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);
  router.use(auth, requirePartnerRole);

  function getAuthorizedPartnerIds(userId: string, role?: string): string[] {
    if (role === 'admin') {
      return db.query<{ id: string }>('SELECT id FROM partners ORDER BY name ASC').map((p) => p.id);
    }
    return db
      .query<{ partner_id: string }>('SELECT partner_id FROM partner_members WHERE user_id = ?', [userId])
      .map((m) => m.partner_id);
  }

  function hasPartnerAccess(
    userId: string,
    role: string | undefined,
    partnerId: string,
    requireOwner: boolean
  ): boolean {
    if (role === 'admin') return true;
    const row = db.get<{ member_role: string }>(
      'SELECT member_role FROM partner_members WHERE partner_id = ? AND user_id = ?',
      [partnerId, userId]
    );
    if (!row) return false;
    return requireOwner ? row.member_role === 'owner' : true;
  }

  router.get('/dashboard', (req: AuthenticatedRequest, res) => {
    refreshExpiredVouchers(db);
    const partnerIds = getAuthorizedPartnerIds(req.userId!, req.userRole);
    const donatedRow = db.get<{ total: number | null }>(
      `SELECT SUM(ABS(delta)) AS total FROM points_ledger WHERE type = 'charity_donation'`
    );

    if (partnerIds.length === 0) {
      res.json({
        kpis: {
          totalRedemptions: 0,
          commissionRevenueEur: 0,
          activeOffersCount: 0,
          sponsoredChallengesCount: 0,
          donatedPointsTotal: Number(donatedRow?.total ?? 0),
          b2bSchoolMonthlyEur: 1.0,
          b2bEmployerMonthlyEur: 2.0,
        },
        partners: [],
        challenges: [],
        activeSampleVouchers: [],
      });
      return;
    }

    const placeholders = partnerIds.map(() => '?').join(', ');
    const redemptionsRow = db.get<{ count: number; revenue: number | null }>(
      `SELECT COUNT(*) AS count, SUM(v.commission_recorded_eur) AS revenue
       FROM vouchers v
       JOIN rewards r ON r.id = v.reward_id
       WHERE v.status = 'redeemed' AND r.partner_id IN (${placeholders})`,
      partnerIds
    );
    const offersRow = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM rewards WHERE active = 1 AND partner_id IN (${placeholders})`,
      partnerIds
    );
    const challengesRow = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sponsored_challenges WHERE active = 1 AND partner_id IN (${placeholders})`,
      partnerIds
    );

    const partners = db.query<{
      id: string;
      name: string;
      category: string;
      commission_eur_per_redemption: number;
    }>(
      `SELECT id, name, category, commission_eur_per_redemption
       FROM partners
       WHERE id IN (${placeholders})
       ORDER BY name ASC`,
      partnerIds
    );

    const challengeRows = db.query<{
      id: string;
      partner_id: string;
      partner_name: string;
      title: string;
      pillar: string;
      goal_description: string;
      bonus_points: number;
      budget_eur: number;
      participants_count: number;
      active: number;
    }>(
      `SELECT c.*, p.name AS partner_name
       FROM sponsored_challenges c
       JOIN partners p ON p.id = c.partner_id
       WHERE c.partner_id IN (${placeholders})
       ORDER BY c.active DESC, c.participants_count DESC`,
      partnerIds
    );

    const challenges: SponsoredChallenge[] = challengeRows.map((c) => ({
      id: c.id,
      partnerId: c.partner_id,
      partnerName: c.partner_name,
      title: c.title,
      pillar: c.pillar as SponsoredChallenge['pillar'],
      goalDescription: c.goal_description,
      bonusPoints: Number(c.bonus_points),
      budgetEur: Number(c.budget_eur),
      participantsCount: Number(c.participants_count),
      active: c.active === 1,
    }));

    const activeSampleVouchers = db
      .query<{
        code: string;
        title: string;
        partner_name: string;
        expires_at: string;
      }>(
        `SELECT v.code, r.title, p.name AS partner_name, v.expires_at
         FROM vouchers v
         JOIN rewards r ON r.id = v.reward_id
         JOIN partners p ON p.id = r.partner_id
         WHERE v.status = 'active' AND r.partner_id IN (${placeholders})
         ORDER BY v.created_at DESC
         LIMIT 5`,
        partnerIds
      )
      .map((v) => ({
        code: `${v.code.slice(0, 10)}****`,
        title: v.title,
        partnerName: v.partner_name,
        expiresAt: v.expires_at,
      }));

    res.json({
      kpis: {
        totalRedemptions: Number(redemptionsRow?.count ?? 0),
        commissionRevenueEur: Number(Number(redemptionsRow?.revenue ?? 0).toFixed(2)),
        activeOffersCount: Number(offersRow?.count ?? 0),
        sponsoredChallengesCount: Number(challengesRow?.count ?? 0),
        donatedPointsTotal: Number(donatedRow?.total ?? 0),
        b2bSchoolMonthlyEur: 1.0,
        b2bEmployerMonthlyEur: 2.0,
      },
      partners: partners.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        commissionEurPerRedemption: Number(p.commission_eur_per_redemption),
      })),
      challenges,
      activeSampleVouchers,
    });
  });

  router.post('/offers', (req: AuthenticatedRequest, res) => {
    const parsed = createOfferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const { partnerId, title, description, category, pointsCost, discountLabel, expiryHours } =
      parsed.data;
    if (!hasPartnerAccess(req.userId!, req.userRole, partnerId, true)) {
      res.status(403).json({ error: 'FORBIDDEN_PARTNER_ACCESS' });
      return;
    }

    const partner = db.get<{ id: string; name: string }>(
      'SELECT id, name FROM partners WHERE id = ?',
      [partnerId]
    );
    if (!partner) {
      res.status(404).json({ error: 'PARTNER_NOT_FOUND' });
      return;
    }

    const id = `rew-${crypto.randomUUID().slice(0, 8)}`;
    db.run(
      `INSERT INTO rewards (id, partner_id, title, description, category, points_cost, discount_label, expiry_hours, stock_remaining, active, is_sponsored)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 100, 1, 1)`,
      [id, partner.id, title.trim(), description.trim(), category, pointsCost, discountLabel.trim(), expiryHours]
    );

    res.status(201).json({
      reward: {
        id,
        partnerId: partner.id,
        partnerName: partner.name,
        title: title.trim(),
        description: description.trim(),
        category,
        pointsCost,
        discountLabel: discountLabel.trim(),
        expiryHours,
        stockRemaining: 100,
        active: true,
        isSponsored: true,
      },
    });
  });

  router.post('/challenges', (req: AuthenticatedRequest, res) => {
    const parsed = createChallengeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      return;
    }

    const { partnerId, title, pillar, goalDescription, bonusPoints, budgetEur } = parsed.data;
    if (!hasPartnerAccess(req.userId!, req.userRole, partnerId, true)) {
      res.status(403).json({ error: 'FORBIDDEN_PARTNER_ACCESS' });
      return;
    }

    const partner = db.get<{ id: string; name: string }>(
      'SELECT id, name FROM partners WHERE id = ?',
      [partnerId]
    );
    if (!partner) {
      res.status(404).json({ error: 'PARTNER_NOT_FOUND' });
      return;
    }

    const id = `chal-${crypto.randomUUID().slice(0, 8)}`;
    db.run(
      `INSERT INTO sponsored_challenges (id, partner_id, title, pillar, goal_description, bonus_points, budget_eur, participants_count, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)`,
      [id, partner.id, title.trim(), pillar, goalDescription.trim(), bonusPoints, budgetEur]
    );

    res.status(201).json({
      challenge: {
        id,
        partnerId: partner.id,
        partnerName: partner.name,
        title: title.trim(),
        pillar,
        goalDescription: goalDescription.trim(),
        bonusPoints,
        budgetEur,
        participantsCount: 0,
        active: true,
      },
    });
  });

  router.post('/vouchers/validate', (req: AuthenticatedRequest, res) => {
    refreshExpiredVouchers(db);
    const parsed = validateCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR' });
      return;
    }

    const authorizedIds = getAuthorizedPartnerIds(req.userId!, req.userRole);
    if (authorizedIds.length === 0) {
      res.status(403).json({ error: 'FORBIDDEN_PARTNER_ACCESS' });
      return;
    }

    const code = extractVoucherCode(parsed.data.code);
    if (!code) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Voucher code is required.' });
      return;
    }

    const row = db.get<DbVoucherJoinedRow & { partner_id: string }>(
      `SELECT v.*, r.title AS reward_title, r.discount_label, r.category, r.partner_id, p.name AS partner_name
       FROM vouchers v
       JOIN rewards r ON r.id = v.reward_id
       JOIN partners p ON p.id = r.partner_id
       WHERE v.code = ?`,
      [code]
    );

    if (!row) {
      res.status(404).json({ error: 'VOUCHER_NOT_FOUND', message: `No voucher found for ${code}` });
      return;
    }

    if (!hasPartnerAccess(req.userId!, req.userRole, row.partner_id, false)) {
      res.status(403).json({ error: 'FORBIDDEN_PARTNER_ACCESS' });
      return;
    }

    const voucher = { ...serializeVoucher(row), userId: null };
    const valid = voucher.status === 'active';
    res.json({
      valid,
      voucher,
      reason: valid ? undefined : `Voucher is ${voucher.status}`,
    });
  });

  router.post('/vouchers/:code/redeem', (req: AuthenticatedRequest, res) => {
    refreshExpiredVouchers(db);
    const authorizedIds = getAuthorizedPartnerIds(req.userId!, req.userRole);
    if (authorizedIds.length === 0) {
      res.status(403).json({ error: 'FORBIDDEN_PARTNER_ACCESS' });
      return;
    }

    const code = extractVoucherCode(String(req.params.code));
    if (!code) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Voucher code is required.' });
      return;
    }

    const row = db.get<DbVoucherJoinedRow & { partner_id: string; commission_eur_per_redemption: number }>(
      `SELECT v.*, r.title AS reward_title, r.discount_label, r.category, r.partner_id, p.name AS partner_name,
              p.commission_eur_per_redemption
       FROM vouchers v
       JOIN rewards r ON r.id = v.reward_id
       JOIN partners p ON p.id = r.partner_id
       WHERE v.code = ?`,
      [code]
    );

    if (!row) {
      res.status(404).json({ error: 'VOUCHER_NOT_FOUND' });
      return;
    }

    if (!hasPartnerAccess(req.userId!, req.userRole, row.partner_id, false)) {
      res.status(403).json({ error: 'FORBIDDEN_PARTNER_ACCESS' });
      return;
    }

    if (row.status === 'redeemed') {
      res.status(409).json({
        error: 'ALREADY_REDEEMED',
        message: 'This voucher was already redeemed.',
      });
      return;
    }

    if (row.status === 'expired' || new Date(row.expires_at).getTime() <= Date.now()) {
      db.run(`UPDATE vouchers SET status = 'expired' WHERE id = ?`, [row.id]);
      res.status(400).json({ error: 'VOUCHER_EXPIRED', message: 'This voucher has expired.' });
      return;
    }

    const commission = Number(row.commission_eur_per_redemption ?? 1.5);
    const nowIso = new Date().toISOString();
    const updateRes = db.run(
      `UPDATE vouchers SET status = 'redeemed', redeemed_at = ?, commission_recorded_eur = ? WHERE id = ? AND status = 'active'`,
      [nowIso, commission, row.id]
    );

    if (updateRes.changes !== 1) {
      res.status(409).json({
        error: 'ALREADY_REDEEMED',
        message: 'This voucher was already redeemed.',
      });
      return;
    }

    const updated = db.get<DbVoucherJoinedRow>(
      `SELECT v.*, r.title AS reward_title, r.discount_label, r.category, p.name AS partner_name
       FROM vouchers v
       JOIN rewards r ON r.id = v.reward_id
       JOIN partners p ON p.id = r.partner_id
       WHERE v.id = ?`,
      [row.id]
    );

    res.json({
      voucher: { ...serializeVoucher(updated!), userId: null },
      commissionEarnedEur: commission,
    });
  });

  return router;
}
