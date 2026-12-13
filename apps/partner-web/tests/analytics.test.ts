import { describe, expect, it } from 'vitest';
import {
  RedemptionHistoryItem,
  buildLast7DaysSeries,
  buildRedemptionsCsv,
  calculateB2bEstimate,
  filterRedemptionHistory,
} from '../src/lib/analytics';

const SAMPLE_HISTORY: RedemptionHistoryItem[] = [
  {
    id: 'h-1',
    code: 'GETIT-FRSH-111AAA',
    rewardTitle: '20% off Produce',
    partnerName: 'FrischeMarkt',
    discountLabel: '20% OFF',
    redeemedAt: '2026-12-12T10:15:00',
    commissionRecordedEur: 1.5,
  },
  {
    id: 'h-2',
    code: 'GETIT-BIOM-222BBB',
    rewardTitle: 'Bio "Smoothie" Deal',
    partnerName: 'BioMarkt',
    discountLabel: '25% OFF',
    redeemedAt: '2026-12-12T16:40:00',
    commissionRecordedEur: 2.0,
  },
  {
    id: 'h-3',
    code: 'GETIT-SPRT-333CCC',
    rewardTitle: 'Gym Day Pass',
    partnerName: 'FitClub Munich',
    discountLabel: '1 FREE DAY',
    redeemedAt: '2026-12-08T12:00:00',
    commissionRecordedEur: 1.75,
  },
  {
    id: 'h-4',
    code: 'GETIT-OLD-999ZZZ',
    rewardTitle: 'Old Voucher',
    partnerName: 'FrischeMarkt',
    discountLabel: '10% OFF',
    redeemedAt: '2026-11-20T09:00:00',
    commissionRecordedEur: 1.0,
  },
];

describe('@getit/partner-web analytics helpers', () => {
  it('builds a 7-day bucketed series anchored on the provided local date', () => {
    const now = new Date(2026, 11, 12, 18, 0, 0);
    const series = buildLast7DaysSeries(SAMPLE_HISTORY, now);
    expect(series).toHaveLength(7);
    expect(series[0].iso).toBe('2026-12-06');
    expect(series[6].iso).toBe('2026-12-12');
    expect(series[6].count).toBe(2);
    expect(series[6].eur).toBe(3.5);
    expect(series[2].iso).toBe('2026-12-08');
    expect(series[2].count).toBe(1);
    expect(series[2].eur).toBe(1.75);
  });

  it('ignores invalid or empty redeemedAt timestamps in 7-day aggregation', () => {
    const now = new Date(2026, 11, 12, 18, 0, 0);
    const series = buildLast7DaysSeries(
      [
        {
          id: 'bad',
          code: 'GETIT-BAD',
          rewardTitle: 'Bad',
          partnerName: 'Test',
          discountLabel: '10%',
          redeemedAt: 'not-a-date',
          commissionRecordedEur: 5,
        },
      ],
      now
    );
    expect(series.every((d) => d.count === 0 && d.eur === 0)).toBe(true);
  });

  it('filters redemption ledger case-insensitively by code, offer, partner, and discount', () => {
    expect(filterRedemptionHistory(SAMPLE_HISTORY, '')).toHaveLength(4);
    expect(filterRedemptionHistory(SAMPLE_HISTORY, 'biom-222')).toHaveLength(1);
    expect(filterRedemptionHistory(SAMPLE_HISTORY, 'frischemarkt')).toHaveLength(2);
    expect(filterRedemptionHistory(SAMPLE_HISTORY, 'smoothie')).toHaveLength(1);
    expect(filterRedemptionHistory(SAMPLE_HISTORY, '1 free day')).toHaveLength(1);
    expect(filterRedemptionHistory(SAMPLE_HISTORY, 'nonexistent')).toHaveLength(0);
  });

  it('exports CSV with UTF-8 BOM and RFC 4180 quote escaping', () => {
    const csv = buildRedemptionsCsv(SAMPLE_HISTORY.slice(0, 2));
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('Code,Offer,Partner,Discount,Redeemed At,Commission (EUR)');
    expect(lines[1]).toContain('"GETIT-FRSH-111AAA"');
    expect(lines[1]).toContain('1.50');
    expect(lines[2]).toContain('"Bio ""Smoothie"" Deal"');
    expect(lines[2]).toContain('2.00');
  });

  it('handles empty redemption history in CSV export cleanly', () => {
    const csv = buildRedemptionsCsv([]);
    expect(csv).toBe('\uFEFFCode,Offer,Partner,Discount,Redeemed At,Commission (EUR)');
  });

  it('calculates B2B School (€1/user) and Employer (€2/user) estimates accurately', () => {
    expect(calculateB2bEstimate('school', 300)).toEqual({
      monthlyEur: 300,
      annualEur: 3600,
      estimatedHabitsPerMonth: 5400,
    });
    expect(calculateB2bEstimate('employer', 150)).toEqual({
      monthlyEur: 300,
      annualEur: 3600,
      estimatedHabitsPerMonth: 2700,
    });
    expect(calculateB2bEstimate('school', -20)).toEqual({
      monthlyEur: 0,
      annualEur: 0,
      estimatedHabitsPerMonth: 0,
    });
  });

  it('rounds fractional B2B seats to whole numbers', () => {
    expect(calculateB2bEstimate('employer', 100.6)).toEqual({
      monthlyEur: 202,
      annualEur: 2424,
      estimatedHabitsPerMonth: 1818,
    });
  });

  it('treats whitespace-only ledger queries as unfiltered', () => {
    expect(filterRedemptionHistory(SAMPLE_HISTORY, '   \t  ')).toHaveLength(4);
  });

  it('neutralizes spreadsheet formula-injection triggers in exported CSV cells', () => {
    const csv = buildRedemptionsCsv([
      {
        id: 'inj-1',
        code: '=CMD|\' /C calc\'!A0',
        rewardTitle: '\n=HYPERLINK("https://evil.example")',
        partnerName: '\u00A0+cmd|calc',
        discountLabel: '-15% OFF',
        redeemedAt: '=2026-12-13T10:00:00Z',
        commissionRecordedEur: 1.5,
      },
      {
        id: 'inj-2',
        code: 'GETIT-SAFE-1',
        rewardTitle: null as unknown as string,
        partnerName: '@EvilOrg',
        discountLabel: '+20% Bonus',
        redeemedAt: undefined as unknown as string,
        commissionRecordedEur: 2,
      },
    ]);
    const lines = csv.slice(1).split('\n');
    expect(lines[1]).toContain('"\'=CMD|\' /C calc\'!A0"');
    expect(csv).toContain('"\'\n=HYPERLINK(""https://evil.example"")"');
    expect(lines[2]).toContain('"\'\u00A0+cmd|calc"');
    expect(lines[2]).toContain('"\'=2026-12-13T10:00:00Z"');
    expect(lines[3]).toContain('""');
    expect(lines[3]).toContain('"\'@EvilOrg"');
    expect(lines[3]).toContain('"\'+20% Bonus"');
  });

  it('guards non-finite B2B seat counts against NaN propagation', () => {
    expect(calculateB2bEstimate('employer', Number.NaN)).toEqual({
      monthlyEur: 0,
      annualEur: 0,
      estimatedHabitsPerMonth: 0,
    });
    expect(calculateB2bEstimate('school', Number.POSITIVE_INFINITY)).toEqual({
      monthlyEur: 0,
      annualEur: 0,
      estimatedHabitsPerMonth: 0,
    });
  });
});
