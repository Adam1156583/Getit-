import crypto from 'node:crypto';
import { RewardCategory, Voucher, VoucherStatus } from '@getit/shared';
import { DbClient } from '../db/client';

export interface DbVoucherJoinedRow {
  id: string;
  user_id: string;
  reward_id: string;
  reward_title: string;
  partner_name: string;
  discount_label: string;
  category: string;
  code: string;
  qr_payload: string;
  status: string;
  expires_at: string;
  redeemed_at: string | null;
  commission_recorded_eur: number;
  created_at: string;
}

const CAT_PREFIX: Record<RewardCategory, string> = {
  fresh_food: 'FRSH',
  drugstore: 'CARE',
  sports_wellness: 'SPRT',
  donation: 'GIFT',
};

export function generateVoucherCode(category: RewardCategory): string {
  const prefix = CAT_PREFIX[category] ?? 'DEAL';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `GETIT-${prefix}-${suffix}`;
}

export function refreshExpiredVouchers(db: DbClient): void {
  const nowIso = new Date().toISOString();
  db.run(
    `UPDATE vouchers SET status = 'expired' WHERE status = 'active' AND expires_at <= ?`,
    [nowIso]
  );
}

export function serializeVoucher(row: DbVoucherJoinedRow): Voucher {
  return {
    id: row.id,
    userId: row.user_id,
    rewardId: row.reward_id,
    rewardTitle: row.reward_title,
    partnerName: row.partner_name,
    discountLabel: row.discount_label,
    category: row.category as RewardCategory,
    code: row.code,
    qrPayload: row.qr_payload,
    status: row.status as VoucherStatus,
    expiresAt: row.expires_at,
    redeemedAt: row.redeemed_at,
    commissionRecordedEur: Number(row.commission_recorded_eur),
    createdAt: row.created_at,
  };
}
