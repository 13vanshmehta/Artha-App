import {
  calculateAdjustmentSplits,
  calculateEqualSplits,
  calculateExactSplits,
  calculateItemizedSplits,
  calculatePercentageSplits,
  calculateShareSplits,
  validatePayersTotal,
} from '../src/utils/splitCalculator';

const PARTICIPANTS = [
  { memberId: 'm1', userId: 'u1', displayName: 'Aarav' },
  { memberId: 'm2', userId: 'u2', displayName: 'Diya' },
  { memberId: 'm3', userId: 'u3', displayName: 'Kabir' },
];

describe('BigInt Split Calculator Engine', () => {
  it('calculates equal splits with deterministic paise remainder distribution', () => {
    const res = calculateEqualSplits('10000', PARTICIPANTS); // ₹100.00 / 3
    expect(res.isValid).toBe(true);
    expect(res.remainingMinor).toBe('0');
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual(['3334', '3333', '3333']);
  });

  it('validates exact splits and reports remaining unallocated paise', () => {
    const invalid = calculateExactSplits('10000', PARTICIPANTS, {
      m1: '4000',
      m2: '3000',
      m3: '2000',
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.remainingMinor).toBe('1000');

    const valid = calculateExactSplits('10000', PARTICIPANTS, {
      m1: '4000',
      m2: '3000',
      m3: '3000',
    });
    expect(valid.isValid).toBe(true);
    expect(valid.remainingMinor).toBe('0');
  });

  it('calculates percentage splits using integer basis points (10000 = 100%)', () => {
    const invalid = calculatePercentageSplits('10000', PARTICIPANTS, {
      m1: 5000,
      m2: 3000,
      m3: 1000,
    });
    expect(invalid.isValid).toBe(false);

    const valid = calculatePercentageSplits('10000', PARTICIPANTS, {
      m1: 5000,
      m2: 2500,
      m3: 2500,
    });
    expect(valid.isValid).toBe(true);
    expect(valid.splits.map((s) => s.owedAmountMinor)).toEqual(['5000', '2500', '2500']);
  });

  it('calculates share-based splits proportionally', () => {
    const res = calculateShareSplits('12000', PARTICIPANTS, {
      m1: 2,
      m2: 1,
      m3: 1,
    });
    expect(res.isValid).toBe(true);
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual(['6000', '3000', '3000']);
  });

  it('calculates adjustment-based splits and rejects over-adjustment', () => {
    const res = calculateAdjustmentSplits('9000', PARTICIPANTS, {
      m1: '3000',
      m2: '0',
      m3: '0',
    });
    expect(res.isValid).toBe(true);
    // Base pool = 9000 - 3000 = 6000 -> 2000 each; m1 gets 2000 + 3000 = 5000
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual(['5000', '2000', '2000']);

    const bad = calculateAdjustmentSplits('2000', PARTICIPANTS, {
      m1: '5000',
    });
    expect(bad.isValid).toBe(false);
  });

  it('calculates itemized splits with tax, tip, discount, and proportional allocation', () => {
    const res = calculateItemizedSplits(
      PARTICIPANTS,
      [
        { name: 'Pizza', amountMinor: '6000', assignedMemberIds: ['m1', 'm2'] },
        { name: 'Pasta', amountMinor: '4000', assignedMemberIds: ['m3'] },
      ],
      {
        taxMinor: '1000',
        tipMinor: '0',
        serviceChargeMinor: '0',
        discountMinor: '0',
        allocationMode: 'PROPORTIONAL',
      },
    );
    expect(res.isValid).toBe(true);
    expect(res.computedTotalMinor).toBe('11000');
    // m1: 3000 + 300 = 3300, m2: 3000 + 300 = 3300, m3: 4000 + 400 = 4400
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual(['3300', '3300', '4400']);
  });

  it('validates single and multiple payers total against expense total', () => {
    const bad = validatePayersTotal('10000', [
      { memberId: 'm1', paidAmountMinor: '6000' },
      { memberId: 'm2', paidAmountMinor: '3000' },
    ]);
    expect(bad.isValid).toBe(false);
    expect(bad.remainingMinor).toBe('1000');

    const ok = validatePayersTotal('10000', [
      { memberId: 'm1', paidAmountMinor: '6000' },
      { memberId: 'm2', paidAmountMinor: '4000' },
    ]);
    expect(ok.isValid).toBe(true);
  });
});
