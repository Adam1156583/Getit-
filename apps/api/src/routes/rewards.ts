import crypto from 'node:crypto';
import { Router } from 'express';
import { CommunityImpact, Reward, RewardCategory } from '@getit/shared';
import { DbClient } from '../db/client';
import {
  AuthenticatedRequest,
  DbUserRow,
  requireAuth,
  serializeUser,
} from '../middleware/auth';
import { awardPoints } from '../services/pointsService';
import {
  DbVoucherJoinedRow,
  generateVoucherCode,
  refreshExpiredVouchers,
  serializeVoucher,
} from '../services/voucherService';

interface DbRewardJoinedRow {
  id: string;
  partner_id: string;
  partner_name: string;
  title: string;
  description: string;
  category: string;
  points_cost: number;
  discount_label: string;
  expiry_hours: number;
  stock_remaining: number;
  active: number;
  is_sponsored: number;
}

function serializeReward(row: DbRewardJoinedRow): Reward {
  return {
    id: row.id,
    partnerId: row.partner_id,
    partnerName: row.partner_name,
    title: row.title,
    description: row.description,
    category: row.category as RewardCategory,
    pointsCost: Number(row.points_cost),
    discountLabel: row.discount_label,
    expiryHours: Number(row.expiry_hours),
    stockRemaining: Number(row.stock_remaining),
    active: row.active === 1,
    isSponsored: row.is_sponsored === 1,
  };
}

export function createRewardsRouter(db: DbClient): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/', auth, (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : null;
    const rows = category
      ? db.query<DbRewardJoinedRow>(
          `SELECT r.*, p.name AS partner_name
           FROM rewards r
           JOIN partners p ON p.id = r.partner_id
           WHERE r.active = 1 AND r.stock_remaining > 0 AND r.category = ?
           ORDER BY r.points_cost ASC`,
          [category]
        )
      : db.query<DbRewardJoinedRow>(
          `SELECT r.*, p.name AS partner_name
           FROM rewards r
           JOIN partners p ON p.id = r.partner_id
           WHERE r.active = 1 AND r.stock_remaining > 0
           ORDER BY r.category ASC, r.points_cost ASC`
        );

    res.json({ rewards: rows.map(serializeReward) });
  });

  router.post('/:id/redeem', auth, (req: AuthenticatedRequest, res) => {
    const rewardId = String(req.params.id);
    const rewardRow = db.get<DbRewardJoinedRow>(
      `SELECT r.*, p.name AS partner_name
       FROM rewards r
       JOIN partners p ON p.id = r.partner_id
       WHERE r.id = ? AND r.active = 1`,
      [rewardId]
    );

    if (!rewardRow) {
      res.status(404).json({ error: 'REWARD_NOT_FOUND' });
      return;
    }

    if (Number(rewardRow.stock_remaining) <= 0) {
      res.status(400).json({ error: 'OUT_OF_STOCK', message: 'This offer is out of stock.' });
      return;
    }

    const userRow = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [req.userId!]);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }

    const cost = Number(rewardRow.points_cost);
    if (Number(userRow.points_balance) < cost) {
      res.status(400).json({
        error: 'INSUFFICIENT_POINTS',
        message: `You need ${cost} pts (current balance: ${userRow.points_balance} pts).`,
      });
      return;
    }

    const isDonation = rewardRow.category === 'donation';
    let voucherId: string | null = null;

    db.transaction(() => {
      awardPoints(
        db,
        userRow.id,
        -cost,
        isDonation ? 'charity_donation' : 'voucher_redemption',
        rewardRow.id,
        isDonation
          ? `Donated ${rewardRow.title} (${rewardRow.partner_name})`
          : `Redeemed ${rewardRow.title} (${rewardRow.partner_name})`
      );

      db.run(`UPDATE rewards SET stock_remaining = stock_remaining - 1 WHERE id = ?`, [
        rewardRow.id,
      ]);

      if (!isDonation) {
        const now = new Date();
        const expiresAt = new Date(
          now.getTime() + Math.max(1, Number(rewardRow.expiry_hours)) * 3600 * 1000
        ).toISOString();

        for (let attempt = 0; attempt < 5; attempt++) {
          voucherId = `vch-${crypto.randomUUID()}`;
          const code = generateVoucherCode(rewardRow.category as RewardCategory);
          const qrPayload = JSON.stringify({
            app: 'getit!',
            code,
            rewardId: rewardRow.id,
            partner: rewardRow.partner_name,
          });
          try {
            db.run(
              `INSERT INTO vouchers (id, user_id, reward_id, code, qr_payload, status, expires_at, redeemed_at, commission_recorded_eur, created_at)
               VALUES (?, ?, ?, ?, ?, 'active', ?, NULL, 0, ?)`,
              [voucherId, userRow.id, rewardRow.id, code, qrPayload, expiresAt, now.toISOString()]
            );
            break;
          } catch (err) {
            const isUnique =
              err instanceof Error && err.message.toLowerCase().includes('unique');
            if (!isUnique || attempt === 4) {
              throw err;
            }
          }
        }
      }
    });

    const updatedUser = db.get<DbUserRow>('SELECT * FROM users WHERE id = ?', [userRow.id]);
    let voucher = null;
    if (voucherId) {
      const vRow = db.get<DbVoucherJoinedRow>(
        `SELECT v.*, r.title AS reward_title, r.discount_label, r.category, p.name AS partner_name
         FROM vouchers v
         JOIN rewards r ON r.id = v.reward_id
         JOIN partners p ON p.id = r.partner_id
         WHERE v.id = ?`,
        [voucherId]
      );
      voucher = vRow ? serializeVoucher(vRow) : null;
    }

    res.status(201).json({
      voucher,
      donated: isDonation,
      user: serializeUser(updatedUser!),
    });
  });

  router.get('/vouchers', auth, (req: AuthenticatedRequest, res) => {
    refreshExpiredVouchers(db);
    const rows = db.query<DbVoucherJoinedRow>(
      `SELECT v.*, r.title AS reward_title, r.discount_label, r.category, p.name AS partner_name
       FROM vouchers v
       JOIN rewards r ON r.id = v.reward_id
       JOIN partners p ON p.id = r.partner_id
       WHERE v.user_id = ?
       ORDER BY v.created_at DESC`,
      [req.userId!]
    );
    res.json({ vouchers: rows.map(serializeVoucher) });
  });

  router.get('/impact', auth, (_req, res) => {
    const freshRow = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count
       FROM vouchers v
       JOIN rewards r ON r.id = v.reward_id
       WHERE r.category = 'fresh_food' AND v.status = 'redeemed'`
    );
    const donatedRow = db.get<{ total: number | null }>(
      `SELECT SUM(ABS(delta)) AS total FROM points_ledger WHERE type = 'charity_donation'`
    );
    const usersRow = db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM users`);

    const totalPointsDonated = Number(donatedRow?.total ?? 0);
    const impact: CommunityImpact = {
      freshFoodVouchersRedeemed: Number(freshRow?.count ?? 0),
      totalPointsDonated,
      estimatedCharityEur: Number((totalPointsDonated * 0.01).toFixed(2)),
      activeParticipants: Number(usersRow?.count ?? 0),
    };
    res.json({ impact });
  });

  return router;
}
