import {
  accountLabelForMode,
  iAmPayer,
  kindForMode,
  paidForLabel,
} from '../src/utils/paidFor';

const me = { memberId: 'u1', userId: 'u1', displayName: 'Vansh' };
const rahul = { memberId: 'u2', userId: 'u2', displayName: 'Rahul' };
const priya = { memberId: 'u3', userId: 'u3', displayName: 'Priya' };

const entry = (kind: any, payer: any, owers: any[]) => ({
  kind,
  payers: [{ ...payer, paidAmountMinor: '50000' }],
  splits: owers.map((o) => ({ ...o, owedAmountMinor: '50000' })),
});

describe('paidFor labels', () => {
  it('maps modes to kinds and roles', () => {
    expect(kindForMode('I_PAID_FOR')).toBe('PAID_FOR');
    expect(kindForMode('THEY_GAVE')).toBe('MONEY_GIVEN');
    expect(iAmPayer('I_GAVE')).toBe(true);
    expect(iAmPayer('THEY_PAID_FOR')).toBe(false);
    expect(accountLabelForMode('I_PAID_FOR')).toBe('Paid from');
    expect(accountLabelForMode('THEY_GAVE')).toBe('Received into');
    expect(accountLabelForMode('THEY_PAID_FOR')).toBeNull();
  });

  it('describes who paid for whom from the viewer side', () => {
    expect(paidForLabel(entry('PAID_FOR', me, [rahul]), 'u1')).toBe('You paid for Rahul');
    expect(paidForLabel(entry('PAID_FOR', rahul, [me]), 'u1')).toBe('Rahul paid for you');
    expect(paidForLabel(entry('MONEY_GIVEN', me, [rahul]), 'u1')).toBe('You gave Rahul money');
    expect(paidForLabel(entry('MONEY_GIVEN', rahul, [me]), 'u1')).toBe('Rahul gave you money');
    expect(paidForLabel(entry('PAID_FOR', me, [rahul, priya]), 'u1')).toBe('You paid for Rahul and Priya');
    expect(paidForLabel(entry('PAID_FOR', rahul, [me, priya]), 'u1')).toBe('Rahul paid for you and Priya');
    expect(paidForLabel(entry('PAID_FOR', rahul, [priya]), 'u1')).toBe('Rahul paid for Priya');
  });

  it('returns null for normal splits', () => {
    expect(paidForLabel(entry('SPLIT', me, [me, rahul]), 'u1')).toBeNull();
  });
});
