import crypto from 'node:crypto';
import { LedgerEntryType } from '@getit/shared';
import { DbClient } from '../db/client';

export function awardPoints(
  db: DbClient,
  userId: string,
  delta: number,
  type: LedgerEntryType,
  referenceId: string | null,
  description: string
): number {
  const id = `led-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  db.run(
    `UPDATE users SET points_balance = points_balance + ? WHERE id = ?`,
    [delta, userId]
  );

  db.run(
    `INSERT INTO points_ledger (id, user_id, delta, type, reference_id, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, delta, type, referenceId, description, now]
  );

  const row = db.get<{ points_balance: number }>(
    'SELECT points_balance FROM users WHERE id = ?',
    [userId]
  );
  return Number(row?.points_balance ?? 0);
}
