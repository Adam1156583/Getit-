import { formatLocalDateKey } from '@getit/shared';

export interface RedemptionHistoryItem {
  id: string;
  code: string;
  rewardTitle: string;
  partnerName: string;
  discountLabel: string;
  redeemedAt: string;
  commissionRecordedEur: number;
}

export interface DailySeriesBucket {
  iso: string;
  label: string;
  count: number;
  eur: number;
}

/**
 * Builds a 7-day local-timezone series ending on `now` with redemption counts & EUR totals.
 */
export function buildLast7DaysSeries(
  history: RedemptionHistoryItem[],
  now: Date = new Date()
): DailySeriesBucket[] {
  const days: DailySeriesBucket[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const iso = formatLocalDateKey(d);
    days.push({ iso, label: iso.slice(5), count: 0, eur: 0 });
  }
  const byIso = new Map(days.map((d) => [d.iso, d]));
  for (const item of history) {
    if (!item.redeemedAt) continue;
    const redeemedDate = new Date(item.redeemedAt);
    if (Number.isNaN(redeemedDate.getTime())) continue;
    const day = byIso.get(formatLocalDateKey(redeemedDate));
    if (day) {
      day.count += 1;
      day.eur += Number(item.commissionRecordedEur ?? 0);
    }
  }
  return days;
}

/**
 * Case-insensitive search across voucher code, offer title, partner name, and discount label.
 */
export function filterRedemptionHistory(
  history: RedemptionHistoryItem[],
  query: string
): RedemptionHistoryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return history;
  return history.filter((item) =>
    [item.code, item.rewardTitle, item.partnerName, item.discountLabel].some((field) =>
      String(field ?? '')
        .toLowerCase()
        .includes(q)
    )
  );
}

/**
 * Neutralizes leading formula-injection triggers (=, +, -, @, tab, CR) before RFC 4180 CSV quoting.
 */
function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Formats redemption ledger items into UTF-8 BOM CSV with formula neutralization & RFC 4180 escaping.
 */
export function buildRedemptionsCsv(history: RedemptionHistoryItem[]): string {
  const header = ['Code', 'Offer', 'Partner', 'Discount', 'Redeemed At', 'Commission (EUR)'];
  const rows = history.map((item) => [
    sanitizeCsvCell(item.code),
    sanitizeCsvCell(item.rewardTitle),
    sanitizeCsvCell(item.partnerName),
    sanitizeCsvCell(item.discountLabel),
    sanitizeCsvCell(item.redeemedAt ?? ''),
    Number(item.commissionRecordedEur ?? 0).toFixed(2),
  ]);
  return '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Calculates monthly/annual B2B license pricing (€1/user school, €2/user employer).
 */
export function calculateB2bEstimate(
  plan: 'school' | 'employer',
  seats: number
): { monthlyEur: number; annualEur: number; estimatedHabitsPerMonth: number } {
  const safeSeats = Number.isFinite(seats) ? seats : 0;
  const cleanSeats = Math.max(0, Math.round(safeSeats));
  const rate = plan === 'school' ? 1 : 2;
  return {
    monthlyEur: cleanSeats * rate,
    annualEur: cleanSeats * rate * 12,
    estimatedHabitsPerMonth: cleanSeats * 18,
  };
}
